// 驗收 1-1：HMAC 合法 / 偽造 / 過期（純函式 + API 層）
import { describe, expect, it } from 'bun:test';
import { verifyInitData } from '../src/auth';
import { api, buildInitData, makeTestApp, nowSec } from './helpers';

const TOKEN = '123456:TEST-FAKE-TOKEN';

describe('initData HMAC 驗證', () => {
  it('合法 initData 通過、解析出 user', () => {
    const initData = buildInitData(TOKEN, 7788, nowSec());
    const res = verifyInitData(initData, TOKEN);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.user.id).toBe(7788);
  });

  it('偽造 hash 被拒', () => {
    const initData = buildInitData(TOKEN, 7788, nowSec());
    const forged = initData.replace(/hash=[0-9a-f]+/, `hash=${'ab'.repeat(32)}`);
    const res = verifyInitData(forged, TOKEN);
    expect(res.ok).toBe(false);
  });

  it('竄改欄位（hash 不符）被拒', () => {
    const initData = buildInitData(TOKEN, 7788, nowSec());
    const tampered = initData.replace('7788', '9999');
    expect(verifyInitData(tampered, TOKEN).ok).toBe(false);
  });

  it('auth_date 超過 6 小時被拒', () => {
    const initData = buildInitData(TOKEN, 7788, nowSec() - 6 * 3600 - 61);
    const res = verifyInitData(initData, TOKEN);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toBe('expired');
  });

  it('API 層：合法 200 / 偽造 401 / 過期 401 / 無憑證 401', async () => {
    const { app } = makeTestApp({ botToken: TOKEN });
    const valid = buildInitData(TOKEN, 7788, nowSec());
    const ok = await api(app, 'GET', '/api/state', { headers: { 'X-Telegram-Init-Data': valid } });
    expect(ok.status).toBe(200);
    expect(ok.json.user.id).toBe(7788);

    const forged = valid.replace(/hash=[0-9a-f]+/, `hash=${'cd'.repeat(32)}`);
    const bad = await api(app, 'GET', '/api/state', { headers: { 'X-Telegram-Init-Data': forged } });
    expect(bad.status).toBe(401);

    const expired = buildInitData(TOKEN, 7788, nowSec() - 7 * 3600);
    const old = await api(app, 'GET', '/api/state', { headers: { 'X-Telegram-Init-Data': expired } });
    expect(old.status).toBe(401);

    const none = await api(app, 'GET', '/api/state');
    expect(none.status).toBe(401);
  });
});
