import React, { useEffect, useRef, useState } from 'react';
import { HeadphoneOff, Headphones, Mic, MicOff } from 'lucide-react';
import { soundEngine } from '../utils/soundEngine';
import {
  acquireVoiceChatSession,
  VoiceChatEngine,
  VoiceChatSnapshot,
} from '../services/voiceChatService';

interface FloatingVoiceControlsProps {
  roomCode: string;
  playerName: string;
  zClassName?: string;
}

const INITIAL_SNAPSHOT: VoiceChatSnapshot = {
  micActive: false,
  localSpeaking: false,
  remoteSpeaking: false,
  peers: {},
  remoteStreams: [],
  error: '',
};

export const FloatingVoiceControls: React.FC<FloatingVoiceControlsProps> = ({
  roomCode,
  playerName,
  zClassName = 'z-40',
}) => {
  const [snapshot, setSnapshot] = useState<VoiceChatSnapshot>(INITIAL_SNAPSHOT);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [toastError, setToastError] = useState('');

  const engineRef = useRef<VoiceChatEngine | null>(null);
  const audioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());
  const speakerMutedRef = useRef(speakerMuted);
  speakerMutedRef.current = speakerMuted;

  useEffect(() => {
    const cleanCode = roomCode.trim().toUpperCase();
    if (!cleanCode) return;

    const session = acquireVoiceChatSession(cleanCode, playerName);
    engineRef.current = session.engine;

    const unsub = session.engine.subscribe((next) => {
      setSnapshot(next);
      if (next.error) {
        setToastError(next.error);
      }
    });

    return () => {
      unsub();
      engineRef.current = null;
      session.release();
    };
  }, [roomCode, playerName]);

  useEffect(() => {
    if (!toastError) return;
    const timer = window.setTimeout(() => setToastError(''), 3600);
    return () => window.clearTimeout(timer);
  }, [toastError]);

  // Synchronize muted state & volume whenever speakerMuted or remoteStreams updates
  useEffect(() => {
    const activeIds = new Set(snapshot.remoteStreams.map((item) => item.peerId));
    for (const [peerId, el] of audioRefs.current.entries()) {
      if (!activeIds.has(peerId)) {
        el.srcObject = null;
        audioRefs.current.delete(peerId);
      } else {
        el.muted = speakerMuted;
        el.volume = 1.0;
        if (!speakerMuted && el.paused && el.srcObject) {
          void el.play().catch(() => {});
        }
      }
    }
  }, [speakerMuted, snapshot.remoteStreams]);

  const bindAudioElement = (peerId: string, stream: MediaStream) => (el: HTMLAudioElement | null) => {
    if (!el) {
      audioRefs.current.delete(peerId);
      return;
    }
    audioRefs.current.set(peerId, el);
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.muted = speakerMutedRef.current;
    el.volume = 1.0;
    if (!speakerMutedRef.current) {
      void el.play().catch(() => {});
    }
  };

  const handleToggleSpeaker = () => {
    soundEngine.uiClick();
    const nextMuted = !speakerMuted;
    setSpeakerMuted(nextMuted);
    engineRef.current?.resumeAudioContext();

    // Synchronously unlock & play every mounted <audio> element inside user tap gesture
    audioRefs.current.forEach((el) => {
      el.muted = nextMuted;
      if (!nextMuted) {
        el.volume = 1.0;
        void el.play().catch(() => {});
      }
    });
  };

  const handleToggleMic = async () => {
    const engine = engineRef.current;
    if (!engine || micBusy) return;
    soundEngine.uiClick();
    engine.resumeAudioContext();

    // Also unlock remote <audio> playback on first user audio gesture if unmuted
    if (!speakerMutedRef.current) {
      audioRefs.current.forEach((el) => {
        el.muted = false;
        el.volume = 1.0;
        void el.play().catch(() => {});
      });
    }

    setToastError('');
    setMicBusy(true);
    try {
      await engine.setMicEnabled(!snapshot.micActive);
    } finally {
      setMicBusy(false);
    }
  };

  const remoteIsSpeaking = !speakerMuted && snapshot.remoteSpeaking;
  const micOn = snapshot.micActive;
  const localIsSpeaking = micOn && snapshot.localSpeaking;

  return (
    <>
      {/* Real hidden <audio> elements managed by React for reliable iOS/Android playback */}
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
        className={`fixed right-2 top-1/2 -translate-y-1/2 ${zClassName} flex flex-col items-end gap-3 pointer-events-none`}
      >
        {toastError && (
          <div className="pointer-events-auto mr-1 max-w-[210px] rounded-xl glass-panel border border-rose-400/50 bg-slate-950/90 px-3 py-1.5 text-[11px] font-semibold text-rose-200 shadow-lg text-right">
            {toastError}
          </div>
        )}

        <div className="pointer-events-auto flex flex-col gap-3">
          {/* Top Button: Headphone / Speaker Toggle (Unmuted by default) */}
          <button
            type="button"
            onClick={handleToggleSpeaker}
            aria-label={speakerMuted ? 'تشغيل السماعة' : 'كتم السماعة'}
            aria-pressed={speakerMuted}
            title={speakerMuted ? 'السماعة مكتومة - اضغط للتشغيل' : 'سماع الصوت - اضغط للكتم'}
            className={`relative w-[46px] h-[46px] min-w-[44px] min-h-[44px] rounded-full glass-panel flex items-center justify-center border transition-all duration-200 cursor-pointer active:scale-95 ${
              speakerMuted
                ? 'border-rose-500/70 bg-rose-950/80 text-rose-300 shadow-[0_4px_14px_rgba(244,63,94,0.3)]'
                : remoteIsSpeaking
                ? 'border-emerald-400 bg-emerald-950/80 text-emerald-200 ring-2 ring-emerald-400/80 shadow-[0_0_18px_rgba(52,211,153,0.9)]'
                : 'border-cyan-400/75 bg-slate-900/85 text-cyan-200 shadow-[0_0_14px_rgba(34,211,238,0.4)] hover:border-emerald-300'
            }`}
          >
            {speakerMuted ? (
              <HeadphoneOff className="w-5 h-5" />
            ) : (
              <Headphones className="w-5 h-5" />
            )}
            {remoteIsSpeaking && (
              <span className="pointer-events-none absolute -inset-1 rounded-full border border-emerald-400/70 animate-ping" />
            )}
          </button>

          {/* Bottom Button: Microphone Toggle (Muted by default) */}
          <button
            type="button"
            onClick={() => void handleToggleMic()}
            disabled={micBusy}
            aria-label={micOn ? 'كتم المايك' : 'تشغيل المايك'}
            aria-pressed={micOn}
            title={micOn ? 'المايك مفتوح - اضغط للكتم' : 'المايك مكتوم - اضغط للتحدث'}
            className={`relative w-[46px] h-[46px] min-w-[44px] min-h-[44px] rounded-full glass-panel flex items-center justify-center border transition-all duration-200 cursor-pointer active:scale-95 disabled:opacity-60 ${
              micOn
                ? localIsSpeaking
                  ? 'border-emerald-300 bg-emerald-900/85 text-emerald-100 ring-2 ring-emerald-300 shadow-[0_0_20px_rgba(52,211,153,0.95)]'
                  : 'border-emerald-400/90 bg-emerald-950/80 text-emerald-200 ring-2 ring-emerald-400/55 shadow-[0_0_14px_rgba(52,211,153,0.55)]'
                : 'border-rose-500/45 bg-slate-900/85 text-rose-300 hover:border-rose-400/75 shadow-[0_4px_14px_rgba(15,23,42,0.65)]'
            }`}
          >
            {micOn ? (
              <Mic className="w-5 h-5" />
            ) : (
              <MicOff className="w-5 h-5" />
            )}
            {micOn && (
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
      </div>
    </>
  );
};
