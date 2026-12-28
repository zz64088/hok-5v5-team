import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, VoicePeerState, VoiceSignalPayload } from '../types';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.qq.com:3478' },
  { urls: 'stun:stun.miwifi.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

interface PeerEntry {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement | null;
  pendingIce: RTCIceCandidateInit[];
  remoteAnalyser: AnalyserNode | null;
  remoteSource: MediaStreamAudioSourceNode | null;
}

interface UseVoiceChatOptions {
  clientId: string;
  selfPeerId: string;
  voicePeers: VoicePeerState[];
  sendMessage: (msg: ClientMessage) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

export function useVoiceChat({
  clientId,
  selfPeerId,
  voicePeers,
  sendMessage,
  onToast,
}: UseVoiceChatOptions) {
  const [micOn, setMicOn] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [speakingPeerIds, setSpeakingPeerIds] = useState<string[]>([]);

  const micOnRef = useRef(false);
  const speakerOnRef = useRef(false);
  const selfPeerIdRef = useRef(selfPeerId);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const meterCtxRef = useRef<AudioContext | null>(null);
  const localAnalyserRef = useRef<AnalyserNode | null>(null);
  const localSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);

  micOnRef.current = micOn;
  speakerOnRef.current = speakerOn;
  selfPeerIdRef.current = selfPeerId;

  const ensureMeterContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!meterCtxRef.current) {
      try {
        meterCtxRef.current = new Ctx();
      } catch {
        return null;
      }
    }
    if (meterCtxRef.current.state === 'suspended') {
      meterCtxRef.current.resume().catch(() => {});
    }
    return meterCtxRef.current;
  }, []);

  const closePeer = useCallback((peerId: string) => {
    const entry = peersRef.current.get(peerId);
    if (!entry) return;
    peersRef.current.delete(peerId);
    try {
      entry.remoteSource?.disconnect();
      entry.remoteAnalyser?.disconnect();
    } catch {
      // ignore
    }
    if (entry.audioEl) {
      entry.audioEl.pause();
      entry.audioEl.srcObject = null;
      entry.audioEl.remove();
    }
    try {
      entry.pc.onicecandidate = null;
      entry.pc.ontrack = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.close();
    } catch {
      // ignore
    }
  }, []);

  const closeAllPeers = useCallback(() => {
    for (const pid of [...peersRef.current.keys()]) {
      closePeer(pid);
    }
  }, [closePeer]);

  const stopLocalMic = useCallback(() => {
    try {
      localSourceRef.current?.disconnect();
      localAnalyserRef.current?.disconnect();
    } catch {
      // ignore
    }
    localSourceRef.current = null;
    localAnalyserRef.current = null;

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
  }, []);

  const createPeerConnection = useCallback(
    (remotePeerId: string): PeerEntry => {
      const existing = peersRef.current.get(remotePeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const entry: PeerEntry = {
        pc,
        audioEl: null,
        pendingIce: [],
        remoteAnalyser: null,
        remoteSource: null,
      };
      peersRef.current.set(remotePeerId, entry);

      // 若本端已开麦，附上麦克风音轨；否则仅设置 recvonly 以便接收远端音频
      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getAudioTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      } else {
        try {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        } catch {
          // 兼容旧版浏览器
        }
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendMessage({
            type: 'VOICE_SIGNAL',
            clientId,
            targetPeerId: remotePeerId,
            signal: {
              kind: 'ice',
              candidate: ev.candidate.candidate,
              sdpMid: ev.candidate.sdpMid,
              sdpMLineIndex: ev.candidate.sdpMLineIndex,
            },
          });
        }
      };

      pc.ontrack = (ev) => {
        const stream = ev.streams[0] || new MediaStream([ev.track]);
        let audio = entry.audioEl;
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          audio.setAttribute('playsinline', 'true');
          audio.style.display = 'none';
          document.body.appendChild(audio);
          entry.audioEl = audio;
        }
        audio.srcObject = stream;
        audio.muted = !speakerOnRef.current;
        if (speakerOnRef.current) {
          audio.play().catch(() => {});
        }

        // 挂载远端音量分析器，用于显示谁正在说话
        const ctx = ensureMeterContext();
        if (ctx && !entry.remoteAnalyser) {
          try {
            const src = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            src.connect(analyser);
            entry.remoteSource = src;
            entry.remoteAnalyser = analyser;
          } catch {
            // ignore
          }
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeer(remotePeerId);
        }
      };

      return entry;
    },
    [clientId, sendMessage, ensureMeterContext, closePeer]
  );

  const sendOfferTo = useCallback(
    async (remotePeerId: string) => {
      const entry = createPeerConnection(remotePeerId);
      try {
        const offer = await entry.pc.createOffer({ offerToReceiveAudio: true });
        await entry.pc.setLocalDescription(offer);
        if (offer.sdp) {
          sendMessage({
            type: 'VOICE_SIGNAL',
            clientId,
            targetPeerId: remotePeerId,
            signal: { kind: 'offer', sdp: offer.sdp },
          });
        }
      } catch {
        // 忽略并发协商中的瞬态错误
      }
    },
    [clientId, createPeerConnection, sendMessage]
  );

  // 接收来自服务端的点对点 WebRTC 信令
  const handleVoiceSignal = useCallback(
    async (fromPeerId: string, signal: VoiceSignalPayload) => {
      if (!micOnRef.current && !speakerOnRef.current) return;
      if (!fromPeerId || fromPeerId === selfPeerIdRef.current) return;

      if (signal.kind === 'offer') {
        const entry = createPeerConnection(fromPeerId);
        try {
          if (entry.pc.signalingState !== 'stable') {
            await Promise.all([
              entry.pc.setLocalDescription({ type: 'rollback' } as RTCSessionDescriptionInit),
              entry.pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp }),
            ]);
          } else {
            await entry.pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
          }
          for (const ice of entry.pendingIce.splice(0)) {
            await entry.pc.addIceCandidate(ice).catch(() => {});
          }
          const answer = await entry.pc.createAnswer();
          await entry.pc.setLocalDescription(answer);
          if (answer.sdp) {
            sendMessage({
              type: 'VOICE_SIGNAL',
              clientId,
              targetPeerId: fromPeerId,
              signal: { kind: 'answer', sdp: answer.sdp },
            });
          }
        } catch {
          // ignore negotiation error
        }
      } else if (signal.kind === 'answer') {
        const entry = peersRef.current.get(fromPeerId);
        if (!entry) return;
        try {
          if (entry.pc.signalingState === 'have-local-offer') {
            await entry.pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
            for (const ice of entry.pendingIce.splice(0)) {
              await entry.pc.addIceCandidate(ice).catch(() => {});
            }
          }
        } catch {
          // ignore
        }
      } else if (signal.kind === 'ice') {
        const entry = peersRef.current.get(fromPeerId);
        if (!entry) return;
        const cand: RTCIceCandidateInit = {
          candidate: signal.candidate,
          sdpMid: signal.sdpMid ?? undefined,
          sdpMLineIndex: signal.sdpMLineIndex ?? undefined,
        };
        if (entry.pc.remoteDescription) {
          await entry.pc.addIceCandidate(cand).catch(() => {});
        } else {
          entry.pendingIce.push(cand);
        }
      }
    },
    [clientId, createPeerConnection, sendMessage]
  );

  // 根据房间内的 voicePeers 列表自动维护 WebRTC 连接
  useEffect(() => {
    if (!selfPeerId) return;

    const activeSelf = micOn || speakerOn;
    if (!activeSelf) {
      closeAllPeers();
      return;
    }

    // 只和需要互通语音的远端建立连接（至少有一端开麦且另一端开听筒）
    const desiredPeerIds = new Set<string>();
    for (const peer of voicePeers) {
      if (peer.peerId === selfPeerId) continue;
      const shouldConnect = (micOn && peer.speakerOn) || (speakerOn && peer.micOn);
      if (shouldConnect) {
        desiredPeerIds.add(peer.peerId);
      }
    }

    // 清理不再需要连接的远端
    for (const existingId of [...peersRef.current.keys()]) {
      if (!desiredPeerIds.has(existingId)) {
        closePeer(existingId);
      }
    }

    // 对尚未连接的远端，按字典序决定由哪一端主动发 Offer（彻底避免双端同时建连碰撞）
    for (const remoteId of desiredPeerIds) {
      if (!peersRef.current.has(remoteId)) {
        if (selfPeerId < remoteId) {
          void sendOfferTo(remoteId);
        } else {
          createPeerConnection(remoteId);
        }
      }
    }
  }, [voicePeers, selfPeerId, micOn, speakerOn, closeAllPeers, closePeer, sendOfferTo, createPeerConnection]);

  // 同步所有远端 <audio> 的听筒静音状态
  useEffect(() => {
    for (const entry of peersRef.current.values()) {
      if (entry.audioEl) {
        entry.audioEl.muted = !speakerOn;
        if (speakerOn) {
          entry.audioEl.play().catch(() => {});
        }
      }
    }
  }, [speakerOn]);

  // 实时说话音量检测（每 180ms 采样一次，显示声波动画）
  useEffect(() => {
    if (!micOn && !speakerOn) {
      setSpeakingPeerIds([]);
      return;
    }

    const buf = new Uint8Array(128);
    const computeLevel = (analyser: AnalyserNode | null): number => {
      if (!analyser) return 0;
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const delta = Math.abs(buf[i] - 128);
        sum += delta;
      }
      return sum / buf.length;
    };

    const timer = window.setInterval(() => {
      const speaking: string[] = [];
      if (micOnRef.current && selfPeerIdRef.current && computeLevel(localAnalyserRef.current) > 4.2) {
        speaking.push(selfPeerIdRef.current);
      }
      if (speakerOnRef.current) {
        for (const [pid, entry] of peersRef.current.entries()) {
          if (computeLevel(entry.remoteAnalyser) > 4.2) {
            speaking.push(pid);
          }
        }
      }
      setSpeakingPeerIds((prev) => {
        if (prev.length === speaking.length && prev.every((id, i) => id === speaking[i])) {
          return prev;
        }
        return speaking;
      });
    }, 180);

    return () => window.clearInterval(timer);
  }, [micOn, speakerOn]);

  // 组件卸载时彻底释放麦克风与 WebRTC 连接
  useEffect(() => {
    return () => {
      stopLocalMic();
      closeAllPeers();
      meterCtxRef.current?.close().catch(() => {});
      meterCtxRef.current = null;
    };
  }, [stopLocalMic, closeAllPeers]);

  // 切换麦克风开关
  const toggleMic = useCallback(async () => {
    if (micBusy) return;

    if (micOnRef.current) {
      stopLocalMic();
      // 重置现有连接让对端立即感知收音停止
      closeAllPeers();
      setMicOn(false);
      sendMessage({
        type: 'VOICE_STATE',
        clientId,
        micOn: false,
        speakerOn: speakerOnRef.current,
      });
      onToast('success', '已关闭麦克风');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      onToast('error', '当前浏览器不支持语音采集（需使用 HTTPS 打开页面）');
      return;
    }

    setMicBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      localStreamRef.current = stream;

      const ctx = ensureMeterContext();
      if (ctx) {
        try {
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          localSourceRef.current = src;
          localAnalyserRef.current = analyser;
        } catch {
          // ignore
        }
      }

      // 开麦时默认同步打开听筒，方便正常对话
      const nextSpeaker = true;
      closeAllPeers();
      setMicOn(true);
      setSpeakerOn(nextSpeaker);
      sendMessage({
        type: 'VOICE_STATE',
        clientId,
        micOn: true,
        speakerOn: nextSpeaker,
      });
      // 对房间内已开启听筒的成员主动发起一次重协商 Offer，避免对端保留旧 recvonly 连接
      for (const peer of voicePeers) {
        if (peer.peerId !== selfPeerIdRef.current && peer.speakerOn) {
          void sendOfferTo(peer.peerId);
        }
      }
      onToast('success', '全员麦克风与听筒已开启');
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        onToast('error', '未授予麦克风权限，请在浏览器设置中允许麦克风');
      } else if (name === 'NotFoundError') {
        onToast('error', '未检测到可用麦克风设备');
      } else {
        onToast('error', '开启麦克风失败，请确认使用 HTTPS 且设备有麦克风');
      }
    } finally {
      setMicBusy(false);
    }
  }, [
    micBusy,
    stopLocalMic,
    closeAllPeers,
    sendMessage,
    clientId,
    onToast,
    ensureMeterContext,
    voicePeers,
    sendOfferTo,
  ]);

  // 切换听筒开关
  const toggleSpeaker = useCallback(() => {
    const nextSpeaker = !speakerOnRef.current;
    ensureMeterContext();

    if (!nextSpeaker && micOnRef.current) {
      // 关闭听筒时保留单独可关或同时关闭，这里仅关闭听筒，不强行关麦（或提示）
      setSpeakerOn(false);
      sendMessage({
        type: 'VOICE_STATE',
        clientId,
        micOn: micOnRef.current,
        speakerOn: false,
      });
      onToast('success', '已关闭听筒（不再收听他人语音）');
      return;
    }

    setSpeakerOn(nextSpeaker);
    sendMessage({
      type: 'VOICE_STATE',
      clientId,
      micOn: micOnRef.current,
      speakerOn: nextSpeaker,
    });
    onToast('success', nextSpeaker ? '听筒已开启，可收听全员公共语音' : '已关闭听筒');
  }, [ensureMeterContext, sendMessage, clientId, onToast]);

  return {
    micOn,
    speakerOn,
    micBusy,
    speakingPeerIds,
    toggleMic,
    toggleSpeaker,
    handleVoiceSignal,
  };
}
