import React, { useEffect, useRef, useState } from 'react';
import { GripHorizontal, HeadphoneOff, Headphones, Mic, MicOff } from 'lucide-react';
import { soundEngine } from '../utils/soundEngine';
import {
  ensureRealtimeBackendConnected,
  isFirebaseConnected,
  isRealtimeBackendConnected,
} from '../services/roomService';
import { subscribeServerBackendStatus } from '../services/serverRealtimeClient';
import {
  acquireVoiceChatSession,
  VoiceChatEngine,
  VoiceChatSnapshot,
} from '../services/voiceChatService';

export interface FloatingVoiceControlsProps {
  roomCode?: string;
  playerName?: string;
  isOnlineRoom?: boolean;
  zClassName?: string;
  docked?: boolean;
  isCssRotated?: boolean;
}

const INITIAL_SNAPSHOT: VoiceChatSnapshot = {
  micActive: false,
  localSpeaking: false,
  remoteSpeaking: false,
  remotePeerCount: 0,
  peers: {},
  remoteStreams: [],
  error: '',
};

export const FloatingVoiceControls: React.FC<FloatingVoiceControlsProps> = ({
  roomCode = '',
  playerName = 'Player',
  isOnlineRoom = Boolean(roomCode),
  zClassName = 'z-50',
  docked = false,
  isCssRotated = false,
}) => {
  const [snapshot, setSnapshot] = useState<VoiceChatSnapshot>(INITIAL_SNAPSHOT);
  // Starts Muted/Off so the first tap unlocks mobile browser audio inside a user gesture
  const [isSpeakerOn, setIsSpeakerOn] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [dragOffsetY, setDragOffsetY] = useState(0);

  const engineRef = useRef<VoiceChatEngine | null>(null);
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());
  const isSpeakerOnRef = useRef(isSpeakerOn);
  isSpeakerOnRef.current = isSpeakerOn;

  const dragStateRef = useRef<{
    active: boolean;
    startY: number;
    startOffset: number;
    moved: boolean;
  }>({ active: false, startY: 0, startOffset: 0, moved: false });

  const [backendReady, setBackendReady] = useState(() => isRealtimeBackendConnected());

  const cleanRoomCode = roomCode.trim().toUpperCase();
  const activeOnlineSession = Boolean(isOnlineRoom && cleanRoomCode);

  useEffect(() => {
    const syncStatus = () => setBackendReady(isRealtimeBackendConnected());
    const unsubStatus = subscribeServerBackendStatus(() => syncStatus());
    void ensureRealtimeBackendConnected().then(() => syncStatus());
    return () => {
      unsubStatus();
    };
  }, []);

  useEffect(() => {
    if (!activeOnlineSession || (!backendReady && !isFirebaseConnected())) {
      setSnapshot(INITIAL_SNAPSHOT);
      setIsSpeakerOn(false);
      return;
    }

    const session = acquireVoiceChatSession(cleanRoomCode, playerName);
    engineRef.current = session.engine;

    const unsub = session.engine.subscribe((next) => {
      setSnapshot(next);
      if (next.error) {
        setToastMsg(next.error);
      }
    });

    return () => {
      unsub();
      engineRef.current = null;
      session.release();
    };
  }, [activeOnlineSession, backendReady, cleanRoomCode, playerName]);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(''), 3400);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  // Keep all mounted <audio> elements synchronized with isSpeakerOn & incoming remote streams
  useEffect(() => {
    const activeIds = new Set(snapshot.remoteStreams.map((item) => item.peerId));
    for (const [peerId, el] of audioRefs.current.entries()) {
      if (!activeIds.has(peerId)) {
        el.srcObject = null;
        audioRefs.current.delete(peerId);
      } else {
        el.muted = !isSpeakerOn;
        el.volume = 1;
        if (isSpeakerOn && el.paused && el.srcObject) {
          void el.play().catch(() => {});
        }
      }
    }
  }, [isSpeakerOn, snapshot.remoteStreams]);

  const bindAudioElement =
    (peerId: string, stream: MediaStream) => (el: HTMLAudioElement | null) => {
      if (!el) {
        audioRefs.current.delete(peerId);
        return;
      }
      audioRefs.current.set(peerId, el);
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.muted = !isSpeakerOnRef.current;
      el.volume = 1;
      if (isSpeakerOnRef.current) {
        void el.play().catch(() => {});
      }
    };

  const checkEnvironmentPreconditions = async (): Promise<boolean> => {
    if (!activeOnlineSession) {
      setToastMsg('الصوت المباشر يعمل داخل الغرف الأونلاين فقط');
      return false;
    }
    const backend = await ensureRealtimeBackendConnected();
    if (backend === 'none') {
      setToastMsg('يلزم الاتصال بسيرفر الغرفة لتشغيل الصوت');
      return false;
    }
    if (!backendReady) {
      setBackendReady(true);
    }
    return true;
  };

  const handleToggleSpeaker = () => {
    if (dragStateRef.current.moved) return;
    soundEngine.uiClick();
    if (!activeOnlineSession) {
      setToastMsg('الصوت المباشر يعمل داخل الغرف الأونلاين فقط');
      return;
    }

    const nextOn = !isSpeakerOn;
    setIsSpeakerOn(nextOn);
    engineRef.current?.resumeAudioContext();

    // Synchronously unlock & play every connected remote <audio> element inside the tap gesture
    audioRefs.current.forEach((el) => {
      el.muted = !nextOn;
      el.volume = 1;
      if (nextOn) {
        void el.play().catch(() => {});
      }
    });

    if (!isRealtimeBackendConnected()) {
      void ensureRealtimeBackendConnected().then((b) => {
        if (b !== 'none') {
          setBackendReady(true);
        } else {
          setToastMsg('تعذر الاتصال بسيرفر الصوت');
        }
      });
    }
  };

  const handleToggleMic = async () => {
    if (dragStateRef.current.moved || micBusy) return;
    soundEngine.uiClick();
    const okEnv = await checkEnvironmentPreconditions();
    if (!okEnv) return;

    let engine = engineRef.current;
    for (let i = 0; i < 8 && !engine; i++) {
      await new Promise((r) => window.setTimeout(r, 35));
      engine = engineRef.current;
    }
    if (!engine) {
      setToastMsg('تعذر تهيئة جلسة الصوت، حاول مرة أخرى');
      return;
    }

    engine.resumeAudioContext();

    if (isSpeakerOnRef.current) {
      audioRefs.current.forEach((el) => {
        el.muted = false;
        el.volume = 1;
        void el.play().catch(() => {});
      });
    }

    setToastMsg('');
    setMicBusy(true);
    try {
      await engine.setMicEnabled(!snapshot.micActive);
    } finally {
      setMicBusy(false);
    }
  };

  const getAxisCoord = (e: React.PointerEvent<HTMLButtonElement>) =>
    isCssRotated ? -e.clientX : e.clientY;

  const handleDragPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startY: getAxisCoord(e),
      startOffset: dragOffsetY,
      moved: false,
    };
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragStateRef.current.active) return;
    const deltaY = getAxisCoord(e) - dragStateRef.current.startY;
    if (Math.abs(deltaY) > 6) {
      dragStateRef.current.moved = true;
    }
    const maxOffset =
      typeof window !== 'undefined'
        ? Math.max(60, Math.floor((isCssRotated ? window.innerWidth : window.innerHeight) * 0.22))
        : 120;
    const clamped = Math.max(-maxOffset, Math.min(maxOffset, dragStateRef.current.startOffset + deltaY));
    setDragOffsetY(clamped);
  };

  const handleDragPointerEnd = () => {
    dragStateRef.current.active = false;
    window.setTimeout(() => {
      dragStateRef.current.moved = false;
    }, 0);
  };

  const isMicOn = snapshot.micActive;
  const remoteIsSpeaking = isSpeakerOn && snapshot.remoteSpeaking;
  const localIsSpeaking = isMicOn && snapshot.localSpeaking;

  return (
    <>
      {/* Real hidden <audio> elements managed by React for reliable mobile playback */}
      <div className="sr-only" aria-hidden="true">
        {snapshot.remoteStreams.map((item) => (
          <audio
            key={item.peerId}
            ref={bindAudioElement(item.peerId, item.stream)}
            autoPlay
            playsInline
          />
        ))}
      </div>

      <div
        className={
          docked
            ? `relative ${zClassName} flex flex-col items-center gap-3 pointer-events-none`
            : `fixed right-2 top-1/2 -translate-y-1/2 ${zClassName} flex flex-col items-center gap-3 pointer-events-none`
        }
        style={
          docked
            ? { transform: `translateY(${dragOffsetY}px)` }
            : {
                right: 'calc(env(safe-area-inset-right, 0px) + 8px)',
                marginTop: `${dragOffsetY}px`,
              }
        }
      >
        {toastMsg && (
          <div
            dir="rtl"
            className="pointer-events-auto absolute right-full mr-2 top-1/2 -translate-y-1/2 w-max max-w-[210px] rounded-xl border border-amber-400/45 bg-slate-950/95 px-3 py-2 text-[11px] font-semibold text-amber-100 shadow-2xl backdrop-blur-md text-right z-50"
          >
            {toastMsg}
          </div>
        )}

        {/* Vertical Drag Handle for shifting the stack away from sliders if needed */}
        <button
          type="button"
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={handleDragPointerEnd}
          onPointerCancel={handleDragPointerEnd}
          aria-label="تحريك أزرار الصوت"
          title="اسحب للأعلى أو الأسفل لتحريك الأزرار"
          className="pointer-events-auto w-8 h-4 rounded-full bg-slate-900/75 border border-white/15 text-slate-400 hover:text-slate-200 flex items-center justify-center touch-none cursor-grab active:cursor-grabbing shadow"
        >
          <GripHorizontal className="w-3.5 h-3.5" />
        </button>

        {/* 1. Top Button: Headphone / Speaker Toggle (Starts Muted/Off) */}
        <button
          type="button"
          onClick={handleToggleSpeaker}
          aria-label={isSpeakerOn ? 'ميوت السماعة' : 'سماع الجميع'}
          aria-pressed={isSpeakerOn}
          title={isSpeakerOn ? 'ميوت السماعة' : 'سماع الجميع'}
          className={`pointer-events-auto min-w-[46px] min-h-[46px] w-[46px] h-[46px] rounded-full backdrop-blur-md shadow-lg border transition-all active:scale-95 flex items-center justify-center relative cursor-pointer ${
            isSpeakerOn
              ? remoteIsSpeaking
                ? 'border-emerald-300 bg-emerald-950/85 text-emerald-100 ring-2 ring-emerald-400/80 shadow-[0_0_18px_rgba(52,211,153,0.85)]'
                : 'border-cyan-400/85 bg-cyan-950/75 text-cyan-200 shadow-[0_0_14px_rgba(34,211,238,0.45)]'
              : 'border-rose-500/65 bg-rose-950/80 text-rose-300 shadow-[0_4px_14px_rgba(244,63,94,0.28)]'
          }`}
        >
          {isSpeakerOn ? (
            <Headphones className="w-5 h-5" />
          ) : (
            <HeadphoneOff className="w-5 h-5" />
          )}

          {/* Connected remote peer count badge */}
          <span
            className={`absolute -top-1 -left-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold font-mono-tabular flex items-center justify-center border border-slate-950 shadow ${
              snapshot.remotePeerCount > 0
                ? 'bg-emerald-400 text-slate-950'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {snapshot.remotePeerCount}
          </span>

          {remoteIsSpeaking && (
            <span className="pointer-events-none absolute -inset-1 rounded-full border border-emerald-400/75 animate-ping" />
          )}
        </button>

        {/* 2. Bottom Button: Microphone Toggle (Starts Muted/Off) */}
        <button
          type="button"
          onClick={() => void handleToggleMic()}
          disabled={micBusy}
          aria-label={isMicOn ? 'ميوت المايك' : 'فتح المايك'}
          aria-pressed={isMicOn}
          title={isMicOn ? 'ميوت المايك' : 'فتح المايك'}
          className={`pointer-events-auto min-w-[46px] min-h-[46px] w-[46px] h-[46px] rounded-full backdrop-blur-md shadow-lg border transition-all active:scale-95 flex items-center justify-center relative cursor-pointer disabled:opacity-60 ${
            isMicOn
              ? localIsSpeaking
                ? 'border-emerald-300 bg-emerald-900/90 text-emerald-100 ring-2 ring-emerald-300 shadow-[0_0_20px_rgba(52,211,153,0.95)]'
                : 'border-emerald-400/90 bg-emerald-950/85 text-emerald-200 ring-2 ring-emerald-400/60 shadow-[0_0_14px_rgba(52,211,153,0.55)]'
              : 'border-rose-500/65 bg-rose-950/80 text-rose-300 hover:border-rose-400'
          }`}
        >
          {isMicOn ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
          {isMicOn && (
            <span
              className={`pointer-events-none absolute -inset-1 rounded-full border ${
                localIsSpeaking
                  ? 'border-emerald-300 animate-ping'
                  : 'border-emerald-400/50 animate-pulse'
              }`}
            />
          )}
        </button>
      </div>
    </>
  );
};
