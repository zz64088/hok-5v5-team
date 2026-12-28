import {
  Compass,
  GitBranch,
  Info,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { GameOptions, RoomStatus } from '../types';
import { HERO_POOL, HERO_POOL_EXCLUSION_NOTE } from '../utils/heroes';

interface GameOptionsBarProps {
  options: GameOptions;
  status: RoomStatus;
  canControl: boolean;
  onUpdateOptions: (next: GameOptions) => void;
}

export function GameOptionsBar({
  options,
  status,
  canControl,
  onUpdateOptions,
}: GameOptionsBarProps) {
  const isAnimating = status === 'drawing' || status === 'drawing_heroes';
  const disabled = !canControl || isAnimating;

  const toggleOption = (key: keyof GameOptions) => {
    if (disabled) return;
    onUpdateOptions({
      ...options,
      [key]: !options[key],
    });
  };

  const items: Array<{
    key: keyof GameOptions;
    label: string;
    desc: string;
    active: boolean;
    tone: 'gold' | 'sky' | 'emerald' | 'violet';
    icon: React.ReactNode;
  }> = [
    {
      key: 'randomHeroEnabled',
      label: '随机指定英雄',
      desc: '全场10人不重复',
      active: options.randomHeroEnabled,
      tone: 'gold',
      icon: <Sparkles className="h-3.5 w-3.5" />,
    },
    {
      key: 'uniqueLanePerTeam',
      label: '每条分路只可一人',
      desc: '5大位置各出1人',
      active: options.uniqueLanePerTeam,
      tone: 'sky',
      icon: <Shuffle className="h-3.5 w-3.5" />,
    },
    {
      key: 'selfPickLaneEnabled',
      label: '玩家自选分路',
      desc: '同队每路仅限1人',
      active: options.selfPickLaneEnabled,
      tone: 'emerald',
      icon: <Compass className="h-3.5 w-3.5" />,
    },
    {
      key: 'allowMultiLaneHero',
      label: '英雄多分路适配',
      desc: options.allowMultiLaneHero ? '兼容英雄多分路玩法' : '已关：仅按主分路',
      active: options.allowMultiLaneHero,
      tone: 'violet',
      icon: <GitBranch className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <section className="mx-auto w-full max-w-md px-4 pt-2.5">
      <div className="kpl-cut esports-stage-card border bg-gradient-to-b from-[#101A32]/95 to-[#090F1E]/95 p-2.5">
        <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide text-amber-200">
            <SlidersHorizontal className="h-3.5 w-3.5 text-amber-300" />
            <span>赛事模式规则</span>
          </div>
          <span className="text-[10px] text-slate-400">
            {canControl
              ? isAnimating
                ? '抽签进行中暂不可改'
                : '房主点击开关 · 全员可见'
              : '仅房主可切换 · 全员同步可见'}
          </span>
        </div>

        {/* 2×2 四宫格公开规则开关（手机端宽敞直观、零截断） */}
        <div className="grid grid-cols-2 gap-1.5">
          {items.map((item) => {
            const activeClass =
              item.tone === 'gold'
                ? 'border-amber-400/75 bg-amber-400/18 text-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.16)]'
                : item.tone === 'sky'
                  ? 'border-sky-400/75 bg-sky-500/18 text-sky-100 shadow-[0_0_12px_rgba(56,189,248,0.16)]'
                  : item.tone === 'emerald'
                    ? 'border-emerald-400/75 bg-emerald-500/18 text-emerald-100 shadow-[0_0_12px_rgba(52,211,153,0.16)]'
                    : 'border-violet-400/75 bg-violet-500/20 text-violet-100 shadow-[0_0_12px_rgba(167,139,250,0.18)]';

            const dotClass =
              item.tone === 'gold'
                ? 'bg-amber-300 shadow-[0_0_6px_rgba(253,224,71,0.9)]'
                : item.tone === 'sky'
                  ? 'bg-sky-300 shadow-[0_0_6px_rgba(125,211,252,0.9)]'
                  : item.tone === 'emerald'
                    ? 'bg-emerald-300 shadow-[0_0_6px_rgba(110,231,183,0.9)]'
                    : 'bg-violet-300 shadow-[0_0_6px_rgba(196,181,253,0.9)]';

            return (
              <button
                key={item.key}
                type="button"
                role="switch"
                aria-checked={item.active}
                disabled={disabled}
                onClick={() => toggleOption(item.key)}
                className={`kpl-cut-sm flex items-center justify-between gap-2 border px-2.5 py-2 text-left transition ${
                  item.active
                    ? activeClass
                    : 'border-slate-700/80 bg-[#080E1B] text-slate-400'
                } ${
                  disabled
                    ? 'cursor-default opacity-90'
                    : 'cursor-pointer hover:border-amber-300/60 active:scale-97'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className={item.active ? 'opacity-100' : 'opacity-60'}>
                      {item.icon}
                    </span>
                    <span className="truncate text-[11px] font-extrabold leading-tight">
                      {item.label}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[9px] opacity-75">{item.desc}</div>
                </div>

                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-black leading-none ${
                    item.active
                      ? 'bg-black/35 text-white'
                      : 'bg-slate-800/90 text-slate-500'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      item.active ? dotClass : 'bg-slate-600'
                    }`}
                  />
                  {item.active ? '开' : '关'}
                </span>
              </button>
            );
          })}
        </div>

        {/* 英雄池排除及主/多路实时说明 */}
        <div
          className={`mt-2 flex items-center gap-1.5 rounded border px-2 py-1 text-[10px] ${
            options.randomHeroEnabled
              ? 'border-amber-400/35 bg-amber-950/30 font-semibold text-amber-200'
              : 'border-slate-800 bg-[#070C17] text-slate-400'
          }`}
        >
          <Info className="h-3 w-3 shrink-0 text-amber-300" />
          <span className="truncate">
            {HERO_POOL.length} 位英雄 · {HERO_POOL_EXCLUSION_NOTE}
            {options.allowMultiLaneHero ? ' · 多分路适配开' : ' · 仅主分路'}
          </span>
        </div>
      </div>
    </section>
  );
}
