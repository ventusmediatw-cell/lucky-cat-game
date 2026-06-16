// 結算邏輯（純函式、可測）：gacha roll、收成計算、活力、台北日期
import {
  BREEDS,
  RARITY_TABLE,
  TREASURES,
  DUR_COIN_MULT,
  DUR_TREASURE_ROLLS,
  GUARANTEED_TREASURE_HOURS,
  COIN_RAND_MIN,
  COIN_RAND_SPAN,
  TREASURE_HIT_BASE,
  TREASURE_HIT_LUCK_DIV,
  TREASURE_HIT_CAP,
  ENERGY_REGEN_HOURS,
  FREE_PULL_TZ,
} from '../../shared/config';
import type { Breed, Duration, Treasure } from '../../shared/config';
import { seededRand } from './rng';

// 70/25/5 抽稀有度 → 同稀有度內均勻選品種
export function gachaRoll(rand: () => number): Breed {
  const r = rand();
  let rarity: Breed['rarity'];
  if (r < RARITY_TABLE.common) rarity = 'common';
  else if (r < RARITY_TABLE.common + RARITY_TABLE.rare) rarity = 'rare';
  else rarity = 'mythic';
  const pool = BREEDS.filter((b) => b.rarity === rarity);
  return pool[Math.min(Math.floor(rand() * pool.length), pool.length - 1)];
}

export interface Settlement {
  coins: number;
  items: Treasure[];
  total: number;
}

// 嚴格固定抽取順序：1.貓幣係數 2.每 roll 命中判定（保底 roll 也消耗 rand 保持流序）3.命中的寶物種類
export function settleExpedition(breed: Breed, hours: Duration, seed: string): Settlement {
  const rand = seededRand(seed);
  // 1. 貓幣係數 r ∈ [COIN_RAND_MIN, +SPAN)
  const r = COIN_RAND_MIN + rand() * COIN_RAND_SPAN;
  const coins = Math.floor(breed.wealth * hours * DUR_COIN_MULT[hours] * r);
  // 2. 命中判定（8h 首 roll 必中）
  const rolls = DUR_TREASURE_ROLLS[hours];
  const hitChance = Math.min(TREASURE_HIT_BASE + breed.luck / TREASURE_HIT_LUCK_DIV, TREASURE_HIT_CAP);
  const hits: boolean[] = [];
  for (let i = 0; i < rolls; i++) {
    const roll = rand();
    hits.push((hours === GUARANTEED_TREASURE_HOURS && i === 0) || roll < hitChance);
  }
  // 3. 寶物種類：chest 權重 ×(1+luck/200)、gold ×(1+luck/100)（公式見 config 註解）
  const weights = TREASURES.map((t) => {
    if (t.id === 'chest') return t.baseWeight * (1 + breed.luck / 200);
    if (t.id === 'gold') return t.baseWeight * (1 + breed.luck / 100);
    return t.baseWeight;
  });
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  const items: Treasure[] = [];
  for (const hit of hits) {
    if (!hit) continue;
    let x = rand() * totalWeight;
    let picked = TREASURES[TREASURES.length - 1];
    for (let j = 0; j < TREASURES.length; j++) {
      x -= weights[j];
      if (x < 0) {
        picked = TREASURES[j];
        break;
      }
    }
    items.push(picked);
  }
  const total = coins + items.reduce((s, t) => s + t.sell, 0);
  return { coins, items, total };
}

// 活力懶回復：休息中每 ENERGY_REGEN_HOURS 小時 +1 至上限（尋寶中不適用，由呼叫端把關）
export function lazyEnergy(energy: number, updatedAt: number, now: number, max: number): number {
  const gained = Math.floor(Math.max(0, now - updatedAt) / (ENERGY_REGEN_HOURS * 3600));
  return Math.min(max, energy + gained);
}

const dayFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: FREE_PULL_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

// 台北時區今日 'YYYY-MM-DD'
export function taipeiToday(d: Date = new Date()): string {
  return dayFmt.format(d);
}
