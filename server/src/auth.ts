// initData HMAC 驗證（SPEC 公式、auth_date 6hr）+ DEV_FAKE_USER bypass
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';

export interface TgUser {
  id: number;
  username?: string;
  first_name?: string;
}

export type AuthEnv = { Variables: { tgUser: TgUser } };

const MAX_AGE_SEC = 6 * 3600;

export type VerifyResult = { ok: true; user: TgUser } | { ok: false; reason: string };

export function verifyInitData(
  initData: string,
  botToken: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): VerifyResult {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return { ok: false, reason: 'no_hash' };
  params.delete('hash');
  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n');
  // secret = HMAC_SHA256(key="WebAppData", data=BOT_TOKEN)
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(dataCheckString).digest();
  const given = Buffer.from(hash, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: 'bad_hash' };
  }
  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > MAX_AGE_SEC) {
    return { ok: false, reason: 'expired' };
  }
  let user: TgUser;
  try {
    user = JSON.parse(params.get('user') ?? '');
  } catch {
    return { ok: false, reason: 'no_user' };
  }
  if (!user || typeof user.id !== 'number') return { ok: false, reason: 'no_user' };
  return { ok: true, user };
}

export function authMiddleware(opts: { botToken?: string; devFakeUser?: string }): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    // dev bypass：DEV_FAKE_USER 有值且非 production 時接受 ?dev_user=<id>
    if (opts.devFakeUser && process.env.NODE_ENV !== 'production') {
      const devId = c.req.query('dev_user');
      if (devId && /^\d+$/.test(devId)) {
        c.set('tgUser', { id: Number(devId), username: `dev${devId}`, first_name: '測試帳號' });
        await next();
        return;
      }
    }
    const initData = c.req.header('X-Telegram-Init-Data');
    if (!initData || !opts.botToken) {
      return c.json({ error: 'unauthorized', message: '未提供有效的登入憑證' }, 401);
    }
    const res = verifyInitData(initData, opts.botToken);
    if (!res.ok) {
      return c.json({ error: 'unauthorized', message: '登入憑證驗證失敗' }, 401);
    }
    c.set('tgUser', res.user);
    await next();
  };
}
