import React from 'react';

interface Props {
  dice: number[];
  usedIndices?: number[];
  rolling?: boolean;
  size?: 'sm' | 'md';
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
}) => {
  const dim = size === 'sm' ? 'w-9 h-9' : 'w-11 h-11 sm:w-12 sm:h-12';
  const pipSize = size === 'sm' ? 'w-1.5 h-1.5' : 'w-2 h-2';

  return (
    <div className="flex items-center gap-2" style={{ perspective: '400px' }}>
      {dice.map((val, idx) => {
        const isUsed = usedIndices.includes(idx);
        const pips = PIP_POSITIONS[val] || PIP_POSITIONS[1];
        return (
          <div
            key={`${idx}-${val}-${rolling ? 'r' : 's'}`}
            className={`${dim} rounded-xl relative transition-opacity duration-150 ${
              rolling ? 'animate-dice-tumble' : ''
            } ${isUsed ? 'opacity-30 scale-90' : 'opacity-100'}`}
            style={{
              background: 'linear-gradient(145deg, #FFFDF7 0%, #E7DCC6 100%)',
              boxShadow:
                '0 6px 14px rgba(0,0,0,0.5), inset 0 1px 1px rgba(255,255,255,0.9), inset 0 -2px 3px rgba(120,90,45,0.35)',
              border: '1px solid rgba(212, 175, 55, 0.55)',
            }}
          >
            {pips.map(([left, top], pIdx) => (
              <span
                key={pIdx}
                className={`${pipSize} rounded-full absolute -translate-x-1/2 -translate-y-1/2`}
                style={{
                  left: `${left}%`,
                  top: `${top}%`,
                  background: val === 1 ? '#991B1B' : '#1E1B18',
                  boxShadow: 'inset 0 1px 1px rgba(0,0,0,0.8)',
                }}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
};
