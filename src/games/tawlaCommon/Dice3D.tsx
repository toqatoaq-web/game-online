import React from 'react';
import { DiceSkinId, getDiceSkinSpec, useCosmeticsPreferences } from '../../services/cosmeticsService';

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

export const Dice3D: React.FC<Props> = ({
  dice,
  usedIndices = [],
  rolling = false,
  size = 'md',
  skinOverride,
}) => {
  const { diceSkinId } = useCosmeticsPreferences();
  const activeSkin = skinOverride || diceSkinId;
  const spec = getDiceSkinSpec(activeSkin);
  const dim = size === 'sm' ? 'w-9 h-9' : 'w-11 h-11 sm:w-12 sm:h-12';
  const pipSize = size === 'sm' ? 'w-1.5 h-1.5' : 'w-2 h-2';

  return (
    <div className="flex items-center gap-2" style={{ perspective: '400px' }}>
      {dice.map((val, idx) => {
        const isUsed = usedIndices.includes(idx);
        const pips = PIP_POSITIONS[val] || PIP_POSITIONS[1];
        const isAccentFace = val === 1 || val === 6;
        return (
          <div
            key={`${idx}-${val}-${rolling ? 'r' : 's'}`}
            className={`${dim} relative transition-opacity duration-150 ${
              rolling ? 'animate-dice-tumble' : ''
            } ${isUsed ? 'opacity-30 scale-90' : 'opacity-100'}`}
            style={{
              background: spec.faceBg,
              boxShadow: spec.faceShadow,
              border: spec.faceBorder,
              borderRadius: spec.clipPath ? undefined : spec.shapeRadius,
              clipPath: spec.clipPath,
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
            {pips.map(([left, top], pIdx) => (
              <span
                key={pIdx}
                className={`${pipSize} rounded-full absolute -translate-x-1/2 -translate-y-1/2`}
                style={{
                  left: `${left}%`,
                  top: `${top}%`,
                  background: isAccentFace ? spec.pipAccentBg : spec.pipNormalBg,
                  boxShadow: spec.pipShadow,
                }}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
};
