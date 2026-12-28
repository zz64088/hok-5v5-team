import { useState } from 'react';
import {
  Check,
  Headphones,
  HeadphoneOff,
  KeyRound,
  Link2,
  Mic,
  MicOff,
  Radio,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ConnectionStatus } from '../hooks/useRoomSocket';
import type { RoomState } from '../types';
import { KplHonorCrest } from './KplCrest';

interface RoomHeaderProps {
  room: RoomState;
  connectionStatus: ConnectionStatus;
  muted: boolean;
  micOn: boolean;
  speakerOn: boolean;
  micBusy: boolean;
  micLevel: number;
  speakingPeerIds: string[];
  onToggleMute: () => void;
  onToggleMic: () => void;
  onToggleSpeaker: () => void;
  onOpenHostAuth: () => void;
  onCopyInvite: (success: boolean) => void;
}

export function RoomHeader({
  room,
  connectionStatus,
  muted,
  micOn,
  speakerOn,
  micBusy,
  micLevel,
  speakingPeerIds,
  onToggleMute,
  onToggleMic,
  onToggleSpeaker,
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
  const voicePeers = room.voicePeers ?? [];
  const micActiveCount = voicePeers.filter((p) => p.micOn).length;
  const speakingNames = speakingPeerIds
    .map((pid) => room.players.find((p) => p.id === pid)?.name || '场内观众')
    .slice(0, 2);

  return (
    <header className="sticky top-0 z-30 border-b border-amber-400/30 bg-[#060A15]/95 shadow-[0_6px_24px_rgba(0,0,0,0.55)] backdrop-blur-md">
      {/* 职业赛事转播三色激光光条 */}
      <div className="h-[2px] w-full bg-gradient-to-r from-sky-400 via-amber-300 to-rose-400" />

      <div className="mx-auto max-w-md px-3.5 py-2">
        {/* 第一行：赛场标题 + 口令 / 音效 / 邀请 */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <KplHonorCrest className="h-8 w-8 shrink-0 drop-shadow-[0_0_10px_rgba(245,200,82,0.45)]" />

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="kpl-gold-text truncate text-sm font-black italic tracking-wide">
                  王者 5V5 峡谷赛场
                </h1>
                <span
                  className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-black ${
                    isFull
                      ? 'border border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                      : 'border border-sky-400/35 bg-sky-500/15 text-sky-200'
                  }`}
                >
                  {room.players.length}/{room.maxPlayers}
                </span>
              </div>

              <div className="mt-0.5 flex items-center gap-2.5 text-[10px] font-semibold text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3 w-3 text-sky-400" />
                  场内 {room.onlineCount} 人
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

          {/* 钥匙图标外观对所有角色完全统一（极致防肩窥） */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenHostAuth}
              title="房主口令"
              aria-label="房主口令"
              className="kpl-cut-sm flex h-8 w-8 items-center justify-center border border-slate-700/90 bg-slate-900/90 text-slate-300 transition hover:border-amber-400/50 hover:text-amber-200 active:scale-95"
            >
              <KeyRound className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              title={muted ? '开启赛事音效' : '静音赛事音效'}
              aria-label={muted ? '开启赛事音效' : '静音赛事音效'}
              className={`kpl-cut-sm flex h-8 w-8 items-center justify-center border bg-slate-900/90 transition active:scale-95 ${
                muted
                  ? 'border-slate-700/90 text-slate-500'
                  : 'border-amber-400/50 text-amber-300 hover:border-amber-300'
              }`}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={handleCopy}
              className="kpl-cut-sm gold-cta flex items-center gap-1 px-2.5 py-2 text-xs font-black transition"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  已复制
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  邀请
                </>
              )}
            </button>
          </div>
        </div>

        {/* 第二行：全员公共语音频道控制条（听筒 + 麦克风开关） */}
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-1.5">
          <div className="flex min-w-0 items-center gap-1.5 text-[10px]">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                speakingNames.length > 0
                  ? 'animate-ping bg-emerald-400'
                  : micActiveCount > 0 || speakerOn
                    ? 'bg-emerald-400'
                    : 'bg-slate-600'
              }`}
            />
            {speakingNames.length > 0 ? (
              <span className="truncate font-bold text-emerald-300">
                正在说话：{speakingNames.join('、')}
              </span>
            ) : micActiveCount > 0 ? (
              <span className="truncate font-semibold text-sky-200">
                全员语音频道 · {micActiveCount} 人已开麦
                {!speakerOn ? '（点听筒收听）' : ''}
              </span>
            ) : speakerOn ? (
              <span className="truncate font-medium text-emerald-200/90">
                听筒已开 · 等待队友开麦
              </span>
            ) : (
              <span className="truncate text-slate-400">
                全员公共麦 · 点听筒或麦克风加入语音
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              role="switch"
              aria-checked={speakerOn}
              onClick={onToggleSpeaker}
              className={`kpl-cut-sm inline-flex items-center gap-1 border px-2 py-1 text-[10px] font-extrabold transition active:scale-95 ${
                speakerOn
                  ? 'border-sky-400/70 bg-sky-500/20 text-sky-100 shadow-[0_0_10px_rgba(56,189,248,0.22)]'
                  : 'border-slate-700/90 bg-slate-900/90 text-slate-400 hover:border-slate-500 hover:text-slate-200'
              }`}
            >
              {speakerOn ? (
                <Headphones className="h-3 w-3 text-sky-300" />
              ) : (
                <HeadphoneOff className="h-3 w-3" />
              )}
              <span>听筒{speakerOn ? '开' : '关'}</span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={micOn}
              disabled={micBusy}
              onClick={onToggleMic}
              className={`kpl-cut-sm inline-flex items-center gap-1 border px-2 py-1 text-[10px] font-extrabold transition active:scale-95 disabled:opacity-50 ${
                micOn
                  ? 'border-emerald-400/75 bg-emerald-500/20 text-emerald-100 shadow-[0_0_10px_rgba(52,211,153,0.25)]'
                  : 'border-slate-700/90 bg-slate-900/90 text-slate-400 hover:border-slate-500 hover:text-slate-200'
              }`}
            >
              {micOn ? (
                <Mic className="h-3 w-3 text-emerald-300" />
              ) : (
                <MicOff className="h-3 w-3" />
              )}
              <span>{micBusy ? '开启中' : micOn ? '麦开' : '麦关'}</span>
              {micOn && (
                <span className="ml-0.5 flex h-2.5 items-end gap-[1.5px]" aria-hidden="true">
                  {[12, 32, 56, 80].map((th, i) => (
                    <span
                      key={th}
                      style={{ height: `${35 + i * 20}%` }}
                      className={`w-[2px] rounded-full transition-colors ${
                        micLevel >= th ? 'bg-emerald-300' : 'bg-emerald-950/80'
                      }`}
                    />
                  ))}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
