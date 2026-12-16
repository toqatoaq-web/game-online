import React from 'react';
import { getDeckTheme } from './deckThemes';
import { KoutchinaDeckId, PlayingCard, Rank, Suit } from './types';

interface Props {
  card?: PlayingCard;
  deckId: KoutchinaDeckId;
  faceDown?: boolean;
  selected?: boolean;
  highlight?: boolean;
  disabled?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  onClick?: () => void;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<Props['size']>, string> = {
  xs: 'w-9 h-[50px] sm:w-11 sm:h-[62px]',
  sm: 'w-12 h-[68px] sm:w-14 sm:h-[78px]',
  md: 'w-14 h-[78px] sm:w-16 sm:h-[90px]',
  lg: 'w-16 h-[90px] sm:w-[76px] sm:h-[106px]',
};

export const SUIT_GLYPH: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

function SuitSvgPath({ suit, fill }: { suit: Suit; fill: string }) {
  switch (suit) {
    case 'spades':
      return (
        <path
          d="M50 8 C35 28 14 44 14 63 C14 75 24 83 35 83 C41 83 45 80 48 76 C47 84 43 90 36 94 L64 94 C57 90 53 84 52 76 C55 80 59 83 65 83 C76 83 86 75 86 63 C86 44 65 28 50 8 Z"
          fill={fill}
        />
      );
    case 'hearts':
      return (
        <path
          d="M50 88 C45 83 12 60 12 36 C12 20 24 10 37 10 C44 10 48 14 50 19 C52 14 56 10 63 10 C76 10 88 20 88 36 C88 60 55 83 50 88 Z"
          fill={fill}
        />
      );
    case 'diamonds':
      return (
        <path d="M50 8 L85 50 L50 92 L15 50 Z" fill={fill} />
      );
    case 'clubs':
      return (
        <path
          d="M50 10 C39 10 31 18 31 28 C31 33 33 37 36 40 C26 39 15 47 15 59 C15 70 24 78 35 78 C41 78 46 75 48 71 C47 80 43 88 36 93 L64 93 C57 88 53 80 52 71 C54 75 59 78 65 78 C76 78 85 70 85 59 C85 47 74 39 64 40 C67 37 69 33 69 28 C69 18 61 10 50 10 Z"
          fill={fill}
        />
      );
  }
}

const PIP_POSITIONS: Record<number, Array<[number, number, boolean?]>> = {
  2: [
    [50, 22],
    [50, 78, true],
  ],
  3: [
    [50, 20],
    [50, 50],
    [50, 80, true],
  ],
  4: [
    [33, 22],
    [67, 22],
    [33, 78, true],
    [67, 78, true],
  ],
  5: [
    [33, 22],
    [67, 22],
    [50, 50],
    [33, 78, true],
    [67, 78, true],
  ],
  6: [
    [33, 21],
    [67, 21],
    [33, 50],
    [67, 50],
    [33, 79, true],
    [67, 79, true],
  ],
  7: [
    [33, 20],
    [67, 20],
    [50, 35],
    [33, 50],
    [67, 50],
    [33, 80, true],
    [67, 80, true],
  ],
  8: [
    [33, 20],
    [67, 20],
    [50, 35],
    [33, 50],
    [67, 50],
    [50, 65, true],
    [33, 80, true],
    [67, 80, true],
  ],
  9: [
    [33, 18],
    [67, 18],
    [33, 39],
    [67, 39],
    [50, 50],
    [33, 61, true],
    [67, 61, true],
    [33, 82, true],
    [67, 82, true],
  ],
  10: [
    [33, 18],
    [67, 18],
    [50, 29],
    [33, 39],
    [67, 39],
    [33, 61, true],
    [67, 61, true],
    [50, 71, true],
    [33, 82, true],
    [67, 82, true],
  ],
};

function CardBackSvg({ deckId }: { deckId: KoutchinaDeckId }) {
  const theme = getDeckTheme(deckId);
  return (
    <svg viewBox="0 0 100 140" className="w-full h-full block" aria-hidden="true">
      <rect width="100" height="140" rx="8" fill={theme.backBg} />
      <rect
        x="5"
        y="5"
        width="90"
        height="130"
        rx="6"
        fill="none"
        stroke={theme.backBorder}
        strokeWidth="2"
      />
      <rect
        x="9"
        y="9"
        width="82"
        height="122"
        rx="4"
        fill="none"
        stroke={theme.accentSecondary}
        strokeWidth="1"
        strokeOpacity="0.85"
      />

      {deckId === 'cyberpunk' && (
        <g stroke="#00F0FF" strokeWidth="1.2" fill="none">
          <path d="M16 20 L35 20 L42 28 L58 28 L65 20 L84 20" stroke="#E83AFF" />
          <path d="M16 120 L35 120 L42 112 L58 112 L65 120 L84 120" stroke="#E83AFF" />
          <path d="M18 32 L18 55 L28 65 L28 75 L18 85 L18 108" />
          <path d="M82 32 L82 55 L72 65 L72 75 L82 85 L82 108" />
          <circle cx="50" cy="70" r="22" stroke="#00F0FF" strokeWidth="1.8" />
          <circle cx="50" cy="70" r="14" stroke="#E83AFF" strokeDasharray="4 2" />
          <circle cx="50" cy="70" r="5" fill="#00F0FF" />
        </g>
      )}

      {deckId === 'darkFantasy' && (
        <g stroke="#B48A4E" strokeWidth="1.1" fill="none">
          <rect x="13" y="13" width="74" height="114" rx="3" strokeOpacity="0.65" />
          <circle cx="50" cy="70" r="23" fill="#2A1012" stroke="#B48A4E" strokeWidth="1.6" />
          <circle cx="50" cy="70" r="15" stroke="#991B1B" strokeWidth="1.4" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <line
              key={deg}
              x1="50"
              y1="70"
              x2={50 + Math.cos((deg * Math.PI) / 180) * 22}
              y2={70 + Math.sin((deg * Math.PI) / 180) * 22}
              stroke="#B48A4E"
            />
          ))}
          <circle cx="50" cy="70" r="4" fill="#B48A4E" />
          <path d="M35 28 Q50 18 65 28 Q50 38 35 28 Z" fill="#B48A4E" fillOpacity="0.4" />
          <path d="M35 112 Q50 122 65 112 Q50 102 35 112 Z" fill="#B48A4E" fillOpacity="0.4" />
        </g>
      )}

      {deckId === 'pharaonic' && (
        <g stroke="#E5C158" strokeWidth="1.2" fill="none">
          <rect x="12" y="12" width="76" height="116" fill="#133163" stroke="#E5C158" />
          {/* Winged Scarab */}
          <path
            d="M16 66 Q32 54 44 64 L44 74 Q28 74 16 66 Z"
            fill="#E5C158"
            fillOpacity="0.85"
          />
          <path
            d="M84 66 Q68 54 56 64 L56 74 Q72 74 84 66 Z"
            fill="#E5C158"
            fillOpacity="0.85"
          />
          <ellipse cx="50" cy="69" rx="9" ry="12" fill="#E5C158" />
          <circle cx="50" cy="54" r="5" fill="#14B8A6" stroke="#E5C158" />
          {/* Ankh Top & Eye Bottom */}
          <circle cx="50" cy="27" r="4.5" stroke="#E5C158" strokeWidth="1.8" />
          <path d="M50 32 L50 43 M44 36 L56 36" stroke="#E5C158" strokeWidth="1.8" />
          <path d="M34 106 Q50 96 66 106 Q50 116 34 106 Z" stroke="#14B8A6" strokeWidth="1.6" />
          <circle cx="50" cy="106" r="3.5" fill="#E5C158" />
        </g>
      )}

      {deckId === 'luxuryNoir' && (
        <g stroke="#E5C158" strokeWidth="1.1" fill="none">
          <polygon points="50,15 83,70 50,125 17,70" />
          <polygon points="50,27 74,70 50,113 26,70" strokeOpacity="0.8" />
          <polygon points="50,42 64,70 50,98 36,70" fill="#E5C158" fillOpacity="0.14" />
          <line x1="15" y1="15" x2="85" y2="125" strokeOpacity="0.4" />
          <line x1="85" y1="15" x2="15" y2="125" strokeOpacity="0.4" />
          <rect x="44" y="64" width="12" height="12" transform="rotate(45 50 70)" fill="#E5C158" />
        </g>
      )}

      {(deckId === 'emeraldSunburst' || deckId === 'sovereignNavy') && (
        <g fill="none">
          <rect
            x="13"
            y="13"
            width="74"
            height="114"
            rx="4"
            fill={deckId === 'sovereignNavy' ? '#7F1D1D' : '#083324'}
            fillOpacity="0.45"
            stroke="#D4AF37"
            strokeWidth="1.2"
          />
          {[43, 97].map((cy) => (
            <g key={cy}>
              <circle cx="50" cy={cy} r="17" fill="#0D223B" fillOpacity="0.65" stroke="#D4AF37" strokeWidth="1.2" />
              {Array.from({ length: 12 }).map((_, i) => {
                const a = (i * 30 * Math.PI) / 180;
                return (
                  <line
                    key={i}
                    x1={50 + Math.cos(a) * 5}
                    y1={cy + Math.sin(a) * 5}
                    x2={50 + Math.cos(a) * 15}
                    y2={cy + Math.sin(a) * 15}
                    stroke="#FDE68A"
                    strokeWidth="1"
                  />
                );
              })}
              <circle cx="50" cy={cy} r="4.5" fill="#D4AF37" />
            </g>
          ))}
          <circle cx="50" cy="70" r="8" fill={theme.backBg} stroke="#D4AF37" strokeWidth="1.5" />
          <path d="M45 72 L46 66 L50 69 L54 66 L55 72 Z" fill="#FDE68A" />
        </g>
      )}
    </svg>
  );
}

function AceOfSpadesArt({ deckId, fill }: { deckId: KoutchinaDeckId; fill: string }) {
  const theme = getDeckTheme(deckId);
  return (
    <svg viewBox="0 0 100 100" className="w-[74%] h-[74%]" aria-hidden="true">
      {deckId === 'pharaonic' && (
        <g fill={theme.accentSecondary} fillOpacity="0.75">
          <path d="M6 46 Q26 30 42 46 L42 58 Q20 58 6 46 Z" />
          <path d="M94 46 Q74 30 58 46 L58 58 Q80 58 94 46 Z" />
        </g>
      )}
      {(deckId === 'sovereignNavy' || deckId === 'emeraldSunburst') && (
        <g stroke={theme.accentGold} strokeWidth="1.6" fill="none">
          <circle cx="50" cy="51" r="37" strokeDasharray="3 3" strokeOpacity="0.7" />
        </g>
      )}
      {deckId === 'cyberpunk' && (
        <g stroke="#E83AFF" strokeWidth="1.4" fill="none">
          <circle cx="50" cy="50" r="38" stroke="#00F0FF" strokeDasharray="8 4" />
          <path d="M12 22 L28 22 L34 30 M88 22 L72 22 L66 30" />
        </g>
      )}
      <g transform="translate(15, 14) scale(0.7)">
        <SuitSvgPath suit="spades" fill={fill} />
      </g>
      {deckId === 'luxuryNoir' && (
        <polygon points="50,30 62,48 50,62 38,48" fill="#090A0D" fillOpacity="0.45" stroke="#FDE68A" strokeWidth="1.2" />
      )}
      {(deckId === 'sovereignNavy' || deckId === 'emeraldSunburst') && (
        <path d="M41 53 L43 43 L50 48 L57 43 L59 53 Z" fill={theme.accentGold} />
      )}
    </svg>
  );
}

function CourtCardArt({
  rank,
  suit,
  deckId,
  suitFill,
}: {
  rank: Rank;
  suit: Suit;
  deckId: KoutchinaDeckId;
  suitFill: string;
}) {
  const theme = getDeckTheme(deckId);
  const crownColor =
    deckId === 'cyberpunk' ? '#00F0FF' : theme.accentGold;
  const robeColor =
    deckId === 'cyberpunk'
      ? '#E83AFF'
      : deckId === 'pharaonic'
      ? '#16356B'
      : suitFill;

  return (
    <svg viewBox="0 0 80 100" className="w-[74%] h-[72%]" aria-hidden="true">
      <rect
        x="4"
        y="4"
        width="72"
        height="92"
        rx="5"
        fill={theme.isDarkFace ? '#111827' : '#F8FAFC'}
        fillOpacity="0.45"
        stroke={theme.accentGold}
        strokeWidth="1.6"
      />
      {/* Head / Bust */}
      <circle
        cx="40"
        cy="40"
        r="13"
        fill={deckId === 'luxuryNoir' || deckId === 'cyberpunk' ? '#1E293B' : '#FDE6C4'}
        stroke={theme.accentGold}
        strokeWidth="1.3"
      />
      {/* Crown / Nemes / Helm */}
      {rank === 'K' && (
        <path
          d="M25 32 L28 16 L34 25 L40 14 L46 25 L52 16 L55 32 Z"
          fill={crownColor}
          stroke={robeColor}
          strokeWidth="0.9"
        />
      )}
      {rank === 'Q' && (
        <path
          d="M27 32 L31 19 L40 26 L49 19 L53 32 Z"
          fill={crownColor}
          stroke={robeColor}
          strokeWidth="0.9"
        />
      )}
      {rank === 'J' && (
        <path
          d="M27 34 Q40 16 53 34 Z"
          fill={robeColor}
          stroke={crownColor}
          strokeWidth="1.1"
        />
      )}
      {/* Cyberpunk neon visor */}
      {deckId === 'cyberpunk' && (
        <rect x="30" y="36" width="20" height="5" rx="2" fill="#00F0FF" />
      )}
      {/* Royal Robe / Armor */}
      <path
        d="M17 88 C18 62 28 54 40 54 C52 54 62 62 63 88 Z"
        fill={robeColor}
        stroke={crownColor}
        strokeWidth="1.4"
      />
      {/* Emblem on chest */}
      <g transform="translate(31, 61) scale(0.18)">
        <SuitSvgPath suit={suit} fill={crownColor} />
      </g>
      {/* Sword / Scepter for K & J */}
      {(rank === 'K' || rank === 'J') && (
        <line
          x1="62"
          y1="24"
          x2="62"
          y2="78"
          stroke={crownColor}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export const PlayingCardView: React.FC<Props> = ({
  card,
  deckId,
  faceDown = false,
  selected = false,
  highlight = false,
  disabled = false,
  size = 'md',
  onClick,
  className = '',
}) => {
  const theme = getDeckTheme(deckId);
  const sizeCls = SIZE_CLASSES[size];

  const interactiveCls = onClick && !disabled ? 'cursor-pointer active:scale-95' : '';
  const ringCls = selected
    ? 'ring-2 ring-amber-300 -translate-y-2.5 shadow-[0_10px_22px_rgba(251,191,36,0.45)]'
    : highlight
    ? 'ring-2 ring-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.45)]'
    : 'shadow-[0_4px_12px_rgba(0,0,0,0.45)]';

  if (faceDown || !card) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={!onClick || disabled}
        aria-label="Face-down card"
        className={`${sizeCls} rounded-lg overflow-hidden relative transition-transform duration-150 shrink-0 ${ringCls} ${interactiveCls} ${className}`}
        style={{
          border: `1.5px solid ${theme.backBorder}`,
        }}
      >
        <CardBackSvg deckId={deckId} />
      </button>
    );
  }

  const isRed = card.suit === 'hearts' || card.suit === 'diamonds';
  const suitColor = isRed ? theme.heartDiamondColor : theme.spadeClubColor;
  const numVal = Number(card.rank);
  const isPipNum = Number.isFinite(numVal) && numVal >= 2 && numVal <= 10;
  const isCourt = card.rank === 'J' || card.rank === 'Q' || card.rank === 'K';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick || disabled}
      aria-label={`${card.rank} of ${card.suit}`}
      className={`${sizeCls} rounded-lg overflow-hidden relative transition-transform duration-150 shrink-0 select-none ${ringCls} ${interactiveCls} ${
        disabled && onClick ? 'opacity-60' : ''
      } ${className}`}
      style={{
        backgroundColor: theme.faceBg,
        border: `1.5px solid ${theme.faceBorder}`,
      }}
    >
      {/* Inner Decorative Pinline */}
      <span
        className="absolute inset-[3px] rounded-[5px] pointer-events-none"
        style={{ border: `0.75px solid ${theme.accentGold}66` }}
      />

      {/* Top-Left Corner Index */}
      <div
        className="absolute top-[2px] left-[3px] flex flex-col items-center leading-none font-bold pointer-events-none"
        style={{ color: suitColor }}
      >
        <span className="text-[10px] sm:text-xs font-mono-tabular tracking-tighter">
          {card.rank}
        </span>
        <span className="text-[9px] sm:text-[11px] -mt-0.5">{SUIT_GLYPH[card.suit]}</span>
      </div>

      {/* Bottom-Right Mirrored Corner Index */}
      <div
        className="hidden sm:flex absolute bottom-[2px] right-[3px] flex-col items-center leading-none font-bold rotate-180 pointer-events-none"
        style={{ color: suitColor }}
      >
        <span className="text-[10px] sm:text-xs font-mono-tabular tracking-tighter">
          {card.rank}
        </span>
        <span className="text-[9px] sm:text-[11px] -mt-0.5">{SUIT_GLYPH[card.suit]}</span>
      </div>

      {/* Center Artwork */}
      <div className="w-full h-full flex items-center justify-center pointer-events-none px-1.5 py-2">
        {card.rank === 'A' && card.suit === 'spades' ? (
          <AceOfSpadesArt deckId={deckId} fill={suitColor} />
        ) : card.rank === 'A' ? (
          <svg viewBox="0 0 100 100" className="w-[46%] h-[46%]" aria-hidden="true">
            <SuitSvgPath suit={card.suit} fill={suitColor} />
          </svg>
        ) : isCourt ? (
          <CourtCardArt
            rank={card.rank}
            suit={card.suit}
            deckId={deckId}
            suitFill={suitColor}
          />
        ) : isPipNum ? (
          <svg viewBox="0 0 100 100" className="w-[74%] h-[82%]" aria-hidden="true">
            {(PIP_POSITIONS[numVal] || []).map(([px, py, flipped], idx) => (
              <g
                key={idx}
                transform={`translate(${px}, ${py}) ${flipped ? 'rotate(180)' : ''} translate(-9, -9) scale(0.18)`}
              >
                <SuitSvgPath suit={card.suit} fill={suitColor} />
              </g>
            ))}
          </svg>
        ) : null}
      </div>
    </button>
  );
};
