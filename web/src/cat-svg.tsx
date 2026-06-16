// parametric SVG 貓：單一圓潤 base + 按 Breed.pattern 疊加斑紋
import { useId } from 'preact/hooks';
import type { Breed } from '../../shared/config.ts';

const INK = '#6B5848';
const BLUSH = '#F4B8C1';
const EYE_BLUE = '#A8C8E8';
const CREAM = '#FFF6E9';

// 九尾：扇形展開在身後（中央較長、兩側較短，避免整把藏在頭後）
function NineTails({ base, tip }: { base: string; tip: string }) {
  const angles = [-72, -54, -36, -18, 0, 18, 36, 54, 72];
  const lens = [40, 46, 54, 60, 62, 60, 54, 46, 40];
  return (
    <g>
      {angles.map((a, i) => {
        const len = lens[i];
        return (
          <g key={a} transform={`rotate(${a} 50 74)`}>
            <path
              d={`M50 74 Q44 ${74 - len * 0.55} 50 ${74 - len} Q56 ${74 - len * 0.55} 50 74`}
              fill={base}
              stroke={tip}
              stroke-width="1.2"
            />
            <circle cx="50" cy={74 - len + 3.5} r="3" fill={tip} />
          </g>
        );
      })}
      <text x="14" y="22" font-size="9">✨</text>
      <text x="76" y="16" font-size="8">✨</text>
      <text x="10" y="56" font-size="7">✨</text>
      <text x="84" y="48" font-size="7">✨</text>
    </g>
  );
}

function PatternLayer({ breed, headClip, bodyClip }: { breed: Breed; headClip: string; bodyClip: string }) {
  const p = breed.patternColor;
  switch (breed.pattern) {
    case 'calico':
      // 3 塊色斑（其一壓深、近三花感）
      return (
        <g>
          <circle cx="40" cy="26" r="9" fill={p} clip-path={`url(#${headClip})`} />
          <circle cx="61" cy="31" r="7" fill={p} clip-path={`url(#${headClip})`} />
          <circle cx="61" cy="31" r="7" fill="#000" opacity="0.22" clip-path={`url(#${headClip})`} />
          <ellipse cx="60" cy="72" rx="9" ry="7" fill={p} clip-path={`url(#${bodyClip})`} />
        </g>
      );
    case 'tabby':
      // 額頭 M 紋 + 背條紋
      return (
        <g stroke={p} stroke-width="3" stroke-linecap="round" fill="none">
          <path d="M44 23 L44 30" />
          <path d="M50 21 L50 29" />
          <path d="M56 23 L56 30" />
          <g clip-path={`url(#${bodyClip})`}>
            <path d="M30 62 Q50 57 70 62" />
            <path d="M30 69 Q50 64 70 69" />
            <path d="M30 76 Q50 71 70 76" />
          </g>
        </g>
      );
    case 'point':
      // 臉部重點色（耳/尾/腳掌在外層處理）
      return <ellipse cx="50" cy="46.5" rx="10" ry="6.5" fill={p} opacity="0.92" clip-path={`url(#${headClip})`} />;
    case 'spots':
      return (
        <g fill={p}>
          <circle cx="41" cy="32" r="2.4" clip-path={`url(#${headClip})`} />
          <circle cx="58" cy="29" r="2" clip-path={`url(#${headClip})`} />
          <g clip-path={`url(#${bodyClip})`}>
            <circle cx="40" cy="68" r="2.6" />
            <circle cx="52" cy="75" r="2.4" />
            <circle cx="61" cy="66" r="2.2" />
            <circle cx="45" cy="80" r="2" />
          </g>
        </g>
      );
    case 'rosettes':
      // 空心環斑
      return (
        <g fill="none" stroke={p} stroke-width="1.8">
          <circle cx="41" cy="31" r="3" clip-path={`url(#${headClip})`} />
          <circle cx="58" cy="29" r="2.6" clip-path={`url(#${headClip})`} />
          <g clip-path={`url(#${bodyClip})`}>
            <circle cx="40" cy="68" r="3.2" />
            <circle cx="53" cy="75" r="3" />
            <circle cx="61" cy="66" r="2.8" />
          </g>
        </g>
      );
    default:
      return null; // solid / ninetails（九尾在外層）
  }
}

export function CatSvg({ breed, size = 96 }: { breed: Breed; size?: number }) {
  const uid = useId();
  const headClip = `head-${uid}`;
  const bodyClip = `body-${uid}`;
  const c = breed.baseColor;
  const p = breed.patternColor;
  const isPoint = breed.pattern === 'point';
  const isNine = breed.pattern === 'ninetails';
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={breed.name}>
      <defs>
        <clipPath id={headClip}><circle cx="50" cy="40" r="20" /></clipPath>
        <clipPath id={bodyClip}><ellipse cx="50" cy="73" rx="22" ry="17" /></clipPath>
      </defs>
      {isNine && <NineTails base={c} tip={p} />}
      {!isNine && (
        <path d="M69 80 Q88 78 84 58" fill="none" stroke={isPoint ? p : c} stroke-width="7" stroke-linecap="round" />
      )}
      {/* 圓耳 */}
      <circle cx="36" cy="24" r="8" fill={isPoint ? p : c} />
      <circle cx="64" cy="24" r="8" fill={isPoint ? p : c} />
      <circle cx="36" cy="24" r="4" fill={BLUSH} opacity="0.7" />
      <circle cx="64" cy="24" r="4" fill={BLUSH} opacity="0.7" />
      {/* 坐姿身體 + 大頭 */}
      <ellipse cx="50" cy="73" rx="22" ry="17" fill={c} />
      <circle cx="50" cy="40" r="20" fill={c} />
      <PatternLayer breed={breed} headClip={headClip} bodyClip={bodyClip} />
      {/* 前腳 */}
      <ellipse cx="42" cy="87" rx="7" ry="4.5" fill={c} />
      <ellipse cx="58" cy="87" rx="7" ry="4.5" fill={c} />
      {isPoint && (
        <g fill={p}>
          <ellipse cx="42" cy="89" rx="6" ry="2.6" />
          <ellipse cx="58" cy="89" rx="6" ry="2.6" />
        </g>
      )}
      {/* 點眼（point 藍眼）+ w 嘴 + 腮紅 */}
      {isPoint ? (
        <g>
          <circle cx="43" cy="40" r="3" fill={EYE_BLUE} />
          <circle cx="57" cy="40" r="3" fill={EYE_BLUE} />
          <circle cx="43" cy="40" r="1.4" fill={INK} />
          <circle cx="57" cy="40" r="1.4" fill={INK} />
        </g>
      ) : (
        <g fill={INK}>
          <circle cx="43" cy="40" r="2.2" />
          <circle cx="57" cy="40" r="2.2" />
        </g>
      )}
      <path
        d="M45.5 46.5 Q47.7 49 50 46.8 Q52.3 49 54.5 46.5"
        fill="none"
        stroke={isPoint ? CREAM : INK}
        stroke-width="1.3"
        stroke-linecap="round"
      />
      <circle cx="36.5" cy="45" r="2.6" fill={BLUSH} opacity="0.55" />
      <circle cx="63.5" cy="45" r="2.6" fill={BLUSH} opacity="0.55" />
    </svg>
  );
}
