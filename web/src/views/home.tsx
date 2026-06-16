import { useState } from 'preact/hooks';
import { breedById, CAT_NAME_MAX } from '../../../shared/config.ts';
import { collect, renameCat, showToast, type CollectResult, type GameState, type StateCat } from '../api';
import { CatSvg } from '../cat-svg';

// 倒數格式：滿 1 小時 h:mm:ss、否則 mm:ss
function fmtCountdown(sec: number) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${m}:${ss}` : `${m}:${ss}`;
}

export function Home({ state, now, refresh }: { state: GameState; now: number; refresh: () => Promise<void> }) {
  const [result, setResult] = useState<CollectResult | null>(null);
  const [busy, setBusy] = useState(false);

  const doCollect = async (expeditionId: number) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await collect(expeditionId);
      setResult(r);
      await refresh();
    } catch {
      /* toast 已處理 */
    } finally {
      setBusy(false);
    }
  };

  // Telegram WebView 對 window.prompt 支援不穩，改用遊戲內 modal
  const [renaming, setRenaming] = useState<StateCat | null>(null);
  const [nameInput, setNameInput] = useState('');

  const doRename = async () => {
    if (!renaming || busy) return;
    const name = nameInput.trim();
    if (!name) {
      showToast('名字不能是空的喔');
      return;
    }
    setBusy(true);
    try {
      await renameCat(renaming.id, name);
      await refresh();
      setRenaming(null);
    } catch {
      /* toast 已處理 */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="view">
      <header class="coin-header">
        <h1 class="title">招財貓尋寶</h1>
        <span class="coin-pill">🪙 {state.user.coins}</span>
      </header>

      {state.cats.map((cat) => {
        const breed = breedById(cat.breedId);
        if (!breed) return null;
        const exp =
          cat.activeExpeditionId != null
            ? state.expeditions.find((e) => e.id === cat.activeExpeditionId)
            : undefined;
        const collectible = !!exp && (exp.done || exp.endsAt <= now);
        return (
          <div class="card cat-card" key={cat.id}>
            <div class="cat-figure"><CatSvg breed={breed} size={88} /></div>
            <div class="cat-info">
              <button class="cat-name" onClick={() => { setRenaming(cat); setNameInput(cat.name); }}>
                {cat.name} <span class="pencil">✏️</span>
              </button>
              <div class="breed-label">{breed.name}</div>
              <div class="energy-row">
                <div class="energy-bar">
                  <div
                    class="energy-fill"
                    style={{ width: `${Math.min(100, (cat.energy / cat.maxEnergy) * 100)}%` }}
                  />
                </div>
                <span class="energy-text">⚡{cat.energy}/{cat.maxEnergy}</span>
              </div>
              {!exp && <span class="badge badge-rest">休息中</span>}
              {exp && !collectible && (
                <span class="badge badge-busy">尋寶中 {fmtCountdown(exp.endsAt - now)}</span>
              )}
              {exp && collectible && <span class="badge badge-done">✅ 可收成</span>}
              {exp && collectible && (
                <button class="btn btn-big" disabled={busy} onClick={() => doCollect(exp.id)}>
                  {busy ? '收成中…' : '🧺 收成'}
                </button>
              )}
            </div>
          </div>
        );
      })}

      {renaming && (
        <div class="modal-mask" onClick={() => setRenaming(null)}>
          <div class="card modal" onClick={(e) => e.stopPropagation()}>
            <h3 class="modal-title">✏️ 幫「{renaming.name}」改名</h3>
            <input
              class="name-input"
              type="text"
              value={nameInput}
              maxLength={CAT_NAME_MAX}
              placeholder={`最多 ${CAT_NAME_MAX} 字`}
              onInput={(e) => setNameInput((e.target as HTMLInputElement).value)}
            />
            <button class="btn btn-big" disabled={busy} onClick={doRename}>
              {busy ? '改名中…' : '確定'}
            </button>
            <button class="btn btn-ghost" onClick={() => setRenaming(null)}>取消</button>
          </div>
        </div>
      )}

      {result && (
        <div class="modal-mask" onClick={() => setResult(null)}>
          <div class="card modal" onClick={(e) => e.stopPropagation()}>
            <h3 class="modal-title">🎉 收成結果</h3>
            <div class="reward-coins">🪙 +{result.coins}</div>
            {result.items.length > 0 ? (
              <ul class="reward-items">
                {result.items.map((it, i) => (
                  <li key={i}>
                    <span>{it.emoji} {it.name}</span>
                    <span class="sell">+{it.sell} 🪙</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p class="muted">這趟沒撿到寶物 🐾</p>
            )}
            <div class="reward-total">合計 +{result.total} 🪙</div>
            <button class="btn btn-big" onClick={() => setResult(null)}>太棒了！</button>
          </div>
        </div>
      )}
    </div>
  );
}
