import { useState } from 'preact/hooks';
import {
  breedById,
  coinRange,
  DURATIONS,
  DUR_TREASURE_ROLLS,
  ENERGY_COST_PER_HOUR,
  type Duration,
} from '../../../shared/config.ts';
import { dispatchCat, showToast, type GameState } from '../api';
import { CatSvg } from '../cat-svg';

export function Quest({ state, refresh, goHome }: { state: GameState; refresh: () => Promise<void>; goHome: () => void }) {
  const [catId, setCatId] = useState<number | null>(null);
  const [hours, setHours] = useState<Duration | null>(null);
  const [busy, setBusy] = useState(false);

  const minCost = DURATIONS[0] * ENERGY_COST_PER_HOUR;
  // 只列休息中且活力夠最低檔的貓
  const idle = state.cats.filter((c) => c.activeExpeditionId == null && c.energy >= minCost);
  // 有貓等收成時，空狀態改提示回首頁
  const hasCollectible = state.expeditions.some((e) => e.done || e.endsAt <= state.serverTime);

  const picked = catId != null ? idle.find((c) => c.id === catId) : undefined;
  const breed = picked ? breedById(picked.breedId) : undefined;
  const step = !picked || !breed ? 1 : hours == null ? 2 : 3;

  const doDispatch = async () => {
    if (!picked || hours == null || busy) return;
    setBusy(true);
    try {
      await dispatchCat(picked.id, hours);
      await refresh();
      setCatId(null);
      setHours(null);
      showToast(`✅ ${picked.name} 出發尋寶了！`);
      goHome(); // 回首頁看倒數
    } catch {
      /* toast 已處理 */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="view">
      <header class="coin-header">
        <h1 class="title">尋寶派遣</h1>
        <span class="coin-pill">🪙 {state.user.coins}</span>
      </header>
      {step === 1 && (
        <section>
          <h2 class="step-title">1️⃣ 選一隻貓</h2>
          {idle.length === 0 && (
            <p class="card muted empty">
              {hasCollectible ? '有貓咪等著收成！回首頁看看 🧺' : '沒有可派遣的貓咪（需休息中且活力足夠）'}
            </p>
          )}
          {idle.map((cat) => {
            const b = breedById(cat.breedId);
            if (!b) return null;
            return (
              <button class="card pick-card" key={cat.id} onClick={() => setCatId(cat.id)}>
                <CatSvg breed={b} size={64} />
                <div class="pick-info">
                  <div class="pick-name">{cat.name}</div>
                  <div class="breed-label">{b.name}</div>
                  <div class="energy-text">⚡{cat.energy}/{cat.maxEnergy}</div>
                </div>
              </button>
            );
          })}
        </section>
      )}

      {step === 2 && picked && breed && (
        <section>
          <h2 class="step-title">2️⃣ 選時長 — {picked.name}</h2>
          <div class="dur-grid">
            {DURATIONS.map((h) => {
              const cost = h * ENERGY_COST_PER_HOUR;
              const [lo, hi] = coinRange(breed.wealth, h);
              const ok = picked.energy >= cost;
              return (
                <button class="card dur-card" key={h} disabled={!ok} onClick={() => setHours(h)}>
                  <div class="dur-hours">{h} 小時</div>
                  <div class="dur-line">⚡ 活力 -{cost}</div>
                  <div class="dur-line">🪙 預估 {lo}–{hi}</div>
                  <div class="dur-line">🎁 寶物 roll ×{DUR_TREASURE_ROLLS[h]}</div>
                </button>
              );
            })}
          </div>
          <button class="btn btn-ghost" onClick={() => setCatId(null)}>← 重選貓咪</button>
        </section>
      )}

      {step === 3 && picked && breed && hours != null && (
        <section>
          <h2 class="step-title">3️⃣ 確認派遣</h2>
          <div class="card confirm-card">
            <CatSvg breed={breed} size={96} />
            <div class="pick-name">{picked.name}</div>
            <div class="breed-label">{breed.name}</div>
            <div class="dur-line">⏱ {hours} 小時｜⚡ -{hours * ENERGY_COST_PER_HOUR}</div>
            <div class="dur-line">
              🪙 預估 {coinRange(breed.wealth, hours)[0]}–{coinRange(breed.wealth, hours)[1]}
              ｜🎁 roll ×{DUR_TREASURE_ROLLS[hours]}
            </div>
            <button class="btn btn-big" disabled={busy} onClick={doDispatch}>
              {busy ? '出發中…' : '🧭 出發尋寶！'}
            </button>
            <button class="btn btn-ghost" onClick={() => setHours(null)}>← 重選時長</button>
          </div>
        </section>
      )}
    </div>
  );
}
