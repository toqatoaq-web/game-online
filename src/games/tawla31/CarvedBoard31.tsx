import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { Tawla31TargetOption } from './engine';
import {
  BUILTIN_BOARD_PRESETS,
  CropRect,
  CustomTawlaBoard,
  Tawla31BoardPreset,
  Tawla31BoardThemeId,
} from './boardThemes';

export interface CarvedBoard31Props {
  points: number[];
  borneOff: [number, number];
  selectedPoint: number | null;
  targetOptions: Tawla31TargetOption[];
  canMoveFromPoints: Set<number | 'bar'>;
  lockedStartPoint?: number | null;
  currentPlayer: 0 | 1;
  boardTheme: Tawla31BoardThemeId;
  customBoards?: CustomTawlaBoard[];
  onPointClick: (pt: number) => void;
  onBearOffClick: (player: 0 | 1) => void;
  centerOverlay?: React.ReactNode;
}

const TOP_LEFT = [12, 13, 14, 15, 16, 17];
const TOP_RIGHT = [18, 19, 20, 21, 22, 23];
const BOT_LEFT = [11, 10, 9, 8, 7, 6];
const BOT_RIGHT = [5, 4, 3, 2, 1, 0];

const CroppedImageSlice: React.FC<{
  src: string;
  rect: CropRect;
  onError: () => void;
}> = ({ src, rect, onError }) => {
  const rw = Math.max(0.01, rect.x1 - rect.x0);
  const rh = Math.max(0.01, rect.y1 - rect.y0);
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      onError={onError}
      className="pointer-events-none select-none"
      style={{
        position: 'absolute',
        width: `${(1 / rw) * 100}%`,
        height: `${(1 / rh) * 100}%`,
        left: `${-(rect.x0 / rw) * 100}%`,
        top: `${-(rect.y0 / rh) * 100}%`,
        maxWidth: 'none',
        maxHeight: 'none',
        objectFit: 'fill',
      }}
    />
  );
};

export const CarvedBoard31: React.FC<CarvedBoard31Props> = ({
  points,
  borneOff,
  selectedPoint,
  targetOptions,
  canMoveFromPoints,
  lockedStartPoint = null,
  currentPlayer,
  boardTheme,
  customBoards = [],
  onPointClick,
  onBearOffClick,
  centerOverlay,
}) => {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const customBoard =
    boardTheme.startsWith('custom:')
      ? customBoards.find((b) => `custom:${b.id}` === boardTheme) || null
      : null;

  const activePreset: Tawla31BoardPreset =
    BUILTIN_BOARD_PRESETS.find((p) => p.id === boardTheme) || BUILTIN_BOARD_PRESETS[0];

  const photoSrc = customBoard ? customBoard.dataUrl : activePreset.imageUrl;
  const hasWorkingPhoto = Boolean(photoSrc && !failedImages[photoSrc]);
  const hasExactCrops = Boolean(!customBoard && activePreset.crops && hasWorkingPhoto);

  const markImgFailed = (src?: string) => {
    if (!src) return;
    setFailedImages((prev) => ({ ...prev, [src]: true }));
  };

  const renderChecker = (
    owner: 0 | 1,
    idx: number,
    total: number,
    isTop: boolean,
    isLockedStack: boolean
  ) => {
    const maxVisible = 5;
    if (idx >= maxVisible) return null;
    const isIvory = owner === 0;
    const showBadge = idx === maxVisible - 1 && total > maxVisible;
    const palette = activePreset.checkers;
    const stops = isIvory ? palette.p0Stops : palette.p1Stops;
    const borderCol = isIvory ? palette.p0Border : palette.p1Border;
    const textCol = isIvory ? palette.p0Text : palette.p1Text;

    return (
      <div
        key={idx}
        className="w-[82%] aspect-square rounded-full relative flex items-center justify-center shrink-0 transition-transform duration-150"
        style={{
          marginTop: isTop && idx > 0 ? '-30%' : undefined,
          marginBottom: !isTop && idx > 0 ? '-30%' : undefined,
          background: `radial-gradient(circle at 30% 26%, ${stops[0]} 0%, ${stops[1]} 38%, ${stops[2]} 74%, ${stops[3]} 100%)`,
          boxShadow:
            '0 4px 8px rgba(0,0,0,0.62), 0 1px 2px rgba(0,0,0,0.48), inset 0 1.5px 2px rgba(255,255,255,0.5)',
          border: `1.5px solid ${borderCol}`,
        }}
      >
        {/* Subtle marble swirl highlight */}
        <div
          className="absolute inset-0.5 rounded-full opacity-35 pointer-events-none"
          style={{
            background: isIvory
              ? 'linear-gradient(125deg, transparent 25%, rgba(166,138,87,0.4) 48%, transparent 65%)'
              : 'linear-gradient(125deg, transparent 25%, rgba(255,255,255,0.26) 48%, transparent 65%)',
          }}
        />

        {/* Turned inner dish ring + optional Royal Crown medallion */}
        <div
          className="w-[64%] h-[64%] rounded-full flex items-center justify-center"
          style={{
            boxShadow: isIvory
              ? 'inset 0 1px 2px rgba(130,100,55,0.45), 0 0.5px 0 rgba(255,255,255,0.75)'
              : 'inset 0 1px 2px rgba(0,0,0,0.85), 0 0.5px 0 rgba(255,255,255,0.2)',
            border: isIvory
              ? `1px solid ${borderCol}88`
              : `1px solid ${palette.crownAccent}66`,
          }}
        >
          {palette.hasCrown && !showBadge && !(isLockedStack && idx === Math.min(total, maxVisible) - 1) && (
            <svg viewBox="0 0 24 24" className="w-[72%] h-[72%] opacity-85 pointer-events-none">
              <path
                d="M3 18h18v2H3v-2zm1-2L2 7l5 4 5-6 5 6 5-4-2 9H4z"
                fill={isIvory ? '#9F7C3E' : palette.crownAccent}
              />
            </svg>
          )}
        </div>

        {showBadge && (
          <span
            className="absolute inset-0 flex items-center justify-center text-[10px] sm:text-xs font-bold font-mono-tabular drop-shadow"
            style={{ color: textCol }}
          >
            {total}
          </span>
        )}

        {isLockedStack && idx === Math.min(total, maxVisible) - 1 && (
          <span
            className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-slate-950/90 border border-amber-400/70 flex items-center justify-center z-20 shadow"
            title="Locked until First Runner (أول ورقة) enters opponent home"
          >
            <Lock className="w-2.5 h-2.5 text-amber-300" />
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
    const targetOpt = targetOptions.find((opt) => opt.to === ptIdx) || null;
    const isLegalTarget = Boolean(targetOpt);
    const isCombinedTarget = Boolean(targetOpt?.isCombined);
    const isMovableSource = canMoveFromPoints.has(ptIdx);
    const isLockedStack = lockedStartPoint === ptIdx && count > 1;
    const gradId = `pearl31-${ptIdx}-${boardTheme.replace(/[^a-zA-Z0-9]/g, '')}`;
    const triStops = isLightTri ? activePreset.lightTriStops : activePreset.darkTriStops;

    return (
      <button
        key={ptIdx}
        type="button"
        onClick={() => onPointClick(ptIdx)}
        aria-label={`Point ${ptIdx + 1}${targetOpt ? ` (${targetOpt.pipLabel} pips)` : ''}`}
        className={`relative flex-1 h-full flex ${
          isTop ? 'flex-col justify-start pt-0.5' : 'flex-col-reverse justify-start pb-0.5'
        } items-center cursor-pointer focus:outline-none group min-w-0`}
      >
        {/* Vector Triangles (solid for procedural themes, subtle/transparent over exact photo crops) */}
        <svg
          viewBox="0 0 100 220"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={triStops[0]} />
              <stop offset="50%" stopColor={triStops[1]} />
              <stop offset="100%" stopColor={triStops[2]} />
            </linearGradient>
          </defs>
          <polygon
            points={isTop ? '4,0 96,0 50,206' : '4,220 96,220 50,14'}
            fill={
              hasExactCrops
                ? isSelected
                  ? 'rgba(251, 191, 36, 0.24)'
                  : isCombinedTarget
                  ? 'rgba(245, 158, 11, 0.24)'
                  : isLegalTarget
                  ? 'rgba(16, 185, 129, 0.24)'
                  : 'transparent'
                : `url(#${gradId})`
            }
            fillOpacity={customBoard && hasWorkingPhoto ? 0.52 : 1}
            stroke={
              isSelected
                ? '#FBBF24'
                : isCombinedTarget
                ? '#F59E0B'
                : isLegalTarget
                ? '#10B981'
                : hasExactCrops
                ? 'transparent'
                : 'rgba(212,175,55,0.45)'
            }
            strokeWidth={isSelected || isLegalTarget ? '4.5' : '1.4'}
          />
          {!hasExactCrops && (
            <polygon
              points={isTop ? '16,6 84,6 50,178' : '16,214 84,214 50,42'}
              fill="none"
              stroke={isLightTri ? 'rgba(180,145,85,0.32)' : 'rgba(245,220,165,0.22)'}
              strokeWidth="1"
            />
          )}
        </svg>

        {/* Movable source indicator */}
        {isMovableSource && !isSelected && (
          <div
            className={`absolute ${
              isTop ? 'top-1' : 'bottom-1'
            } w-2.5 h-2.5 rounded-full bg-amber-300 shadow-[0_0_9px_#FBBF24] z-20 pointer-events-none`}
          />
        )}

        {/* Legal Destination Highlight + Pip / Combined Sum Badge */}
        {targetOpt && (
          <div
            className={`absolute ${
              isTop ? 'bottom-1.5 sm:bottom-2.5' : 'top-1.5 sm:top-2.5'
            } min-w-[26px] h-[26px] sm:min-w-[30px] sm:h-[30px] px-1 rounded-full border-2 ${
              targetOpt.isCombined
                ? 'border-amber-200 bg-amber-500 text-slate-950 shadow-[0_0_16px_rgba(245,158,11,0.95)]'
                : 'border-emerald-200 bg-emerald-500 text-slate-950 shadow-[0_0_14px_rgba(16,185,129,0.9)]'
            } animate-pulse z-20 pointer-events-none flex items-center justify-center font-mono-tabular text-[11px] sm:text-xs font-extrabold`}
          >
            {targetOpt.pipLabel}
          </div>
        )}

        {/* Marbled / Crown Checkers */}
        <div
          className={`relative z-10 w-full flex ${
            isTop ? 'flex-col items-center' : 'flex-col-reverse items-center'
          }`}
        >
          {owner !== null &&
            Array.from({ length: Math.min(count, 5) }).map((_, i) =>
              renderChecker(owner, i, count, isTop, isLockedStack)
            )}
        </div>
      </button>
    );
  };

  const offTargetOption = targetOptions.find((opt) => opt.to === 'off') || null;
  const canBearOff0 = Boolean(offTargetOption) && currentPlayer === 0;
  const canBearOff1 = Boolean(offTargetOption) && currentPlayer === 1;

  return (
    <div
      className="w-full h-full rounded-2xl p-2 sm:p-3 flex items-stretch gap-1.5 sm:gap-2.5 shadow-2xl relative overflow-hidden"
      style={{
        background: activePreset.frameBg,
        border: '2px solid rgba(212, 175, 55, 0.58)',
        boxShadow:
          '0 22px 55px rgba(0,0,0,0.74), inset 0 1px 2px rgba(255,235,190,0.25), inset 0 -2px 6px rgba(0,0,0,0.6)',
      }}
    >
      {/* Ornate Inlaid Top & Bottom Wooden Frame Strips when photo theme is active */}
      {hasExactCrops && activePreset.crops && photoSrc && (
        <>
          <div className="absolute inset-x-0 top-0 h-2.5 sm:h-3.5 overflow-hidden pointer-events-none opacity-85">
            <CroppedImageSlice
              src={photoSrc}
              rect={activePreset.crops.topFrame}
              onError={() => markImgFailed(photoSrc)}
            />
          </div>
          <div className="absolute inset-x-0 bottom-0 h-2.5 sm:h-3.5 overflow-hidden pointer-events-none opacity-85">
            <CroppedImageSlice
              src={photoSrc}
              rect={activePreset.crops.botFrame}
              onError={() => markImgFailed(photoSrc)}
            />
          </div>
        </>
      )}

      {/* Custom Uploaded Full-Board Image Layer */}
      {customBoard && hasWorkingPhoto && (
        <img
          src={customBoard.dataUrl}
          alt={customBoard.name}
          onError={() => markImgFailed(customBoard.dataUrl)}
          className="absolute inset-0 w-full h-full object-cover opacity-85 pointer-events-none"
        />
      )}

      {/* Procedural Wood-Grain & Marble Fallback SVG Texture */}
      {!hasExactCrops && !customBoard && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none opacity-25">
          <defs>
            <pattern id={`woodgrain31-${boardTheme}`} width="140" height="24" patternUnits="userSpaceOnUse">
              <path d="M0 6 Q 35 2 70 6 T 140 6" fill="none" stroke="#180C05" strokeWidth="1.2" />
              <path d="M0 16 Q 40 20 80 15 T 140 16" fill="none" stroke="#5E381D" strokeWidth="0.9" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#woodgrain31-${boardTheme})`} />
        </svg>
      )}

      {/* Left Half Playing Field (Points 12..17 top, 11..6 bottom) */}
      <div
        className="flex-1 rounded-lg flex flex-col justify-between relative overflow-hidden border border-black/55 shadow-inner z-10"
        style={{ background: customBoard ? 'rgba(15, 23, 42, 0.2)' : activePreset.bedBg }}
      >
        {/* Procedural marble veining fallback */}
        {!customBoard && (
          <svg
            viewBox="0 0 200 200"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none opacity-45"
          >
            <path
              d="M0 30 Q 60 55 120 20 T 200 50 M0 120 Q 75 95 140 135 T 200 105 M20 190 Q 95 150 185 180"
              fill="none"
              stroke={activePreset.marbleTint}
              strokeWidth="2.5"
            />
          </svg>
        )}

        {/* Exact Pixel-Aligned Cropped Left Quadrant Photo */}
        {hasExactCrops && activePreset.crops && photoSrc && (
          <CroppedImageSlice
            src={photoSrc}
            rect={activePreset.crops.leftBed}
            onError={() => markImgFailed(photoSrc)}
          />
        )}

        <div className="h-[46%] flex items-stretch relative z-10">
          {TOP_LEFT.map((p) => renderPoint(p, true))}
        </div>
        <div className="h-[46%] flex items-stretch relative z-10">
          {BOT_LEFT.map((p) => renderPoint(p, false))}
        </div>
      </div>

      {/* Central Carved Hinge Divider */}
      <div
        className="w-6 sm:w-9 shrink-0 rounded-lg flex flex-col items-center justify-between py-4 border border-amber-400/35 bg-black/45 relative z-10 overflow-hidden"
        title="No Bar / No Hitting in Tawla 31"
      >
        {hasExactCrops && activePreset.crops && photoSrc && (
          <CroppedImageSlice
            src={photoSrc}
            rect={activePreset.crops.bar}
            onError={() => markImgFailed(photoSrc)}
          />
        )}
        <div className="w-2.5 h-6 rounded-sm bg-gradient-to-b from-amber-200 via-amber-500 to-amber-800 border border-amber-950 shadow relative z-10" />
        <span className="text-[9px] font-bold tracking-widest text-amber-200/85 bg-black/45 px-0.5 py-1 rounded [writing-mode:vertical-rl] rotate-180 relative z-10">
          31
        </span>
        <div className="w-2.5 h-6 rounded-sm bg-gradient-to-b from-amber-200 via-amber-500 to-amber-800 border border-amber-950 shadow relative z-10" />
      </div>

      {/* Right Half Playing Field (Points 18..23 top, 5..0 bottom) */}
      <div
        className="flex-1 rounded-lg flex flex-col justify-between relative overflow-hidden border border-black/55 shadow-inner z-10"
        style={{ background: customBoard ? 'rgba(15, 23, 42, 0.2)' : activePreset.bedBg }}
      >
        {!customBoard && (
          <svg
            viewBox="0 0 200 200"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none opacity-45"
          >
            <path
              d="M0 60 Q 70 30 135 70 T 200 35 M0 145 Q 65 165 130 125 T 200 155"
              fill="none"
              stroke={activePreset.marbleTint}
              strokeWidth="2.5"
            />
          </svg>
        )}

        {/* Exact Pixel-Aligned Cropped Right Quadrant Photo */}
        {hasExactCrops && activePreset.crops && photoSrc && (
          <CroppedImageSlice
            src={photoSrc}
            rect={activePreset.crops.rightBed}
            onError={() => markImgFailed(photoSrc)}
          />
        )}

        <div className="h-[46%] flex items-stretch relative z-10">
          {TOP_RIGHT.map((p) => renderPoint(p, true))}
        </div>
        <div className="h-[46%] flex items-stretch relative z-10">
          {BOT_RIGHT.map((p) => renderPoint(p, false))}
        </div>
      </div>

      {/* Right Bear-Off Tray */}
      <div className="w-11 shrink-0 flex flex-col justify-between gap-2 relative z-10">
        <button
          type="button"
          onClick={() => onBearOffClick(1)}
          className={`flex-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer transition relative ${
            canBearOff1
              ? offTargetOption?.isCombined
                ? 'border-amber-300 bg-amber-500/30 shadow-[0_0_16px_rgba(245,158,11,0.65)]'
                : 'border-emerald-400 bg-emerald-500/25 shadow-[0_0_14px_rgba(16,185,129,0.5)]'
              : 'border-amber-400/30 bg-black/45'
          }`}
          aria-label="Obsidian Bear Off Tray"
        >
          <span className="text-[9px] text-slate-300 font-semibold">OBS</span>
          <span className="font-mono-tabular text-xs sm:text-sm font-bold text-amber-200">
            {borneOff[1]}
          </span>
          {canBearOff1 && offTargetOption && (
            <span className="px-1.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 font-mono-tabular text-[10px] font-extrabold">
              +{offTargetOption.pipLabel}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onBearOffClick(0)}
          className={`flex-1 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer transition relative ${
            canBearOff0
              ? offTargetOption?.isCombined
                ? 'border-amber-300 bg-amber-500/30 shadow-[0_0_16px_rgba(245,158,11,0.65)]'
                : 'border-emerald-400 bg-emerald-500/25 shadow-[0_0_14px_rgba(16,185,129,0.5)]'
              : 'border-amber-400/30 bg-black/45'
          }`}
          aria-label="Ivory Bear Off Tray"
        >
          <span className="font-mono-tabular text-xs sm:text-sm font-bold text-amber-100">
            {borneOff[0]}
          </span>
          <span className="text-[9px] text-slate-300 font-semibold">IVR</span>
          {canBearOff0 && offTargetOption && (
            <span className="px-1.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 font-mono-tabular text-[10px] font-extrabold">
              +{offTargetOption.pipLabel}
            </span>
          )}
        </button>
      </div>

      {/* Inside-Board Center Dice & Roll Overlay */}
      {centerOverlay && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-30">
          {centerOverlay}
        </div>
      )}
    </div>
  );
};
