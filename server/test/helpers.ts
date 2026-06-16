// 測試共用：記憶體 DB app + 請求 helper + initData 產生器
import { createHmac } from 'node:crypto';
import { openDb } from '../src/db';
import { createApp } from '../src/index';

export function makeTestApp(opts: { botToken?: string } = {}) {
  const db = openDb(':memory:');
  const app = createApp({ db, botToken: opts.botToken, devFakeUser: '99' });
  return { db, app };
}

type App = ReturnType<typeof makeTestApp>['app'];

export async function api(
  app: App,
  method: string,
  path: string,
  opts: { body?: unknown; devUser?: number; headers?: Record<string, string> } = {}
) {
  const url = opts.devUser !== undefined ? `${path}${path.includes('?') ? '&' : '?'}dev_user=${opts.devUser}` : path;
  const res = await app.request(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(opts.headers ?? {}) },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const json = (await res.json().catch(() => null)) as any;
  return { status: res.status, json };
}

// 仿 Telegram 簽出合法 initData
export function buildInitData(botToken: string, userId: number, authDate: number): string {
  const params = new URLSearchParams();
  params.set('user', JSON.stringify({ id: userId, first_name: '測試', username: 'tester' }));
  params.set('auth_date', String(authDate));
  params.set('query_id', 'AAEtest');
  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

export const nowSec = () => Math.floor(Date.now() / 1000);
