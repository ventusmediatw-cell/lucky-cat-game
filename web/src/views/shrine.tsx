import { useState } from 'preact/hooks';
import {
  BREEDS,
  breedById,
  GACHA_COST,
  RARITY_LABEL,
  RARITY_TABLE,
  type Rarity,
} from '../../../shared/config.ts';
import { gacha, type GachaResult, type GameState } from '../api';
import { CatSvg } from '../cat-svg';

const RARITIES: Rarity[] = ['common', 'rare', 'mythic'];

export function Shrine({ state, refresh }: { state: GameState; refresh: () => Promise<void> }) {
  const [result, setResult] = useState<GachaResult | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [busy, setBusy] = useState(false);

  const pull = async (useFree: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await gacha(useFree);
      setResult(r);
      setFlipped(false);
      setTimeout(() => setFlipped(true), 120); // 翻牌動畫
      await refresh();
    } catch {
      /* toast 已處理 */
    } finally {
      setBusy(false);
    }
  };

  const close = () => setResult(null);
  const resultBreed = result ? breedById(result.breedId) : undefined;
  const canPay = state.user.coins >= GACHA_COST;

  return (
    <div class="view">
      <header class="coin-header">
        <h1 class="title">招財神社</h1>
        <span class="coin-pill">🪙 {state.user.coins}</span>
      </header>

      <div class={`gacha-machine ${busy ? 'shaking' : ''}`}>
        <div class="gacha-dome">
          <span class="capsule c1" /><span class="capsule c2" />
          <span class="capsule c3" /><span class="capsule c4" />
        </div>
        <div class="gacha-body">
          <span class="gacha-knob" />
          <span class="gacha-slot" />
        </div>
      </div>

      <button
        class={`btn btn-big btn-free ${state.user.freePullAvailable ? 'highlight' : ''}`}
        disabled={!state.user.freePullAvailable || busy}
        onClick={() => pull(true)}
      >
        {busy ? '祈願中…' : '🎀 今日免費抽'}
        {!busy && state.user.freePullAvailable && <span class="free-badge">可用</span>}
      </button>
      {!state.user.freePullAvailable && <p class="muted center">今日免費抽已使用，明天午夜重置</p>}

      <button class="btn btn-big" disabled={!canPay || busy} onClick={() => pull(false)}>
        {busy ? '祈願中…' : `🪙 ${GACHA_COST} 抽一次`}
      </button>
      {!canPay && <p class="muted center">貓幣不足</p>}

      <section class="card prob-table">
        <h3 class="modal-title">機率公示</h3>
        <table>
          <thead>
            <tr><th>稀有度</th><th>機率</th><th>品種數</th></tr>
          </thead>
          <tbody>
            {RARITIES.map((r) => (
              <tr key={r}>
                <td>{RARITY_LABEL[r]}</td>
                <td>{(RARITY_TABLE[r] * 100).toFixed(0)}%</td>
                <td>{BREEDS.filter((b) => b.rarity === r).length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {result && resultBreed && (
        <div class="modal-mask" onClick={close}>
          <div class={`flip-card ${flipped ? 'flipped' : ''}`} onClick={(e) => e.stopPropagation()}>
            <div class="flip-inner">
              <div class="flip-face flip-front">❓</div>
              <div class={`flip-face flip-back glow-${result.rarity}`}>
                <CatSvg breed={resultBreed} size={110} />
                <div class="gacha-breed">{resultBreed.name}</div>
                <div class={`rarity-tag rarity-${result.rarity}`}>{RARITY_LABEL[result.rarity]}</div>
                {result.isNew ? (
                  <div class="new-tag">NEW!</div>
                ) : (
                  <div class="dupe-tag">重複折抵 +{result.refund} 🪙</div>
                )}
                <button class="btn" onClick={close}>收下</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
