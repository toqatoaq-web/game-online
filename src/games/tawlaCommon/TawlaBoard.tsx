import React from 'react';

export type TawlaWoodTheme = 'walnut' | 'rosewood';

export interface TawlaBoardProps {
  /** points[0..23]: positive = Player 0 (Ivory), negative = Player 1 (Obsidian) */
  points: number[];
  bar?: [number, number];
  borneOff: [number, number];
  selectedPoint: number | 'bar' | null;
  legalTargets: (number | 'off')[];
  canMoveFromPoints: Set<number | 'bar'>;
  currentPlayer: 0 | 1;
  woodTheme?: TawlaWoodTheme;
  onPointClick: (pt: number) => void;
  onBarClick?: () => void;
  onBearOffClick: (player: 0 | 1) => void;
  centerOverlay?: React.ReactNode;
}

/**
 * Traditional Egyptian Tawla Board Layout:
 * Top Row (left to right): points 12, 13, 14, 15, 16, 17 | BAR | 18, 19, 20, 21, 22, 23
 * Bottom Row (left to right): points 11, 10, 9, 8, 7, 6 | BAR | 5, 4, 3, 2, 1, 0
 * White (Player 0) moves 23 -> 0 (Home: bottom-right 5..0)
 * Black (Player 1) moves 0 -> 23 (Home: top-right 18..23)
 */
const TOP_LEFT = [12, 13, 14, 15, 16, 17];
const TOP_RIGHT = [18, 19, 20, 21, 22, 23];
const BOT_LEFT = [11, 10, 9, 8, 7, 6];
const BOT_RIGHT = [5, 4, 3, 2, 1, 0];

export const TawlaBoard: React.FC<TawlaBoardProps> = ({
  points,
  bar = [0, 0],
  borneOff,
  selectedPoint,
  legalTargets,
  canMoveFromPoints,
  currentPlayer,
  woodTheme = 'walnut',
  onPointClick,
  onBarClick,
  onBearOffClick,
  centerOverlay,
}) => {
  const frameBg =
    woodTheme === 'walnut'
      ? 'linear-gradient(135deg, #4A2B16 0%, #2D180B 50%, #3E2210 100%)'
      : 'linear-gradient(135deg, #5C221A 0%, #33100C 50%, #4A1913 100%)';

  const bedBg =
    woodTheme === 'walnut'
      ? 'linear-gradient(180deg, #C9A97E 0%, #B38F62 100%)'
      : 'linear-gradient(180deg, #D2B48C 0%, #BA966A 100%)';

  const renderChecker = (owner: 0 | 1, idx: number, total: number, isTop: boolean) => {
    const maxVisible = 5;
    if (idx >= maxVisible) return null;
    const isIvory = owner === 0;
    const showBadge = idx === maxVisible - 1 && total > maxVisible;

    return (
      <div
        key={idx}
        className="w-[82%] aspect-square rounded-full relative flex items-center justify-center shrink-0 transition-transform duration-150"
        style={{
          marginTop: isTop && idx > 0 ? '-28%' : undefined,
          marginBottom: !isTop && idx > 0 ? '-28%' : undefined,
          background: isIvory
            ? 'radial-gradient(circle at 32% 30%, #FFFFFF 0%, #EDE2CC 58%, #BFA77A 100%)'
            : 'radial-gradient(circle at 32% 30%, #475569 0%, #1E293B 55%, #090D16 100%)',
          boxShadow:
            '0 3px 6px rgba(0,0,0,0.48), inset 0 1px 2px rgba(255,255,255,0.45)',
          border: isIvory ? '1.5px solid #9D804D' : '1.5px solid #475569',
        }}
      >
        <div
          className="w-[62%] h-[62%] rounded-full"
          style={{
            border: isIvory
              ? '1px solid rgba(157, 128, 77, 0.45)'
              : '1px solid rgba(148, 163, 184, 0.25)',
          }}
        />
        {showBadge && (
          <span
            className={`absolute inset-0 flex items-center justify-center text-[10px] sm:text-xs font-bold font-mono-tabular ${
              isIvory ? 'text-slate-900' : 'text-amber-200'
            }`}
          >
            {total}
          </span>
        )}
      </div>
    );
  };

  const renderPoint = (ptIdx: number, isTop: boolean) => {
    const val = points[ptIdx];
    const owner: 0 | 1 | null = val > 0 ? 0 : val < 0 ? 1 : null;
    const count = Math.abs(val);
    const isLightTri = ptIdx % 2 === 1;
    const isSelected = selectedPoint === ptIdx;
    const isLegalTarget = legalTargets.includes(ptIdx);
    const isMovableSource = canMoveFromPoints.has(ptIdx);

    const triColor = isLightTri
      ? woodTheme === 'walnut'
        ? '#F3E8D2'
        : '#EFE4CE'
      : woodTheme === 'walnut'
      ? '#26170E'
      : '#2B0E0B';

    return (
      <button
        key={ptIdx}
        type="button"
        onClick={() => onPointClick(ptIdx)}
        aria-label={`Point ${ptIdx + 1}`}
        className={`relative flex-1 h-full flex ${
          isTop ? 'flex-col justify-start pt-0.5' : 'flex-col-reverse justify-start pb-0.5'
        } items-center cursor-pointer focus:outline-none group min-w-0`}
      >
        {/* Inlaid Marquetry Triangle */}
        <svg
          viewBox="0 0 100 220"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <polygon
            points={isTop ? '4,0 96,0 50,205' : '4,220 96,220 50,15'}
            fill={triColor}
            stroke={isSelected ? '#FBBF24' : isLegalTarget ? '#10B981' : 'rgba(212,175,55,0.35)'}
            strokeWidth={isSelected || isLegalTarget ? '4' : '1.5'}
          />
        </svg>

        {/* Movable source subtle halo */}
        {isMovableSource && !isSelected && (
          <div
            className={`absolute ${
              isTop ? 'top-1' : 'bottom-1'
            } w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_#FBBF24] z-20 pointer-events-none`}
          />
        )}

        {/* Legal target destination ring */}
        {isLegalTarget && (
          <div
            className={`absolute ${
              isTop ? 'bottom-3' : 'top-3'
            } w-5 h-5 sm:w-6 sm:h-6 rounded-full border-2 border-emerald-400 bg-emerald-400/25 shadow-[0_0_12px_rgba(16,185,129,0.75)] z-20 pointer-events-none`}
          />
        )}

        {/* Checkers Stack */}
        <div
          className={`relative z-10 w-full flex ${
            isTop ? 'flex-col items-center' : 'flex-col-reverse items-center'
          }`}
        >
          {owner !== null &&
            Array.from({ length: Math.min(count, 5) }).map((_, i) =>
              renderChecker(owner, i, count, isTop)
            )}
        </div>
      </button>
    );
  };

  const canBearOff0 = legalTargets.includes('off') && currentPlayer === 0;
  const canBearOff1 = legalTargets.includes('off') && currentPlayer === 1;

  return (
    <div
      className="w-full h-full rounded-2xl p-2 sm:p-3 flex items-stretch gap-1.5 sm:gap-2.5 shadow-2xl relative overflow-hidden"
      style={{
        background: frameBg,
        border: '2px solid rgba(212, 175, 55, 0.45)',
        boxShadow: '0 20px 50px rgba(0,0,0,0.65), inset 0 1px 1px rgba(255,255,255,0.18)',
      }}
    >
      {/* Left Half Board */}
      <div
        className="flex-1 rounded-lg flex flex-col justify-between relative overflow-hidden border border-black/40"
        style={{ background: bedBg }}
      >
        <div className="h-[46%] flex items-stretch">{TOP_LEFT.map((p) => renderPoint(p, true))}</div>
        <div className="h-[46%] flex items-stretch">{BOT_LEFT.map((p) => renderPoint(p, false))}</div>
      </div>

      {/* Central Carved Bar */}
      <button
        type="button"
        onClick={onBarClick}
        className={`w-7 sm:w-10 shrink-0 rounded-lg flex flex-col items-center justify-center gap-2 py-2 border transition cursor-pointer ${
          selectedPoint === 'bar'
            ? 'border-amber-400 bg-amber-500/20'
            : 'border-amber-400/25 bg-black/35'
        }`}
        aria-label="Center Bar"
      >
        <div className="flex flex-col items-center gap-0.5">
          {bar[1] > 0 && (
            <div className="w-5 h-5 sm:w-7 sm:h-7 rounded-full bg-slate-900 border border-slate-400 text-[10px] font-bold text-amber-200 flex items-center justify-center">
              {bar[1]}
            </div>
          )}
        </div>
        <div className="w-2.5 h-2.5 rounded-full border border-amber-400/45 bg-amber-300/20" />
        <div className="flex flex-col items-center gap-0.5">
          {bar[0] > 0 && (
            <div className="w-5 h-5 sm:w-7 sm:h-7 rounded-full bg-amber-50 border border-amber-700 text-[10px] font-bold text-slate-900 flex items-center justify-center">
              {bar[0]}
            </div>
          )}
        </div>
      </button>

      {/* Right Half Board (Home Quadrants) */}
      <div
        className="flex-1 rounded-lg flex flex-col justify-between relative overflow-hidden border border-black/40"
        style={{ background: bedBg }}
      >
        <div className="h-[46%] flex items-stretch">{TOP_RIGHT.map((p) => renderPoint(p, true))}</div>
        <div className="h-[46%] flex items-stretch">{BOT_RIGHT.map((p) => renderPoint(p, false))}</div>
      </div>

      {/* Right Bear-Off Tray */}
      <div className="w-8 sm:w-11 shrink-0 flex flex-col justify-between gap-2">
        {/* Black Bear Off (Top) */}
        <button
          type="button"
          onClick={() => onBearOffClick(1)}
          className={`flex-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
            canBearOff1
              ? 'border-emerald-400 bg-emerald-500/25 shadow-[0_0_14px_rgba(16,185,129,0.5)]'
              : 'border-amber-400/25 bg-black/35'
          }`}
          aria-label="Black Bear Off Tray"
        >
          <span className="text-[9px] text-slate-300 font-semibold">BLK</span>
          <span className="font-mono-tabular text-xs sm:text-sm font-bold text-amber-200">
            {borneOff[1]}
          </span>
        </button>

        {/* White Bear Off (Bottom) */}
        <button
          type="button"
          onClick={() => onBearOffClick(0)}
          className={`flex-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
            canBearOff0
              ? 'border-emerald-400 bg-emerald-500/25 shadow-[0_0_14px_rgba(16,185,129,0.5)]'
              : 'border-amber-400/25 bg-black/35'
          }`}
          aria-label="White Bear Off Tray"
        >
          <span className="font-mono-tabular text-xs sm:text-sm font-bold text-amber-100">
            {borneOff[0]}
          </span>
          <span className="text-[9px] text-slate-300 font-semibold">WHT</span>
        </button>
      </div>

      {/* Optional Center Dice / Action Overlay */}
      {centerOverlay && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-30">
          <div className="pointer-events-auto">{centerOverlay}</div>
        </div>
      )}
    </div>
  );
};
