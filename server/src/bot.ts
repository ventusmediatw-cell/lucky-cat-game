// grammY：/start、menu button、收成通知 notifier
import { Bot, GrammyError, InlineKeyboard } from 'grammy';
import type { Database } from 'bun:sqlite';
import { ensureUser } from './db';

export function createBot(token: string, db: Database, publicUrl?: string): Bot {
  const bot = new Bot(token);

  bot.command('start', async (ctx) => {
    const from = ctx.from;
    if (!from) return;
    ensureUser(db, from.id, from.username ?? '', from.first_name ?? '');
    db.run('UPDATE users SET dm_ok=1 WHERE id=?', [from.id]);
    const text = '歡迎來到「招財貓尋寶」！🐱\n派出你的招財貓去尋寶、收貓幣、到神社抽新貓。';
    if (publicUrl) {
      await ctx.reply(text, { reply_markup: new InlineKeyboard().webApp('🐱 開玩', publicUrl) });
    } else {
      await ctx.reply(text);
    }
  });

  bot.catch((err) => console.error('bot 錯誤：', err.error));
  return bot;
}

export async function setupMenuButton(bot: Bot, publicUrl: string): Promise<void> {
  await bot.api.setChatMenuButton({
    menu_button: { type: 'web_app', text: '🐱 開玩', web_app: { url: publicUrl } },
  });
}

// 每 60s：掃到期未通知的尋寶，發 DM；403 → dm_ok=0；每輪 ≤20 則
export async function notifyTick(db: Database, bot: Bot, publicUrl?: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const rows = db
    .query(
      `SELECT e.id AS id, e.user_id AS userId, c.name AS catName, u.dm_ok AS dmOk
       FROM expeditions e
       JOIN cats c ON c.id = e.cat_id
       JOIN users u ON u.id = e.user_id
       WHERE e.status='active' AND e.ends_at<=? AND e.notified=0
       LIMIT 20`
    )
    .all(now) as { id: number; userId: number; catName: string; dmOk: number }[];
  for (const r of rows) {
    db.run('UPDATE expeditions SET notified=1 WHERE id=?', [r.id]);
    if (!r.dmOk) continue;
    try {
      await bot.api.sendMessage(
        r.userId,
        `🐱 ${r.catName}回來了！`,
        publicUrl ? { reply_markup: new InlineKeyboard().webApp('🐱 開玩', publicUrl) } : undefined
      );
    } catch (e) {
      if (e instanceof GrammyError && e.error_code === 403) {
        db.run('UPDATE users SET dm_ok=0 WHERE id=?', [r.userId]);
      } else {
        console.error('notifier 發送失敗：', e);
      }
    }
  }
}
