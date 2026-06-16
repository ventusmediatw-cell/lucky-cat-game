import { useEffect, useRef, useState } from 'preact/hooks';
import { getState, type GameState } from './api';
import { Home } from './views/home';
import { Quest } from './views/quest';
import { Shrine } from './views/shrine';

type Tab = 'home' | 'quest' | 'shrine';

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [state, setState] = useState<GameState | null>(null);
  const offsetRef = useRef(0); // server 時間偏移（秒）

  const serverNow = () => Math.floor(Date.now() / 1000) + offsetRef.current;
  const [now, setNow] = useState(serverNow);

  const refresh = async () => {
    try {
      const s = await getState();
      offsetRef.current = s.serverTime - Math.floor(Date.now() / 1000);
      setState(s);
      setNow(serverNow());
    } catch {
      /* toast 已由 api 統一處理 */
    }
  };

  useEffect(() => {
    window.Telegram?.WebApp?.ready();
    window.Telegram?.WebApp?.expand();
    refresh();
    const poll = setInterval(refresh, 30_000); // 每 30s 重拉 state
    const tick = setInterval(() => setNow(serverNow()), 1000); // 每秒 tick
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);

  if (!state) return <div class="loading">🐱 載入中…</div>;

  return (
    <div class="app">
      <main class="main">
        {tab === 'home' && <Home state={state} now={now} refresh={refresh} />}
        {tab === 'quest' && <Quest state={state} refresh={refresh} goHome={() => setTab('home')} />}
        {tab === 'shrine' && <Shrine state={state} refresh={refresh} />}
      </main>
      <nav class="tabbar">
        <button class={tab === 'home' ? 'active' : ''} onClick={() => setTab('home')}>
          <span class="tab-icon">🏠</span><span>首頁</span>
        </button>
        <button class={tab === 'quest' ? 'active' : ''} onClick={() => setTab('quest')}>
          <span class="tab-icon">🧭</span><span>尋寶</span>
        </button>
        <button class={tab === 'shrine' ? 'active' : ''} onClick={() => setTab('shrine')}>
          <span class="tab-icon">⛩️</span><span>神社</span>
        </button>
      </nav>
    </div>
  );
}
