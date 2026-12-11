import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, ShieldCheck, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import type { PairingControlConfig, Player } from '../types';

interface HostPasswordModalProps {
  open: boolean;
  isSuperHost: boolean;
  pairingControl: PairingControlConfig;
  players: Player[];
  onClose: () => void;
  onSubmitPassword: (password: string) => void;
  onClearSuperHost: () => void;
  onUpdatePairingControl: (config: PairingControlConfig) => void;
}

export function HostPasswordModal({
  open,
  isSuperHost,
  pairingControl,
  players,
  onClose,
  onSubmitPassword,
  onClearSuperHost,
  onUpdatePairingControl,
}: HostPasswordModalProps) {
  const [password, setPassword] = useState('');
  const [enabled, setEnabled] = useState<boolean>(pairingControl.enabled);
  const [kw1, setKw1] = useState<string>(pairingControl.keywords[0] || '');
  const [kw2, setKw2] = useState<string>(pairingControl.keywords[1] || '');
  const [kw3, setKw3] = useState<string>(pairingControl.keywords[2] || '');
  const [probability, setProbability] = useState<number>(pairingControl.probability ?? 100);

  const wasOpenRef = useRef<boolean>(false);
  const wasSuperHostRef = useRef<boolean>(false);

  // 仅在弹窗刚打开或刚激活超级房主时从服务端同步一次，避免编辑期间被房间广播冲掉草稿
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    const justBecameSuper = open && isSuperHost && !wasSuperHostRef.current;

    if (justOpened || justBecameSuper) {
      setEnabled(pairingControl.enabled);
      setKw1(pairingControl.keywords[0] || '');
      setKw2(pairingControl.keywords[1] || '');
      setKw3(pairingControl.keywords[2] || '');
      setProbability(
        typeof pairingControl.probability === 'number' ? pairingControl.probability : 100
      );
    }

    wasOpenRef.current = open;
    wasSuperHostRef.current = isSuperHost;
  }, [open, isSuperHost, pairingControl]);

  const activeKeywords = useMemo(() => {
    return [kw1, kw2, kw3]
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 3);
  }, [kw1, kw2, kw3]);

  const matchedPreview = useMemo(() => {
    if (activeKeywords.length === 0) return [];
    const pickedIds = new Set<string>();
    const matched: Player[] = [];
    for (const kw of activeKeywords) {
      const lower = kw.toLowerCase();
      const found = players.find(
        (p) => !pickedIds.has(p.id) && p.name.toLowerCase().includes(lower)
      );
      if (found) {
        pickedIds.add(found.id);
        matched.push(found);
      }
      if (matched.length >= 3) break;
    }
    return matched;
  }, [activeKeywords, players]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = password.trim();
    if (!trimmed) return;
    onSubmitPassword(trimmed);
    setPassword('');
  };

  const handleSaveConfig = () => {
    onUpdatePairingControl({
      enabled,
      keywords: activeKeywords,
      probability: Math.max(0, Math.min(100, Math.round(probability))),
    });
  };

  const handleResetConfig = () => {
    setEnabled(false);
    setKw1('');
    setKw2('');
    setKw3('');
    setProbability(100);
    onUpdatePairingControl({
      enabled: false,
      keywords: [],
      probability: 100,
    });
  };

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

        {isSuperHost && (
          <>
            <div className="kpl-cut-sm mb-3.5 flex items-center justify-between gap-2 border border-emerald-400/40 bg-emerald-950/35 px-3 py-2">
              <span className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                当前已激活隐藏最高权限
              </span>
              <button
                type="button"
                onClick={onClearSuperHost}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-slate-300 hover:border-rose-400/50 hover:text-rose-200"
              >
                退出隐藏权限
              </button>
            </div>

            <div className="kpl-cut-sm mb-4 space-y-3 border border-amber-400/35 bg-[#091122] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-amber-300" />
                  <span className="text-xs font-extrabold text-amber-200">
                    后台隐藏配队控制
                  </span>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => setEnabled((prev) => !prev)}
                  className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                    enabled
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      enabled ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]' : 'bg-slate-600'
                    }`}
                  />
                  {enabled ? `已开启 · ${probability}%` : '已关闭'}
                </button>
              </div>

              <p className="text-[10px] leading-relaxed text-slate-400">
                指定昵称包含对应字/词的队员有概率分到同一阵营（最多 3 人同队，仅自己可见）
              </p>

              <div className="space-y-1.5">
                <input
                  type="text"
                  maxLength={12}
                  value={kw1}
                  onChange={(e) => setKw1(e.target.value)}
                  placeholder="队员 1 关键词（如：张）"
                  className="kpl-cut-sm w-full border border-slate-700/90 bg-[#070C17] px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/80"
                />
                <input
                  type="text"
                  maxLength={12}
                  value={kw2}
                  onChange={(e) => setKw2(e.target.value)}
                  placeholder="队员 2 关键词（如：李）"
                  className="kpl-cut-sm w-full border border-slate-700/90 bg-[#070C17] px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/80"
                />
                <input
                  type="text"
                  maxLength={12}
                  value={kw3}
                  onChange={(e) => setKw3(e.target.value)}
                  placeholder="队员 3 关键词（选填，最多 3 人）"
                  className="kpl-cut-sm w-full border border-slate-700/90 bg-[#070C17] px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/80"
                />
              </div>

              <div className="rounded border border-slate-800 bg-[#060A14] px-2.5 py-1.5 text-[10px]">
                {activeKeywords.length < 2 ? (
                  <span className="text-slate-400">请至少填写 2 个关键词生效</span>
                ) : matchedPreview.length > 0 ? (
                  <span className="text-emerald-300">
                    当前匹配 {matchedPreview.length}/{activeKeywords.length} 人：
                    {matchedPreview.map((p) => p.name).join('、')}
                  </span>
                ) : (
                  <span className="text-amber-300/80">
                    当前等候区暂无命中上述关键词的队员
                  </span>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1 font-bold text-slate-300">
                    <Sparkles className="h-3 w-3 text-amber-300" />
                    同队触发概率
                  </span>
                  <span className="font-black text-amber-300">{probability}%</span>
                </div>

                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={probability}
                  onChange={(e) => setProbability(Number(e.target.value))}
                  aria-label="同队触发概率"
                  className="h-1.5 w-full cursor-pointer accent-amber-400"
                />

                <div className="flex items-center gap-1.5">
                  {[50, 80, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setProbability(preset)}
                      className={`flex-1 rounded border py-1 text-[10px] font-bold transition ${
                        probability === preset
                          ? 'border-amber-400/70 bg-amber-400/20 text-amber-200'
                          : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleSaveConfig}
                  className="kpl-cut-sm gold-cta flex-1 py-2 text-[11px] font-black tracking-wide transition"
                >
                  保存隐藏配置
                </button>
                <button
                  type="button"
                  onClick={handleResetConfig}
                  className="kpl-cut-sm border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] font-bold text-slate-300 transition hover:border-rose-400/50 hover:text-rose-200"
                >
                  清空
                </button>
              </div>
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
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
