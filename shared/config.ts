// 招財貓尋寶 — 數值單一事實源（前後端共用）
// 規則：所有面板顯示與後端結算一律 import 本檔，不得手填數字。

export type Rarity = 'common' | 'rare' | 'mythic';

export interface Breed {
  id: string;
  name: string;        // 顯示名（zh-TW）
  rarity: Rarity;
  wealth: number;      // 財富：影響貓幣收益
  luck: number;        // 幸運：影響寶物掉落
  maxEnergy: number;   // 活力上限
  desc: string;        // 一句話介紹（取自企劃圖4）
  // SVG 外觀參數
  baseColor: string;   // 身體主色
  patternColor: string;// 斑紋色
  pattern: 'calico' | 'tabby' | 'point' | 'solid' | 'spots' | 'rosettes' | 'ninetails';
}

export const BREEDS: Breed[] = [
  // ── 普通（70%，6 隻）──
  { id: 'mike',   name: '三花貓', rarity: 'common', wealth: 55, luck: 45, maxEnergy: 50,
    desc: '橘黑白三色花紋，活潑親人，象徵幸運。',
    baseColor: '#FBF6EE', patternColor: '#E8954F', pattern: 'calico' },
  { id: 'tora',   name: '虎斑貓', rarity: 'common', wealth: 60, luck: 35, maxEnergy: 55,
    desc: '經典虎斑紋路，個性獨立又可愛。',
    baseColor: '#B89B7A', patternColor: '#8A6E4E', pattern: 'tabby' },
  { id: 'chin',   name: '金吉拉', rarity: 'common', wealth: 40, luck: 60, maxEnergy: 50,
    desc: '毛色優雅柔和，氣質高貴，安靜乖巧。',
    baseColor: '#EFEAE3', patternColor: '#CFC8BD', pattern: 'solid' },
  { id: 'siam',   name: '暹羅貓', rarity: 'common', wealth: 50, luck: 50, maxEnergy: 50,
    desc: '藍眼睛與重點色，聰明黏人。',
    baseColor: '#F3E9D7', patternColor: '#6B5240', pattern: 'point' },
  { id: 'maine',  name: '緬因貓', rarity: 'common', wealth: 65, luck: 30, maxEnergy: 55,
    desc: '體型最大，毛量豐厚，氣質溫柔。',
    baseColor: '#A98C6F', patternColor: '#7E6248', pattern: 'tabby' },
  { id: 'snow',   name: '雪豹貓', rarity: 'common', wealth: 35, luck: 65, maxEnergy: 50,
    desc: '美麗的雪豹斑紋，高冷優雅，行動輕盈。',
    baseColor: '#E5E4E0', patternColor: '#9B9893', pattern: 'rosettes' },
  // ── 稀有（25%，2 隻）──
  { id: 'leopardcat', name: '石虎', rarity: 'rare', wealth: 85, luck: 55, maxEnergy: 60,
    desc: '台灣原生小型野貓，斑紋獨特，生性謹慎。',
    baseColor: '#C9A06B', patternColor: '#6E512F', pattern: 'spots' },
  { id: 'serval', name: '藪貓', rarity: 'rare', wealth: 55, luck: 85, maxEnergy: 60,
    desc: '耳朵大、身形修長，野性十足，動作敏捷。',
    baseColor: '#DFBE82', patternColor: '#54401F', pattern: 'spots' },
  // ── 神話（5%，1 隻）──
  { id: 'ninetails', name: '九尾貓', rarity: 'mythic', wealth: 95, luck: 90, maxEnergy: 65,
    desc: '傳說中帶來幸運的貓咪，每條尾巴都蘊含溫柔的魔力。',
    baseColor: '#F5F1EA', patternColor: '#B9AFA3', pattern: 'ninetails' },
];

export const RARITY_TABLE: Record<Rarity, number> = { common: 0.70, rare: 0.25, mythic: 0.05 };
export const RARITY_LABEL: Record<Rarity, string> = { common: '普通', rare: '稀有', mythic: '神話' };

// 重複抽到已有品種 → 自動折抵貓幣
export const DUPE_REFUND: Record<Rarity, number> = { common: 600, rare: 2400, mythic: 10000 };

export const GACHA_COST = 2000;          // 單抽貓幣
export const START_COINS = 3000;         // 新手起始貓幣
export const STARTER_BREED = 'mike';     // 起始贈貓
export const FREE_PULL_TZ = 'Asia/Taipei'; // 每日免費抽重置時區（午夜）

// ── 尋寶 ──
export const DURATIONS = [1, 2, 4, 8] as const;          // 小時檔位
export type Duration = (typeof DURATIONS)[number];
// 短趟貓幣效率高、長趟寶物 roll 多（review 拍板的取捨結構）
export const DUR_COIN_MULT: Record<Duration, number> = { 1: 1.15, 2: 1.05, 4: 1.0, 8: 0.95 };
export const DUR_TREASURE_ROLLS: Record<Duration, number> = { 1: 1, 2: 1, 4: 2, 8: 3 };
export const GUARANTEED_TREASURE_HOURS = 8;              // 8h 首 roll 必中（保底）
export const ENERGY_COST_PER_HOUR = 1;
export const ENERGY_REGEN_HOURS = 1;                     // 休息時每 1 小時回 1 點；尋寶中不回
export const MAX_CONCURRENT_EXPEDITIONS = 3;             // 同時派遣上限（phase 0 的「3 貓位」）
// 貓幣 = floor(wealth × hours × DUR_COIN_MULT × r)，r ∈ [1.0, 1.2)（seed 決定）
export const COIN_RAND_MIN = 1.0;
export const COIN_RAND_SPAN = 0.2;

// 寶物（收成時自動折現入帳，phase 0 無背包）
export interface Treasure { id: string; name: string; sell: number; baseWeight: number; emoji: string }
export const TREASURES: Treasure[] = [
  { id: 'yarn',  name: '毛線球',     sell: 150,  baseWeight: 50, emoji: '🧶' },
  { id: 'bell',  name: '幸運鈴鐺',   sell: 400,  baseWeight: 30, emoji: '🔔' },
  { id: 'chest', name: '神秘寶箱',   sell: 1200, baseWeight: 17, emoji: '🎁' },
  { id: 'gold',  name: '金色招財符', sell: 3000, baseWeight: 3,  emoji: '🏮' },
];
// 每 roll 命中率 = min(0.22 + luck/400, 0.55)；命中後按權重抽種類，
// chest 權重 ×(1 + luck/200)、gold 權重 ×(1 + luck/100)（幸運的價值所在）
export const TREASURE_HIT_BASE = 0.22;
export const TREASURE_HIT_LUCK_DIV = 400;
export const TREASURE_HIT_CAP = 0.55;

export const CAT_NAME_MAX = 12; // 貓名長度上限（server 端 sanitize + 前端限制）

export function breedById(id: string): Breed | undefined {
  return BREEDS.find(b => b.id === id);
}
export function coinRange(wealth: number, hours: Duration): [number, number] {
  const base = wealth * hours * DUR_COIN_MULT[hours];
  return [Math.floor(base * COIN_RAND_MIN), Math.floor(base * (COIN_RAND_MIN + COIN_RAND_SPAN))];
}
