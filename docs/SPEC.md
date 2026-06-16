# 招財貓尋寶 — MVP SPEC（phase 0）

內部 Telegram 群娛樂用 Mini App。**零變現、零獲客**。三面板：首頁（收成）/ 尋寶 / 神社（抽蛋）。
所有數值以 `shared/config.ts` 為唯一事實源，本檔不重複數字。

## 架構

```
projects/lucky-cat-game/
├── shared/config.ts        # 數值單一事實源（已鎖定，不可改數字）
├── server/                 # Bun + Hono + grammY + bun:sqlite
│   ├── src/index.ts        # 入口：Hono API + 靜態檔 + bot 啟動 + notifier
│   ├── src/db.ts           # schema + migrations + 交易 helpers
│   ├── src/auth.ts         # initData HMAC 驗證 + dev bypass
│   ├── src/game.ts         # 結算邏輯（純函式、可測）：gacha roll、收成計算、活力
│   ├── src/rng.ts          # seeded PRNG（mulberry32 over sha256(seed)）
│   ├── src/bot.ts          # grammY：/start、menu button、收成通知 job
│   └── test/*.test.ts      # bun test
├── web/                    # Vite + Preact + TS
│   ├── index.html          # 含 <script src="https://telegram.org/js/telegram-web-app.js">
│   ├── src/app.tsx         # 3 tab SPA
│   ├── src/api.ts          # fetch wrapper（帶 initData header / dev query）
│   ├── src/cat-svg.tsx     # parametric SVG 貓（吃 Breed 的 pattern/色彩參數）
│   └── src/views/{home,quest,shrine}.tsx
├── docs/SPEC.md            # 本檔
├── .env.example            # BOT_TOKEN= / PUBLIC_URL= / DEV_FAKE_USER=
├── run-dev.sh              # 本機 dev（dev auth、瀏覽器可直接玩）
└── run.sh                  # 正式：build web → 起 server → cloudflared tunnel → 自動 setChatMenuButton
```

- **Server-authoritative 鐵律**：timer、隨機、貨幣全部後端裁決。client 只做顯示。
- Bot 用 **long polling**（不需 webhook、不需入站網路）；Mini App 頁面才需要 HTTPS（cloudflared quick tunnel）。
- 單一進程：Hono 同時 serve `/api/*` 與 `web/dist` 靜態檔。
- **單實例守衛**：啟動時寫 `.pid`，偵測既有進程先擋（同 token 雙 client 會 409 烤 CPU，家規 [[reference_telegram_bot_runaway]]）。

## DB（bun:sqlite、WAL mode）

```sql
users(id INTEGER PRIMARY KEY,            -- Telegram uid
      username TEXT, first_name TEXT,
      coins INTEGER NOT NULL,
      free_pull_date TEXT DEFAULT '',    -- 'YYYY-MM-DD'（Asia/Taipei）已用免費抽的日期
      dm_ok INTEGER DEFAULT 0,           -- /start 過 = 1；sendMessage 403 → 0
      created_at INTEGER)
cats(id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER, breed_id TEXT, name TEXT,
     energy INTEGER, energy_updated_at INTEGER,  -- 懶結算：休息中每小時 +1 至上限
     created_at INTEGER)
expeditions(id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER, cat_id INTEGER, hours INTEGER,
     started_at INTEGER, ends_at INTEGER,
     seed TEXT,                          -- 派遣當下 commit，收成按 seed 重算（冪等）
     status TEXT CHECK(status IN ('active','claimed')) DEFAULT 'active',
     notified INTEGER DEFAULT 0, created_at INTEGER)
gacha_log(id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER, breed_id TEXT, rarity TEXT, is_free INTEGER,
     refund INTEGER DEFAULT 0, created_at INTEGER)
-- index: expeditions(status, ends_at) / cats(user_id)
```

活力規則（鎖定）：尋寶中不回復；派遣時 `energy -= hours`、收成時 `energy_updated_at = now`（回復時鐘從收成起算）；休息中查詢時懶計算 `min(max, energy + floor((now-updated)/3600))`。

## API 合約（全 JSON）

認證：header `X-Telegram-Init-Data`（initData 原始字串）。HMAC 驗證：
`secret = HMAC_SHA256(key="WebAppData", data=BOT_TOKEN)`；`hash == hex(HMAC_SHA256(key=secret, data=data_check_string))`；`auth_date` 6 小時內。
Dev bypass：env `DEV_FAKE_USER` 有值且非 production 時，接受 `?dev_user=<id>`（自動建測試帳號）。

| Endpoint | Body | 回傳 / 規則 |
|---|---|---|
| `GET /api/state` | — | `{user:{id,coins,freePullAvailable}, cats:[{id,breedId,name,energy,maxEnergy,activeExpeditionId}], expeditions:[{id,catId,hours,startedAt,endsAt,done}], serverTime}`（首次呼叫自動建帳號：START_COINS + STARTER_BREED 贈貓）|
| `POST /api/gacha` | `{useFree:boolean}` | 驗免費資格或扣 GACHA_COST →按 RARITY_TABLE roll 品種（同稀有度內均勻）。新品種→建貓；重複→`refund` 入帳不建貓。回 `{breedId,rarity,isNew,refund,newBalance,catId?}`，全程寫 gacha_log |
| `POST /api/dispatch` | `{catId,hours}` | 驗：貓屬於本人、不在尋寶中、hours∈DURATIONS、活力≥成本、進行中數<MAX_CONCURRENT_EXPEDITIONS。成功→扣活力、建 expedition（commit seed）。回 `{expeditionId,endsAt}` |
| `POST /api/collect` | `{expeditionId}` | `UPDATE … SET status='claimed' WHERE id=? AND status='active' AND user_id=?` 改到 0 列→409（防 double-collect）。按 seed 重算貓幣+寶物（寶物自動折現），同交易入帳。回 `{coins,items:[{id,name,sell,emoji}],total,newBalance}`。**ends_at 未到→400** |
| `POST /api/rename` | `{catId,name}` | trim、≤CAT_NAME_MAX、去控制字元/zalgo、不得空。回 `{name}` |

錯誤格式 `{error:string, message:string(zh-TW)}`，HTTP 400/401/403/404/409。

## 結算決定論（rng.ts + game.ts）

`seed`（隨機 32 hex）在派遣時寫入；收成時 `mulberry32(sha256(seed) 前 4 bytes)` 依**固定順序**抽：
1. 貓幣係數 r ∈ [COIN_RAND_MIN, +SPAN)
2. 每個 treasure roll 的命中判定（rolls 數 = DUR_TREASURE_ROLLS[hours]；8h 首 roll 必中）
3. 命中後的寶物種類（權重含 luck 加成，公式在 config）

同一 seed 永遠同結果（冪等、可重放、可測試）。

## Bot（grammY）

- `/start`：歡迎訊息 + `web_app` inline button（PUBLIC_URL）；`dm_ok=1`
- 啟動時若有 PUBLIC_URL → `setChatMenuButton`（type web_app，文字「🐱 開玩」）
- Notifier：每 60s 掃 `status='active' AND ends_at<=now AND notified=0`，對 `dm_ok=1` 的 user 發「🐱 {貓名}回來了！」+ 開啟按鈕；403 → `dm_ok=0`。每輪發送節流 ≤20 則

## 前端（Vite + Preact）

- 固定奶油色暖系 palette（圖7 風格：bg #FFF6E9、主棕 #8C6A4F、粉 #F4B8C1、黃 #F5D78E、藍 #A8C8E8），圓角卡片、大按鈕
- **SVG 貓**：單一 base 形狀（圓潤坐姿、大頭、簡單表情），按 Breed 參數變化：calico 色塊 / tabby 條紋 / point 重點色（臉耳尾深色）/ spots 斑點 / rosettes 環斑 / ninetails 九條尾巴扇形展開 + ✨。神話卡片彩虹光暈、稀有金色光圈
- 首頁：貓幣 header、貓卡清單（活力條、狀態：休息中/尋寶中倒數/✅可收成）、收成按鈕（彈獎勵明細）、點貓名改名
- 尋寶：選貓（只列可派遣的）→ 選時長（顯示活力成本 + `coinRange()` 預估）→ 派遣
- 神社：扭蛋機視覺、免費抽（今日尚未用時高亮）/ 付費抽（顯示餘額夠不夠）、結果卡（稀有度光效、重複→折抵顯示）、**機率公示**（直接 render RARITY_TABLE）
- 倒數計時：client 用 `serverTime` 校正偏移後本地 tick；到點變「可收成」
- initData 來自 `window.Telegram.WebApp.initData`；dev 模式（`VITE_DEV`）改帶 `?dev_user=99`

## 驗收標準（fresh evidence、缺一不可）

1. `bun test` 全綠，至少涵蓋：HMAC（合法/偽造/過期）、gacha 萬次分佈 ≈ 70/25/5（±2%）、同 seed 結算冪等、double-collect 第二次 409、活力懶回復、台北午夜免費抽重置、dispatch 全驗證路徑
2. dev 模式 curl 完整 loop：state（自動開戶）→ gacha → dispatch → （sqlite 改 ends_at 過去）→ collect → state 餘額正確
3. 前端 build 成功 + Playwright 截 3 個 tab 圖、目視檢查
4. 真機：user 提供 BOT_TOKEN 後 `./run.sh` 一鍵起服 + tunnel + menu button，手機 Telegram 可玩
