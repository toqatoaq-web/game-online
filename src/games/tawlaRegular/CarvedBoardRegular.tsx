import React from 'react';

export type TawlaWoodThemeReg = 'walnut' | 'rosewood';

export interface CarvedBoardRegularProps {
  points: number[];
  bar: [number, number];
  borneOff: [number, number];
  selectedPoint: number | 'bar' | null;
  legalTargets: (number | 'off')[];
  canMoveFromPoints: Set<number | 'bar'>;
  currentPlayer: 0 | 1;
  woodTheme?: TawlaWoodThemeReg;
  onPointClick: (pt: number) => void;
  onBarClick: () => void;
  onBearOffClick: (player: 0 | 1) => void;
}

const TOP_LEFT = [12, 13, 14, 15, 16, 17];
const TOP_RIGHT = [18, 19, 20, 21, 22, 23];
const BOT_LEFT = [11, 10, 9, 8, 7, 6];
const BOT_RIGHT = [5, 4, 3, 2, 1, 0];

export const CarvedBoardRegular: React.FC<CarvedBoardRegularProps> = ({
  points,
  bar,
  borneOff,
  selectedPoint,
  legalTargets,
  canMoveFromPoints,
  currentPlayer,
  woodTheme = 'rosewood',
  onPointClick,
  onBarClick,
  onBearOffClick,
}) => {
  const frameBg =
    woodTheme === 'walnut'
      ? 'linear-gradient(145deg, #4B2B17 0%, #261308 45%, #3C200E 100%)'
      : 'linear-gradient(145deg, #5F231A 0%, #2D0D09 45%, #4A1811 100%)';

  const bedBg =
    woodTheme === 'walnut'
      ? 'linear-gradient(180deg, #B99364 0%, #9E784B 50%, #B48D5E 100%)'
      : 'linear-gradient(180deg, #C39E72 0%, #A47E54 50%, #BC966A 100%)';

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
          marginTop: isTop && idx > 0 ? '-30%' : undefined,
          marginBottom: !isTop && idx > 0 ? '-30%' : undefined,
          background: isIvory
            ? 'radial-gradient(circle at 30% 26%, #FFFFFF 0%, #F4EBD9 38%, #D8C5A0 72%, #A68A57 100%)'
            : 'radial-gradient(circle at 30% 26%, #64748B 0%, #1E293B 38%, #0F172A 74%, #020617 100%)',
          boxShadow:
            '0 4px 8px rgba(0,0,0,0.58), 0 1px 2px rgba(0,0,0,0.45), inset 0 1.5px 2px rgba(255,255,255,0.55)',
          border: isIvory ? '1.5px solid #8D6E3D' : '1.5px solid #475569',
        }}
      >
        <div
          className="absolute inset-0.5 rounded-full opacity-35 pointer-events-none"
          style={{
            background: isIvory
              ? 'linear-gradient(125deg, transparent 25%, rgba(166,138,87,0.4) 48%, transparent 65%)'
              : 'linear-gradient(125deg, transparent 25%, rgba(148,163,184,0.35) 48%, transparent 65%)',
          }}
        />
        <div
          className="w-[62%] h-[62%] rounded-full"
          style={{
            boxShadow: isIvory
              ? 'inset 0 1px 2px rgba(130,100,55,0.45), 0 0.5px 0 rgba(255,255,255,0.75)'
              : 'inset 0 1px 2px rgba(0,0,0,0.8), 0 0.5px 0 rgba(255,255,255,0.18)',
            border: isIvory
              ? '1px solid rgba(157, 128, 77, 0.5)'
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
    const oppBlotHere =
      isLegalTarget && owner !== null && owner !== currentPlayer && count === 1;
    const gradId = `pearlReg-${ptIdx}-${woodTheme}`;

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
        <svg
          viewBox="0 0 100 220"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <defs>
            {isLightTri ? (
              <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FFFDF9" />
                <stop offset="45%" stopColor="#EFE8DA" />
                <stop offset="75%" stopColor="#DCE8E6" />
                <stop offset="100%" stopColor="#E4D7C1" />
              </linearGradient>
            ) : (
              <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={woodTheme === 'walnut' ? '#2A180E' : '#32100C'} />
                <stop offset="50%" stopColor={woodTheme === 'walnut' ? '#1A0E07' : '#1F0806'} />
                <stop offset="100%" stopColor={woodTheme === 'walnut' ? '#2E1A0F' : '#35120D'} />
              </linearGradient>
            )}
          </defs>
          <polygon
            points={isTop ? '4,0 96,0 50,206' : '4,220 96,220 50,14'}
            fill={`url(#${gradId})`}
            stroke={
              isSelected
                ? '#FBBF24'
                : oppBlotHere
                ? '#FB7185'
                : isLegalTarget
                ? '#10B981'
                : 'rgba(212,175,55,0.45)'
            }
            strokeWidth={isSelected || isLegalTarget ? '4.5' : '1.4'}
          />
          <polygon
            points={isTop ? '16,6 84,6 50,178' : '16,214 84,214 50,42'}
            fill="none"
            stroke={isLightTri ? 'rgba(180,145,85,0.32)' : 'rgba(245,220,165,0.22)'}
            strokeWidth="1"
          />
        </svg>

        {isMovableSource && !isSelected && (
          <div
            className={`absolute ${
              isTop ? 'top-1' : 'bottom-1'
            } w-2.5 h-2.5 rounded-full bg-amber-300 shadow-[0_0_9px_#FBBF24] z-20 pointer-events-none`}
          />
        )}

        {isLegalTarget && (
          <div
            className={`absolute ${
              isTop ? 'bottom-3' : 'top-3'
            } w-6 h-6 sm:w-7 sm:h-7 rounded-full border-2 ${
              oppBlotHere
                ? 'border-rose-300 bg-rose-500/35 shadow-[0_0_14px_rgba(244,63,94,0.85)]'
                : 'border-emerald-300 bg-emerald-400/30 shadow-[0_0_14px_rgba(16,185,129,0.85)]'
            } animate-pulse z-20 pointer-events-none flex items-center justify-center`}
          >
            <span className={`w-2 h-2 rounded-full ${oppBlotHere ? 'bg-rose-200' : 'bg-emerald-200'}`} />
          </div>
        )}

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
  const barMovable = canMoveFromPoints.has('bar');

  return (
    <div
      className="w-full h-full rounded-2xl p-2 sm:p-3 flex items-stretch gap-1.5 sm:gap-2.5 shadow-2xl relative overflow-hidden"
      style={{
        background: frameBg,
        border: '2px solid rgba(212, 175, 55, 0.55)',
        boxShadow:
          '0 22px 55px rgba(0,0,0,0.72), inset 0 1px 2px rgba(255,235,190,0.22), inset 0 -2px 6px rgba(0,0,0,0.6)',
      }}
    >
      {/* Carved Wood Grain Overlay */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none opacity-20">
        <defs>
          <pattern id="woodgrainReg" width="140" height="24" patternUnits="userSpaceOnUse">
            <path d="M0 6 Q 35 2 70 6 T 140 6" fill="none" stroke="#180C05" strokeWidth="1.2" />
            <path d="M0 16 Q 40 20 80 15 T 140 16" fill="none" stroke="#5E381D" strokeWidth="0.9" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#woodgrainReg)" />
      </svg>

      {/* Left Half Board */}
      <div
        className="flex-1 rounded-lg flex flex-col justify-between relative overflow-hidden border border-black/55 shadow-inner"
        style={{ background: bedBg }}
      >
        <div className="h-[46%] flex items-stretch">{TOP_LEFT.map((p) => renderPoint(p, true))}</div>
        <div className="h-[46%] flex items-stretch">{BOT_LEFT.map((p) => renderPoint(p, false))}</div>
      </div>

      {/* Central Carved Bar (Active Hitting & Re-entry in Egyptian El-Ada) */}
      <button
        type="button"
        onClick={onBarClick}
        className={`w-11 shrink-0 rounded-lg flex flex-col items-center justify-between py-2.5 border transition cursor-pointer relative z-10 ${
          selectedPoint === 'bar'
            ? 'border-amber-300 bg-amber-500/25 shadow-[0_0_16px_rgba(251,191,36,0.55)]'
            : barMovable
            ? 'border-emerald-400 bg-emerald-500/20 animate-pulse'
            : 'border-amber-400/30 bg-black/40'
        }`}
        aria-label="Center Bar"
      >
        <div className="w-2.5 h-3.5 rounded-sm bg-gradient-to-b from-amber-200 to-amber-700 border border-amber-950" />
        <div className="flex flex-col items-center gap-1">
          {bar[1] > 0 && (
            <div
              className="w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-amber-200"
              style={{
                background: 'radial-gradient(circle at 30% 26%, #64748B 0%, #0F172A 75%)',
                border: '1.5px solid #94A3B8',
                boxShadow: '0 3px 6px rgba(0,0,0,0.6)',
              }}
            >
              {bar[1]}
            </div>
          )}
          <span className="text-[8px] font-bold tracking-widest text-amber-300/65">BAR</span>
          {bar[0] > 0 && (
            <div
              className="w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-[10px] font-bold text-slate-900"
              style={{
                background: 'radial-gradient(circle at 30% 26%, #FFFFFF 0%, #D8C5A0 80%)',
                border: '1.5px solid #8D6E3D',
                boxShadow: '0 3px 6px rgba(0,0,0,0.6)',
              }}
            >
              {bar[0]}
            </div>
          )}
        </div>
        <div className="w-2.5 h-3.5 rounded-sm bg-gradient-to-b from-amber-200 to-amber-700 border border-amber-950" />
      </button>

      {/* Right Half Board (Home Quadrants) */}
      <div
        className="flex-1 rounded-lg flex flex-col justify-between relative overflow-hidden border border-black/55 shadow-inner"
        style={{ background: bedBg }}
      >
        <div className="h-[46%] flex items-stretch">{TOP_RIGHT.map((p) => renderPoint(p, true))}</div>
        <div className="h-[46%] flex items-stretch">{BOT_RIGHT.map((p) => renderPoint(p, false))}</div>
      </div>

      {/* Right Bear-Off Tray */}
      <div className="w-11 shrink-0 flex flex-col justify-between gap-2 relative z-10">
        <button
          type="button"
          onClick={() => onBearOffClick(1)}
          className={`flex-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
            canBearOff1
              ? 'border-emerald-400 bg-emerald-500/25 shadow-[0_0_14px_rgba(16,185,129,0.5)]'
              : 'border-amber-400/30 bg-black/40'
          }`}
          aria-label="Obsidian Bear Off Tray"
        >
          <span className="text-[9px] text-slate-300 font-semibold">OBS</span>
          <span className="font-mono-tabular text-xs sm:text-sm font-bold text-amber-200">
            {borneOff[1]}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onBearOffClick(0)}
          className={`flex-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
            canBearOff0
              ? 'border-emerald-400 bg-emerald-500/25 shadow-[0_0_14px_rgba(16,185,129,0.5)]'
              : 'border-amber-400/30 bg-black/40'
          }`}
          aria-label="Ivory Bear Off Tray"
        >
          <span className="font-mono-tabular text-xs sm:text-sm font-bold text-amber-100">
            {borneOff[0]}
          </span>
          <span className="text-[9px] text-slate-300 font-semibold">IVR</span>
        </button>
      </div>
    </div>
  );
};
