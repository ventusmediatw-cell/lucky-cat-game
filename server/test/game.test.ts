// 驗收 1-2/1-3/1-5/1-6（純函式部分）：gacha 分佈、seed 冪等、活力懶回復、台北日期
import { describe, expect, it } from 'bun:test';
import { BREEDS, COIN_RAND_MIN, COIN_RAND_SPAN, DURATIONS, DUR_COIN_MULT, breedById } from '../../shared/config';
import { gachaRoll, lazyEnergy, settleExpedition, taipeiToday } from '../src/game';
import { seededRand } from '../src/rng';

describe('gachaRoll', () => {
  it('10000 次分佈 ≈ 70/25/5（±2%）、同稀有度內每品種都出現', () => {
    const rand = seededRand('dist-test-2026');
    const N = 10000;
    const byRarity = { common: 0, rare: 0, mythic: 0 };
    const byBreed = new Map<string, number>();
    for (let i = 0; i < N; i++) {
      const b = gachaRoll(rand);
      byRarity[b.rarity]++;
      byBreed.set(b.id, (byBreed.get(b.id) ?? 0) + 1);
    }
    expect(byRarity.common / N).toBeGreaterThanOrEqual(0.68);
    expect(byRarity.common / N).toBeLessThanOrEqual(0.72);
    expect(byRarity.rare / N).toBeGreaterThanOrEqual(0.23);
    expect(byRarity.rare / N).toBeLessThanOrEqual(0.27);
    expect(byRarity.mythic / N).toBeGreaterThanOrEqual(0.03);
    expect(byRarity.mythic / N).toBeLessThanOrEqual(0.07);
    for (const b of BREEDS) expect(byBreed.get(b.id) ?? 0).toBeGreaterThan(0);
  });
});

describe('settleExpedition', () => {
  it('同 seed 冪等：全品種 × 全時長重算結果一致', () => {
    for (const breed of [breedById('mike')!, breedById('serval')!, breedById('ninetails')!]) {
      for (const hours of DURATIONS) {
        const a = settleExpedition(breed, hours, 'seed-abc-123');
        const b = settleExpedition(breed, hours, 'seed-abc-123');
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
        expect(a.total).toBe(a.coins + a.items.reduce((s, t) => s + t.sell, 0));
      }
    }
  });

  it('貓幣落在 coinRange 區間內', () => {
    const breed = breedById('tora')!;
    for (let i = 0; i < 50; i++) {
      const s = settleExpedition(breed, 4, `range-seed-${i}`);
      const base = breed.wealth * 4 * DUR_COIN_MULT[4];
      expect(s.coins).toBeGreaterThanOrEqual(Math.floor(base * COIN_RAND_MIN));
      expect(s.coins).toBeLessThanOrEqual(Math.floor(base * (COIN_RAND_MIN + COIN_RAND_SPAN)));
    }
  });

  it('8h 首 roll 保底：任何 seed 至少 1 件寶物', () => {
    const breed = breedById('mike')!;
    for (let i = 0; i < 30; i++) {
      expect(settleExpedition(breed, 8, `guarantee-${i}`).items.length).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('lazyEnergy（活力懶回復）', () => {
  const t0 = 1_750_000_000;
  it('未滿 1 小時不回復', () => {
    expect(lazyEnergy(10, t0, t0 + 3599, 50)).toBe(10);
  });
  it('每滿 1 小時 +1', () => {
    expect(lazyEnergy(10, t0, t0 + 3600, 50)).toBe(11);
    expect(lazyEnergy(10, t0, t0 + 2 * 3600 + 5, 50)).toBe(12);
  });
  it('不超過上限', () => {
    expect(lazyEnergy(49, t0, t0 + 10 * 3600, 50)).toBe(50);
  });
  it('時間倒流不扣不加', () => {
    expect(lazyEnergy(10, t0, t0 - 100, 50)).toBe(10);
  });
});

describe('taipeiToday（台北午夜換日）', () => {
  it('UTC 15:59 仍是台北當日', () => {
    expect(taipeiToday(new Date('2026-06-11T15:59:59Z'))).toBe('2026-06-11');
  });
  it('UTC 16:00 = 台北午夜，換日', () => {
    expect(taipeiToday(new Date('2026-06-11T16:00:00Z'))).toBe('2026-06-12');
  });
});
