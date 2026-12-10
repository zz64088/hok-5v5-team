import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Crown, Radio, Shield, Sparkles, Swords, Users } from 'lucide-react';
import { getSavedNickname } from '../hooks/useRoomSocket';
import type { WechatUser } from '../hooks/useWechatAuth';
import { KplDivider, KplHonorCrest } from './KplCrest';
import { PlayerAvatar } from './PlayerAvatar';

interface HomeViewProps {
  connected: boolean;
  wxUser: WechatUser | null;
  wechatEnabled: boolean;
  onStartWechatAuth: () => void;
  onCreateRoom: (name: string) => void;
  onJoinRoomByCode: (roomId: string) => void;
}

export function HomeView({
  connected,
  wxUser,
  wechatEnabled,
  onStartWechatAuth,
  onCreateRoom,
  onJoinRoomByCode,
}: HomeViewProps) {
  const [nickname, setNickname] = useState<string>(() => getSavedNickname());
  const [roomCode, setRoomCode] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const touchedRef = useRef(false);

  useEffect(() => {
    if (wxUser?.nickname && !touchedRef.current) {
      setNickname(wxUser.nickname);
    }
  }, [wxUser]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nickname.trim();
    if (!trimmed) {
      setFormError('请先输入你的召唤师昵称');
      return;
    }
    if ([...trimmed].length > 12) {
      setFormError('昵称最多 12 个字符');
      return;
    }
    setFormError('');
    onCreateRoom(trimmed);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const code = roomCode.trim().toUpperCase();
    if (code.length < 4) {
      setFormError('请输入正确的 6 位房间号');
      return;
    }
    setFormError('');
    onJoinRoomByCode(code);
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-between px-4 py-5">
      <div className="space-y-5">
        {/* 顶部赛事风格状态条 */}
        <div className="kpl-cut-sm flex items-center justify-between border border-amber-400/30 bg-[#0B1222]/90 px-3.5 py-2 text-[11px] font-bold tracking-wider">
          <span className="flex items-center gap-1.5 text-amber-300">
            <Radio
              className={`h-3 w-3 ${connected ? 'text-emerald-400' : 'animate-pulse text-amber-400'}`}
            />
            王者峡谷 · 5V5 实时内战系统
          </span>
          <span className="font-mono text-[10px] text-slate-400">
            {connected ? 'LIVE SYNC' : 'CONNECTING'}
          </span>
        </div>

        {/* 英雄主视觉徽章区 */}
        <header className="kpl-cut relative overflow-hidden border border-amber-400/35 bg-gradient-to-b from-[#131F3A] via-[#0B1224] to-[#070C17] px-5 py-6 text-center shadow-2xl">
          <div className="pointer-events-none absolute -top-14 left-1/2 h-32 w-64 -translate-x-1/2 rounded-full bg-amber-400/20 blur-2xl" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-300 to-transparent" />

          <div className="relative mx-auto mb-3 flex items-center justify-center">
            <KplHonorCrest className="h-14 w-14 drop-shadow-[0_0_16px_rgba(230,190,83,0.45)]" />
          </div>

          <h1 className="kpl-gold-text text-2xl font-black italic tracking-wider">
            王者 5V5 内战
          </h1>
          <p className="mt-1.5 text-xs font-medium text-slate-300">
            欢迎来到王者荣耀 · 微信群实时抽签台
          </p>

          <KplDivider className="mx-auto mt-4 max-w-[220px]" />

          <div className="mt-3 flex items-center justify-center gap-4 text-[11px] text-slate-400">
            <span className="text-sky-300">蓝色方 5 人</span>
            <span className="font-black italic text-amber-300">VS</span>
            <span className="text-rose-300">红色方 5 人</span>
          </div>
        </header>

        {formError && (
          <div className="kpl-cut-sm border border-rose-500/50 bg-rose-950/75 px-3.5 py-2.5 text-center text-xs font-semibold text-rose-200">
            {formError}
          </div>
        )}

        {/* 主卡：创建内战房间 */}
        <form
          onSubmit={handleCreate}
          className="kpl-cut gold-border-glow relative border bg-[#0E162B]/95 p-5 shadow-xl backdrop-blur"
        >
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="kpl-cut-sm flex h-9 w-9 items-center justify-center border border-amber-400/40 bg-amber-400/15 text-amber-300">
                <Crown className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-extrabold tracking-wide text-slate-100">
                  创建新房间
                </h2>
                <p className="text-[11px] text-slate-400">生成专属邀请链接丢进微信群</p>
              </div>
            </div>
            <span className="kpl-cut-sm border border-amber-400/40 bg-amber-400/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-200">
              房主
            </span>
          </div>

          {wxUser && (
            <div className="kpl-cut-sm mb-3 flex items-center justify-between border border-emerald-400/35 bg-emerald-950/30 px-3 py-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <PlayerAvatar name={wxUser.nickname} avatar={wxUser.avatar} size="md" tone="gold" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-slate-100">{wxUser.nickname}</p>
                  <p className="flex items-center gap-1 text-[10px] text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    微信已授权头像与昵称
                  </p>
                </div>
              </div>
            </div>
          )}

          {wechatEnabled && !wxUser && (
            <button
              type="button"
              onClick={onStartWechatAuth}
              className="kpl-cut-sm mb-3 flex w-full items-center justify-center gap-1.5 border border-emerald-400/45 bg-emerald-500/15 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25 active:scale-95"
            >
              <Sparkles className="h-3.5 w-3.5" />
              微信一键授权头像昵称
            </button>
          )}

          <label className="block text-xs font-semibold text-slate-300">召唤师昵称</label>
          <input
            type="text"
            maxLength={12}
            value={nickname}
            onChange={(e) => {
              touchedRef.current = true;
              setNickname(e.target.value);
            }}
            placeholder="例如：国服露娜、对抗路战神"
            className="kpl-cut-sm mt-1.5 w-full border border-slate-700/90 bg-[#070C17] px-3.5 py-3 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-amber-400/80"
          />

          <button
            type="submit"
            disabled={!connected}
            className="kpl-cut gold-cta kpl-sweep mt-4 flex w-full items-center justify-center gap-2 py-3.5 text-sm font-black tracking-wider transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Swords className="h-4 w-4" />
            {connected ? '创建房间并生成链接' : '正在连接实时服务器...'}
          </button>
        </form>

        {/* 次卡：加入已有房间 */}
        <form
          onSubmit={handleJoin}
          className="kpl-cut border border-slate-800 bg-[#0B1324]/90 p-4 shadow-lg"
        >
          <div className="mb-3 flex items-center gap-2">
            <div className="kpl-cut-sm flex h-8 w-8 items-center justify-center border border-sky-400/35 bg-sky-500/15 text-sky-300">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100">凭房间号进场</h2>
              <p className="text-[11px] text-slate-400">输入群友发来的 6 位对战房间码</p>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              maxLength={6}
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="房间号如 K8M3P2"
              className="kpl-cut-sm min-w-0 flex-1 border border-slate-700/90 bg-[#070C17] px-3.5 py-2.5 font-mono text-sm font-bold uppercase tracking-widest text-amber-200 placeholder-slate-500 placeholder:font-sans placeholder:tracking-normal placeholder:font-normal outline-none transition focus:border-sky-400/75"
            />
            <button
              type="submit"
              disabled={!connected}
              className="kpl-cut-sm shrink-0 border border-sky-400/45 bg-sky-500/20 px-4 py-2.5 text-sm font-bold text-sky-200 transition hover:bg-sky-500/30 active:scale-95 disabled:opacity-50"
            >
              进入房间
            </button>
          </div>
        </form>
      </div>

      {/* 底部规则说明 */}
      <footer className="mt-5 flex items-center justify-center gap-2 text-[11px] text-slate-500">
        <Shield className="h-3.5 w-3.5 text-amber-400/70" />
        <span>严格 10 人满员抽签 · 全员同步翻牌分队</span>
      </footer>
    </div>
  );
}
