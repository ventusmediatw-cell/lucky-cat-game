// fetch wrapper：自動帶認證（Telegram initData header / dev query）+ 統一錯誤 toast
import type { Rarity } from '../../shared/config.ts';

declare global {
  interface Window {
    Telegram?: { WebApp?: { initData: string; ready(): void; expand(): void } };
  }
}

export interface StateCat {
  id: number;
  breedId: string;
  name: string;
  energy: number;
  maxEnergy: number;
  activeExpeditionId: number | null;
}
export interface StateExpedition {
  id: number;
  catId: number;
  hours: number;
  startedAt: number;
  endsAt: number;
  done: boolean;
}
export interface GameState {
  user: { id: number; coins: number; freePullAvailable: boolean };
  cats: StateCat[];
  expeditions: StateExpedition[];
  serverTime: number;
}
export interface GachaResult {
  breedId: string;
  rarity: Rarity;
  isNew: boolean;
  refund: number;
  newBalance: number;
  catId?: number;
}
export interface CollectItem { id: string; name: string; sell: number; emoji: string }
export interface CollectResult { coins: number; items: CollectItem[]; total: number; newBalance: number }

export function showToast(msg: string) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, 2600);
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  const initData = window.Telegram?.WebApp?.initData;
  const headers: Record<string, string> = {};
  let url = path;
  if (initData) headers['X-Telegram-Init-Data'] = initData;
  else {
    // dev 模式：帳號跟著頁面網址的 ?dev_user 走，預設 99
    const devUser = new URLSearchParams(location.search).get('dev_user') ?? '99';
    url += (url.includes('?') ? '&' : '?') + `dev_user=${encodeURIComponent(devUser)}`;
  }

  let res: Response;
  try {
    res = await fetch(
      url,
      body === undefined
        ? { headers }
        : { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    );
  } catch {
    showToast('連線失敗，請稍後再試');
    throw new Error('network error');
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (data as { message?: string } | null)?.message ?? `請求失敗（${res.status}）`;
    showToast(msg);
    throw new Error(msg);
  }
  return data as T;
}

export const getState = () => request<GameState>('/api/state');
export const gacha = (useFree: boolean) => request<GachaResult>('/api/gacha', { useFree });
export const dispatchCat = (catId: number, hours: number) =>
  request<{ expeditionId: number; endsAt: number }>('/api/dispatch', { catId, hours });
export const collect = (expeditionId: number) => request<CollectResult>('/api/collect', { expeditionId });
export const renameCat = (catId: number, name: string) => request<{ name: string }>('/api/rename', { catId, name });
