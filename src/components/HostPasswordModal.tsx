import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Pencil,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type {
  HeroControlConfig,
  HeroRigRule,
  PairingControlConfig,
  PairingRule,
  PairingRuleMode,
  Player,
} from '../types';
import { evaluateRulesPreview, type TermMatchInfo } from '../utils/pairingPreview';
import { HeroRigPanel } from './HeroRigPanel';

const MAX_RULES = 10;
const MAX_GROUP_SIZE = 5;

interface HostPasswordModalProps {
  open: boolean;
  isSuperHost: boolean;
  hostClientId: string;
  isAnimating: boolean;
  pairingControl: PairingControlConfig;
  heroControl: HeroControlConfig;
  players: Player[];
  onClose: () => void;
  onSubmitPassword: (password: string) => void;
  onClearSuperHost: () => void;
  onRevokeHost: () => void;
  onUpdatePairingControl: (config: PairingControlConfig) => void;
  onUpdateHeroControl: (config: HeroControlConfig) => void;
}

function cloneHeroRules(rules: HeroRigRule[]): HeroRigRule[] {
  return rules.map((r) => ({
    id: r.id,
    enabled: r.enabled,
    playerTerm: r.playerTerm,
    heroIds: [...r.heroIds],
    probability: r.probability,
  }));
}

function cloneRules(rules: PairingRule[]): PairingRule[] {
  return rules.map((r) => ({
    id: r.id,
    mode: r.mode,
    enabled: r.enabled,
    probability: r.probability,
    groupA: [...r.groupA],
    groupB: [...r.groupB],
  }));
}

function createRuleId(): string {
  return `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function serializeConfig(enabled: boolean, rules: PairingRule[]): string {
  return JSON.stringify({ enabled, rules });
}

export function HostPasswordModal({
  open,
  isSuperHost,
  hostClientId,
  isAnimating,
  pairingControl,
  heroControl,
  players,
  onClose,
  onSubmitPassword,
  onClearSuperHost,
  onRevokeHost,
  onUpdatePairingControl,
  onUpdateHeroControl,
}: HostPasswordModalProps) {
  const [password, setPassword] = useState('');
  const [showPasswordBox, setShowPasswordBox] = useState(false);
  const [activeTab, setActiveTab] = useState<'pairing' | 'hero'>('pairing');

  // 草稿状态（仅在弹窗打开或刚激活超级房主时同步服务端，避免 ROOM_STATE 冲掉草稿）
  const [enabled, setEnabled] = useState<boolean>(pairingControl.enabled);
  const [rules, setRules] = useState<PairingRule[]>(() => cloneRules(pairingControl.rules));
  const [heroEnabled, setHeroEnabled] = useState<boolean>(heroControl.enabled);
  const [heroRules, setHeroRules] = useState<HeroRigRule[]>(() =>
    cloneHeroRules(heroControl.rules)
  );

  // 二级视图：null 表示列表页，非 null 表示新增/编辑规则页
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [isCreatingRule, setIsCreatingRule] = useState<boolean>(false);
  const [draftMode, setDraftMode] = useState<PairingRuleMode>('same');
  const [draftEnabled, setDraftEnabled] = useState<boolean>(true);
  const [draftProbability, setDraftProbability] = useState<number>(100);
  const [draftGroupA, setDraftGroupA] = useState<string[]>([]);
  const [draftGroupB, setDraftGroupB] = useState<string[]>([]);
  const [activeSide, setActiveSide] = useState<'A' | 'B'>('A');
  const [customInput, setCustomInput] = useState<string>('');
  const [editorError, setEditorError] = useState<string>('');

  const wasOpenRef = useRef<boolean>(false);
  const wasSuperHostRef = useRef<boolean>(false);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    const justBecameSuper = open && isSuperHost && !wasSuperHostRef.current;

    if (justOpened || justBecameSuper) {
      setEnabled(pairingControl.enabled);
      setRules(cloneRules(pairingControl.rules));
      setHeroEnabled(heroControl.enabled);
      setHeroRules(cloneHeroRules(heroControl.rules));
      setEditingRuleId(null);
      setIsCreatingRule(false);
      setEditorError('');
      setShowPasswordBox(false);
    }

    wasOpenRef.current = open;
    wasSuperHostRef.current = isSuperHost;
  }, [open, isSuperHost, pairingControl, heroControl]);

  const previewMap = useMemo(() => evaluateRulesPreview(rules, players), [rules, players]);

  const hasUnsavedChanges = useMemo(() => {
    return (
      serializeConfig(enabled, rules) !==
      serializeConfig(pairingControl.enabled, pairingControl.rules)
    );
  }, [enabled, rules, pairingControl]);

  const enabledRulesCount = useMemo(
    () => rules.filter((r) => r.enabled).length,
    [rules]
  );

  if (!open) return null;

  const handleSubmitPassword = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = password.trim();
    if (!trimmed) return;
    onSubmitPassword(trimmed);
    setPassword('');
  };

  const handleSaveAll = () => {
    onUpdatePairingControl({
      enabled,
      rules: cloneRules(rules),
    });
  };

  const handleClearAll = () => {
    setEnabled(false);
    setRules([]);
    setEditingRuleId(null);
    setIsCreatingRule(false);
    onUpdatePairingControl({
      enabled: false,
      rules: [],
    });
  };

  const handleSaveHeroControl = () => {
    onUpdateHeroControl({
      enabled: heroEnabled,
      rules: cloneHeroRules(heroRules),
    });
  };

  const handleClearHeroControl = () => {
    setHeroEnabled(false);
    setHeroRules([]);
    onUpdateHeroControl({
      enabled: false,
      rules: [],
    });
  };

  const openCreateRule = (initialMode: PairingRuleMode = 'same') => {
    if (rules.length >= MAX_RULES) return;
    setIsCreatingRule(true);
    setEditingRuleId(createRuleId());
    setDraftMode(initialMode);
    setDraftEnabled(true);
    setDraftProbability(100);
    setDraftGroupA([]);
    setDraftGroupB([]);
    setActiveSide('A');
    setCustomInput('');
    setEditorError('');
  };

  const openEditRule = (rule: PairingRule) => {
    setIsCreatingRule(false);
    setEditingRuleId(rule.id);
    setDraftMode(rule.mode);
    setDraftEnabled(rule.enabled);
    setDraftProbability(rule.probability);
    setDraftGroupA([...rule.groupA]);
    setDraftGroupB([...rule.groupB]);
    setActiveSide('A');
    setCustomInput('');
    setEditorError('');
  };

  const closeEditor = () => {
    setEditingRuleId(null);
    setIsCreatingRule(false);
    setEditorError('');
  };

  const handleSwitchDraftMode = (nextMode: PairingRuleMode) => {
    setDraftMode(nextMode);
    setActiveSide('A');
    setEditorError('');
    if (nextMode === 'same') {
      setDraftGroupB([]);
    }
  };

  const toggleMemberInDraft = (name: string) => {
    setEditorError('');
    const lower = name.toLowerCase();
    const targetSide: 'A' | 'B' = draftMode === 'same' ? 'A' : activeSide;
    const currentList = targetSide === 'A' ? draftGroupA : draftGroupB;
    const otherList = targetSide === 'A' ? draftGroupB : draftGroupA;

    const existingIdx = currentList.findIndex((item) => item.toLowerCase() === lower);
    if (existingIdx !== -1) {
      const next = currentList.filter((_, idx) => idx !== existingIdx);
      if (targetSide === 'A') setDraftGroupA(next);
      else setDraftGroupB(next);
      return;
    }

    if (draftMode === 'apart' && otherList.some((item) => item.toLowerCase() === lower)) {
      setEditorError(
        targetSide === 'A' ? '该成员已在乙方，请先从乙方移除' : '该成员已在甲方，请先从甲方移除'
      );
      return;
    }

    if (currentList.length >= MAX_GROUP_SIZE) {
      setEditorError(`单组最多选择 ${MAX_GROUP_SIZE} 人`);
      return;
    }

    const next = [...currentList, name];
    if (targetSide === 'A') setDraftGroupA(next);
    else setDraftGroupB(next);
  };

  const removeTermFromSide = (side: 'A' | 'B', term: string) => {
    setEditorError('');
    const lower = term.toLowerCase();
    if (side === 'A') {
      setDraftGroupA((prev) => prev.filter((item) => item.toLowerCase() !== lower));
    } else {
      setDraftGroupB((prev) => prev.filter((item) => item.toLowerCase() !== lower));
    }
  };

  const handleAddCustomTerm = () => {
    const trimmed = [...customInput.trim()].slice(0, 12).join('');
    if (!trimmed) return;
    setEditorError('');

    const lower = trimmed.toLowerCase();
    const targetSide: 'A' | 'B' = draftMode === 'same' ? 'A' : activeSide;
    const currentList = targetSide === 'A' ? draftGroupA : draftGroupB;
    const otherList = targetSide === 'A' ? draftGroupB : draftGroupA;

    if (currentList.some((item) => item.toLowerCase() === lower)) {
      setEditorError('该关键词已在当前列表中');
      return;
    }
    if (draftMode === 'apart' && otherList.some((item) => item.toLowerCase() === lower)) {
      setEditorError('同一条避开规则中，甲方与乙方不能包含相同关键词');
      return;
    }
    if (currentList.length >= MAX_GROUP_SIZE) {
      setEditorError(`单组最多添加 ${MAX_GROUP_SIZE} 个成员/关键词`);
      return;
    }

    if (targetSide === 'A') {
      setDraftGroupA((prev) => [...prev, trimmed]);
    } else {
      setDraftGroupB((prev) => [...prev, trimmed]);
    }
    setCustomInput('');
  };

  const handleConfirmRule = () => {
    if (!editingRuleId) return;
    if (draftMode === 'same') {
      if (draftGroupA.length < 2) {
        setEditorError('「同队」规则请至少选择 2 名成员或关键词');
        return;
      }
    } else {
      if (draftGroupA.length < 1 || draftGroupB.length < 1) {
        setEditorError('「避开」规则请至少为甲方和乙方各选 1 名成员或关键词');
        return;
      }
    }

    const nextRule: PairingRule = {
      id: editingRuleId,
      mode: draftMode,
      enabled: draftEnabled,
      probability: Math.max(0, Math.min(100, Math.round(draftProbability))),
      groupA: [...draftGroupA],
      groupB: draftMode === 'apart' ? [...draftGroupB] : [],
    };

    setRules((prev) => {
      if (isCreatingRule) {
        // 新增第一条规则时，若总开关关闭则贴心自动打开，减少漏开总开关
        if (prev.length === 0) {
          setEnabled(true);
        }
        return [...prev, nextRule].slice(0, MAX_RULES);
      }
      return prev.map((r) => (r.id === nextRule.id ? nextRule : r));
    });

    closeEditor();
  };

  const handleToggleRuleEnabled = (ruleId: string) => {
    setRules((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r))
    );
  };

  const handleMoveRule = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= rules.length) return;
    setRules((prev) => {
      const next = [...prev];
      [next[index], next[targetIdx]] = [next[targetIdx], next[index]];
      return next;
    });
  };

  const handleDeleteRule = (ruleId: string) => {
    setRules((prev) => prev.filter((r) => r.id !== ruleId));
  };

  const renderTermChips = (items: TermMatchInfo[], tone: 'blue' | 'rose') => {
    return (
      <div className="flex flex-wrap gap-1">
        {items.map((info) => {
          const hit = Boolean(info.matchedPlayer);
          const chipClass = hit
            ? tone === 'blue'
              ? 'border-sky-400/45 bg-sky-500/15 text-sky-100'
              : 'border-rose-400/45 bg-rose-500/15 text-rose-100'
            : 'border-dashed border-slate-600 bg-slate-900/80 text-slate-400';

          return (
            <span
              key={info.term}
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${chipClass}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  hit ? 'bg-emerald-400' : 'bg-slate-600'
                }`}
              />
              <span>{info.term}</span>
              {info.matchedPlayer &&
                info.matchedPlayer.name.toLowerCase() !== info.term.toLowerCase() && (
                  <span className="text-[9px] text-emerald-300/90">
                    →{info.matchedPlayer.name}
                  </span>
                )}
            </span>
          );
        })}
      </div>
    );
  };

  // ==================== 视图 1：非超级房主（极简居中窄弹窗，外人完全无感） ====================
  if (!isSuperHost) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
        onClick={onClose}
      >
        <div
          className="kpl-cut gold-border-glow max-h-[85dvh] w-full max-w-xs overflow-y-auto border bg-[#0E162B] p-5 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="kpl-cut-sm flex h-8 w-8 items-center justify-center border border-amber-400/40 bg-amber-400/15 text-amber-300">
                <KeyRound className="h-4 w-4" />
              </div>
              <h2 className="text-sm font-extrabold tracking-wide text-slate-100">
                房主权限验证
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitPassword} className="space-y-3">
            <div>
              <input
                type="password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入房主口令"
                className="kpl-cut-sm w-full border border-slate-700 bg-[#070C17] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/80"
              />
            </div>

            <button
              type="submit"
              disabled={!password.trim()}
              className="kpl-cut-sm gold-cta w-full py-2.5 text-xs font-black tracking-wider transition disabled:cursor-not-allowed disabled:opacity-50"
            >
              验证口令
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ==================== 视图 2：隐藏超级房主（移动端近全屏大抽屉面板） ====================
  const inEditor = editingRuleId !== null;
  const activeSideList = draftMode === 'same' || activeSide === 'A' ? draftGroupA : draftGroupB;
  const oppositeSideList = draftMode === 'apart' ? (activeSide === 'A' ? draftGroupB : draftGroupA) : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-amber-400/40 bg-[#0B1224] shadow-[0_-8px_40px_rgba(0,0,0,0.7)] sm:h-[85dvh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶部固定栏 */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-800/90 bg-[#0F1830] px-4 py-3">
          {inEditor ? (
            <button
              type="button"
              onClick={closeEditor}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1.5 text-xs font-bold text-slate-200 transition hover:border-amber-400/60"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回列表
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-400/45 bg-amber-400/15 text-amber-300">
                <SlidersHorizontal className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold tracking-wide text-amber-100">
                  后台隐藏配队控制
                </h2>
                <p className="flex items-center gap-1 text-[10px] font-semibold text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  隐藏最高权限已激活（仅自己可见）
                </p>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {!inEditor && (
              <button
                type="button"
                onClick={onClearSuperHost}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-slate-300 transition hover:border-rose-400/50 hover:text-rose-200"
              >
                退出权限
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 顶部双标签页 + 移入面板内的页面房主管理条（主界面零痕迹，防肩窥） */}
        {!inEditor && (
          <div className="shrink-0 space-y-2 border-b border-slate-800/80 bg-[#0D152A] px-4 py-2">
            {hostClientId && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#080F1E] px-2.5 py-1.5">
                <span className="truncate text-[10px] font-semibold text-slate-300">
                  当前页面房主：
                  <strong className="text-amber-200">
                    {players.find((p) => p.id === hostClientId)?.name || '观战席持有'}
                  </strong>
                </span>
                {!isAnimating && (
                  <button
                    type="button"
                    onClick={onRevokeHost}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-rose-400/50 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-200 hover:bg-rose-500/25"
                  >
                    <UserMinus className="h-3 w-3" />
                    撤掉房主
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('pairing')}
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-extrabold transition ${
                  activeTab === 'pairing'
                    ? 'border-amber-400/75 bg-amber-400/20 text-amber-100'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>分队内幕</span>
                {enabled && rules.length > 0 && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('hero')}
                className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-extrabold transition ${
                  activeTab === 'hero'
                    ? 'border-amber-400/75 bg-amber-400/20 text-amber-100'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>英雄内幕</span>
                {heroEnabled && heroRules.length > 0 && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                )}
              </button>
            </div>
          </div>
        )}

        {/* 主内容滚动区 */}
        {!inEditor && activeTab === 'hero' ? (
          <HeroRigPanel
            enabled={heroEnabled}
            rules={heroRules}
            serverConfig={heroControl}
            players={players}
            onChangeEnabled={setHeroEnabled}
            onChangeRules={setHeroRules}
            onSave={handleSaveHeroControl}
            onClear={handleClearHeroControl}
          />
        ) : !inEditor ? (
          <>
            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
              {/* 全局总开关卡片 */}
              <div className="rounded-xl border border-amber-400/35 bg-[#091122] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-slate-100">
                      内幕组队总开关
                    </div>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      {enabled
                        ? `抽签时将按顺序生效（${enabledRulesCount}/${rules.length} 条规则已开启）`
                        : '当前关闭，抽签将完全随机分配'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => setEnabled((prev) => !prev)}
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
              </div>

              {/* 规则列表头部 + 快捷新增 */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="text-xs font-extrabold text-slate-200">
                  配队规则列表
                  <span className="ml-1.5 text-[10px] font-semibold text-slate-400">
                    ({rules.length}/{MAX_RULES} · 按从上到下优先级生效)
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={rules.length >= MAX_RULES}
                  onClick={() => openCreateRule('same')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-sky-400/45 bg-sky-500/15 py-2.5 text-xs font-extrabold text-sky-200 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增「同队」规则
                </button>
                <button
                  type="button"
                  disabled={rules.length >= MAX_RULES}
                  onClick={() => openCreateRule('apart')}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/45 bg-rose-500/15 py-2.5 text-xs font-extrabold text-rose-200 transition hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增「避开」规则
                </button>
              </div>

              {/* 规则卡片列表 */}
              {rules.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-700/90 bg-[#080F1F] px-4 py-6 text-center">
                  <Sparkles className="mx-auto mb-2 h-6 w-6 text-amber-300/70" />
                  <p className="text-xs font-bold text-slate-200">还没有配置配队规则</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                    点击上方按钮新增「同队（2～5人）」或「避开（甲方 vs 乙方）」，
                    可直接多选等候区队员或提前填关键词。
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {rules.map((rule, index) => {
                    const preview = previewMap.get(rule.id);
                    const isSame = rule.mode === 'same';

                    return (
                      <div
                        key={rule.id}
                        className={`rounded-xl border p-3 transition ${
                          !rule.enabled
                            ? 'border-slate-800 bg-[#080E1C]/70 opacity-65'
                            : preview?.conflictWithHigher
                              ? 'border-amber-400/60 bg-amber-950/15'
                              : isSame
                                ? 'border-sky-500/35 bg-[#0A1328]'
                                : 'border-rose-500/35 bg-[#150E22]'
                        }`}
                      >
                        {/* 卡片第一行：优先级 + 类型 + 概率 + 独立开关 */}
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-300">
                              #{index + 1}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-extrabold ${
                                isSame
                                  ? 'bg-sky-500/20 text-sky-200'
                                  : 'bg-rose-500/20 text-rose-200'
                              }`}
                            >
                              {isSame ? (
                                <>
                                  <Users className="h-3 w-3" />
                                  同队
                                </>
                              ) : (
                                <>
                                  <Swords className="h-3 w-3" />
                                  避开
                                </>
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
                            onClick={() => handleToggleRuleEnabled(rule.id)}
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold transition ${
                              rule.enabled
                                ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-200'
                                : 'border-slate-700 bg-slate-900 text-slate-400'
                            }`}
                          >
                            {rule.enabled ? '开' : '关'}
                          </button>
                        </div>

                        {/* 卡片第二行：成员展示 */}
                        {isSame ? (
                          <div className="space-y-1">
                            {preview && renderTermChips(preview.groupA, 'blue')}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="min-w-0 flex-1 rounded-lg border border-sky-500/25 bg-sky-950/20 p-1.5">
                              <div className="mb-1 text-[9px] font-bold text-sky-300/80">
                                甲方 ({rule.groupA.length})
                              </div>
                              {preview && renderTermChips(preview.groupA, 'blue')}
                            </div>
                            <span className="shrink-0 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-black text-rose-300">
                              VS
                            </span>
                            <div className="min-w-0 flex-1 rounded-lg border border-rose-500/25 bg-rose-950/20 p-1.5">
                              <div className="mb-1 text-[9px] font-bold text-rose-300/80">
                                乙方 ({rule.groupB.length})
                              </div>
                              {preview && renderTermChips(preview.groupB, 'rose')}
                            </div>
                          </div>
                        )}

                        {/* 实时状态 / 冲突提示 */}
                        {preview?.conflictWithHigher ? (
                          <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-200">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                            与上方高优先级规则冲突（或合并超 5 人），本局将自动跳过
                          </div>
                        ) : (
                          rule.enabled &&
                          preview &&
                          !preview.readyForDraw && (
                            <div className="mt-2 rounded-lg border border-slate-800 bg-slate-950/60 px-2 py-1 text-[10px] text-slate-400">
                              {isSame
                                ? `当前等候区命中 ${preview.matchedCountA}/${rule.groupA.length} 人（至少命中 2 人时生效）`
                                : `当前命中：甲方 ${preview.matchedCountA} 人 / 乙方 ${preview.matchedCountB} 人（两边各至少命中 1 人时生效）`}
                            </div>
                          )
                        )}

                        {/* 操作栏：上移 / 下移 / 编辑 / 删除 */}
                        <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/80 pt-2">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() => handleMoveRule(index, -1)}
                              aria-label="上移优先级"
                              className="flex items-center gap-0.5 rounded border border-slate-700/80 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 transition hover:border-amber-400/50 disabled:opacity-35"
                            >
                              <ArrowUp className="h-3 w-3" />
                              上移
                            </button>
                            <button
                              type="button"
                              disabled={index === rules.length - 1}
                              onClick={() => handleMoveRule(index, 1)}
                              aria-label="下移优先级"
                              className="flex items-center gap-0.5 rounded border border-slate-700/80 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-300 transition hover:border-amber-400/50 disabled:opacity-35"
                            >
                              <ArrowDown className="h-3 w-3" />
                              下移
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditRule(rule)}
                              className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-slate-200 transition hover:border-amber-400/60 hover:text-amber-200"
                            >
                              <Pencil className="h-3 w-3" />
                              编辑
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRule(rule.id)}
                              className="flex items-center gap-1 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[10px] font-bold text-slate-400 transition hover:border-rose-400/50 hover:text-rose-300"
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

              {/* 折叠式口令切换区（不占用日常视野） */}
              <div className="rounded-xl border border-slate-800 bg-[#080F1E]">
                <button
                  type="button"
                  onClick={() => setShowPasswordBox((prev) => !prev)}
                  className="flex w-full items-center justify-between px-3 py-2.5 text-[11px] font-bold text-slate-400 transition hover:text-slate-200"
                >
                  <span className="flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-amber-300/70" />
                    切换或重新验证房主口令
                  </span>
                  {showPasswordBox ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
                {showPasswordBox && (
                  <form
                    onSubmit={handleSubmitPassword}
                    className="flex items-center gap-2 border-t border-slate-800/80 p-3"
                  >
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="输入房主口令"
                      className="flex-1 rounded-lg border border-slate-700 bg-[#060A14] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/80"
                    />
                    <button
                      type="submit"
                      disabled={!password.trim()}
                      className="rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-2 text-xs font-bold text-amber-200 disabled:opacity-40"
                    >
                      验证
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* 底部固定保存栏 */}
            <div className="shrink-0 border-t border-slate-800/90 bg-[#0F1830] px-4 py-3">
              {hasUnsavedChanges && (
                <div className="mb-2 text-center text-[10px] font-bold text-amber-300">
                  有未保存的修改，请点击下方按钮同步到房间
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveAll}
                  className="kpl-cut-sm gold-cta flex-1 py-2.5 text-xs font-black tracking-wide transition"
                >
                  {hasUnsavedChanges ? '保存隐藏配置 *' : '保存隐藏配置'}
                </button>
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="kpl-cut-sm border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-300 transition hover:border-rose-400/50 hover:text-rose-200"
                >
                  清空
                </button>
              </div>
            </div>
          </>
        ) : (
          /* ==================== 二级视图：新增 / 编辑规则编辑器 ==================== */
          <>
            <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5">
              {/* 规则类型选择 */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-slate-300">1. 选择规则类型</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSwitchDraftMode('same')}
                    className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                      draftMode === 'same'
                        ? 'border-sky-400/80 bg-sky-500/20 text-sky-100 shadow-[0_0_12px_rgba(56,189,248,0.18)]'
                        : 'border-slate-700/80 bg-slate-900/70 text-slate-400'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-extrabold">
                      <Users className="h-3.5 w-3.5" />
                      绑定同队
                    </span>
                    <span className="mt-0.5 text-[10px] opacity-80">
                      选 2～5 人分到同一阵营
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSwitchDraftMode('apart')}
                    className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                      draftMode === 'apart'
                        ? 'border-rose-400/80 bg-rose-500/20 text-rose-100 shadow-[0_0_12px_rgba(244,63,94,0.18)]'
                        : 'border-slate-700/80 bg-slate-900/70 text-slate-400'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-extrabold">
                      <Swords className="h-3.5 w-3.5" />
                      互相避开
                    </span>
                    <span className="mt-0.5 text-[10px] opacity-80">
                      甲方 vs 乙方分在对手阵营
                    </span>
                  </button>
                </div>
              </div>

              {/* 已选成员展示区 */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-300">
                    2. 选择成员（支持多选等候区队员或手填关键词）
                  </span>
                </div>

                {draftMode === 'same' ? (
                  <div className="rounded-xl border border-sky-500/35 bg-sky-950/20 p-2.5">
                    <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold text-sky-200">
                      <span>已选同队成员</span>
                      <span>
                        {draftGroupA.length}/{MAX_GROUP_SIZE}（至少 2 人）
                      </span>
                    </div>
                    {draftGroupA.length === 0 ? (
                      <p className="text-[10px] text-slate-400">
                        请点击下方等候区队员，或输入昵称/关键词添加
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {draftGroupA.map((term) => (
                          <span
                            key={term}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/20 px-2 py-1 text-[11px] font-bold text-sky-100"
                          >
                            {term}
                            <button
                              type="button"
                              onClick={() => removeTermFromSide('A', term)}
                              aria-label={`移除 ${term}`}
                              className="text-sky-200/80 hover:text-white"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {/* 甲方槽 */}
                    <div
                      onClick={() => setActiveSide('A')}
                      className={`cursor-pointer rounded-xl border p-2.5 transition ${
                        activeSide === 'A'
                          ? 'border-sky-400 bg-sky-500/15 ring-1 ring-sky-400/50'
                          : 'border-slate-700/80 bg-slate-900/60'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between text-[10px] font-extrabold text-sky-200">
                        <span>甲方 {activeSide === 'A' ? '· 选择中' : ''}</span>
                        <span>
                          {draftGroupA.length}/{MAX_GROUP_SIZE}
                        </span>
                      </div>
                      {draftGroupA.length === 0 ? (
                        <p className="text-[10px] text-slate-500">点击点选甲方</p>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {draftGroupA.map((term) => (
                            <span
                              key={term}
                              className="inline-flex items-center gap-1 rounded border border-sky-400/50 bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-100"
                            >
                              {term}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeTermFromSide('A', term);
                                }}
                                aria-label={`从甲方移除 ${term}`}
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 乙方槽 */}
                    <div
                      onClick={() => setActiveSide('B')}
                      className={`cursor-pointer rounded-xl border p-2.5 transition ${
                        activeSide === 'B'
                          ? 'border-rose-400 bg-rose-500/15 ring-1 ring-rose-400/50'
                          : 'border-slate-700/80 bg-slate-900/60'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between text-[10px] font-extrabold text-rose-200">
                        <span>乙方 {activeSide === 'B' ? '· 选择中' : ''}</span>
                        <span>
                          {draftGroupB.length}/{MAX_GROUP_SIZE}
                        </span>
                      </div>
                      {draftGroupB.length === 0 ? (
                        <p className="text-[10px] text-slate-500">点击点选乙方</p>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {draftGroupB.map((term) => (
                            <span
                              key={term}
                              className="inline-flex items-center gap-1 rounded border border-rose-400/50 bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-100"
                            >
                              {term}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeTermFromSide('B', term);
                                }}
                                aria-label={`从乙方移除 ${term}`}
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 当前等候区一键多选网格 */}
                <div className="rounded-xl border border-slate-800 bg-[#080F1E] p-2.5">
                  <div className="mb-2 flex items-center justify-between text-[10px] font-bold text-slate-400">
                    <span>
                      当前等候区队员（{players.length} 人）
                      {draftMode === 'apart' &&
                        ` · 点击加入${activeSide === 'A' ? '甲方' : '乙方'}`}
                    </span>
                  </div>

                  {players.length === 0 ? (
                    <p className="py-2 text-center text-[10px] text-slate-500">
                      当前等候区暂无队员，可在下方直接输入关键词提前配置
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5">
                      {players.map((p) => {
                        const lower = p.name.toLowerCase();
                        const inActive = activeSideList.some(
                          (item) => item.toLowerCase() === lower
                        );
                        const inOpposite = oppositeSideList.some(
                          (item) => item.toLowerCase() === lower
                        );

                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={inOpposite}
                            onClick={() => toggleMemberInDraft(p.name)}
                            className={`flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-bold transition ${
                              inActive
                                ? draftMode === 'apart' && activeSide === 'B'
                                  ? 'border-rose-400 bg-rose-500/25 text-rose-100'
                                  : 'border-sky-400 bg-sky-500/25 text-sky-100'
                                : inOpposite
                                  ? 'cursor-not-allowed border-slate-800 bg-slate-950/60 text-slate-600'
                                  : 'border-slate-700/80 bg-slate-900/80 text-slate-200 hover:border-amber-400/50'
                            }`}
                          >
                            <span className="truncate">{p.name}</span>
                            {inActive ? (
                              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                            ) : inOpposite ? (
                              <span className="shrink-0 text-[9px] text-slate-500">
                                {activeSide === 'A' ? '在乙方' : '在甲方'}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 手填自定义关键词（人没进房也能提前配） */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={12}
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomTerm();
                      }
                    }}
                    placeholder={
                      draftMode === 'apart'
                        ? `手填关键词加入${activeSide === 'A' ? '甲方' : '乙方'}（可提前预设）`
                        : '手填昵称或关键词（人未进房也能预设）'
                    }
                    className="flex-1 rounded-lg border border-slate-700 bg-[#070C17] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/80"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomTerm}
                    disabled={!customInput.trim()}
                    className="shrink-0 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-2 text-xs font-extrabold text-amber-200 transition hover:bg-amber-400/25 disabled:opacity-40"
                  >
                    添加
                  </button>
                </div>
              </div>

              {/* 触发概率 */}
              <div className="space-y-2 rounded-xl border border-slate-800 bg-[#080F1E] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1 font-bold text-slate-200">
                    <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                    3. 本条规则触发概率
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
                  aria-label="本条规则触发概率"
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

            {/* 编辑器底部确认栏 */}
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
                {isCreatingRule ? '确认添加该规则' : '确认修改该规则'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
