import { useState } from 'react';
import { getHeroAvatarUrl, LANE_META, type LaneId } from '../utils/heroes';

const LANE_BADGE_STYLE: Record<LaneId, string> = {
  clash: 'border-amber-400/55 bg-amber-500/20 text-amber-200',
  jungle: 'border-emerald-400/55 bg-emerald-500/20 text-emerald-200',
  mid: 'border-violet-400/55 bg-violet-500/20 text-violet-200',
  farm: 'border-rose-400/55 bg-rose-500/20 text-rose-200',
  roam: 'border-sky-400/55 bg-sky-500/20 text-sky-200',
};

const LANE_FALLBACK_BG: Record<LaneId, string> = {
  clash: 'bg-amber-700/90 text-amber-50',
  jungle: 'bg-emerald-700/90 text-emerald-50',
  mid: 'bg-violet-700/90 text-violet-50',
  farm: 'bg-rose-700/90 text-rose-50',
  roam: 'bg-sky-700/90 text-sky-50',
};

export function LanePill({
  lane,
  compact = false,
}: {
  lane: LaneId;
  compact?: boolean;
}) {
  const meta = LANE_META[lane];
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded border font-extrabold leading-none ${
        compact ? 'px-1 py-0.5 text-[8px]' : 'px-1.5 py-0.5 text-[10px]'
      } ${LANE_BADGE_STYLE[lane]}`}
    >
      {compact ? meta.shortLabel : meta.label}
    </span>
  );
}

/**
 * 1:1 严格绑定 heroId 与 heroName 的英雄高清官方头像组件：
 * - 通过 key={heroId} 与 loadedHeroId 双向锁死，在目标 heroId 官图完成加载前绝不显示上一帧旧英雄图片；
 * - 加载中或极端断网时优雅显示同英雄首字徽章，彻底杜绝「名字与头像英雄不一致」。
 */
export function HeroAvatar({
  heroId,
  heroName,
  lane,
  size = 'sm',
  ring = false,
}: {
  heroId: number;
  heroName: string;
  lane: LaneId;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  ring?: boolean;
}) {
  const [loadedId, setLoadedId] = useState<number | null>(null);
  const [failedId, setFailedId] = useState<number | null>(null);

  const sizeClass =
    size === 'xs'
      ? 'h-5 w-5 text-[9px]'
      : size === 'sm'
        ? 'h-7 w-7 text-[11px]'
        : size === 'md'
          ? 'h-9 w-9 text-xs'
          : 'h-11 w-11 text-sm';

  const isLoaded = loadedId === heroId;
  const isFailed = failedId === heroId;

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-md border ${
        ring
          ? 'border-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.6)]'
          : 'border-amber-300/60 shadow-sm'
      } ${sizeClass} ${LANE_FALLBACK_BG[lane]}`}
    >
      {/* 精准首字底衬（加载瞬间或断网兜底） */}
      <span
        aria-hidden="true"
        className={`flex h-full w-full items-center justify-center font-black ${
          isLoaded ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {[...heroName][0] || '英'}
      </span>

      {/* key={heroId} 强制重建 img 节点，绝不残留上一位英雄的位图帧 */}
      {!isFailed && (
        <img
          key={heroId}
          src={getHeroAvatarUrl(heroId)}
          alt={heroName}
          referrerPolicy="no-referrer"
          onLoad={() => setLoadedId(heroId)}
          onError={() => setFailedId(heroId)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-150 ${
            isLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
}
