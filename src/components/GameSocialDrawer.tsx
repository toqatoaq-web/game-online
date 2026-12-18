import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Mic, MicOff, Radio, Send, Smile, Volume2, X } from 'lucide-react';
import { GameLaunchConfig, RoomSocialEvent, VoiceTauntId } from '../types/game';
import {
  getOrCreatePlayerId,
  sendRoomSocialEvent,
  subscribeToSocialEvents,
  VoicePeerState,
} from '../services/roomService';
import { WebRtcVoiceController } from '../services/webrtcVoiceService';
import { soundEngine } from '../utils/soundEngine';

const WHATSAPP_EMOJIS = [
  '😂', '🤣', '😭', '😡', '🤬',
  '😎', '🥳', '👏', '🔥', '💀',
  '🤡', '😱', '🤔', '🫡', '❤️',
  '💔', '👑', '🎲', '🎱', '🃏',
] as const;

export const VOICE_TAUNTS: Array<{
  id: VoiceTauntId;
  emoji: string;
  labelAr: string;
}> = [
  { id: 'laugh', emoji: '😈', labelAr: 'ضحكة ماكرة' },
  { id: 'angry', emoji: '😡', labelAr: 'صوت شخصية غاضبة' },
  { id: 'tease', emoji: '😜', labelAr: 'صوت استفزازي' },
  { id: 'clap', emoji: '👏', labelAr: 'تصفيق ساخر' },
  { id: 'shock', emoji: '😱', labelAr: 'صدمة' },
];

export interface FloatingSocialBanner {
  id: string;
  senderName: string;
  type: 'chat' | 'emoji' | 'taunt';
  text?: string;
  emoji?: string;
  tauntLabel?: string;
}

interface Props {
  config: GameLaunchConfig;
  open?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
  onSocialMetaChange?: (meta: {
    hasUnread: boolean;
    micEnabled: boolean;
    latestBanner: FloatingSocialBanner | null;
  }) => void;
  isCssRotated?: boolean;
}

export const GameSocialDrawer: React.FC<Props> = ({
  config,
  open: controlledOpen,
  onOpenChange,
  onSocialMetaChange,
  isCssRotated = false,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(open) : next;
    if (onOpenChange) onOpenChange(resolved);
    else setInternalOpen(resolved);
  };

  const [activeTab, setActiveTab] = useState<'chat' | 'taunts'>('chat');
  const [events, setEvents] = useState<RoomSocialEvent[]>([]);
  const [draft, setDraft] = useState('');
  const [hasUnread, setHasUnread] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [pttActive, setPttActive] = useState(false);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [voicePeers, setVoicePeers] = useState<Record<string, VoicePeerState>>({});
  const [voiceError, setVoiceError] = useState('');
  const [centerBanner, setCenterBanner] = useState<FloatingSocialBanner | null>(null);
  const [ludoStripBanner, setLudoStripBanner] = useState<FloatingSocialBanner | null>(null);
  const [chatOffsetY, setChatOffsetY] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('majlis_chat_btn_offset_y_v1');
      const num = saved ? Number(saved) : 0;
      return Number.isFinite(num) ? Math.max(-240, Math.min(240, num)) : 0;
    } catch {
      return 0;
    }
  });
  const chatDragRef = useRef<{
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    startOffset: number;
    moved: boolean;
  }>({
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    startOffset: 0,
    moved: false,
  });

  const openRef = useRef(open);
  openRef.current = open;
  const mountTsRef = useRef<number>(Date.now());
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const voiceCtrlRef = useRef<WebRtcVoiceController | null>(null);

  const myPlayerId = getOrCreatePlayerId();
  const myName =
    config.playerNames[config.localPlayerIndex ?? 0] ||
    config.playerNames[0] ||
    'Player';

  useEffect(() => {
    onSocialMetaChange?.({
      hasUnread,
      micEnabled,
      latestBanner: ludoStripBanner,
    });
  }, [hasUnread, micEnabled, ludoStripBanner, onSocialMetaChange]);

  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    const ctrl = new WebRtcVoiceController(config.roomCode, myName, {
      onPeersChanged: (peers) => setVoicePeers(peers),
      onLocalSpeakingChanged: (speaking) => setLocalSpeaking(speaking),
      onError: (msg) => setVoiceError(msg),
    });
    voiceCtrlRef.current = ctrl;
    return () => {
      ctrl.destroy();
      voiceCtrlRef.current = null;
      setMicEnabled(false);
      setPttActive(false);
      setLocalSpeaking(false);
    };
  }, [config.mode, config.roomCode, myName]);

  const handleToggleMic = async () => {
    const ctrl = voiceCtrlRef.current;
    if (!ctrl) return;
    soundEngine.uiClick();
    setVoiceError('');
    if (micEnabled) {
      await ctrl.setMicEnabled(false);
      setMicEnabled(false);
      setPttActive(false);
    } else {
      const ok = await ctrl.setMicEnabled(true);
      if (ok) {
        ctrl.setMutedTemporary(false);
        setMicEnabled(true);
      }
    }
  };

  const handlePttStart = async () => {
    const ctrl = voiceCtrlRef.current;
    if (!ctrl) return;
    setVoiceError('');
    setPttActive(true);
    if (!ctrl.isMicActive()) {
      const ok = await ctrl.setMicEnabled(true);
      if (!ok) {
        setPttActive(false);
        return;
      }
      setMicEnabled(true);
    }
    ctrl.setMutedTemporary(false);
  };

  const handlePttEnd = () => {
    const ctrl = voiceCtrlRef.current;
    if (!ctrl || !pttActive) return;
    setPttActive(false);
    ctrl.setMutedTemporary(true);
  };

  const triggerPopupForEvent = (ev: RoomSocialEvent, playAudio: boolean) => {
    let banner: FloatingSocialBanner | null = null;
    if (ev.type === 'emoji' && ev.emoji) {
      if (playAudio) soundEngine.uiClick();
      banner = {
        id: ev.id,
        senderName: ev.senderName,
        type: 'emoji',
        emoji: ev.emoji,
      };
    } else if (ev.type === 'taunt' && ev.tauntId) {
      const spec = VOICE_TAUNTS.find((t) => t.id === ev.tauntId);
      if (playAudio) {
        soundEngine.playVoiceTaunt(ev.tauntId);
      }
      banner = {
        id: ev.id,
        senderName: ev.senderName,
        type: 'taunt',
        emoji: spec?.emoji || '🔊',
        tauntLabel: spec?.labelAr || 'صوت',
      };
    } else if (ev.type === 'chat' && ev.text) {
      if (playAudio) soundEngine.uiClick();
      banner = {
        id: ev.id,
        senderName: ev.senderName,
        type: 'chat',
        text: ev.text,
      };
    }
    if (banner) {
      setCenterBanner(banner);
      setLudoStripBanner(banner);
    }
  };

  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    const unsub = subscribeToSocialEvents(config.roomCode, (list) => {
      setEvents(list);
      for (const ev of list) {
        if (seenEventIdsRef.current.has(ev.id)) continue;
        seenEventIdsRef.current.add(ev.id);
        const isFresh = ev.timestamp >= mountTsRef.current - 3000;
        if (!isFresh) continue;
        const fromRemote = ev.senderId !== myPlayerId;
        if (fromRemote) {
          triggerPopupForEvent(ev, true);
          if (!openRef.current) {
            setHasUnread(true);
          }
        }
      }
    });
    return () => unsub();
  }, [config.mode, config.roomCode, myPlayerId]);

  // Show center-screen toast for exactly 2 seconds (2000ms) across all games
  useEffect(() => {
    if (!centerBanner) return;
    const t = window.setTimeout(() => setCenterBanner(null), 2000);
    return () => window.clearTimeout(t);
  }, [centerBanner]);

  // Keep Ludo above-board chat strip visible for 6 seconds per message
  useEffect(() => {
    if (!ludoStripBanner) return;
    const t = window.setTimeout(() => setLudoStripBanner(null), 6000);
    return () => window.clearTimeout(t);
  }, [ludoStripBanner]);

  useEffect(() => {
    if (open) {
      setHasUnread(false);
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, events.length]);

  const dispatchEvent = async (payload: {
    type: 'chat' | 'emoji' | 'taunt';
    text?: string;
    emoji?: string;
    tauntId?: VoiceTauntId;
  }) => {
    if (payload.type === 'taunt' && payload.tauntId) {
      soundEngine.playVoiceTaunt(payload.tauntId);
    } else {
      soundEngine.uiClick();
    }

    if (config.mode === 'online' && config.roomCode) {
      const ev = await sendRoomSocialEvent(config.roomCode, {
        senderName: myName,
        ...payload,
      });
      seenEventIdsRef.current.add(ev.id);
      triggerPopupForEvent(ev, false);
    } else {
      const localEv: RoomSocialEvent = {
        id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        senderId: myPlayerId,
        senderName: myName,
        type: payload.type,
        ...(payload.text ? { text: payload.text } : {}),
        ...(payload.emoji ? { emoji: payload.emoji } : {}),
        ...(payload.tauntId ? { tauntId: payload.tauntId } : {}),
        timestamp: Date.now(),
      };
      seenEventIdsRef.current.add(localEv.id);
      setEvents((prev) => [...prev.slice(-39), localEv]);
      triggerPopupForEvent(localEv, false);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    setDraft('');
    await dispatchEvent({ type: 'chat', text: clean });
  };

  const activeVoiceCount = Object.values(voicePeers).filter((p) => p.micActive).length;

  return (
    <>
      {/* Left-Edge Vertically Draggable Circular Trigger Button (hidden in Ludo, which renders its own trigger) */}
      {config.gameId !== 'ludo' && (
        <div
          className="fixed left-2 top-1/2 -translate-y-1/2 z-[45]"
          style={{
            transform: `translateY(${chatOffsetY}px)`,
          }}
        >
          <button
            type="button"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              chatDragRef.current = {
                pointerId: e.pointerId,
                startClientX: e.clientX,
                startClientY: e.clientY,
                startOffset: chatOffsetY,
                moved: false,
              };
            }}
            onPointerMove={(e) => {
              const d = chatDragRef.current;
              if (d.pointerId !== e.pointerId) return;
              // When GameShell is CSS-rotated +90deg clockwise, container +Y aligns with physical -X
              const rawDeltaY = isCssRotated
                ? d.startClientX - e.clientX
                : e.clientY - d.startClientY;
              const maxSpan =
                typeof window !== 'undefined'
                  ? Math.max(90, Math.min(260, Math.floor((isCssRotated ? window.innerWidth : window.innerHeight) * 0.36)))
                  : 180;
              if (Math.abs(rawDeltaY) > 6 || Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY) > 6) {
                d.moved = true;
              }
              const next = Math.max(-maxSpan, Math.min(maxSpan, d.startOffset + rawDeltaY));
              setChatOffsetY(next);
            }}
            onPointerUp={(e) => {
              const d = chatDragRef.current;
              if (d.pointerId !== e.pointerId) return;
              d.pointerId = null;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              if (d.moved) {
                try {
                  localStorage.setItem('majlis_chat_btn_offset_y_v1', String(Math.round(chatOffsetY)));
                } catch {
                  // ignore
                }
              }
            }}
            onPointerCancel={(e) => {
              if (chatDragRef.current.pointerId === e.pointerId) {
                chatDragRef.current.pointerId = null;
              }
            }}
            onClick={() => {
              if (chatDragRef.current.moved) {
                chatDragRef.current.moved = false;
                return;
              }
              soundEngine.uiClick();
              setOpen((v) => !v);
              setHasUnread(false);
            }}
            aria-label="Open Chat and Taunts (Drag vertically to move)"
            title="اسحب لأعلى أو أسفل لتغيير المكان"
            className={`relative w-11 h-11 min-w-[44px] min-h-[44px] rounded-full glass-panel border shadow-[0_6px_24px_rgba(0,0,0,0.6)] flex items-center justify-center hover:bg-slate-800/90 active:scale-95 transition-colors cursor-grab active:cursor-grabbing touch-none select-none ${
              localSpeaking
                ? 'border-emerald-400 text-emerald-300 ring-2 ring-emerald-400/60'
                : 'border-amber-400/45 text-amber-200'
            }`}
          >
            <MessageCircle className="w-5 h-5" />
            {hasUnread && !open && (
              <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-slate-950 animate-pulse" />
            )}
            {micEnabled && (
              <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border border-slate-950 flex items-center justify-center">
                <Mic className="w-2 h-2 text-slate-950" />
              </span>
            )}
          </button>
        </div>
      )}

      {/* Center-Screen Floating Message / Taunt / Emoji Toast (Visible for 2 seconds across all games) */}
      {centerBanner && (
        <div
          dir="auto"
          className="pointer-events-none fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[68] max-w-[min(320px,88%)] rounded-2xl border border-amber-400/65 bg-slate-950/92 backdrop-blur-md px-4 py-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.78)] flex items-center gap-2.5"
        >
          {centerBanner.type === 'emoji' ? (
            <>
              <span className="text-4xl leading-none shrink-0 drop-shadow">
                {centerBanner.emoji}
              </span>
              <span className="text-xs font-bold text-amber-200 truncate">
                {centerBanner.senderName}
              </span>
            </>
          ) : (
            <>
              {centerBanner.emoji && (
                <span className="text-xl shrink-0">{centerBanner.emoji}</span>
              )}
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-amber-300 truncate">
                  {centerBanner.senderName}
                </div>
                <div className="text-xs sm:text-sm text-white font-semibold break-words leading-snug">
                  {centerBanner.text || centerBanner.tauntLabel}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Responsive Centered Chat Popup — Click Anywhere Outside to Dismiss, Zero Cut-Off in Portrait or Landscape */}
      {open && (
        <div
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[min(360px,100%)] max-h-[calc(100%-8px)] glass-panel border border-amber-400/45 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Dialog Header */}
            <div className="shrink-0 px-3 py-1.5 sm:py-2 border-b border-amber-400/15 bg-slate-950/90 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.uiClick();
                    setActiveTab('chat');
                  }}
                  className={`min-h-[36px] px-2.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition ${
                    activeTab === 'chat'
                      ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>الشات</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.uiClick();
                    setActiveTab('taunts');
                  }}
                  className={`min-h-[36px] px-2.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition ${
                    activeTab === 'taunts'
                      ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Smile className="w-3.5 h-3.5" />
                  <span>إيموجي وأصوات</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="إغلاق الشات"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Compact P2P WebRTC Live Voice Chat Bar (Online Matches) */}
            {config.mode === 'online' && config.roomCode && (
              <div className="shrink-0 px-2.5 py-1.5 border-b border-slate-800 bg-slate-900/85 space-y-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleToggleMic()}
                    className={`flex-1 min-h-[40px] px-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      micEnabled
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                        : 'bg-slate-800/90 border-slate-700 text-slate-200 hover:border-amber-400/45'
                    }`}
                  >
                    {micEnabled ? (
                      <Mic className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <span>{micEnabled ? 'المايك يعمل' : 'تشغيل المايك'}</span>
                  </button>

                  <button
                    type="button"
                    onPointerDown={() => void handlePttStart()}
                    onPointerUp={handlePttEnd}
                    onPointerCancel={handlePttEnd}
                    onPointerLeave={handlePttEnd}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer select-none touch-none transition ${
                      pttActive
                        ? 'bg-amber-500/30 border-amber-300 text-amber-100 scale-[0.98]'
                        : 'bg-slate-800/90 border-slate-700 text-amber-200 hover:border-amber-400/50'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5 shrink-0" />
                    <span>اضغط للتحدث</span>
                  </button>
                </div>

                {activeVoiceCount > 0 && (
                  <div className="flex items-center gap-1.5 text-[10px] text-emerald-300/90 px-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    <span>متصلون بالصوت: {activeVoiceCount}</span>
                  </div>
                )}

                {voiceError && (
                  <div className="text-[11px] font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/35 rounded-lg px-2 py-1">
                    {voiceError}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'chat' ? (
              <>
                {/* Scrollable Message Log (flex-1 min-h-0 guarantees never clipped even on landscape) */}
                <div className="flex-1 min-h-0 overflow-y-auto custom-scroll p-2.5 space-y-2 bg-slate-950/60">
                  {events.length === 0 ? (
                    <div className="text-center text-xs text-slate-400 py-6">
                      ابعت رسالة أو إيموجي أو صوت للاعبين!
                    </div>
                  ) : (
                    events.map((ev) => {
                      const isMe = ev.senderId === myPlayerId;
                      const tauntSpec = ev.tauntId
                        ? VOICE_TAUNTS.find((t) => t.id === ev.tauntId)
                        : null;
                      return (
                        <div
                          key={ev.id}
                          className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-xl px-2.5 py-1.5 text-xs border ${
                              isMe
                                ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-50'
                                : 'bg-slate-800/85 border-slate-700 text-slate-100'
                            }`}
                          >
                            <div className="text-[10px] font-bold text-amber-300/90 mb-0.5">
                              {ev.senderName}
                            </div>
                            {ev.type === 'emoji' ? (
                              <span className="text-2xl leading-none">{ev.emoji}</span>
                            ) : ev.type === 'taunt' ? (
                              <div className="flex items-center gap-1.5 font-semibold text-amber-100">
                                <span>{tauntSpec?.emoji || '🔊'}</span>
                                <span>{tauntSpec?.labelAr || 'صوت'}</span>
                              </div>
                            ) : (
                              <p dir="auto" className="break-words leading-snug">
                                {ev.text}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Quick 5 Voice Taunts Strip */}
                <div className="shrink-0 px-2 py-1 border-t border-slate-800 bg-slate-900/75 flex items-center justify-between gap-1 overflow-x-auto custom-scroll">
                  {VOICE_TAUNTS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => dispatchEvent({ type: 'taunt', tauntId: t.id })}
                      title={t.labelAr}
                      className="min-h-[36px] px-2 rounded-lg bg-slate-800/90 hover:bg-amber-500/20 border border-slate-700 hover:border-amber-400/45 text-xs flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <span>{t.emoji}</span>
                      <Volume2 className="w-3 h-3 text-amber-300" />
                    </button>
                  ))}
                </div>

                {/* Text Input + Send (16px font to prevent iOS zoom) */}
                <form
                  onSubmit={handleSendChat}
                  className="shrink-0 p-2 border-t border-slate-800 bg-slate-950/90 flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="اكتب رسالة..."
                    maxLength={140}
                    dir="auto"
                    className="flex-1 min-w-0 min-h-[44px] rounded-xl bg-slate-900 border border-slate-700 px-3 text-base text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    aria-label="Send Message"
                    className="min-h-[44px] min-w-[44px] rounded-xl gold-button flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            ) : (
              <div className="flex-1 min-h-0 p-2.5 space-y-3 overflow-y-auto custom-scroll bg-slate-950/65">
                {/* 20 WhatsApp-Style Emojis Grid */}
                <div>
                  <div className="text-[11px] font-bold text-amber-200 mb-1.5">
                    إيموجي سريعة (20)
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {WHATSAPP_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          dispatchEvent({ type: 'emoji', emoji: em });
                          setOpen(false);
                        }}
                        className="min-h-[44px] rounded-xl bg-slate-900/85 hover:bg-amber-500/20 border border-slate-800 hover:border-amber-400/50 text-xl flex items-center justify-center cursor-pointer active:scale-95 transition"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 5 Procedural Voice/Sound Taunts */}
                <div>
                  <div className="text-[11px] font-bold text-amber-200 mb-1.5 flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>أصوات ومؤثرات للمنافسين</span>
                  </div>
                  <div className="space-y-1.5">
                    {VOICE_TAUNTS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          dispatchEvent({ type: 'taunt', tauntId: t.id });
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl bg-slate-900/90 hover:bg-amber-500/20 border border-slate-800 hover:border-amber-400/50 flex items-center justify-between gap-2 text-xs font-bold text-slate-100 cursor-pointer active:scale-[0.98] transition"
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-base">{t.emoji}</span>
                          <span>{t.labelAr}</span>
                        </span>
                        <Volume2 className="w-4 h-4 text-amber-300 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
