import React from 'react';
import { DiceSkinId, useCosmeticsPreferences } from '../../services/cosmeticsService';

interface Props {
  dice: number[];
  usedIndices?: number[];
  rolling?: boolean;
  size?: 'sm' | 'md';
  skinOverride?: DiceSkinId;
}

const PIP_POSITIONS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

function getVisuals(skin: DiceSkinId, val: number) {
  const isAccentFace = val === 1 || val === 6;
  if (skin === 'gold') {
    return {
      background: 'linear-gradient(135deg, #fce38a 0%, #d4af37 55%, #997a15 100%)',
      boxShadow:
        '0 6px 14px rgba(0,0,0,0.5), inset 0 1.5px 2px rgba(255,250,210,0.9), inset 0 -2.5px 4px rgba(85,55,5,0.65)',
      border: '1px solid #78590c',
      pipBg: isAccentFace
        ? 'radial-gradient(circle at 35% 35%, #ef4444 0%, #7f1d1d 100%)'
        : 'radial-gradient(circle at 35% 35%, #27272a 0%, #09090b 100%)',
      pipShadow: 'inset 0 1px 1.5px rgba(0,0,0,0.85), 0 0.75px 0 rgba(255,235,160,0.65)',
    };
  }
  if (skin === 'crystal') {
    return {
      background:
        'linear-gradient(135deg, rgba(56,189,248,0.45) 0%, rgba(14,165,233,0.35) 55%, rgba(3,105,161,0.52) 100%)',
      boxShadow:
        '0 6px 16px rgba(2,132,199,0.45), inset 0 1.5px 3px rgba(224,242,254,0.85), inset 0 -2px 5px rgba(8,47,73,0.55)',
      border: '1px solid rgba(125,211,252,0.85)',
      pipBg: isAccentFace
        ? 'radial-gradient(circle at 35% 35%, #ffffff 0%, #fde68a 75%, #f59e0b 100%)'
        : 'radial-gradient(circle at 35% 35%, #ffffff 0%, #bae6fd 85%, #38bdf8 100%)',
      pipShadow: '0 0 6px rgba(254,249,195,0.9)',
    };
  }
  return {
    background: 'linear-gradient(145deg, #fbf9f2 0%, #f8f5ec 60%, #e5decb 100%)',
    boxShadow:
      '0 6px 14px rgba(0,0,0,0.5), inset 0 1px 1px rgba(255,255,255,0.95), inset 0 -2px 3px rgba(120,90,45,0.28)',
    border: '1px solid rgba(212, 175, 55, 0.55)',
    pipBg: isAccentFace ? '#B91C1C' : '#1E1B18',
    pipShadow: 'inset 0 1px 1px rgba(0,0,0,0.8)',
  };
}

export const Dice3D: React.FC<Props> = ({
  dice,
  usedIndices = [],
  rolling = false,
  size = 'md',
  skinOverride,
}) => {
  const { diceSkinId } = useCosmeticsPreferences();
  const activeSkin = skinOverride || diceSkinId;
  const dim = size === 'sm' ? 'w-9 h-9' : 'w-11 h-11 sm:w-12 sm:h-12';
  const pipSize = size === 'sm' ? 'w-1.5 h-1.5' : 'w-2 h-2';

  return (
    <div className="flex items-center gap-2" style={{ perspective: '400px' }}>
      {dice.map((val, idx) => {
        const isUsed = usedIndices.includes(idx);
        const pips = PIP_POSITIONS[val] || PIP_POSITIONS[1];
        const v = getVisuals(activeSkin, val);
        return (
          <div
            key={`${idx}-${val}-${rolling ? 'r' : 's'}`}
            className={`${dim} rounded-xl relative transition-opacity duration-150 ${
              rolling ? 'animate-dice-tumble' : ''
            } ${isUsed ? 'opacity-30 scale-90' : 'opacity-100'}`}
            style={{
              background: v.background,
              boxShadow: v.boxShadow,
              border: v.border,
              backdropFilter: activeSkin === 'crystal' ? 'blur(4px)' : undefined,
            }}
          >
            {pips.map(([left, top], pIdx) => (
              <span
                key={pIdx}
                className={`${pipSize} rounded-full absolute -translate-x-1/2 -translate-y-1/2`}
                style={{
                  left: `${left}%`,
                  top: `${top}%`,
                  background: v.pipBg,
                  boxShadow: v.pipShadow,
                }}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
};
