import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  LogOut,
  Mic,
  RotateCcw,
  RotateCw,
  Smile,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GameId, GameLaunchConfig, RoomData, RoomPlayer } from '../types/game';
import { soundEngine } from '../utils/soundEngine';
import {
  forfeitOnlineRoom,
  forfeitOnlineRoomBeacon,
  getOrCreatePlayerId,
  RECONNECT_GRACE_MS,
  resetRoomForRematch,
  sendRoomReaction,
  subscribeToRoom,
  subscribeToVoicePeers,
  toggleRematchVote,
  touchHeartbeat,
  VoicePeerState,
} from '../services/roomService';
import { awardMatchXp, recordRecentOpponents } from '../services/playerProfileService';
import { reportTournamentMatchWinner } from '../services/tournamentService';
import { FloatingSocialBanner, GameSocialDrawer } from './GameSocialDrawer';
import { FloatingVoiceControls } from './FloatingVoiceControls';
import { PlayerAvatar } from './PlayerAvatar';
import { TournamentBracketModal } from './TournamentBracketModal';
import { VictoryCelebrationCanvas } from './VictoryCelebrationCanvas';

const DEFAULT_LANDSCAPE_GAMES = new Set<GameId>(['pool', 'tawla31', 'domino']);

export interface GameShellLandscapeState {
  landscapeMode: boolean;
  isCssRotated: boolean;
  toggleLandscape: () => void;
}

const GameShellLandscapeContext = createContext<GameShellLandscapeState>({
  landscapeMode: false,
  isCssRotated: false,
  toggleLandscape: () => {},
});

export function useGameShellLandscape(): GameShellLandscapeState {
  return useContext(GameShellLandscapeContext);
}

export interface GameShellSocialState {
  openSocialChat: () => void;
  hasUnreadSocial: boolean;
  micEnabled: boolean;
  latestSocialBanner: FloatingSocialBanner | null;
}

const GameShellSocialContext = createContext<GameShellSocialState>({
  openSocialChat: () => {},
  hasUnreadSocial: false,
  micEnabled: false,
  latestSocialBanner: null,
});

export function useGameShellSocial(): GameShellSocialState {
  return useContext(GameShellSocialContext);
}

interface Props {
  title: string;
  config: GameLaunchConfig;
  landscapeRecommended?: boolean;
  statusBanner?: string;
  victoryActive?: boolean;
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
  if (typeof gs.currentSeat === 'number') return gs.currentSeat;
  if (typeof gs.currentPlayer === 'number') return gs.currentPlayer;
  return 0;
}

export const GameShell: React.FC<Props> = ({
  title,
  config,
  statusBanner,
  victoryActive = false,
  onExit,
  onRestart,
  onOnlineRematch,
  headerRightExtra,
  children,
}) => {
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const [socialMeta, setSocialMeta] = useState<{
    hasUnread: boolean;
    micEnabled: boolean;
    latestBanner: FloatingSocialBanner | null;
  }>({ hasUnread: false, micEnabled: false, latestBanner: null });
  const [room, setRoom] = useState<RoomData | null>(null);
  const [pingMs, setPingMs] = useState<number>(24);
  const [turnSecLeft, setTurnSecLeft] = useState<number>(TURN_DURATION_SEC);
  const [rematchDismissed, setRematchDismissed] = useState(false);
  const [landscapeMode, setLandscapeMode] = useState<boolean>(() =>
    DEFAULT_LANDSCAPE_GAMES.has(config.gameId)
  );
  const [isPortraitViewport, setIsPortraitViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const [latestBubble, setLatestBubble] = useState<{
    id: string;
    sender: string;
    emoji: string;
  } | null>(null);
  const [voicePeers, setVoicePeers] = useState<Record<string, VoicePeerState>>({});
  const [showTournamentBracket, setShowTournamentBracket] = useState(false);
  const [isRoomSynced, setIsRoomSynced] = useState<boolean>(config.mode !== 'online');

  const rematchEpochRef = useRef<number>(0);
  const rematchTriggeredRef = useRef<boolean>(false);
  const prevTurnKeyRef = useRef<string | null>(null);
  const recordedOpponentsRef = useRef<boolean>(false);
  const activeMatchIdRef = useRef<string | null>(config.matchId || null);
  const isRoomSyncedRef = useRef<boolean>(config.mode !== 'online');
  const roomRef = useRef<RoomData | null>(null);
  const bothConnectedInMatchRef = useRef<boolean>(false);
  const oppDisconnectedSinceRef = useRef<Record<string, number>>({});
  const forfeitClaimSentRef = useRef<string | null>(null);
  const forfeitXpHandledRef = useRef<string | null>(null);

  roomRef.current = room;
  const isCssRotated = landscapeMode && isPortraitViewport;

  // Auto Screen Wake Lock while inside any game, released automatically on Lobby exit
  useEffect(() => {
    let sentinel: { release: () => Promise<void> } | null = null;
    let disposed = false;

    const acquireWakeLock = async () => {
      try {
        const nav = navigator as unknown as {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock && !disposed) {
          sentinel = await nav.wakeLock.request('screen');
        }
      } catch {
        // Wake Lock unsupported or denied cleanly
      }
    };

    void acquireWakeLock();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      try {
        sentinel?.release().catch(() => {});
      } catch {
        // ignore release error
      }
    };
  }, []);

  // Dual-Layer Landscape Orientation Engine + Automatic Portrait Restoration on Exit/Unmount
  useEffect(() => {
    const checkViewport = () => {
      setIsPortraitViewport(window.innerHeight > window.innerWidth);
    };
    checkViewport();

    const ro = new ResizeObserver(checkViewport);
    ro.observe(document.documentElement);
    window.addEventListener('resize', checkViewport);
    window.addEventListener('orientationchange', checkViewport);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', checkViewport);
      window.removeEventListener('orientationchange', checkViewport);
    };
  }, []);

  useEffect(() => {
    const orient = (
      screen as unknown as {
        orientation?: {
          lock?: (mode: string) => Promise<void>;
          unlock?: () => void;
        };
      }
    ).orientation;

    if (landscapeMode) {
      try {
        orient?.lock?.('landscape')?.catch?.(() => {});
      } catch {
        // Fallback CSS rotation handles portrait-locked mobile browsers seamlessly
      }
    } else {
      try {
        orient?.unlock?.();
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      } catch {
        // ignore unlock errors
      }
    }

    return () => {
      try {
        orient?.unlock?.();
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      } catch {
        // ignore cleanup errors
      }
    };
  }, [landscapeMode]);

  const toggleLandscape = useCallback(() => {
    soundEngine.uiClick();
    setLandscapeMode((prev) => {
      const next = !prev;
      if (next) {
        try {
          const docEl = document.documentElement;
          if (
            document.fullscreenEnabled &&
            !document.fullscreenElement &&
            docEl.requestFullscreen
          ) {
            docEl.requestFullscreen().catch(() => {});
          }
          const orient = (
            screen as unknown as {
              orientation?: { lock?: (mode: string) => Promise<void> };
            }
          ).orientation;
          orient?.lock?.('landscape')?.catch?.(() => {});
        } catch {
          // CSS rotation fallback handles it
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    const roomCode = config.roomCode;
    isRoomSyncedRef.current = false;
    setIsRoomSynced(false);
    activeMatchIdRef.current = config.matchId || null;

    const unsub = subscribeToRoom(roomCode, (data) => {
      setRoom(data);
      if (!data) return;

      if (data.status === 'playing') {
        if (data.matchId && data.matchId !== activeMatchIdRef.current) {
          activeMatchIdRef.current = data.matchId;
        }
        if (data.gameState !== null || !isRoomSyncedRef.current) {
          // Mark room synced once live playing snapshot arrives (and matchId aligns if provided)
          const matchesExpected =
            !config.matchId || !data.matchId || data.matchId === config.matchId;
          if (matchesExpected && (data.gameState !== null || data.matchId)) {
            isRoomSyncedRef.current = true;
            setIsRoomSynced(true);
          }
        }
        setRematchDismissed(false);
        rematchTriggeredRef.current = false;
      } else if (data.status !== 'finished') {
        setRematchDismissed(false);
        rematchTriggeredRef.current = false;
      } else if (
        config.isSpectator &&
        data.status === 'finished' &&
        data.gameState !== null &&
        !isRoomSyncedRef.current
      ) {
        isRoomSyncedRef.current = true;
        setIsRoomSynced(true);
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

    const unsubVoice = subscribeToVoicePeers(roomCode, (peers) => {
      setVoicePeers(peers);
    });

    const sendBeat = async () => {
      if (config.isSpectator) return;
      const rtt = await touchHeartbeat(roomCode);
      setPingMs(rtt);
    };
    void sendBeat();
    const hb = setInterval(sendBeat, 7000);

    return () => {
      unsub();
      unsubVoice();
      clearInterval(hb);
    };
  }, [config.mode, config.roomCode, config.matchId, config.isSpectator, onOnlineRematch]);

  // Record Recent Opponents locally in online non-spectator matches
  useEffect(() => {
    if (config.mode !== 'online' || config.isSpectator || !room || recordedOpponentsRef.current) return;
    const myId = getOrCreatePlayerId();
    const others = Object.values(room.players || {}).filter((p) => p.id !== myId);
    if (others.length > 0) {
      recordedOpponentsRef.current = true;
      recordRecentOpponents(config.gameId, others);
    }
  }, [config.mode, config.isSpectator, config.gameId, room]);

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
    if (config.mode !== 'online' || !config.roomCode || !room || !isRoomSynced) return;
    if (room.status !== 'finished' || !config.isHost || rematchTriggeredRef.current) return;
    const players = Object.values(room.players || {});
    if (players.length >= 2 && players.every((p) => p.wantsRematch)) {
      rematchTriggeredRef.current = true;
      resetRoomForRematch(config.roomCode);
    }
  }, [config.mode, config.roomCode, config.isHost, isRoomSynced, room]);

  // Reset active-match tracking when a new match/rematch begins or room leaves playing state
  useEffect(() => {
    bothConnectedInMatchRef.current = false;
    oppDisconnectedSinceRef.current = {};
    forfeitClaimSentRef.current = null;
    forfeitXpHandledRef.current = null;
  }, [config.roomCode, room?.matchId, room?.rematchCount]);

  // Monitor active online opponent connection: after both players are synced & connected in an active match,
  // if an opponent disconnects continuously for >= 6s (measured locally, zero clock-skew), declare remaining player winner.
  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode || config.isSpectator || !isRoomSynced || !room) {
      return;
    }
    if (room.status !== 'playing' || room.gameState === null) {
      bothConnectedInMatchRef.current = false;
      oppDisconnectedSinceRef.current = {};
      return;
    }

    const myId = getOrCreatePlayerId();
    const players = Object.values(room.players || {}).sort((a, b) => a.seatIndex - b.seatIndex);
    if (players.length < 2) return;

    if (players.every((p) => p.connected)) {
      bothConnectedInMatchRef.current = true;
      oppDisconnectedSinceRef.current = {};
      return;
    }

    if (!bothConnectedInMatchRef.current) return;

    const now = Date.now();
    for (const p of players) {
      if (p.id === myId) continue;
      if (!p.connected) {
        if (!oppDisconnectedSinceRef.current[p.id]) {
          oppDisconnectedSinceRef.current[p.id] = now;
        }
      } else {
        delete oppDisconnectedSinceRef.current[p.id];
      }
    }

    const mySeat = room.players?.[myId]?.seatIndex ?? (config.localPlayerIndex ?? 0);
    const connectedPlayers = players.filter((p) => p.connected);
    const isDesignatedClaimer =
      connectedPlayers.length > 0 && connectedPlayers[0].id === myId;
    if (!isDesignatedClaimer) return;

    const iv = window.setInterval(() => {
      if (!bothConnectedInMatchRef.current || roomRef.current?.status !== 'playing') return;
      const matchKey = roomRef.current?.matchId || activeMatchIdRef.current || 'active';
      if (forfeitClaimSentRef.current === matchKey) return;

      const checkNow = Date.now();
      for (const [oppId, since] of Object.entries(oppDisconnectedSinceRef.current)) {
        if (checkNow - since >= 6000) {
          const opp = roomRef.current?.players?.[oppId];
          if (opp && !opp.connected) {
            forfeitClaimSentRef.current = matchKey;
            void forfeitOnlineRoom(config.roomCode!, {
              leavingPlayerId: oppId,
              leavingName: opp.name,
              winnerSeat: mySeat,
            });
            break;
          }
        }
      }
    }, 1000);

    return () => window.clearInterval(iv);
  }, [config.mode, config.roomCode, config.isSpectator, config.localPlayerIndex, isRoomSynced, room]);

  // Send immediate forfeit beacon if a player closes tab/browser mid-match after both connected
  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode || config.isSpectator) return;
    const roomCode = config.roomCode;
    const onPageHide = () => {
      if (
        isRoomSyncedRef.current &&
        bothConnectedInMatchRef.current &&
        roomRef.current?.status === 'playing'
      ) {
        const myId = getOrCreatePlayerId();
        const myName =
          roomRef.current?.players?.[myId]?.name ||
          config.playerNames[config.localPlayerIndex ?? 0] ||
          'Player';
        forfeitOnlineRoomBeacon(roomCode, myId, myName);
      }
    };
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, [config.mode, config.roomCode, config.isSpectator, config.playerNames, config.localPlayerIndex]);

  useEffect(() => {
    if (!latestBubble) return;
    const timer = setTimeout(() => setLatestBubble(null), 3200);
    return () => clearTimeout(timer);
  }, [latestBubble]);

  // Turn Notification Haptics when it becomes local player's turn in an online match
  useEffect(() => {
    if (config.mode !== 'online' || !room || room.status !== 'playing') {
      prevTurnKeyRef.current = null;
      return;
    }
    const mySeat = config.localPlayerIndex ?? 0;
    const curSeat = deriveActiveSeat(room);
    const curTurnTs = room.turnTimestamp ?? room.turnStartedAt ?? 0;
    const turnKey = `${curSeat}:${curTurnTs}`;

    if (prevTurnKeyRef.current === null) {
      prevTurnKeyRef.current = turnKey;
      return;
    }
    if (prevTurnKeyRef.current !== turnKey) {
      prevTurnKeyRef.current = turnKey;
      if (curSeat === mySeat) {
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([40, 30, 40]);
          }
        } catch {
          // ignore vibrate unsupported
        }
      }
    }
  }, [config.mode, config.localPlayerIndex, room]);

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
  const mySeat = me?.seatIndex ?? (config.localPlayerIndex ?? 0);
  const rematchVotes = onlinePlayers.filter((p) => p.wantsRematch).length;
  const activeSeat = deriveActiveSeat(room);

  let forfeitInfo: { loserSeat: number; loserName: string; didIWin: boolean } | null = null;
  if (
    config.mode === 'online' &&
    !config.isSpectator &&
    isRoomSynced &&
    room?.status === 'finished' &&
    typeof room.endReason === 'string' &&
    room.endReason.startsWith('forfeit:') &&
    (!activeMatchIdRef.current || !room.matchId || room.matchId === activeMatchIdRef.current)
  ) {
    const parts = room.endReason.split(':');
    const parsedLoserSeat = Number(parts[1]);
    const rawName = parts.slice(2).join(':');
    let decodedName = 'الخصم';
    if (rawName) {
      try {
        decodedName = decodeURIComponent(rawName);
      } catch {
        decodedName = rawName;
      }
    }
    forfeitInfo = {
      loserSeat: Number.isFinite(parsedLoserSeat) ? parsedLoserSeat : -1,
      loserName: decodedName,
      didIWin: room.winner === mySeat,
    };
  }

  useEffect(() => {
    if (!forfeitInfo || !config.roomCode || config.isSpectator) return;
    const key = `${config.roomCode}-${room?.matchId || activeMatchIdRef.current || 'm'}-${room?.winner}`;
    if (forfeitXpHandledRef.current === key) return;
    forfeitXpHandledRef.current = key;
    if (forfeitInfo.didIWin) {
      soundEngine.winFanfare();
    }
    awardMatchXp({
      gameId: config.gameId,
      won: forfeitInfo.didIWin,
      matchKey: `forfeit-${key}`,
    });
    if (forfeitInfo.didIWin && config.tournamentCode && config.tournamentMatchId) {
      void reportTournamentMatchWinner({
        tournamentCode: config.tournamentCode,
        matchId: config.tournamentMatchId,
        winnerId: getOrCreatePlayerId(),
      });
    }
  }, [
    forfeitInfo,
    config.roomCode,
    config.isSpectator,
    config.gameId,
    config.tournamentCode,
    config.tournamentMatchId,
    room?.matchId,
    room?.winner,
  ]);
  const pingColor =
    pingMs < 120
      ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]'
      : pingMs < 300
      ? 'bg-amber-400 shadow-[0_0_8px_#FBBF24]'
      : 'bg-rose-500 shadow-[0_0_8px_#F43F5E]';

  const openSocialChat = useCallback(() => {
    soundEngine.uiClick();
    setSocialOpen(true);
  }, []);

  const confirmAndExit = useCallback(() => {
    soundEngine.uiClick();
    if (
      config.mode === 'online' &&
      config.roomCode &&
      !config.isSpectator &&
      isRoomSyncedRef.current &&
      roomRef.current?.status === 'playing'
    ) {
      const pid = getOrCreatePlayerId();
      const myName =
        roomRef.current?.players?.[pid]?.name ||
        config.playerNames[config.localPlayerIndex ?? 0] ||
        'Player';
      void forfeitOnlineRoom(config.roomCode, {
        leavingPlayerId: pid,
        leavingName: myName,
      });
    }
    setShowExitConfirm(false);
    setLandscapeMode(false);
    onExit();
  }, [onExit, config.mode, config.roomCode, config.isSpectator, config.playerNames, config.localPlayerIndex]);

  return (
    <GameShellLandscapeContext.Provider
      value={{ landscapeMode, isCssRotated, toggleLandscape }}
    >
      <GameShellSocialContext.Provider
        value={{
          openSocialChat,
          hasUnreadSocial: socialMeta.hasUnread,
          micEnabled: socialMeta.micEnabled,
          latestSocialBanner: socialMeta.latestBanner,
        }}
      >
      <div
        className={
          isCssRotated
            ? 'flex flex-col overflow-hidden bg-[#0B1120] select-none'
            : 'w-screen h-[100dvh] safe-area-shell flex flex-col overflow-hidden bg-[#0B1120] select-none relative'
        }
        style={
          isCssRotated
            ? {
                position: 'fixed',
                top: '50%',
                left: '50%',
                width: '100dvh',
                height: '100dvw',
                transform: 'translate(-50%, -50%) rotate(90deg)',
                transformOrigin: 'center center',
                zIndex: 35,
                paddingTop: 'env(safe-area-inset-left)',
                paddingBottom: 'env(safe-area-inset-right)',
                paddingLeft: 'env(safe-area-inset-bottom)',
                paddingRight: 'env(safe-area-inset-top)',
              }
            : undefined
        }
      >
        {/* Compact Game Top Bar (<= 48px) with Always-Visible Exit Button */}
        <header
          className={`${
            isCssRotated ? 'h-11 px-2' : 'h-12 px-2 sm:px-4'
          } relative z-30 shrink-0 flex items-center justify-between gap-1.5 sm:gap-2 border-b border-amber-400/15 bg-slate-950/85 backdrop-blur-md`}
        >
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setShowExitConfirm(true);
              }}
              aria-label="خروج من اللعبة"
              className="shrink-0 min-h-[38px] sm:min-h-[42px] px-2.5 sm:px-3 flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25 hover:border-rose-400/70 cursor-pointer shadow-sm"
            >
              <LogOut className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-rose-300" />
              <span className="text-[11px] sm:text-xs font-bold whitespace-nowrap">خروج</span>
            </button>

            <h1 className="font-display text-xs sm:text-base font-bold text-amber-100 truncate max-w-[92px] sm:max-w-[180px]">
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

          <div className="flex items-center gap-1 min-w-0 overflow-x-auto custom-scroll py-0.5">
            {headerRightExtra}

            {config.isSpectator && (
              <div className="min-h-[36px] px-2 sm:px-2.5 rounded-xl bg-sky-500/20 border border-sky-400/50 text-sky-200 text-[11px] sm:text-xs font-bold flex items-center gap-1 whitespace-nowrap">
                <Eye className="w-3.5 h-3.5 shrink-0" />
                <span>وضع المشاهدة</span>
              </div>
            )}

            {config.tournamentCode && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.uiClick();
                  setShowTournamentBracket(true);
                }}
                className="min-h-[44px] px-2 sm:px-2.5 rounded-xl bg-amber-500/20 border border-amber-400/55 text-amber-200 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Trophy className="w-3.5 h-3.5 shrink-0" />
                <span>البطولة</span>
              </button>
            )}

            {/* Prominent Landscape Rotation Toggle ("لعب بالعرض") */}
            <button
              type="button"
              onClick={toggleLandscape}
              aria-label="لعب بالعرض"
              aria-pressed={landscapeMode}
              className={`min-h-[44px] px-2 sm:px-2.5 rounded-xl text-xs font-bold border flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
                landscapeMode
                  ? 'bg-amber-500/20 border-amber-400/55 text-amber-200'
                  : 'bg-slate-900/70 border-slate-700/70 text-slate-200 hover:border-amber-400/40'
              }`}
            >
              <RotateCw className="w-3.5 h-3.5 shrink-0" />
              <span>لعب بالعرض</span>
            </button>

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
                const voiceState = voicePeers[p.id];
                const isSpeaking = Boolean(voiceState?.speaking);
                const hasMic = Boolean(voiceState?.micActive);
                const disconnectedTooLong =
                  !p.connected &&
                  p.disconnectedAt &&
                  Date.now() - p.disconnectedAt > RECONNECT_GRACE_MS;

                return (
                  <div
                    key={p.id}
                    className={`flex items-center gap-1.5 shrink-0 pr-1.5 rounded-full transition ${
                      isTurn || isSpeaking ? 'opacity-100' : 'opacity-70'
                    }`}
                  >
                    <div className="relative">
                      <div
                        className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full overflow-hidden bg-gradient-to-br ${tone} flex items-center justify-center text-[11px] font-bold transition-shadow ${
                          isSpeaking
                            ? 'ring-2 ring-emerald-400 ring-offset-1 ring-offset-slate-950 shadow-[0_0_12px_rgba(52,211,153,0.9)]'
                            : isTurn
                            ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-slate-950 shadow-[0_0_10px_rgba(251,191,36,0.75)]'
                            : 'border border-white/25'
                        }`}
                      >
                        <PlayerAvatar
                          avatar={p.avatar}
                          fallbackText={p.name}
                          size="fill"
                          showGoldBorder={false}
                        />
                      </div>
                      {hasMic && (
                        <span className="absolute -top-1 -left-1 w-3 h-3 rounded-full bg-emerald-500 border border-slate-950 flex items-center justify-center">
                          <Mic className="w-2 h-2 text-slate-950" />
                        </span>
                      )}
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
                    <div className="flex flex-col min-w-0 leading-tight">
                      <span className="text-[11px] sm:text-xs font-semibold text-slate-100 max-w-[82px] truncate">
                        {p.name}
                      </span>
                      {p.titleLabel && (
                        <span className="text-[9px] font-bold text-amber-300/90 max-w-[82px] truncate">
                          {p.titleLabel}
                        </span>
                      )}
                    </div>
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
              {isRoomSynced &&
                room.status === 'finished' &&
                (!activeMatchIdRef.current ||
                  !room.matchId ||
                  room.matchId === activeMatchIdRef.current) &&
                rematchDismissed &&
                !config.isSpectator && (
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

        {/* Floating Reaction Bubble */}
        {latestBubble && (
          <div className="pointer-events-none fixed top-24 right-3 z-40 glass-panel rounded-xl px-3 py-1.5 text-xs flex items-center gap-2 animate-bounce">
            <span className="text-slate-300 font-medium">{latestBubble.sender}:</span>
            <span className="text-base">{latestBubble.emoji}</span>
          </div>
        )}

        {/* Left-Side Vertically Draggable Live Chat, 20 Emojis & 5 Shared Voice Taunts + WebRTC Mic */}
        <GameSocialDrawer
          config={config}
          open={socialOpen}
          onOpenChange={setSocialOpen}
          onSocialMetaChange={setSocialMeta}
          isCssRotated={isCssRotated}
        />

        {/* 60 FPS Victory Particle Celebration Canvas Overlay */}
        <VictoryCelebrationCanvas
          active={isRoomSynced && (Boolean(victoryActive) || Boolean(forfeitInfo?.didIWin))}
        />

        {/* Exit Match Confirmation Modal */}
        {showExitConfirm && (
          <div
            onClick={() => setShowExitConfirm(false)}
            className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="glass-panel rounded-2xl w-full max-w-xs p-5 space-y-4 border border-amber-400/35 shadow-2xl text-center"
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-400/40 text-rose-300 flex items-center justify-center mx-auto">
                <LogOut className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-base sm:text-lg font-bold text-amber-100">
                  تأكيد الخروج من اللعبة؟
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  هل تريد مغادرة المباراة الحالية والعودة إلى القائمة الرئيسية؟
                </p>
              </div>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.uiClick();
                    setShowExitConfirm(false);
                  }}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-700 bg-slate-900/80 hover:bg-slate-800 text-xs sm:text-sm font-bold text-slate-200 cursor-pointer"
                >
                  متابعة اللعب
                </button>
                <button
                  type="button"
                  onClick={confirmAndExit}
                  className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 text-xs sm:text-sm font-bold text-white shadow-lg cursor-pointer"
                >
                  تأكيد الخروج
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Live Tournament Bracket Modal (when playing inside a tournament match) */}
        {config.tournamentCode && (
          <TournamentBracketModal
            isOpen={showTournamentBracket}
            tournamentCode={config.tournamentCode}
            gameTitle={title}
            onClose={() => setShowTournamentBracket(false)}
          />
        )}

        {/* Forfeit Victory / Loss Overlay when an online player leaves or disconnects mid-match */}
        {forfeitInfo && !rematchDismissed && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="glass-panel rounded-2xl w-full max-w-sm p-6 text-center space-y-4 border border-amber-400/45 shadow-2xl">
              {forfeitInfo.didIWin ? (
                <Trophy className="w-14 h-14 text-amber-300 mx-auto drop-shadow-[0_0_18px_rgba(251,191,36,0.5)]" />
              ) : (
                <LogOut className="w-12 h-12 text-rose-400 mx-auto" />
              )}
              <div className="space-y-1.5">
                <h3 className="font-display text-xl sm:text-2xl font-bold text-amber-100">
                  {forfeitInfo.didIWin ? 'فزت بالمباراة! 🏆' : 'انتهت المباراة'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-300">
                  {forfeitInfo.didIWin
                    ? `انسحب ${forfeitInfo.loserName} من المباراة، تم احتساب الفوز لك!`
                    : `غادر ${forfeitInfo.loserName} المباراة وتم احتسابه خاسراً.`}
                </p>
              </div>
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={confirmAndExit}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-700 text-sm font-semibold text-slate-200 hover:bg-white/5 cursor-pointer"
                >
                  العودة للوبي
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.uiClick();
                    if (config.roomCode) toggleRematchVote(config.roomCode, !me?.wantsRematch);
                  }}
                  className="flex-1 min-h-[44px] rounded-xl gold-button text-sm font-bold cursor-pointer"
                >
                  {me?.wantsRematch ? 'إلغاء الطلب' : 'لعب مرة أخرى'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Rematch Voting Modal at Match End (hidden for spectators, forfeit overlay, or before room sync) */}
        {config.mode === 'online' &&
          config.roomCode &&
          !config.isSpectator &&
          isRoomSynced &&
          !forfeitInfo &&
          room?.status === 'finished' &&
          (!activeMatchIdRef.current ||
            !room.matchId ||
            room.matchId === activeMatchIdRef.current) &&
          !rematchDismissed && (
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
                  onClick={confirmAndExit}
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

        {/* Main Game Viewport + Dedicated Non-Overlapping Right Voice Controls Rail */}
        <div className="flex-1 min-h-0 w-full flex flex-row overflow-hidden relative">
          <main className="flex-1 min-w-0 min-h-0 relative overflow-hidden flex flex-col">
            {children}
          </main>

          <aside
            aria-label="أدوات الصوت"
            className="w-[54px] shrink-0 h-full flex flex-col items-center justify-center relative z-20 border-l border-amber-400/10 bg-slate-950/35"
          >
            <FloatingVoiceControls
              docked
              isCssRotated={isCssRotated}
              zClassName="z-20"
              roomCode={config.roomCode}
              playerName={
                room?.players?.[myId]?.name ||
                config.playerNames[config.localPlayerIndex ?? 0] ||
                config.playerNames[0] ||
                'Player'
              }
              isOnlineRoom={config.mode === 'online' && Boolean(config.roomCode)}
            />
          </aside>
        </div>
      </div>
      </GameShellSocialContext.Provider>
    </GameShellLandscapeContext.Provider>
  );
};
