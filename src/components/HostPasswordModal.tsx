import { useState } from 'react';
import { KeyRound, ShieldCheck, X } from 'lucide-react';

interface HostPasswordModalProps {
  open: boolean;
  isSuperHost: boolean;
  onClose: () => void;
  onSubmitPassword: (password: string) => void;
  onClearSuperHost: () => void;
}

export function HostPasswordModal({
  open,
  isSuperHost,
  onClose,
  onSubmitPassword,
  onClearSuperHost,
}: HostPasswordModalProps) {
  const [password, setPassword] = useState('');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = password.trim();
    if (!trimmed) return;
    onSubmitPassword(trimmed);
    setPassword('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="kpl-cut gold-border-glow w-full max-w-xs border bg-[#0E162B] p-5 shadow-2xl"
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
