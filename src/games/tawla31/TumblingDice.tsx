import React, { useEffect, useState } from 'react';
import { DiceSkinId, getDiceSkinSpec, useCosmeticsPreferences } from '../../services/cosmeticsService';

interface Props {
  dice: number[];
  usedIndices?: number[];
  rolling?: boolean;
  size?: 'sm' | 'md';
  selectedDieIndex?: number | null;
  onSelectDie?: (dieIndex: number) => void;
  skinOverride?: DiceSkinId;
}

const PIP_POSITIONS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [
    [27, 27],
    [73, 73],
  ],
  3: [
    [27, 27],
    [50, 50],
    [73, 73],
  ],
  4: [
    [27, 27],
    [73, 27],
    [27, 73],
    [73, 73],
  ],
  5: [
    [27, 27],
    [73, 27],
    [50, 50],
    [27, 73],
    [73, 73],
  ],
  6: [
    [27, 23],
    [73, 23],
    [27, 50],
    [73, 50],
    [27, 77],
    [73, 77],
  ],
};

// Rotations to bring face 1..6 to front
const FACE_ORIENTATIONS: Record<number, { rx: number; ry: number }> = {
  1: { rx: 0, ry: 0 },
  2: { rx: -90, ry: 0 },
  3: { rx: 0, ry: -90 },
  4: { rx: 0, ry: 90 },
  5: { rx: 90, ry: 0 },
  6: { rx: 180, ry: 0 },
};

const DiceFace: React.FC<{
  val: number;
  transform: string;
  sizePx: number;
  skin: DiceSkinId;
}> = ({ val, transform, sizePx, skin }) => {
  const pips = PIP_POSITIONS[val] || PIP_POSITIONS[1];
  const pipPx = Math.max(5, Math.round(sizePx * 0.17));
  const spec = getDiceSkinSpec(skin);
  const isAccentFace = val === 1 || val === 6;

  return (
    <div
      className="absolute inset-0 overflow-hidden backface-hidden"
      style={{
        transform,
        backfaceVisibility: 'hidden',
        borderRadius: spec.clipPath ? undefined : spec.shapeRadius,
        clipPath: spec.clipPath,
        background: spec.faceBg,
        border: spec.faceBorder,
        boxShadow: spec.faceShadow,
      }}
    >
      {spec.innerRingBorder && (
        <span
          className="absolute inset-[3px] pointer-events-none"
          style={{
            border: spec.innerRingBorder,
            borderRadius: spec.innerRingRadius || spec.shapeRadius,
            clipPath: spec.clipPath,
          }}
        />
      )}
      {spec.hasCornerStuds && (
        <>
          <span
            className="w-1 h-1 rounded-full absolute top-1 left-1 pointer-events-none"
            style={{ background: spec.cornerStudColor || '#f3d27a' }}
          />
          <span
            className="w-1 h-1 rounded-full absolute top-1 right-1 pointer-events-none"
            style={{ background: spec.cornerStudColor || '#f3d27a' }}
          />
          <span
            className="w-1 h-1 rounded-full absolute bottom-1 left-1 pointer-events-none"
            style={{ background: spec.cornerStudColor || '#f3d27a' }}
          />
          <span
            className="w-1 h-1 rounded-full absolute bottom-1 right-1 pointer-events-none"
            style={{ background: spec.cornerStudColor || '#f3d27a' }}
          />
        </>
      )}
      {pips.map(([left, top], i) => (
        <span
          key={i}
          className="rounded-full absolute -translate-x-1/2 -translate-y-1/2"
          style={{
            width: pipPx,
            height: pipPx,
            left: `${left}%`,
            top: `${top}%`,
            background: isAccentFace ? spec.pipAccentBg : spec.pipNormalBg,
            boxShadow: spec.pipShadow,
          }}
        />
      ))}
    </div>
  );
};

export const TumblingDice: React.FC<Props> = ({
  dice,
  usedIndices = [],
  rolling = false,
  size = 'md',
  selectedDieIndex = null,
  onSelectDie,
  skinOverride,
}) => {
  const { diceSkinId } = useCosmeticsPreferences();
  const activeSkin = skinOverride || diceSkinId;
  const sizePx = size === 'sm' ? 32 : 40;
  const half = sizePx / 2;

  const [tumbleAngles, setTumbleAngles] = useState<
    { rx: number; ry: number; rz: number; ty: number }[]
  >([]);

  useEffect(() => {
    if (!rolling) return;
    let raf = 0;
    const start = performance.now();
    const seeds = dice.map((_, idx) => ({
      sx: (idx % 2 === 0 ? 1 : -1) * (540 + idx * 140),
      sy: (idx % 2 === 0 ? -1 : 1) * (620 + idx * 110),
      sz: (idx % 2 === 0 ? 1 : -1) * 320,
      phase: idx * 0.65,
    }));

    const tick = (now: number) => {
      const elapsed = Math.min(1, (now - start) / 480);
      const bounce = Math.abs(Math.sin(elapsed * Math.PI * 2.5)) * (1 - elapsed) * 14;
      setTumbleAngles(
        seeds.map((s) => ({
          rx: s.sx * elapsed,
          ry: s.sy * elapsed,
          rz: s.sz * elapsed,
          ty: -bounce,
        }))
      );
      if (elapsed < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [rolling, dice]);

  return (
    <div className="flex items-center gap-1.5" style={{ perspective: '420px' }}>
      {dice.map((val, idx) => {
        const isUsed = usedIndices.includes(idx);
        const isPriority = !isUsed && !rolling && selectedDieIndex === idx;
        const canToggle = Boolean(onSelectDie) && !isUsed && !rolling;
        const target = FACE_ORIENTATIONS[val] || FACE_ORIENTATIONS[1];
        const dyn = rolling && tumbleAngles[idx] ? tumbleAngles[idx] : null;
        const rx = dyn ? dyn.rx : target.rx;
        const ry = dyn ? dyn.ry : target.ry;
        const rz = dyn ? dyn.rz : 0;
        const ty = dyn ? dyn.ty : 0;

        const cube = (
          <div
            className={`relative transition-all duration-200 ${
              isUsed ? 'opacity-30 scale-90' : isPriority ? 'opacity-100 scale-105' : 'opacity-95'
            }`}
            style={{ width: sizePx, height: sizePx }}
          >
            {/* Dynamic Contact Shadow */}
            <div
              className="absolute left-1/2 -bottom-1 -translate-x-1/2 rounded-full bg-black/55 blur-[3px] pointer-events-none"
              style={{
                width: rolling ? sizePx * 0.72 : sizePx * 0.88,
                height: 6,
              }}
            />
            <div
              className="w-full h-full relative"
              style={{
                transformStyle: 'preserve-3d',
                transform: `translateY(${ty}px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`,
                transition: rolling ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <DiceFace val={1} sizePx={sizePx} skin={activeSkin} transform={`translateZ(${half}px)`} />
              <DiceFace val={6} sizePx={sizePx} skin={activeSkin} transform={`rotateY(180deg) translateZ(${half}px)`} />
              <DiceFace val={3} sizePx={sizePx} skin={activeSkin} transform={`rotateY(90deg) translateZ(${half}px)`} />
              <DiceFace val={4} sizePx={sizePx} skin={activeSkin} transform={`rotateY(-90deg) translateZ(${half}px)`} />
              <DiceFace val={2} sizePx={sizePx} skin={activeSkin} transform={`rotateX(90deg) translateZ(${half}px)`} />
              <DiceFace val={5} sizePx={sizePx} skin={activeSkin} transform={`rotateX(-90deg) translateZ(${half}px)`} />
            </div>
          </div>
        );

        if (onSelectDie) {
          return (
            <button
              key={`${idx}-${dice.length}`}
              type="button"
              disabled={!canToggle}
              onClick={() => canToggle && onSelectDie(idx)}
              aria-label={`Die ${idx + 1}: ${val}${isPriority ? ' (Active Priority)' : ''}`}
              title={canToggle ? `Prioritize Die ${idx + 1} (${val})` : undefined}
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center relative transition ${
                isPriority
                  ? 'ring-2 ring-amber-300 bg-amber-400/15 shadow-[0_0_12px_rgba(251,191,36,0.55)] cursor-pointer'
                  : canToggle
                  ? 'hover:bg-white/10 cursor-pointer'
                  : 'cursor-default'
              }`}
            >
              {cube}
              {isPriority && (
                <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-amber-400 text-slate-950 text-[8px] font-bold flex items-center justify-center shadow">
                  1st
                </span>
              )}
            </button>
          );
        }

        return (
          <div key={`${idx}-${dice.length}`} className="flex items-center justify-center">
            {cube}
          </div>
        );
      })}
    </div>
  );
};
