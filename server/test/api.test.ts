// 驗收 1-4/1-5/1-6/1-7（API 層）：double-collect 409、活力懶回復、免費抽重置、dispatch 驗證路徑
import { describe, expect, it } from 'bun:test';
import { MAX_CONCURRENT_EXPEDITIONS, START_COINS, breedById } from '../../shared/config';
import { settleExpedition } from '../src/game';
import { taipeiToday } from '../src/game';
import { api, makeTestApp, nowSec } from './helpers';

describe('GET /api/state', () => {
  it('首次呼叫自動開戶：START_COINS + 贈貓', async () => {
    const { app } = makeTestApp();
    const res = await api(app, 'GET', '/api/state', { devUser: 101 });
    expect(res.status).toBe(200);
    expect(res.json.user.coins).toBe(START_COINS);
    expect(res.json.user.freePullAvailable).toBe(true);
    expect(res.json.cats.length).toBe(1);
    expect(res.json.cats[0].breedId).toBe('mike');
    expect(res.json.cats[0].energy).toBe(breedById('mike')!.maxEnergy);
    expect(res.json.expeditions.length).toBe(0);
    expect(typeof res.json.serverTime).toBe('number');
  });
});

describe('POST /api/collect（double-collect 防護）', () => {
  it('未到期 400 → 到期收成 200（按 seed 重算入帳）→ 第二次 409', async () => {
    const { app, db } = makeTestApp();
    const state = await api(app, 'GET', '/api/state', { devUser: 701 });
    const catId = state.json.cats[0].id;
    const disp = await api(app, 'POST', '/api/dispatch', { devUser: 701, body: { catId, hours: 1 } });
    expect(disp.status).toBe(200);
    const expId = disp.json.expeditionId;

    // ends_at 未到 → 400
    const early = await api(app, 'POST', '/api/collect', { devUser: 701, body: { expeditionId: expId } });
    expect(early.status).toBe(400);

    // 模擬到期
    db.run('UPDATE expeditions SET ends_at=? WHERE id=?', [nowSec() - 5, expId]);
    const ok = await api(app, 'POST', '/api/collect', { devUser: 701, body: { expeditionId: expId } });
    expect(ok.status).toBe(200);
    // 與 seed 重算一致（冪等）
    const row = db.query('SELECT seed, hours, cat_id FROM expeditions WHERE id=?').get(expId) as any;
    const cat = db.query('SELECT breed_id FROM cats WHERE id=?').get(row.cat_id) as any;
    const expected = settleExpedition(breedById(cat.breed_id)!, row.hours, row.seed);
    expect(ok.json.coins).toBe(expected.coins);
    expect(ok.json.total).toBe(expected.total);
    expect(ok.json.newBalance).toBe(START_COINS + expected.total);

    // double-collect → 409
    const dup = await api(app, 'POST', '/api/collect', { devUser: 701, body: { expeditionId: expId } });
    expect(dup.status).toBe(409);
    // 餘額沒有被重複入帳
    const after = await api(app, 'GET', '/api/state', { devUser: 701 });
    expect(after.json.user.coins).toBe(START_COINS + expected.total);
  });

  it('別人的尋寶 403、不存在 404', async () => {
    const { app } = makeTestApp();
    const s = await api(app, 'GET', '/api/state', { devUser: 702 });
    const d = await api(app, 'POST', '/api/dispatch', { devUser: 702, body: { catId: s.json.cats[0].id, hours: 1 } });
    const other = await api(app, 'POST', '/api/collect', { devUser: 703, body: { expeditionId: d.json.expeditionId } });
    expect(other.status).toBe(403);
    const missing = await api(app, 'POST', '/api/collect', { devUser: 702, body: { expeditionId: 999999 } });
    expect(missing.status).toBe(404);
  });
});

describe('活力懶回復（API 層）', () => {
  it('休息中按小時回復；尋寶中凍結', async () => {
    const { app, db } = makeTestApp();
    const s = await api(app, 'GET', '/api/state', { devUser: 801 });
    const catId = s.json.cats[0].id;
    // 休息中：energy 10、2 小時前更新 → 12
    db.run('UPDATE cats SET energy=10, energy_updated_at=? WHERE id=?', [nowSec() - 2 * 3600, catId]);
    const rest = await api(app, 'GET', '/api/state', { devUser: 801 });
    expect(rest.json.cats[0].energy).toBe(12);
    // 派遣後（消耗 1）：把更新時間撥回 2 小時前，尋寶中不回復
    const d = await api(app, 'POST', '/api/dispatch', { devUser: 801, body: { catId, hours: 1 } });
    expect(d.status).toBe(200);
    db.run('UPDATE cats SET energy_updated_at=? WHERE id=?', [nowSec() - 2 * 3600, catId]);
    const busy = await api(app, 'GET', '/api/state', { devUser: 801 });
    expect(busy.json.cats[0].energy).toBe(11); // 12 - 1，凍結不回復
    expect(busy.json.cats[0].activeExpeditionId).toBe(d.json.expeditionId);
  });
});

describe('免費抽（台北午夜重置）', () => {
  it('今日未用可抽（不扣費）→ 同日再抽 400 → 跨日（昨日日期）重置可抽', async () => {
    const { app, db } = makeTestApp();
    await api(app, 'GET', '/api/state', { devUser: 901 });
    const free1 = await api(app, 'POST', '/api/gacha', { devUser: 901, body: { useFree: true } });
    expect(free1.status).toBe(200);
    expect(free1.json.newBalance).toBe(START_COINS + free1.json.refund); // 免費抽不扣 GACHA_COST
    const log = db.query('SELECT is_free FROM gacha_log WHERE user_id=901').all() as any[];
    expect(log.length).toBe(1);
    expect(log[0].is_free).toBe(1);

    const s = await api(app, 'GET', '/api/state', { devUser: 901 });
    expect(s.json.user.freePullAvailable).toBe(false);
    const free2 = await api(app, 'POST', '/api/gacha', { devUser: 901, body: { useFree: true } });
    expect(free2.status).toBe(400);

    // 模擬跨台北午夜：free_pull_date 改成昨日
    const yesterday = taipeiToday(new Date(Date.now() - 86_400_000));
    db.run('UPDATE users SET free_pull_date=? WHERE id=901', [yesterday]);
    const s2 = await api(app, 'GET', '/api/state', { devUser: 901 });
    expect(s2.json.user.freePullAvailable).toBe(true);
    const free3 = await api(app, 'POST', '/api/gacha', { devUser: 901, body: { useFree: true } });
    expect(free3.status).toBe(200);
  });

  it('付費抽貓幣不足 400', async () => {
    const { app, db } = makeTestApp();
    await api(app, 'GET', '/api/state', { devUser: 902 });
    db.run('UPDATE users SET coins=0 WHERE id=902');
    const res = await api(app, 'POST', '/api/gacha', { devUser: 902, body: { useFree: false } });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/dispatch 驗證路徑', () => {
  it('hours 非法值 400', async () => {
    const { app } = makeTestApp();
    const s = await api(app, 'GET', '/api/state', { devUser: 601 });
    const catId = s.json.cats[0].id;
    for (const bad of [3, 0, -1, 'x', null]) {
      const res = await api(app, 'POST', '/api/dispatch', { devUser: 601, body: { catId, hours: bad } });
      expect(res.status).toBe(400);
    }
  });

  it('別人的貓 403、不存在的貓 404', async () => {
    const { app } = makeTestApp();
    const s = await api(app, 'GET', '/api/state', { devUser: 602 });
    const catId = s.json.cats[0].id;
    await api(app, 'GET', '/api/state', { devUser: 603 });
    const other = await api(app, 'POST', '/api/dispatch', { devUser: 603, body: { catId, hours: 1 } });
    expect(other.status).toBe(403);
    const missing = await api(app, 'POST', '/api/dispatch', { devUser: 602, body: { catId: 999999, hours: 1 } });
    expect(missing.status).toBe(404);
  });

  it('活力不足 400', async () => {
    const { app, db } = makeTestApp();
    const s = await api(app, 'GET', '/api/state', { devUser: 604 });
    const catId = s.json.cats[0].id;
    db.run('UPDATE cats SET energy=0, energy_updated_at=? WHERE id=?', [nowSec(), catId]);
    const res = await api(app, 'POST', '/api/dispatch', { devUser: 604, body: { catId, hours: 1 } });
    expect(res.status).toBe(400);
    expect(res.json.error).toBe('insufficient_energy');
  });

  it('同一隻貓重複派遣 409', async () => {
    const { app } = makeTestApp();
    const s = await api(app, 'GET', '/api/state', { devUser: 605 });
    const catId = s.json.cats[0].id;
    expect((await api(app, 'POST', '/api/dispatch', { devUser: 605, body: { catId, hours: 1 } })).status).toBe(200);
    const again = await api(app, 'POST', '/api/dispatch', { devUser: 605, body: { catId, hours: 1 } });
    expect(again.status).toBe(409);
    expect(again.json.error).toBe('cat_busy');
  });

  it('併發上限：第 MAX+1 隻 409', async () => {
    const { app, db } = makeTestApp();
    const s = await api(app, 'GET', '/api/state', { devUser: 606 });
    const now = nowSec();
    const catIds = [s.json.cats[0].id];
    // 直接補 MAX_CONCURRENT_EXPEDITIONS 隻貓（夠派到超限）
    for (let i = 0; i < MAX_CONCURRENT_EXPEDITIONS; i++) {
      const r = db.run(
        'INSERT INTO cats(user_id, breed_id, name, energy, energy_updated_at, created_at) VALUES (?,?,?,?,?,?)',
        [606, 'tora', `測試貓${i}`, 55, now, now]
      );
      catIds.push(Number(r.lastInsertRowid));
    }
    for (let i = 0; i < MAX_CONCURRENT_EXPEDITIONS; i++) {
      const res = await api(app, 'POST', '/api/dispatch', { devUser: 606, body: { catId: catIds[i], hours: 1 } });
      expect(res.status).toBe(200);
    }
    const over = await api(app, 'POST', '/api/dispatch', {
      devUser: 606,
      body: { catId: catIds[MAX_CONCURRENT_EXPEDITIONS], hours: 1 },
    });
    expect(over.status).toBe(409);
    expect(over.json.error).toBe('too_many_expeditions');
  });
});

describe('POST /api/rename', () => {
  it('trim + 去控制字元；空名 / 過長 400', async () => {
    const { app } = makeTestApp();
    const s = await api(app, 'GET', '/api/state', { devUser: 501 });
    const catId = s.json.cats[0].id;
    const ok = await api(app, 'POST', '/api/rename', { devUser: 501, body: { catId, name: '  小招財 ​  ' } });
    expect(ok.status).toBe(200);
    expect(ok.json.name).toBe('小招財');
    expect((await api(app, 'POST', '/api/rename', { devUser: 501, body: { catId, name: '   ' } })).status).toBe(400);
    expect(
      (await api(app, 'POST', '/api/rename', { devUser: 501, body: { catId, name: '一二三四五六七八九十一二三' } })).status
    ).toBe(400);
  });
});
