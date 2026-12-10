import { useState } from 'react';

interface PlayerAvatarProps {
  name: string;
  avatar?: string;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'blue' | 'red' | 'gold' | 'neutral';
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-6 w-6 text-[10px]',
  md: 'h-7 w-7 text-[11px]',
  lg: 'h-10 w-10 text-sm',
};

const TONE_CLASSES: Record<'blue' | 'red' | 'gold' | 'neutral', string> = {
  blue: 'border-sky-400/50 bg-sky-500/20 text-sky-100',
  red: 'border-rose-400/50 bg-rose-500/20 text-rose-100',
  gold: 'border-amber-300/70 bg-amber-400/20 text-amber-100',
  neutral: 'border-slate-600/80 bg-slate-800/90 text-slate-200',
};

export function PlayerAvatar({
  name,
  avatar,
  size = 'md',
  tone = 'neutral',
}: PlayerAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const initial = [...(name.trim() || '召')][0] || '召';

  if (avatar && !imgError) {
    return (
      <img
        src={avatar}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${SIZE_CLASSES[size]} ${TONE_CLASSES[tone]} shrink-0 rounded-md border object-cover`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${SIZE_CLASSES[size]} ${TONE_CLASSES[tone]} flex shrink-0 items-center justify-center rounded-md border font-black`}
    >
      {initial}
    </div>
  );
}
