import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage } from '../types';
import type { ConnectionStatus } from './useRoomSocket';

const TARGET_SAMPLE_RATE = 16000;
const BASE_VAD_THRESHOLD = 0.012;
const VAD_HANGOVER_MS = 300;
const JITTER_BUFFER_SEC = 0.065;
const SPEAKING_HOLD_MS = 380;
const REMOTE_DUCKING_WINDOW_MS = 420;
const HOWLING_COOLDOWN_MS = 900;

// 标准 ITU-T G.711 μ-law 编码：将 [-1, 1] Float32 压缩为 1 字节
function encodeMuLawSample(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  let pcm = Math.round(clamped * 32767);
  let sign = 0;
  if (pcm < 0) {
    sign = 0x80;
    pcm = -pcm;
  }
  if (pcm > 32635) pcm = 32635;
  pcm += 0x84;

  let exponent = 7;
  for (let expMask = 0x4000; (pcm & expMask) === 0 && exponent > 0; expMask >>= 1) {
    exponent--;
  }
  const mantissa = (pcm >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

// 预计算 256 项 G.711 μ-law 解码查找表
const MULAW_DECODE_TABLE = (() => {
  const table = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const mu = (~i) & 0xff;
    const sign = mu & 0x80;
    const exponent = (mu >> 4) & 0x07;
    const mantissa = mu & 0x0f;
    let t = ((mantissa << 3) + 0x84) << exponent;
    t -= 0x84;
    table[i] = (sign !== 0 ? -t : t) / 32768;
  }
  return table;
})();

function downsampleLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

/**
 * 轻量软件 DSP 啸叫检测：
 * 近距离两台手机外放形成声学正反馈时，波形呈现「高能量 + 低波峰因数（近似单频纯音）+ 集中高频过零率」。
 */
function detectHowlingRisk(samples: Float32Array, sampleRate: number, rms: number, peak: number): boolean {
  if (rms < 0.14 || peak < 0.25) return false;
  // 纯正弦波波峰因数约 1.414，正常人声通常 > 2.6；低于 1.95 高度疑似纯音啸叫/削波炸麦
  const crestFactor = peak / Math.max(1e-6, rms);
  if (crestFactor > 2.05) return false;

  // 估算主频（过零率法）：啸叫通常集中在 500Hz ~ 3800Hz
  let zeroCrossings = 0;
  for (let i = 1; i < samples.length; i++) {
    if ((samples[i - 1] >= 0 && samples[i] < 0) || (samples[i - 1] < 0 && samples[i] >= 0)) {
      zeroCrossings++;
    }
  }
  const estFreq = (zeroCrossings * sampleRate) / (2 * samples.length);
  return estFreq >= 450 && estFreq <= 3900;
}

function createAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    return new Ctx();
  } catch {
    return null;
  }
}

function primeSilentFrame(ctx: AudioContext): void {
  try {
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // ignore
  }
}

const textDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;

interface UseVoiceChatOptions {
  clientId: string;
  selfPeerId: string;
  connectionStatus: ConnectionStatus;
  sendMessage: (msg: ClientMessage) => void;
  sendBinary: (data: ArrayBuffer | Uint8Array) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

/**
 * 专业降噪 + 防近距离啸叫炸麦实时语音引擎：
 * 1. 硬件 AEC 回声消除 + NS 降噪 + AGC 自动增益；
 * 2. 采集侧：120Hz 高通（切喷麦/空调嗡声）+ 3.6kHz 低通（切嘶嘶底噪与高频啸叫源）+ 硬限幅压限器；
 * 3. 软件 DSP：自适应底噪跟踪噪声门、远端播音反回声压制（防双机近距离循环啸叫）、纯音啸叫自动掐断与软限幅防炸麦；
 * 4. 播音侧：人声带通 + 硬限幅器防刺耳 + 65ms 抗抖动多人混音。
 */
export function useVoiceChat({
  clientId,
  selfPeerId,
  connectionStatus,
  sendMessage,
  sendBinary,
  onToast,
}: UseVoiceChatOptions) {
  const [micOn, setMicOn] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [speakingPeerIds, setSpeakingPeerIds] = useState<string[]>([]);

  const micOnRef = useRef(false);
  const speakerOnRef = useRef(false);
  const selfPeerIdRef = useRef(selfPeerId);

  const playCtxRef = useRef<AudioContext | null>(null);
  const playInputNodeRef = useRef<GainNode | null>(null);
  const peerScheduleRef = useRef<Map<string, number>>(new Map());
  const speakingUntilRef = useRef<Map<string, number>>(new Map());
  // 记录远端语音最近活跃时间，用于双机近距离时的自动反回声压制（Ducking）
  const lastRemotePlaybackMsRef = useRef<number>(0);

  const captureStreamRef = useRef<MediaStream | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const captureNodesRef = useRef<AudioNode[]>([]);
  const captureProcessorRef = useRef<ScriptProcessorNode | null>(null);

  // 软件 DSP 动态状态
  const noiseFloorRef = useRef<number>(0.005);
  const lastVoiceActiveMsRef = useRef<number>(0);
  const prevGateOpenRef = useRef<boolean>(false);
  const howlingStreakRef = useRef<number>(0);
  const howlingSuppressedUntilRef = useRef<number>(0);

  micOnRef.current = micOn;
  speakerOnRef.current = speakerOn;
  selfPeerIdRef.current = selfPeerId;

  const ensurePlaybackEngine = useCallback((): {
    ctx: AudioContext;
    input: GainNode;
  } | null => {
    if (!playCtxRef.current) {
      const ctx = createAudioCtx();
      if (!ctx) return null;

      // 播音侧人声净化 + 防炸麦砖墙限幅管线
      const inputGain = ctx.createGain();
      inputGain.gain.setValueAtTime(0.88, ctx.currentTime);

      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.setValueAtTime(120, ctx.currentTime);
      highpass.Q.setValueAtTime(0.707, ctx.currentTime);

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(3600, ctx.currentTime);
      lowpass.Q.setValueAtTime(0.707, ctx.currentTime);

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.setValueAtTime(-12, ctx.currentTime);
      limiter.knee.setValueAtTime(8, ctx.currentTime);
      limiter.ratio.setValueAtTime(16, ctx.currentTime);
      limiter.attack.setValueAtTime(0.001, ctx.currentTime);
      limiter.release.setValueAtTime(0.12, ctx.currentTime);

      const safetyOut = ctx.createGain();
      safetyOut.gain.setValueAtTime(0.92, ctx.currentTime);

      inputGain.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(limiter);
      limiter.connect(safetyOut);
      safetyOut.connect(ctx.destination);

      playCtxRef.current = ctx;
      playInputNodeRef.current = inputGain;
    }

    const ctx = playCtxRef.current;
    const input = playInputNodeRef.current;
    if (!ctx || !input) return null;

    if (ctx.state !== 'running') {
      ctx
        .resume()
        .then(() => primeSilentFrame(ctx))
        .catch(() => {});
    }
    return { ctx, input };
  }, []);

  const stopCapture = useCallback(() => {
    try {
      if (captureProcessorRef.current) {
        captureProcessorRef.current.onaudioprocess = null;
      }
      for (const node of captureNodesRef.current) {
        try {
          node.disconnect();
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
    captureNodesRef.current = [];
    captureProcessorRef.current = null;
    prevGateOpenRef.current = false;
    howlingStreakRef.current = 0;
    howlingSuppressedUntilRef.current = 0;
    noiseFloorRef.current = 0.005;

    if (captureCtxRef.current) {
      captureCtxRef.current.close().catch(() => {});
      captureCtxRef.current = null;
    }
    if (captureStreamRef.current) {
      for (const track of captureStreamRef.current.getTracks()) {
        track.stop();
      }
      captureStreamRef.current = null;
    }
    setMicLevel(0);
  }, []);

  // WebSocket 重连后自动向服务端重同步麦/听筒状态
  useEffect(() => {
    if (connectionStatus === 'connected' && (micOnRef.current || speakerOnRef.current)) {
      sendMessage({
        type: 'VOICE_STATE',
        clientId,
        micOn: micOnRef.current,
        speakerOn: speakerOnRef.current,
      });
    }
  }, [connectionStatus, clientId, sendMessage]);

  // 定时刷新当前正在说话成员列表
  useEffect(() => {
    if (!micOn && !speakerOn) {
      speakingUntilRef.current.clear();
      setSpeakingPeerIds([]);
      return;
    }

    const timer = window.setInterval(() => {
      const now = Date.now();
      const active: string[] = [];
      for (const [pid, until] of speakingUntilRef.current.entries()) {
        if (until > now) {
          active.push(pid);
        } else {
          speakingUntilRef.current.delete(pid);
        }
      }
      active.sort();
      setSpeakingPeerIds((prev) => {
        if (prev.length === active.length && prev.every((v, i) => v === active[i])) {
          return prev;
        }
        return active;
      });
    }, 150);

    return () => window.clearInterval(timer);
  }, [micOn, speakerOn]);

  useEffect(() => {
    return () => {
      stopCapture();
      peerScheduleRef.current.clear();
      if (playCtxRef.current) {
        playCtxRef.current.close().catch(() => {});
        playCtxRef.current = null;
      }
      playInputNodeRef.current = null;
    };
  }, [stopCapture]);

  // 接收并混音播放远端 "V2" 二进制语音帧
  const handleBinaryVoiceFrame = useCallback(
    (buffer: ArrayBuffer) => {
      if (!speakerOnRef.current) return;
      const bytes = new Uint8Array(buffer);
      if (bytes.length < 14 || bytes[0] !== 0x56 || bytes[1] !== 0x32) return;

      const idLen = bytes[2];
      const headerEnd = 3 + idLen + 2;
      if (idLen === 0 || bytes.length <= headerEnd) return;

      const idBytes = bytes.subarray(3, 3 + idLen);
      const fromPeerId = textDecoder
        ? textDecoder.decode(idBytes)
        : String.fromCharCode(...idBytes);

      if (!fromPeerId || fromPeerId === selfPeerIdRef.current) return;

      const sampleRate = bytes[3 + idLen] | (bytes[3 + idLen + 1] << 8);
      if (sampleRate < 8000 || sampleRate > 48000) return;

      const payloadLen = bytes.length - headerEnd;
      if (payloadLen <= 0) return;

      const engine = ensurePlaybackEngine();
      if (!engine) return;
      const { ctx, input } = engine;
      if (ctx.state !== 'running') return;

      const nowMs = Date.now();
      speakingUntilRef.current.set(fromPeerId, nowMs + SPEAKING_HOLD_MS);
      // 告知本地采集链路：当前扬声器正在播放队友声音，启动近距离反回声压制
      lastRemotePlaybackMsRef.current = nowMs;

      try {
        const audioBuf = ctx.createBuffer(1, payloadLen, sampleRate);
        const channel = audioBuf.getChannelData(0);
        // 接收端再做一次极轻的柔和软限幅，彻底杜绝异常数据包刺耳爆音
        for (let i = 0; i < payloadLen; i++) {
          const s = MULAW_DECODE_TABLE[bytes[headerEnd + i]];
          channel[i] = Math.tanh(s * 1.05) * 0.9;
        }

        const now = ctx.currentTime;
        let startAt = peerScheduleRef.current.get(fromPeerId) ?? 0;
        if (startAt < now + 0.005 || startAt > now + 0.35) {
          startAt = now + JITTER_BUFFER_SEC;
        }

        const src = ctx.createBufferSource();
        src.buffer = audioBuf;
        src.connect(input);
        src.start(startAt);

        peerScheduleRef.current.set(fromPeerId, startAt + audioBuf.duration);
      } catch {
        // ignore decode glitch
      }
    },
    [ensurePlaybackEngine]
  );

  // 开启 / 关闭麦克风
  const toggleMic = useCallback(async () => {
    if (micBusy) return;

    if (micOnRef.current) {
      stopCapture();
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
      onToast('error', '当前环境不支持麦克风采集（请通过 HTTPS 链接打开）');
      return;
    }

    ensurePlaybackEngine();

    setMicBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });

      const captureCtx = createAudioCtx();
      if (!captureCtx) {
        for (const t of stream.getTracks()) t.stop();
        onToast('error', '当前浏览器音频引擎初始化失败');
        return;
      }
      if (captureCtx.state !== 'running') {
        await captureCtx.resume().catch(() => {});
      }

      // 构建采集侧硬件级人声降噪 + 防炸麦滤波链：
      // Source -> Highpass(125Hz) -> Lowpass(3600Hz) -> Limiter(-18dB, 12:1) -> ScriptProcessor -> ZeroGain -> Destination
      const source = captureCtx.createMediaStreamSource(stream);

      const highpass = captureCtx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.setValueAtTime(125, captureCtx.currentTime);
      highpass.Q.setValueAtTime(0.707, captureCtx.currentTime);

      const lowpass = captureCtx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(3600, captureCtx.currentTime);
      lowpass.Q.setValueAtTime(0.707, captureCtx.currentTime);

      const preLimiter = captureCtx.createDynamicsCompressor();
      preLimiter.threshold.setValueAtTime(-18, captureCtx.currentTime);
      preLimiter.knee.setValueAtTime(10, captureCtx.currentTime);
      preLimiter.ratio.setValueAtTime(12, captureCtx.currentTime);
      preLimiter.attack.setValueAtTime(0.002, captureCtx.currentTime);
      preLimiter.release.setValueAtTime(0.14, captureCtx.currentTime);

      const processor = captureCtx.createScriptProcessor(2048, 1, 1);
      const zeroGain = captureCtx.createGain();
      zeroGain.gain.setValueAtTime(0, captureCtx.currentTime);

      const inputRate = captureCtx.sampleRate || 48000;
      let uiThrottleCounter = 0;

      processor.onaudioprocess = (ev) => {
        if (!micOnRef.current) return;
        const rawInput = ev.inputBuffer.getChannelData(0);

        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < rawInput.length; i++) {
          const v = rawInput[i];
          const av = Math.abs(v);
          if (av > peak) peak = av;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / rawInput.length);
        const now = Date.now();

        // 1. 检测是否正在播放队友声音（双机靠太近时的反回声门控 Ducking）
        const remoteSpeakingNow =
          speakerOnRef.current && now - lastRemotePlaybackMsRef.current < REMOTE_DUCKING_WINDOW_MS;

        // 2. 自适应背景底噪跟踪（仅在安静/未说话时段平滑更新，过滤空调风扇/饭桌杂音）
        const baseFloor = noiseFloorRef.current;
        const currentThreshold = Math.max(
          BASE_VAD_THRESHOLD,
          baseFloor * (remoteSpeakingNow ? 3.8 : 2.3)
        );
        if (rms < currentThreshold * 1.15) {
          noiseFloorRef.current = Math.min(0.055, baseFloor * 0.94 + rms * 0.06);
        }

        // 3. 近距离尖锐纯音啸叫侦测与自动掐断
        const howlingNow = detectHowlingRisk(rawInput, inputRate, rms, peak);
        if (howlingNow) {
          howlingStreakRef.current += 1;
          if (howlingStreakRef.current >= 2) {
            howlingSuppressedUntilRef.current = now + HOWLING_COOLDOWN_MS;
          }
        } else {
          howlingStreakRef.current = Math.max(0, howlingStreakRef.current - 1);
        }
        const inHowlingSuppress = now < howlingSuppressedUntilRef.current;

        uiThrottleCounter += 1;
        if (uiThrottleCounter % 2 === 0) {
          const displayLevel = inHowlingSuppress
            ? 8
            : rms < currentThreshold * 0.7
              ? 0
              : Math.min(100, Math.round(rms * 380));
          setMicLevel(displayLevel);
        }

        // 如果检测到声学正反馈啸叫，立即掐断该帧上行，彻底防止全场炸麦！
        if (inHowlingSuppress) {
          prevGateOpenRef.current = false;
          return;
        }

        const voiceDetected = rms >= currentThreshold;
        if (voiceDetected) {
          lastVoiceActiveMsRef.current = now;
          if (selfPeerIdRef.current) {
            speakingUntilRef.current.set(selfPeerIdRef.current, now + SPEAKING_HOLD_MS);
          }
        }

        const gateOpen = now - lastVoiceActiveMsRef.current <= VAD_HANGOVER_MS;
        if (!gateOpen) {
          prevGateOpenRef.current = false;
          return;
        }

        const downsampled = downsampleLinear(rawInput, inputRate, TARGET_SAMPLE_RATE);
        const len = downsampled.length;

        // 双机近距离时自动柔化上行增益，配合软限幅 Math.tanh 杜绝削波炸麦
        const txGain = remoteSpeakingNow ? 0.58 : 0.92;
        const fadeLen = Math.min(80, Math.floor(len / 4)); // ~5ms 柔和包络防开关爆破音
        const justOpened = !prevGateOpenRef.current;
        const closingTail = !voiceDetected && now - lastVoiceActiveMsRef.current > VAD_HANGOVER_MS - 70;
        prevGateOpenRef.current = true;

        const frame = new Uint8Array(4 + len);
        frame[0] = 0x56; // 'V'
        frame[1] = 0x31; // '1'
        frame[2] = TARGET_SAMPLE_RATE & 0xff;
        frame[3] = (TARGET_SAMPLE_RATE >> 8) & 0xff;

        for (let i = 0; i < len; i++) {
          let s = downsampled[i] * txGain;
          // 轻度软噪声抑制（对接近底噪的极微弱电平做平滑衰减）
          if (Math.abs(s) < baseFloor * 0.9) {
            s *= 0.25;
          }
          // 温暖软限幅，最大输出幅度物理封顶，绝不炸麦
          s = Math.tanh(s * 1.1) * 0.84;

          if (justOpened && i < fadeLen) {
            s *= i / fadeLen;
          } else if (closingTail && i >= len - fadeLen) {
            s *= (len - 1 - i) / fadeLen;
          }

          frame[4 + i] = encodeMuLawSample(s);
        }
        sendBinary(frame);
      };

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(preLimiter);
      preLimiter.connect(processor);
      processor.connect(zeroGain);
      zeroGain.connect(captureCtx.destination);

      captureStreamRef.current = stream;
      captureCtxRef.current = captureCtx;
      captureProcessorRef.current = processor;
      captureNodesRef.current = [source, highpass, lowpass, preLimiter, processor, zeroGain];

      micOnRef.current = true;
      speakerOnRef.current = true;
      setMicOn(true);
      setSpeakerOn(true);
      sendMessage({
        type: 'VOICE_STATE',
        clientId,
        micOn: true,
        speakerOn: true,
      });
      onToast('success', '麦克风已开启（已启用降噪与防啸叫保护）');
    } catch (err) {
      stopCapture();
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        onToast('error', '未授予麦克风权限，请在浏览器或微信设置中允许');
      } else if (name === 'NotFoundError') {
        onToast('error', '未检测到可用麦克风设备');
      } else {
        onToast('error', '开启麦克风失败，请确认在 HTTPS 页面下重试');
      }
    } finally {
      setMicBusy(false);
    }
  }, [micBusy, stopCapture, ensurePlaybackEngine, sendMessage, sendBinary, clientId, onToast]);

  // 开启 / 关闭听筒
  const toggleSpeaker = useCallback(() => {
    const nextSpeaker = !speakerOnRef.current;
    if (nextSpeaker) {
      ensurePlaybackEngine();
    } else {
      peerScheduleRef.current.clear();
    }
    speakerOnRef.current = nextSpeaker;
    setSpeakerOn(nextSpeaker);
    sendMessage({
      type: 'VOICE_STATE',
      clientId,
      micOn: micOnRef.current,
      speakerOn: nextSpeaker,
    });
    onToast('success', nextSpeaker ? '听筒已开启，可收听全员公共语音' : '已关闭听筒');
  }, [ensurePlaybackEngine, sendMessage, clientId, onToast]);

  return {
    micOn,
    speakerOn,
    micBusy,
    micLevel,
    speakingPeerIds,
    toggleMic,
    toggleSpeaker,
    handleBinaryVoiceFrame,
  };
}
