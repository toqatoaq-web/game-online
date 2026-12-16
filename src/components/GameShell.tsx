import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  RotateCcw,
  Smartphone,
  Smile,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GameLaunchConfig, RoomData, RoomPlayer } from '../types/game';
import { soundEngine } from '../utils/soundEngine';
import {
  getOrCreatePlayerId,
  RECONNECT_GRACE_MS,
  resetRoomForRematch,
  sendRoomReaction,
  subscribeToRoom,
  toggleRematchVote,
  touchHeartbeat,
} from '../services/roomService';

interface Props {
  title: string;
  config: GameLaunchConfig;
  landscapeRecommended?: boolean;
  statusBanner?: string;
  onExit: () => void;
  onRestart: () => void;
  onOnlineRematch?: () => void;
  headerRightExtra?: React.ReactNode;
  children: React.ReactNode;
}

const REACTION_EMOJIS = ['👏', '🔥', '😎', '😅', '👑', 'GG!'];
const TURN_DURATION_SEC = 60;

const AVATAR_TONES = [
  'from-amber-400 to-amber-700 text-slate-950',
  'from-emerald-400 to-emerald-700 text-slate-950',
  'from-sky-400 to-blue-700 text-white',
  'from-rose-400 to-rose-700 text-white',
];

function deriveActiveSeat(room: RoomData | null): number {
  const gs = room?.gameState as Record<string, unknown> | null | undefined;
  if (!gs || typeof gs !== 'object') return 0;
  if (gs.turn === 'w' || gs.turn === 'b') return gs.turn === 'w' ? 0 : 1;
  if (typeof gs.currentSeatIndex === 'number') return gs.currentSeatIndex;
  if (typeof gs.currentPlayer === 'number') return gs.currentPlayer;
  return 0;
}

export const GameShell: React.FC<Props> = ({
  title,
  config,
  landscapeRecommended,
  statusBanner,
  onExit,
  onRestart,
  onOnlineRematch,
  headerRightExtra,
  children,
}) => {
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [room, setRoom] = useState<RoomData | null>(null);
  const [pingMs, setPingMs] = useState<number>(24);
  const [turnSecLeft, setTurnSecLeft] = useState<number>(TURN_DURATION_SEC);
  const [rematchDismissed, setRematchDismissed] = useState(false);
  const [dismissRotateHint, setDismissRotateHint] = useState(false);
  const [isPortraitMobile, setIsPortraitMobile] = useState(false);
  const [latestBubble, setLatestBubble] = useState<{
    id: string;
    sender: string;
    emoji: string;
  } | null>(null);

  const rematchEpochRef = useRef<number>(0);
  const rematchTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    if (!landscapeRecommended) return;
    const check = () => {
      setIsPortraitMobile(window.innerWidth < 720 && window.innerHeight > window.innerWidth);
    };
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, [landscapeRecommended]);

  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    const roomCode = config.roomCode;

    const unsub = subscribeToRoom(roomCode, (data) => {
      setRoom(data);
      if (!data) return;

      if (data.status !== 'finished') {
        setRematchDismissed(false);
        rematchTriggeredRef.current = false;
      }

      const epoch = data.rematchCount || 0;
      if (rematchEpochRef.current === 0 && epoch > 0) {
        rematchEpochRef.current = epoch;
      } else if (epoch > rematchEpochRef.current) {
        rematchEpochRef.current = epoch;
        onOnlineRematch?.();
        window.dispatchEvent(new CustomEvent('majlis-online-rematch'));
      }

      const rxList = data.chatReactions ?? data.reactions ?? [];
      if (rxList.length > 0) {
        const last = rxList[rxList.length - 1];
        if (Date.now() - last.timestamp < 5000) {
          setLatestBubble({ id: last.id, sender: last.senderName, emoji: last.emoji });
        }
      }
    });

    const sendBeat = async () => {
      const rtt = await touchHeartbeat(roomCode);
      setPingMs(rtt);
    };
    sendBeat();
    const hb = setInterval(sendBeat, 7000);

    return () => {
      unsub();
      clearInterval(hb);
    };
  }, [config.mode, config.roomCode, onOnlineRematch]);

  // Live Turn Countdown Timer
  useEffect(() => {
    if (config.mode !== 'online' || !room) return;
    const updateTimer = () => {
      const started = room.turnTimestamp ?? room.turnStartedAt ?? Date.now();
      const elapsed = Math.floor((Date.now() - started) / 1000);
      setTurnSecLeft(Math.max(0, TURN_DURATION_SEC - elapsed));
    };
    updateTimer();
    const iv = setInterval(updateTimer, 1000);
    return () => clearInterval(iv);
  }, [config.mode, room]);

  // Trigger Rematch automatically when all seated players vote Rematch
  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode || !room) return;
    if (room.status !== 'finished' || !config.isHost || rematchTriggeredRef.current) return;
    const players = Object.values(room.players || {});
    if (players.length >= 2 && players.every((p) => p.wantsRematch)) {
      rematchTriggeredRef.current = true;
      resetRoomForRematch(config.roomCode);
    }
  }, [config.mode, config.roomCode, config.isHost, room]);

  useEffect(() => {
    if (!latestBubble) return;
    const timer = setTimeout(() => setLatestBubble(null), 3200);
    return () => clearTimeout(timer);
  }, [latestBubble]);

  const handleToggleMute = () => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  };

  const handleSendReaction = async (emoji: string) => {
    setShowEmojiPicker(false);
    soundEngine.uiClick();
    if (config.mode === 'online' && config.roomCode) {
      const myName =
        config.playerNames[config.localPlayerIndex || 0] || 'Player';
      await sendRoomReaction(config.roomCode, myName, emoji);
    } else {
      setLatestBubble({
        id: String(Date.now()),
        sender: config.playerNames[0] || 'You',
        emoji,
      });
    }
  };

  const onlinePlayers: RoomPlayer[] = room
    ? Object.values(room.players || {}).sort((a, b) => a.seatIndex - b.seatIndex)
    : [];
  const myId = getOrCreatePlayerId();
  const me = room?.players?.[myId];
  const rematchVotes = onlinePlayers.filter((p) => p.wantsRematch).length;
  const activeSeat = deriveActiveSeat(room);
  const pingColor =
    pingMs < 120
      ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]'
      : pingMs < 300
      ? 'bg-amber-400 shadow-[0_0_8px_#FBBF24]'
      : 'bg-rose-500 shadow-[0_0_8px_#F43F5E]';

  return (
    <div className="w-screen h-[100dvh] safe-area-shell flex flex-col overflow-hidden bg-[#0B1120] select-none relative">
      {/* Compact Game Top Bar (<= 48px) */}
      <header className="h-12 shrink-0 px-2 sm:px-4 flex items-center justify-between gap-2 border-b border-amber-400/15 bg-slate-950/75 backdrop-blur-md z-20">
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              onExit();
            }}
            aria-label="Back to Lobby"
            className="min-h-[44px] min-w-[44px] px-2 flex items-center justify-center gap-1 rounded-xl text-slate-300 hover:text-amber-200 hover:bg-white/5 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline text-xs font-semibold">Lobby</span>
          </button>

          <h1 className="font-display text-sm sm:text-base font-bold text-amber-100 truncate">
            {title}
          </h1>

          {config.mode === 'online' && config.roomCode && (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className={`w-2 h-2 rounded-full ${pingColor}`} title={`Ping ${pingMs}ms`} />
              <span className="hidden sm:inline text-[11px] font-mono-tabular text-slate-300">
                {config.roomCode}
              </span>
              <span className="hidden md:inline text-[10px] font-mono-tabular text-slate-400">
                {pingMs}ms
              </span>
            </div>
          )}
        </div>

        {statusBanner && (
          <div className="hidden lg:block text-xs font-medium text-amber-200/90 truncate max-w-xs">
            {statusBanner}
          </div>
        )}

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {headerRightExtra}

          {config.mode === 'online' && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowEmojiPicker((s) => !s)}
                aria-label="Quick Reaction"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-amber-200 hover:bg-white/5 cursor-pointer"
              >
                <Smile className="w-4 h-4" />
              </button>
              {showEmojiPicker && (
                <div className="absolute right-0 top-12 z-40 glass-panel rounded-xl p-1.5 flex items-center gap-1">
                  {REACTION_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => handleSendReaction(em)}
                      className="min-h-[44px] min-w-[44px] px-1.5 rounded-lg hover:bg-white/10 text-sm font-semibold cursor-pointer"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {config.mode !== 'online' && (
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                onRestart();
              }}
              aria-label="Restart Game"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-amber-200 hover:bg-white/5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'Unmute Sound' : 'Mute Sound'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-amber-200 hover:bg-white/5 cursor-pointer"
          >
            {muted ? (
              <VolumeX className="w-4 h-4 text-rose-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-emerald-300" />
            )}
          </button>
        </div>
      </header>

      {/* Compact In-Game Online Multiplayer HUD (Avatars · Turn Ring · Countdown · Connection) */}
      {config.mode === 'online' && room && (
        <div className="shrink-0 px-2 sm:px-4 py-1 border-b border-amber-400/10 bg-slate-900/75 flex items-center justify-between gap-2 z-10 overflow-hidden">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 overflow-x-auto custom-scroll">
            {onlinePlayers.map((p) => {
              const isTurn = room.status === 'playing' && p.seatIndex === activeSeat;
              const tone = AVATAR_TONES[p.seatIndex % AVATAR_TONES.length];
              const disconnectedTooLong =
                !p.connected &&
                p.disconnectedAt &&
                Date.now() - p.disconnectedAt > RECONNECT_GRACE_MS;

              return (
                <div
                  key={p.id}
                  className={`flex items-center gap-1.5 shrink-0 pr-1.5 rounded-full transition ${
                    isTurn ? 'opacity-100' : 'opacity-65'
                  }`}
                >
                  <div className="relative">
                    <div
                      className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-gradient-to-br ${tone} flex items-center justify-center text-[11px] font-bold ${
                        isTurn
                          ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-slate-950 shadow-[0_0_10px_rgba(251,191,36,0.75)]'
                          : 'border border-white/25'
                      }`}
                    >
                      {(p.name || 'P')[0].toUpperCase()}
                    </div>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-slate-950 ${
                        p.connected
                          ? 'bg-emerald-400'
                          : disconnectedTooLong
                          ? 'bg-rose-500'
                          : 'bg-amber-400 animate-pulse'
                      }`}
                    />
                  </div>
                  <span className="text-[11px] sm:text-xs font-semibold text-slate-100 max-w-[78px] truncate">
                    {p.name}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {room.status === 'playing' && (
              <div
                className={`px-2 py-0.5 rounded-lg font-mono-tabular text-[11px] font-bold flex items-center gap-1 border ${
                  turnSecLeft <= 10
                    ? 'bg-rose-500/20 border-rose-400/60 text-rose-200 animate-pulse'
                    : 'bg-slate-950/80 border-amber-400/25 text-amber-200'
                }`}
              >
                <Clock className="w-3 h-3" />
                <span>{turnSecLeft}s</span>
              </div>
            )}
            {room.status === 'finished' && rematchDismissed && (
              <button
                type="button"
                onClick={() => setRematchDismissed(false)}
                className="px-2.5 py-1 rounded-lg gold-button text-[11px] cursor-pointer"
              >
                Rematch ({rematchVotes}/{onlinePlayers.length})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Dismissible Landscape Recommendation Pill for Pool & Tawla on portrait mobile */}
      {landscapeRecommended && isPortraitMobile && !dismissRotateHint && (
        <div className="shrink-0 px-2 pt-1 flex justify-center z-10">
          <div className="rounded-full bg-amber-500/15 border border-amber-400/35 pl-3 pr-1 min-h-[36px] flex items-center gap-2 text-[11px] text-amber-100 shadow-md">
            <Smartphone className="w-3.5 h-3.5 rotate-90 text-amber-300 shrink-0" />
            <span>Rotate to landscape for a wider table view</span>
            <button
              type="button"
              onClick={() => setDismissRotateHint(true)}
              aria-label="Dismiss landscape hint"
              className="min-h-[44px] min-w-[44px] -my-2 -mr-1 flex items-center justify-center rounded-full text-amber-200 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Floating Reaction Bubble */}
      {latestBubble && (
        <div className="pointer-events-none fixed top-24 right-3 z-40 glass-panel rounded-xl px-3 py-1.5 text-xs flex items-center gap-2 animate-bounce">
          <span className="text-slate-300 font-medium">{latestBubble.sender}:</span>
          <span className="text-base">{latestBubble.emoji}</span>
        </div>
      )}

      {/* Rematch Voting Modal at Match End */}
      {config.mode === 'online' && config.roomCode && room?.status === 'finished' && !rematchDismissed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-2xl w-full max-w-sm p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-300" />
                <h3 className="font-display text-lg font-bold text-amber-100">
                  Match Complete · Rematch?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRematchDismissed(true)}
                aria-label="Inspect Board"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {onlinePlayers.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl bg-slate-900/80 border border-slate-800 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-slate-100 truncate">{p.name}</span>
                  <span
                    className={`flex items-center gap-1 font-semibold ${
                      p.wantsRematch ? 'text-emerald-300' : 'text-slate-400'
                    }`}
                  >
                    {p.wantsRematch && <CheckCircle2 className="w-3.5 h-3.5" />}
                    <span>{p.wantsRematch ? 'Ready' : 'Waiting...'}</span>
                  </span>
                </div>
              ))}
            </div>

            <div className="text-center text-xs text-slate-400 font-mono-tabular">
              Votes: {rematchVotes} / {onlinePlayers.length}
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onExit}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-700 text-sm font-semibold text-slate-200 hover:bg-white/5 cursor-pointer"
              >
                Lobby
              </button>
              <button
                type="button"
                onClick={() => {
                  soundEngine.uiClick();
                  if (config.roomCode) toggleRematchVote(config.roomCode, !me?.wantsRematch);
                }}
                className="flex-1 min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
              >
                {me?.wantsRematch ? 'Cancel Vote' : 'Vote Rematch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Game Viewport */}
      <main className="flex-1 min-h-0 w-full relative overflow-hidden flex flex-col">
        {children}
      </main>
    </div>
  );
};
