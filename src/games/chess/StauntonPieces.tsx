import React from 'react';
import { PieceColor, PieceType } from './engine';

interface Props {
  color: PieceColor;
  type: PieceType;
  sizeClass?: string;
}

/**
 * Sculpted Staunton-inspired Marble Ivory & Obsidian Wood SVG pieces
 * with crisp highlights and pedestal base for 3D & 2D Chess Realm.
 */
export const StauntonPiece: React.FC<Props> = ({ color, type, sizeClass = 'w-[82%] h-[82%]' }) => {
  const isWhite = color === 'w';
  const fill = isWhite ? 'url(#ivoryGrad)' : 'url(#obsidianGrad)';
  const stroke = isWhite ? '#78623A' : '#94A3B8';
  const detailStroke = isWhite ? '#9E814F' : '#CBD5E1';

  return (
    <svg viewBox="0 0 64 64" className={`${sizeClass} drop-shadow-[0_4px_5px_rgba(0,0,0,0.65)] pointer-events-none select-none`}>
      <defs>
        <linearGradient id="ivoryGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#EFE3CA" />
          <stop offset="100%" stopColor="#BBA376" />
        </linearGradient>
        <linearGradient id="obsidianGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#475569" />
          <stop offset="50%" stopColor="#1E293B" />
          <stop offset="100%" stopColor="#090D16" />
        </linearGradient>
      </defs>

      {type === 'p' && (
        <g>
          <circle cx="32" cy="19" r="9.5" fill={fill} stroke={stroke} strokeWidth="2.2" />
          <path d="M25 28 C25 36, 22 44, 18 50 L46 50 C42 44, 39 36, 39 28 Z" fill={fill} stroke={stroke} strokeWidth="2.2" />
          <rect x="14" y="50" width="36" height="7" rx="3" fill={fill} stroke={stroke} strokeWidth="2.2" />
        </g>
      )}

      {type === 'r' && (
        <g>
          <path d="M18 13 L23 13 L23 18 L29 18 L29 13 L35 13 L35 18 L41 18 L41 13 L46 13 L46 25 L41 29 L42 50 L22 50 L23 29 L18 25 Z" fill={fill} stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
          <rect x="14" y="50" width="36" height="7" rx="3" fill={fill} stroke={stroke} strokeWidth="2.2" />
        </g>
      )}

      {type === 'n' && (
        <g>
          <path d="M22 50 C21 38, 25 30, 30 26 C24 27, 19 31, 16 28 C14 25, 19 18, 25 14 L27 9 L33 13 C42 14, 47 23, 46 37 L44 50 Z" fill={fill} stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
          <circle cx="26" cy="20" r="1.6" fill={detailStroke} />
          <rect x="14" y="50" width="36" height="7" rx="3" fill={fill} stroke={stroke} strokeWidth="2.2" />
        </g>
      )}

      {type === 'b' && (
        <g>
          <circle cx="32" cy="10" r="3.5" fill={fill} stroke={stroke} strokeWidth="2" />
          <path d="M32 14 C23 20, 22 33, 25 43 L22 50 L42 50 L39 43 C42 33, 41 20, 32 14 Z" fill={fill} stroke={stroke} strokeWidth="2.2" />
          <path d="M28 24 L36 32" stroke={detailStroke} strokeWidth="2.2" strokeLinecap="round" />
          <rect x="14" y="50" width="36" height="7" rx="3" fill={fill} stroke={stroke} strokeWidth="2.2" />
        </g>
      )}

      {type === 'q' && (
        <g>
          <circle cx="15" cy="18" r="2.6" fill={fill} stroke={stroke} strokeWidth="1.8" />
          <circle cx="24" cy="13" r="2.6" fill={fill} stroke={stroke} strokeWidth="1.8" />
          <circle cx="32" cy="11" r="2.8" fill={fill} stroke={stroke} strokeWidth="1.8" />
          <circle cx="40" cy="13" r="2.6" fill={fill} stroke={stroke} strokeWidth="1.8" />
          <circle cx="49" cy="18" r="2.6" fill={fill} stroke={stroke} strokeWidth="1.8" />
          <path d="M16 21 L23 36 L25 16 L32 34 L39 16 L41 36 L48 21 L43 50 L21 50 Z" fill={fill} stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
          <rect x="14" y="50" width="36" height="7" rx="3" fill={fill} stroke={stroke} strokeWidth="2.2" />
        </g>
      )}

      {type === 'k' && (
        <g>
          <path d="M32 7 L32 18 M26 12 L38 12" stroke={stroke} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M22 23 C22 18, 42 18, 42 23 L45 36 L42 50 L22 50 L19 36 Z" fill={fill} stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M24 31 L40 31" stroke={detailStroke} strokeWidth="2" />
          <rect x="14" y="50" width="36" height="7" rx="3" fill={fill} stroke={stroke} strokeWidth="2.2" />
        </g>
      )}
    </svg>
  );
};
