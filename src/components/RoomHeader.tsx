import { useState } from 'react';
import { Check, KeyRound, Link2, Radio, Users, Volume2, VolumeX } from 'lucide-react';
import type { ConnectionStatus } from '../hooks/useRoomSocket';
import type { RoomState } from '../types';
import { KplHonorCrest } from './KplCrest';

interface RoomHeaderProps {
  room: RoomState;
  connectionStatus: ConnectionStatus;
  muted: boolean;
  isSuperHost: boolean;
  onToggleMute: () => void;
  onOpenHostAuth: () => void;
  onCopyInvite: (success: boolean) => void;
}

export function RoomHeader({
  room,
  connectionStatus,
  muted,
  isSuperHost,
  onToggleMute,
  onOpenHostAuth,
  onCopyInvite,
}: RoomHeaderProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const url = window.location.origin;
    let ok = false;

    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(url);
        ok = true;
      } catch {
        ok = false;
      }
    }

    if (!ok) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        textarea.setSelectionRange(0, url.length);
        ok = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
    onCopyInvite(ok);
  };

  const isFull = room.players.length >= room.maxPlayers;

  return (
    <header className="sticky top-0 z-30 border-b border-amber-400/25 bg-[#070B16]/95 px-3.5 py-2.5 backdrop-blur-md">
      <div className="mx-auto flex max-w-md items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <KplHonorCrest className="h-8 w-8 shrink-0" />

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="kpl-gold-text truncate text-sm font-black italic tracking-wide">
                王者 5V5 内战
              </h1>
              <span
                className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  isFull
                    ? 'border border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                    : 'border border-sky-400/35 bg-sky-500/15 text-sky-200'
                }`}
              >
                {room.players.length}/{room.maxPlayers} 人
              </span>
            </div>

            <div className="mt-0.5 flex items-center gap-2.5 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Users className="h-3 w-3 text-sky-400" />
                {room.onlineCount} 人在线
              </span>
              <span className="inline-flex items-center gap-1">
                <Radio
                  className={`h-3 w-3 ${
                    connectionStatus === 'connected'
                      ? 'text-emerald-400'
                      : 'animate-pulse text-amber-400'
                  }`}
                />
                {connectionStatus === 'connected' ? '实时同步' : '重连中'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenHostAuth}
            title="房主口令"
            className={`kpl-cut-sm relative flex h-8 w-8 items-center justify-center border bg-slate-900/90 transition active:scale-95 ${
              isSuperHost
                ? 'border-emerald-400/60 text-emerald-300'
                : 'border-slate-700/90 text-slate-300 hover:border-amber-400/50 hover:text-amber-200'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            {isSuperHost && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? '开启音效' : '静音'}
            className="kpl-cut-sm flex h-8 w-8 items-center justify-center border border-slate-700/90 bg-slate-900/90 text-slate-300 transition hover:border-amber-400/50 hover:text-amber-200 active:scale-95"
          >
            {muted ? (
              <VolumeX className="h-4 w-4 text-slate-500" />
            ) : (
              <Volume2 className="h-4 w-4 text-amber-300" />
            )}
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="kpl-cut-sm gold-cta flex items-center gap-1 px-3 py-2 text-xs font-black transition"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" />
                已复制
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5" />
                复制链接
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
