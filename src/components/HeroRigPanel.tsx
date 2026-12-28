import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Info,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { HeroControlConfig, HeroRigRule, LaneId, Player } from '../types';
import {
  ALL_LANES,
  HERO_MAP,
  HERO_POOL,
  HERO_POOL_EXCLUSION_NOTE,
  LANE_META,
} from '../utils/heroes';
import { HeroAvatar, LanePill } from './HeroBadge';

const MAX_HERO_RULES = 10;
const MAX_HERO_CHOICES = 10;

interface HeroRigPanelProps {
  enabled: boolean;
  rules: HeroRigRule[];
  serverConfig: HeroControlConfig;
  players: Player[];
  onChangeEnabled: (next: boolean) => void;
  onChangeRules: (next: HeroRigRule[]) => void;
  onSave: () => void;
  onClear: () => void;
}

function createHeroRuleId(): string {
  return `hrule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function HeroRigPanel({
  enabled,
  rules,
  serverConfig,
  players,
  onChangeEnabled,
  onChangeRules,
  onSave,
  onClear,
}: HeroRigPanelProps) {
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [draftPlayerTerm, setDraftPlayerTerm] = useState<string>('');
  const [draftHeroIds, setDraftHeroIds] = useState<number[]>([]);
  const [draftProbability, setDraftProbability] = useState<number>(100);
  const [draftEnabled, setDraftEnabled] = useState<boolean>(true);
  const [laneFilter, setLaneFilter] = useState<'all' | LaneId>('all');
  const [heroSearch, setHeroSearch] = useState<string>('');
  const [editorError, setEditorError] = useState<string>('');

  const hasUnsavedChanges = useMemo(() => {
    return (
      JSON.stringify({ enabled, rules }) !==
      JSON.stringify({ enabled: serverConfig.enabled, rules: serverConfig.rules })
    );
  }, [enabled, rules, serverConfig]);

  const enabledCount = useMemo(() => rules.filter((r) => r.enabled).length, [rules]);

  const filteredHeroes = useMemo(() => {
    const kw = heroSearch.trim().toLowerCase();
    return HERO_POOL.filter((hero) => {
      if (laneFilter !== 'all' && !hero.lanes.includes(laneFilter)) {
        return false;
      }
      if (kw && !hero.name.toLowerCase().includes(kw)) {
        return false;
      }
      return true;
    });
  }, [laneFilter, heroSearch]);

  const openCreate = () => {
    if (rules.length >= MAX_HERO_RULES) return;
    setIsCreating(true);
    setEditingRuleId(createHeroRuleId());
    setDraftPlayerTerm('');
    setDraftHeroIds([]);
    setDraftProbability(100);
    setDraftEnabled(true);
    setLaneFilter('all');
    setHeroSearch('');
    setEditorError('');
  };

  const openEdit = (rule: HeroRigRule) => {
    setIsCreating(false);
    setEditingRuleId(rule.id);
    setDraftPlayerTerm(rule.playerTerm);
    setDraftHeroIds([...rule.heroIds]);
    setDraftProbability(rule.probability);
    setDraftEnabled(rule.enabled);
    setLaneFilter('all');
    setHeroSearch('');
    setEditorError('');
  };

  const closeEditor = () => {
    setEditingRuleId(null);
    setIsCreating(false);
    setEditorError('');
  };

  const toggleHeroSelection = (heroId: number) => {
    setEditorError('');
    if (draftHeroIds.includes(heroId)) {
      setDraftHeroIds((prev) => prev.filter((id) => id !== heroId));
      return;
    }
    if (draftHeroIds.length >= MAX_HERO_CHOICES) {
      setEditorError(`单条规则最多勾选 ${MAX_HERO_CHOICES} 个指定英雄`);
      return;
    }
    setDraftHeroIds((prev) => [...prev, heroId]);
  };

  const handleConfirmRule = () => {
    if (!editingRuleId) return;
    const term = [...draftPlayerTerm.trim()].slice(0, 12).join('');
    if (!term) {
      setEditorError('请先选择一名等候区队员或输入玩家昵称/关键词');
      return;
    }
    if (draftHeroIds.length === 0) {
      setEditorError('请至少指定 1 个英雄');
      return;
    }

    const nextRule: HeroRigRule = {
      id: editingRuleId,
      enabled: draftEnabled,
      playerTerm: term,
      heroIds: [...draftHeroIds],
      probability: Math.max(0, Math.min(100, Math.round(draftProbability))),
    };

    if (isCreating) {
      if (rules.length === 0) {
        onChangeEnabled(true);
      }
      onChangeRules([...rules, nextRule].slice(0, MAX_HERO_RULES));
    } else {
      onChangeRules(rules.map((r) => (r.id === nextRule.id ? nextRule : r)));
    }
    closeEditor();
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= rules.length) return;
    const next = [...rules];
    [next[index], next[target]] = [next[target], next[index]];
    onChangeRules(next);
  };

  const matchPlayerPreview = (term: string): Player | null => {
    const lower = term.toLowerCase();
    return (
      players.find((p) => p.name.toLowerCase() === lower) ??
      players.find((p) => p.name.toLowerCase().includes(lower)) ??
      null
    );
  };

  // ==================== 二级视图：新增 / 编辑英雄内幕规则 ====================
  if (editingRuleId !== null) {
    return (
      <>
        <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={closeEditor}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:border-amber-400/60"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回英雄规则列表
            </button>
            <span className="text-[11px] font-bold text-amber-200">
              {isCreating ? '新增指定英雄' : '编辑指定英雄'}
            </span>
          </div>

          {/* 1. 选择目标玩家 */}
          <div className="space-y-2 rounded-xl border border-slate-800 bg-[#080F1E] p-3">
            <div className="text-[11px] font-bold text-slate-200">
              1. 选择目标玩家（点击等候区队员或手填关键词）
            </div>

            {players.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5">
                {players.map((p) => {
                  const selected =
                    draftPlayerTerm.trim().toLowerCase() === p.name.toLowerCase();
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setEditorError('');
                        setDraftPlayerTerm(p.name);
                      }}
                      className={`flex items-center justify-between gap-1 rounded-lg border px-2.5 py-1.5 text-left text-xs font-bold transition ${
                        selected
                          ? 'border-amber-400 bg-amber-400/20 text-amber-100'
                          : 'border-slate-700/80 bg-slate-900/80 text-slate-200 hover:border-amber-400/50'
                      }`}
                    >
                      <span className="truncate">{p.name}</span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-amber-300" />}
                    </button>
                  );
                })}
              </div>
            )}

            <input
              type="text"
              maxLength={12}
              value={draftPlayerTerm}
              onChange={(e) => {
                setEditorError('');
                setDraftPlayerTerm(e.target.value);
              }}
              placeholder="输入玩家昵称或关键词（人未进房也能提前配）"
              className="w-full rounded-lg border border-slate-700 bg-[#060A14] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/80"
            />
          </div>

          {/* 2. 选择指定英雄 */}
          <div className="space-y-2 rounded-xl border border-slate-800 bg-[#080F1E] p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-200">
                2. 指定抽中英雄（单选=必中，多选=从中随机）
              </span>
              <span className="text-[10px] font-bold text-amber-300">
                已选 {draftHeroIds.length}/{MAX_HERO_CHOICES}
              </span>
            </div>

            {draftHeroIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5 rounded-lg border border-amber-400/30 bg-amber-950/20 p-2">
                {draftHeroIds.map((hid) => {
                  const hero = HERO_MAP.get(hid);
                  if (!hero) return null;
                  return (
                    <span
                      key={hid}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-100"
                    >
                      <HeroAvatar
                        heroId={hero.id}
                        heroName={hero.name}
                        lane={hero.lanes[0]}
                        size="xs"
                      />
                      <span>{hero.name}</span>
                      <button
                        type="button"
                        onClick={() => toggleHeroSelection(hid)}
                        aria-label={`移除 ${hero.name}`}
                        className="text-amber-200/80 hover:text-white"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {/* 搜索框 + 分路筛选 */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={heroSearch}
                onChange={(e) => setHeroSearch(e.target.value)}
                placeholder={`搜索英雄名称（共 ${HERO_POOL.length} 位，${HERO_POOL_EXCLUSION_NOTE}）`}
                className="w-full rounded-lg border border-slate-700 bg-[#060A14] py-2 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/80"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setLaneFilter('all')}
                className={`rounded-md border px-2 py-1 text-[10px] font-bold transition ${
                  laneFilter === 'all'
                    ? 'border-amber-400/70 bg-amber-400/20 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                全部
              </button>
              {ALL_LANES.map((lane) => (
                <button
                  key={lane}
                  type="button"
                  onClick={() => setLaneFilter(lane)}
                  className={`rounded-md border px-2 py-1 text-[10px] font-bold transition ${
                    laneFilter === lane
                      ? 'border-amber-400/70 bg-amber-400/20 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  {LANE_META[lane].label}
                </button>
              ))}
            </div>

            {/* 3 列紧凑英雄网格 */}
            <div className="grid max-h-52 grid-cols-3 gap-1.5 overflow-y-auto pr-0.5">
              {filteredHeroes.map((hero) => {
                const selected = draftHeroIds.includes(hero.id);
                return (
                  <button
                    key={hero.id}
                    type="button"
                    onClick={() => toggleHeroSelection(hero.id)}
                    className={`flex items-center gap-1.5 rounded-lg border px-1.5 py-1.5 text-left transition ${
                      selected
                        ? 'border-amber-400 bg-amber-400/20 text-amber-100'
                        : 'border-slate-800 bg-slate-900/75 text-slate-200 hover:border-slate-600'
                    }`}
                  >
                    <HeroAvatar
                      heroId={hero.id}
                      heroName={hero.name}
                      lane={hero.lanes[0]}
                      size="xs"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[10px] font-bold leading-tight">
                        {hero.name}
                      </div>
                      <div className="truncate text-[8px] text-slate-400">
                        {hero.lanes.map((l) => LANE_META[l].shortLabel).join('/')}
                      </div>
                    </div>
                    {selected && <Check className="h-3 w-3 shrink-0 text-amber-300" />}
                  </button>
                );
              })}
              {filteredHeroes.length === 0 && (
                <p className="col-span-3 py-4 text-center text-[11px] text-slate-500">
                  未找到匹配英雄（注：{HERO_POOL_EXCLUSION_NOTE}）
                </p>
              )}
            </div>
          </div>

          {/* 3. 触发概率 */}
          <div className="space-y-2 rounded-xl border border-slate-800 bg-[#080F1E] p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1 font-bold text-slate-200">
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                3. 内幕触发概率
              </span>
              <span className="font-black text-amber-300">{draftProbability}%</span>
            </div>

            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={draftProbability}
              onChange={(e) => setDraftProbability(Number(e.target.value))}
              aria-label="英雄内幕触发概率"
              className="h-1.5 w-full cursor-pointer accent-amber-400"
            />

            <div className="flex items-center gap-1.5">
              {[50, 80, 100].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setDraftProbability(preset)}
                  className={`flex-1 rounded-lg border py-1.5 text-[11px] font-bold transition ${
                    draftProbability === preset
                      ? 'border-amber-400/70 bg-amber-400/20 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>

          {editorError && (
            <div className="flex items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-500/15 px-3 py-2 text-[11px] font-semibold text-rose-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {editorError}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 border-t border-slate-800/90 bg-[#0F1830] px-4 py-3">
          <button
            type="button"
            onClick={closeEditor}
            className="kpl-cut-sm border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-bold text-slate-300"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleConfirmRule}
            className="kpl-cut-sm gold-cta flex-1 py-2.5 text-xs font-black tracking-wide"
          >
            {isCreating ? '确认添加英雄内幕' : '确认修改英雄内幕'}
          </button>
        </div>
      </>
    );
  }

  // ==================== 一级视图：英雄内幕规则列表 ====================
  return (
    <>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
        {/* 英雄内幕总开关 */}
        <div className="rounded-xl border border-amber-400/35 bg-[#091122] p-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold text-slate-100">英雄内幕总开关</div>
              <p className="mt-0.5 text-[10px] text-slate-400">
                {enabled
                  ? `第二轮抽英雄时生效（${enabledCount}/${rules.length} 条已开启）`
                  : '当前关闭，第二轮英雄完全随机'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={() => onChangeEnabled(!enabled)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-extrabold transition ${
                enabled
                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  enabled
                    ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]'
                    : 'bg-slate-600'
                }`}
              />
              {enabled ? '已开启' : '已关闭'}
            </button>
          </div>
          <div className="mt-2 flex items-start gap-1.5 rounded border border-slate-800 bg-[#060A14] px-2 py-1.5 text-[10px] leading-relaxed text-slate-400">
            <Info className="mt-0.5 h-3 w-3 shrink-0 text-amber-300" />
            <span>
              {HERO_POOL_EXCLUSION_NOTE}；若开启「自选分路」，玩家自选分路与指定英雄不符时，本条内幕将自动跳过以严格服从分路。
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold text-slate-200">
            指定英雄规则
            <span className="ml-1.5 text-[10px] font-semibold text-slate-400">
              ({rules.length}/{MAX_HERO_RULES})
            </span>
          </span>
          <button
            type="button"
            disabled={rules.length >= MAX_HERO_RULES}
            onClick={openCreate}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-[11px] font-extrabold text-amber-200 transition hover:bg-amber-400/25 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            新增指定英雄
          </button>
        </div>

        {rules.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700/90 bg-[#080F1F] px-4 py-6 text-center">
            <Sparkles className="mx-auto mb-2 h-6 w-6 text-amber-300/70" />
            <p className="text-xs font-bold text-slate-200">还没有配置英雄内幕</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              可指定某位玩家第二轮抽到特定英雄（单选必中，或多选几个英雄随机抽其一），仅隐藏超级房主可见。
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {rules.map((rule, index) => {
              const matchedPlayer = matchPlayerPreview(rule.playerTerm);
              return (
                <div
                  key={rule.id}
                  className={`rounded-xl border p-3 transition ${
                    rule.enabled
                      ? 'border-amber-500/35 bg-[#10172B]'
                      : 'border-slate-800 bg-[#080E1C]/70 opacity-65'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-300">
                        #{index + 1}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 truncate rounded border px-2 py-0.5 text-[11px] font-extrabold ${
                          matchedPlayer
                            ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-100'
                            : 'border-dashed border-slate-600 bg-slate-900 text-slate-400'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            matchedPlayer ? 'bg-emerald-400' : 'bg-slate-600'
                          }`}
                        />
                        {rule.playerTerm}
                        {matchedPlayer &&
                          matchedPlayer.name.toLowerCase() !==
                            rule.playerTerm.toLowerCase() && (
                            <span className="text-[9px] text-emerald-300">
                              →{matchedPlayer.name}
                            </span>
                          )}
                      </span>
                      <span className="rounded border border-amber-400/35 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                        {rule.probability}%
                      </span>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      onClick={() =>
                        onChangeRules(
                          rules.map((r) =>
                            r.id === rule.id ? { ...r, enabled: !r.enabled } : r
                          )
                        )
                      }
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold transition ${
                        rule.enabled
                          ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-700 bg-slate-900 text-slate-400'
                      }`}
                    >
                      {rule.enabled ? '开' : '关'}
                    </button>
                  </div>

                  {/* 英雄芯片列表 */}
                  <div className="flex flex-wrap gap-1.5">
                    {rule.heroIds.map((hid) => {
                      const hero = HERO_MAP.get(hid);
                      if (!hero) return null;
                      return (
                        <span
                          key={hid}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-950/35 px-1.5 py-0.5 text-[10px] font-bold text-amber-100"
                        >
                          <HeroAvatar
                            heroId={hero.id}
                            heroName={hero.name}
                            lane={hero.lanes[0]}
                            size="xs"
                          />
                          <span>{hero.name}</span>
                          {hero.lanes.map((l) => (
                            <LanePill key={l} lane={l} compact />
                          ))}
                        </span>
                      );
                    })}
                  </div>

                  <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/80 pt-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => handleMove(index, -1)}
                        className="flex items-center gap-0.5 rounded border border-slate-700/80 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 disabled:opacity-35"
                      >
                        <ArrowUp className="h-3 w-3" />
                        上移
                      </button>
                      <button
                        type="button"
                        disabled={index === rules.length - 1}
                        onClick={() => handleMove(index, 1)}
                        className="flex items-center gap-0.5 rounded border border-slate-700/80 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 disabled:opacity-35"
                      >
                        <ArrowDown className="h-3 w-3" />
                        下移
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(rule)}
                        className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-slate-200 hover:border-amber-400/60"
                      >
                        <Pencil className="h-3 w-3" />
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeRules(rules.filter((r) => r.id !== rule.id))
                        }
                        className="flex items-center gap-1 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[10px] font-bold text-slate-400 hover:border-rose-400/50 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                        删除
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 底部固定保存栏 */}
      <div className="shrink-0 border-t border-slate-800/90 bg-[#0F1830] px-4 py-3">
        {hasUnsavedChanges && (
          <div className="mb-2 text-center text-[10px] font-bold text-amber-300">
            有未保存的英雄内幕修改，请点击下方按钮同步
          </div>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSave}
            className="kpl-cut-sm gold-cta flex-1 py-2.5 text-xs font-black tracking-wide transition"
          >
            {hasUnsavedChanges ? '保存英雄内幕 *' : '保存英雄内幕'}
          </button>
          <button
            type="button"
            onClick={onClear}
            className="kpl-cut-sm border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-300 transition hover:border-rose-400/50 hover:text-rose-200"
          >
            清空
          </button>
        </div>
      </div>
    </>
  );
}
