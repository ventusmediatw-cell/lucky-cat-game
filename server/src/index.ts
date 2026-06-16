// 入口：Hono API + 靜態檔 + bot 啟動 + notifier + .pid 單實例守衛
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { Database } from 'bun:sqlite';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DUPE_REFUND,
  DURATIONS,
  ENERGY_COST_PER_HOUR,
  GACHA_COST,
  MAX_CONCURRENT_EXPEDITIONS,
  CAT_NAME_MAX,
  breedById,
} from '../../shared/config';
import type { Duration } from '../../shared/config';
import { authMiddleware, type AuthEnv } from './auth';
import { ensureUser, openDb, withTx } from './db';
import { gachaRoll, lazyEnergy, settleExpedition, taipeiToday } from './game';
import { seededRand } from './rng';
import { createBot, notifyTick, setupMenuButton } from './bot';

interface UserRow {
  id: number;
  coins: number;
  free_pull_date: string;
}
interface CatRow {
  id: number;
  user_id: number;
  breed_id: string;
  name: string;
  energy: number;
  energy_updated_at: number;
}
interface ExpRow {
  id: number;
  user_id: number;
  cat_id: number;
  hours: Duration;
  started_at: number;
  ends_at: number;
  seed: string;
  status: string;
}

export interface CreateAppOpts {
  db: Database;
  botToken?: string;
  devFakeUser?: string;
  webDist?: string;
}

const nowSec = () => Math.floor(Date.now() / 1000);
const err = (c: Context, status: ContentfulStatusCode, error: string, message: string) =>
  c.json({ error, message }, status);

// 去控制字元 / zalgo（組合附加符號）
const CONTROL_RE = /[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\ufeff]/g;
const ZALGO_RE = /[\u0300-\u036f\u0483-\u0489\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g;

export function createApp(opts: CreateAppOpts) {
  const { db } = opts;
  const app = new Hono<AuthEnv>();

  app.use('/api/*', authMiddleware({ botToken: opts.botToken, devFakeUser: opts.devFakeUser }));

  const getUser = (id: number) => db.query('SELECT * FROM users WHERE id=?').get(id) as UserRow | null;
  const getCat = (id: number) => db.query('SELECT * FROM cats WHERE id=?').get(id) as CatRow | null;
  const activeExpsOf = (userId: number) =>
    db.query("SELECT * FROM expeditions WHERE user_id=? AND status='active'").all(userId) as ExpRow[];

  app.get('/api/state', (c) => {
    const tg = c.get('tgUser');
    const now = nowSec();
    ensureUser(db, tg.id, tg.username ?? '', tg.first_name ?? '');
    const user = getUser(tg.id)!;
    const exps = activeExpsOf(tg.id);
    const expByCat = new Map(exps.map((e) => [e.cat_id, e]));
    const cats = (db.query('SELECT * FROM cats WHERE user_id=? ORDER BY id').all(tg.id) as CatRow[]).map(
      (cat) => {
        const breed = breedById(cat.breed_id)!;
        const exp = expByCat.get(cat.id);
        return {
          id: cat.id,
          breedId: cat.breed_id,
          name: cat.name,
          // 尋寶中不回復；休息中懶計算
          energy: exp ? cat.energy : lazyEnergy(cat.energy, cat.energy_updated_at, now, breed.maxEnergy),
          maxEnergy: breed.maxEnergy,
          activeExpeditionId: exp ? exp.id : null,
        };
      }
    );
    return c.json({
      user: { id: user.id, coins: user.coins, freePullAvailable: user.free_pull_date !== taipeiToday() },
      cats,
      expeditions: exps.map((e) => ({
        id: e.id,
        catId: e.cat_id,
        hours: e.hours,
        startedAt: e.started_at,
        endsAt: e.ends_at,
        done: e.ends_at <= now,
      })),
      serverTime: now,
    });
  });

  app.post('/api/gacha', async (c) => {
    const tg = c.get('tgUser');
    let body: { useFree?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return err(c, 400, 'bad_request', '請求格式錯誤');
    }
    const useFree = body?.useFree === true;
    const user = getUser(tg.id);
    if (!user) return err(c, 404, 'user_not_found', '找不到帳號，請先開啟遊戲');
    const today = taipeiToday();
    if (useFree) {
      if (user.free_pull_date === today) return err(c, 400, 'free_used', '今日免費抽已使用');
    } else if (user.coins < GACHA_COST) {
      return err(c, 400, 'insufficient_coins', '貓幣不足');
    }
    const now = nowSec();
    const breed = gachaRoll(seededRand(randomBytes(16).toString('hex')));
    const isNew = !db.query('SELECT id FROM cats WHERE user_id=? AND breed_id=?').get(tg.id, breed.id);
    const refund = isNew ? 0 : DUPE_REFUND[breed.rarity];
    let catId: number | undefined;
    const newBalance = withTx(db, () => {
      let coins = user.coins;
      if (useFree) db.run('UPDATE users SET free_pull_date=? WHERE id=?', [today, tg.id]);
      else coins -= GACHA_COST;
      coins += refund;
      db.run('UPDATE users SET coins=? WHERE id=?', [coins, tg.id]);
      if (isNew) {
        const r = db.run(
          'INSERT INTO cats(user_id, breed_id, name, energy, energy_updated_at, created_at) VALUES (?,?,?,?,?,?)',
          [tg.id, breed.id, breed.name, breed.maxEnergy, now, now]
        );
        catId = Number(r.lastInsertRowid);
      }
      db.run('INSERT INTO gacha_log(user_id, breed_id, rarity, is_free, refund, created_at) VALUES (?,?,?,?,?,?)', [
        tg.id, breed.id, breed.rarity, useFree ? 1 : 0, refund, now,
      ]);
      return coins;
    });
    return c.json({
      breedId: breed.id,
      rarity: breed.rarity,
      isNew,
      refund,
      newBalance,
      ...(catId !== undefined ? { catId } : {}),
    });
  });

  app.post('/api/dispatch', async (c) => {
    const tg = c.get('tgUser');
    let body: { catId?: unknown; hours?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return err(c, 400, 'bad_request', '請求格式錯誤');
    }
    const catId = Number(body?.catId);
    const hours = Number(body?.hours);
    if (!Number.isInteger(catId)) return err(c, 400, 'bad_request', 'catId 不合法');
    if (!(DURATIONS as readonly number[]).includes(hours)) return err(c, 400, 'invalid_hours', '時長不合法');
    const h = hours as Duration;
    const cat = getCat(catId);
    if (!cat) return err(c, 404, 'cat_not_found', '找不到這隻貓');
    if (cat.user_id !== tg.id) return err(c, 403, 'not_your_cat', '這不是你的貓');
    if (db.query("SELECT id FROM expeditions WHERE cat_id=? AND status='active'").get(catId)) {
      return err(c, 409, 'cat_busy', '這隻貓正在尋寶中');
    }
    if (activeExpsOf(tg.id).length >= MAX_CONCURRENT_EXPEDITIONS) {
      return err(c, 409, 'too_many_expeditions', '同時派遣已達上限');
    }
    const now = nowSec();
    const breed = breedById(cat.breed_id)!;
    const energyNow = lazyEnergy(cat.energy, cat.energy_updated_at, now, breed.maxEnergy);
    const cost = h * ENERGY_COST_PER_HOUR;
    if (energyNow < cost) return err(c, 400, 'insufficient_energy', '活力不足');
    const seed = randomBytes(16).toString('hex'); // 派遣當下 commit，收成按 seed 重算
    const endsAt = now + h * 3600;
    let expeditionId = 0;
    withTx(db, () => {
      db.run('UPDATE cats SET energy=?, energy_updated_at=? WHERE id=?', [energyNow - cost, now, catId]);
      const r = db.run(
        "INSERT INTO expeditions(user_id, cat_id, hours, started_at, ends_at, seed, status, notified, created_at) VALUES (?,?,?,?,?,?,'active',0,?)",
        [tg.id, catId, h, now, endsAt, seed, now]
      );
      expeditionId = Number(r.lastInsertRowid);
    });
    return c.json({ expeditionId, endsAt });
  });

  app.post('/api/collect', async (c) => {
    const tg = c.get('tgUser');
    let body: { expeditionId?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return err(c, 400, 'bad_request', '請求格式錯誤');
    }
    const expId = Number(body?.expeditionId);
    const exp = db.query('SELECT * FROM expeditions WHERE id=?').get(expId) as ExpRow | null;
    if (!exp) return err(c, 404, 'expedition_not_found', '找不到這趟尋寶');
    if (exp.user_id !== tg.id) return err(c, 403, 'not_your_expedition', '這不是你的尋寶');
    const now = nowSec();
    if (exp.status === 'active' && exp.ends_at > now) return err(c, 400, 'not_done', '尋寶尚未結束');
    let settlement: ReturnType<typeof settleExpedition> | null = null;
    withTx(db, () => {
      // 防 double-collect：改到 0 列 → 409
      const r = db.run("UPDATE expeditions SET status='claimed' WHERE id=? AND status='active' AND user_id=?", [
        expId, tg.id,
      ]);
      if (r.changes === 0) return;
      const cat = getCat(exp.cat_id)!;
      const breed = breedById(cat.breed_id)!;
      settlement = settleExpedition(breed, exp.hours, exp.seed);
      db.run('UPDATE users SET coins = coins + ? WHERE id=?', [settlement.total, tg.id]);
      // 回復時鐘從收成起算
      db.run('UPDATE cats SET energy_updated_at=? WHERE id=?', [now, exp.cat_id]);
    });
    if (!settlement) return err(c, 409, 'already_claimed', '這趟尋寶已收成過了');
    const s = settlement as ReturnType<typeof settleExpedition>;
    const user = getUser(tg.id)!;
    return c.json({
      coins: s.coins,
      items: s.items.map(({ id, name, sell, emoji }) => ({ id, name, sell, emoji })),
      total: s.total,
      newBalance: user.coins,
    });
  });

  app.post('/api/rename', async (c) => {
    const tg = c.get('tgUser');
    let body: { catId?: unknown; name?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return err(c, 400, 'bad_request', '請求格式錯誤');
    }
    const catId = Number(body?.catId);
    if (typeof body?.name !== 'string') return err(c, 400, 'invalid_name', '名字格式錯誤');
    const name = body.name.replace(CONTROL_RE, '').replace(ZALGO_RE, '').trim();
    if (!name) return err(c, 400, 'invalid_name', '名字不能為空');
    if ([...name].length > CAT_NAME_MAX) return err(c, 400, 'name_too_long', `名字最長 ${CAT_NAME_MAX} 字`);
    const cat = getCat(catId);
    if (!cat) return err(c, 404, 'cat_not_found', '找不到這隻貓');
    if (cat.user_id !== tg.id) return err(c, 403, 'not_your_cat', '這不是你的貓');
    db.run('UPDATE cats SET name=? WHERE id=?', [name, catId]);
    return c.json({ name });
  });

  app.all('/api/*', (c) => err(c, 404, 'not_found', '不存在的 API 路徑'));

  // 靜態檔 + SPA fallback；web/dist 不存在時 /api 照常動
  const webDist = opts.webDist ?? join(import.meta.dir, '..', '..', 'web', 'dist');
  app.get('*', async (c) => {
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(c.req.url).pathname);
    } catch {
      return c.text('Bad Request', 400);
    }
    if (pathname.includes('..')) return c.text('Bad Request', 400);
    let file = Bun.file(join(webDist, pathname === '/' ? 'index.html' : pathname.slice(1)));
    if (!(await file.exists())) file = Bun.file(join(webDist, 'index.html'));
    if (!(await file.exists())) return c.text('前端尚未 build（web/dist 不存在）；API 服務於 /api/*', 404);
    return new Response(file);
  });

  return app;
}

// .pid 單實例守衛：既有 pid 存活就 exit 1（同 token 雙 client 會 409 烤 CPU）
function pidGuard(pidFile: string): void {
  if (existsSync(pidFile)) {
    const old = Number(readFileSync(pidFile, 'utf8').trim());
    if (Number.isInteger(old) && old > 0) {
      let alive = true;
      try {
        process.kill(old, 0);
      } catch (e) {
        alive = (e as NodeJS.ErrnoException).code !== 'ESRCH';
      }
      if (alive) {
        console.error(`已有實例在執行中（pid ${old}）。請先停止它（kill ${old}）再啟動。`);
        process.exit(1);
      }
    }
  }
  writeFileSync(pidFile, String(process.pid));
  const cleanup = () => {
    try {
      if (readFileSync(pidFile, 'utf8').trim() === String(process.pid)) unlinkSync(pidFile);
    } catch {
      /* 忽略 */
    }
  };
  process.on('exit', cleanup);
  process.on('SIGINT', () => process.exit(130));
  process.on('SIGTERM', () => process.exit(143));
}

if (import.meta.main) {
  pidGuard(join(import.meta.dir, '..', '.pid'));
  const db = openDb();
  const botToken = process.env.BOT_TOKEN || undefined;
  const publicUrl = process.env.PUBLIC_URL || undefined;
  const app = createApp({ db, botToken, devFakeUser: process.env.DEV_FAKE_USER });
  const port = Number(process.env.PORT || 8787);
  Bun.serve({ port, fetch: app.fetch });
  console.log(`server 啟動：http://localhost:${port}`);
  if (botToken) {
    const bot = createBot(botToken, db, publicUrl);
    bot.start().catch((e) => console.error('bot 啟動失敗：', e));
    if (publicUrl) {
      setupMenuButton(bot, publicUrl).catch((e) => console.error('setChatMenuButton 失敗：', e));
    }
    setInterval(() => {
      notifyTick(db, bot, publicUrl).catch((e) => console.error('notifier 錯誤：', e));
    }, 60_000);
  } else {
    console.warn('⚠️ 未設定 BOT_TOKEN：bot 不啟動，僅提供 API（dev 模式）');
  }
}
