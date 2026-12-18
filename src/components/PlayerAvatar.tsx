import React from 'react';
import {
  DEFAULT_AVATAR_ID,
  getCharacterAvatarById,
} from '../services/playerProfileService';

export type PlayerAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'fill';

interface PlayerAvatarProps {
  avatar?: string | null;
  fallbackText?: string;
  size?: PlayerAvatarSize;
  showGoldBorder?: boolean;
  className?: string;
  alt?: string;
}

const SIZE_CLASSES: Record<PlayerAvatarSize, { box: string; emoji: string }> = {
  xs: { box: 'w-5 h-5', emoji: 'text-xs' },
  sm: { box: 'w-7 h-7 sm:w-8 sm:h-8', emoji: 'text-base sm:text-lg' },
  md: { box: 'w-9 h-9', emoji: 'text-xl' },
  lg: { box: 'w-11 h-11', emoji: 'text-2xl' },
  xl: { box: 'w-14 h-14 sm:w-16 sm:h-16', emoji: 'text-3xl' },
  fill: { box: 'w-full h-full', emoji: 'text-sm' },
};

function isImageUrlAvatar(value: string): boolean {
  return (
    value.startsWith('data:image/') ||
    value.startsWith('http://') ||
    value.startsWith('https://') ||
    value.startsWith('/')
  );
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({
  avatar,
  fallbackText,
  size = 'md',
  showGoldBorder = true,
  className = '',
  alt,
}) => {
  const trimmed = typeof avatar === 'string' ? avatar.trim() : '';
  const effective = trimmed || (fallbackText ? '' : DEFAULT_AVATAR_ID);
  const preset = effective ? getCharacterAvatarById(effective) : null;
  const imageSrc = preset
    ? preset.imageUrl
    : effective && isImageUrlAvatar(effective)
    ? effective
    : null;

  const sizeCfg = SIZE_CLASSES[size];
  const borderClass = showGoldBorder
    ? 'border border-amber-400/60 bg-slate-900 shadow-[0_0_10px_rgba(251,191,36,0.18)]'
    : '';

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 select-none ${sizeCfg.box} ${borderClass} ${className}`}
    >
      {imageSrc ? (
        <img
          src={imageSrc}
          alt={alt || preset?.nameAr || fallbackText || 'Player Avatar'}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover object-center"
        />
      ) : (
        <span className={`${sizeCfg.emoji} leading-none flex items-center justify-center`}>
          {effective || (fallbackText ? fallbackText[0]?.toUpperCase() || 'P' : '👑')}
        </span>
      )}
    </span>
  );
};
