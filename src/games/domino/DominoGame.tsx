import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Palette, SkipForward, Trophy } from 'lucide-react';
import { GameLaunchConfig, RoomData } from '../../types/game';
import { GameShell } from '../../components/GameShell';
import { CardHandCue, RealisticCardHandOverlay } from '../../components/RealisticCardHandOverlay';
import { TableCustomizerPopover } from '../../components/TableCustomizerPopover';
import { useElementSize } from '../../hooks/useElementSize';
import { useCosmeticsPreferences, WOVEN_BAIZE_GRAIN_CSS } from '../../services/cosmeticsService';
import { soundEngine } from '../../utils/soundEngine';
import { generateMatchId, getOrCreatePlayerId, subscribeToRoom, updateRoomState } from '../../services/roomService';
import { normalizeDominoState } from '../../services/gameStateNormalizer';
import { reportTournamentMatchWinner } from '../../services/tournamentService';
import { awardMatchXp } from '../../services/playerProfileService';
import {
  chooseAIDominoAction,
  computeAllFivesOpenSum,
  createDominoRound,
  DominoState,
  DominoTile,
  drawFromBoneyard,
  getPlayableEnds,
  passDominoTurn,
  playDominoTile,
} from './engine';
import { computeSnakeLayout } from './snakeLayout';

interface Props {
  config: GameLaunchConfig;
  onExit: () => void;
}

const PIP_MAP: Record<number, [number, number][]> = {
  0: [],
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

const PIP_COLORS: Record<number, string> = {
  1: '#DC2626',
  2: '#059669',
  3: '#2563EB',
  4: '#7C3AED',
  5: '#D97706',
  6: '#0F172A',
};

const DominoHalf: React.FC<{ val: number; pipSize?: string }> = ({ val, pipSize = 'w-1.5 h-1.5' }) => {
  const pips = PIP_MAP[val] || [];
  const color = PIP_COLORS[val] || '#0F172A';
  return (
    <div className="relative w-full h-full">
      {pips.map(([x, y], i) => (
        <span
          key={i}
          className={`${pipSize} rounded-full absolute -translate-x-1/2 -translate-y-1/2`}
          style={{
            left: `${x}%`,
            top: `${y}%`,
            backgroundColor: color,
            boxShadow:
              'inset 0 1.5px 2px rgba(0,0,0,0.85), 0 0.75px 0 rgba(255,255,255,0.8)',
          }}
        />
      ))}
    </div>
  );
};

interface ScorePopup {
  id: number;
  points: number;
  playerName: string;
  x: number;
  y: number;
}

export const DominoGame: React.FC<Props> = ({ config, onExit }) => {
  const ruleset = config.dominoRuleset || 'allFives';
  const targetScore = config.dominoTarget || 100;
  const [state, setState] = useState<DominoState>(() =>
    createDominoRound(ruleset, targetScore, [0, 0], 1, 0, 0, config.playerNames)
  );
  const [selectedTileIdx, setSelectedTileIdx] = useState<number | null>(null);
  const [localPassCurtain, setLocalPassCurtain] = useState(false);
  const [scorePopups, setScorePopups] = useState<ScorePopup[]>([]);
  const popupIdRef = useRef(0);

  const stateRef = useRef(state);
  stateRef.current = state;

  const [showTableCustomizer, setShowTableCustomizer] = useState(false);
  const { tableFelt, handPreferences } = useCosmeticsPreferences();
  const { ref: boardBoxRef, width: boxW, height: boxH } = useElementSize<HTMLDivElement>();
  const [handCue, setHandCue] = useState<CardHandCue | null>(null);
  const handCueIdRef = useRef(0);

  const triggerDominoHand = useCallback(
    (
      action: 'place' | 'draw',
      actor: 'self' | 'opponent',
      tile?: DominoTile,
      side?: 'left' | 'right'
    ) => {
      if (!handPreferences.domino) return;
      handCueIdRef.current += 1;
      setHandCue({
        id: handCueIdRef.current,
        game: 'domino',
        action,
        actor,
        dominoTile: tile ? { a: tile.a, b: tile.b } : undefined,
        faceDown: action === 'draw' || !tile,
        targetXPct: side === 'left' ? 38 : side === 'right' ? 62 : 50,
        targetYPct: 50,
      });
    },
    [handPreferences.domino]
  );

  const spawnScorePopup = useCallback(
    (points: number, playerIndex: 0 | 1, side?: 'left' | 'right') => {
      if (points <= 0) return;
      const id = ++popupIdRef.current;
      const x =
        side === 'left'
          ? Math.max(70, boxW * 0.3)
          : side === 'right'
          ? Math.min(boxW - 70, boxW * 0.7)
          : Math.max(80, boxW * 0.5);
      const y = Math.max(52, boxH * 0.44);
      setScorePopups((prev) => [
        ...prev,
        { id, points, playerName: config.playerNames[playerIndex] || `Player ${playerIndex + 1}`, x, y },
      ]);
      setTimeout(() => {
        setScorePopups((prev) => prev.filter((p) => p.id !== id));
      }, 1350);
    },
    [boxW, boxH, config.playerNames]
  );

  const viewerPlayer: 0 | 1 =
    config.mode === 'online'
      ? ((config.localPlayerIndex ?? 0) as 0 | 1)
      : config.mode === 'local'
      ? state.currentPlayer
      : 0;

  const [isRoomSynced, setIsRoomSynced] = useState<boolean>(config.mode !== 'online');
  const isRoomSyncedRef = useRef<boolean>(config.mode !== 'online');
  isRoomSyncedRef.current = isRoomSynced;
  const activeMatchIdRef = useRef<string | null>(config.matchId || null);

  const hasRoundWinner = state.roundWinner === 0 || state.roundWinner === 1;
  const hasMatchWinner = state.matchWinner === 0 || state.matchWinner === 1;
  const safeChain = Array.isArray(state.chain) ? state.chain : [];
  const safeBoneyard = Array.isArray(state.boneyard) ? state.boneyard : [];
  const safeScores: [number, number] = [
    typeof state.scores?.[0] === 'number' ? state.scores[0] : 0,
    typeof state.scores?.[1] === 'number' ? state.scores[1] : 0,
  ];

  const isHumanTurn =
    isRoomSynced &&
    !config.isSpectator &&
    !hasRoundWinner &&
    !hasMatchWinner &&
    (config.mode === 'local' ||
      (config.mode === 'ai' && state.currentPlayer === 0) ||
      (config.mode === 'online' && state.currentPlayer === (config.localPlayerIndex ?? 0)));

  const syncOnline = useCallback(
    async (next: DominoState) => {
      if (config.isSpectator) return;
      if (config.mode === 'online' && config.roomCode) {
        const matchId = activeMatchIdRef.current || config.matchId || undefined;
        const payload: DominoState = matchId ? { ...next, matchId } : next;
        const finished = payload.matchWinner === 0 || payload.matchWinner === 1;
        await updateRoomState(config.roomCode, {
          gameState: payload,
          status: finished ? 'finished' : 'playing',
          ...(matchId ? { matchId } : {}),
          ...(finished
            ? {
                winner: payload.matchWinner,
                endReason: payload.lastMessage || 'target_score',
              }
            : {}),
          turnStartedAt: Date.now(),
        });
      }
    },
    [config.mode, config.roomCode, config.isSpectator, config.matchId]
  );

  const matchXpAwardedRef = useRef(false);
  useEffect(() => {
    if (!isRoomSynced || (state.matchWinner !== 0 && state.matchWinner !== 1)) {
      matchXpAwardedRef.current = false;
      return;
    }
    if (config.isSpectator || matchXpAwardedRef.current) return;
    matchXpAwardedRef.current = true;
    const matchId = activeMatchIdRef.current || config.matchId || 'local';
    console.info('[MatchEnd]', {
      game: 'domino',
      roomCode: config.roomCode || 'offline',
      matchId,
      winner: state.matchWinner,
      endReason: state.lastMessage || 'target_score',
    });
    const won =
      config.mode === 'local' ||
      (config.mode === 'ai' && state.matchWinner === 0) ||
      (config.mode === 'online' && state.matchWinner === (config.localPlayerIndex ?? 0));
    awardMatchXp({
      gameId: 'domino',
      won,
      matchKey: `domino-${config.roomCode || 'local'}-${matchId}-${state.roundNumber}-${state.turnId}-${state.matchWinner}`,
    });
    if (won && config.mode === 'online' && config.tournamentCode && config.tournamentMatchId) {
      void reportTournamentMatchWinner({
        tournamentCode: config.tournamentCode,
        matchId: config.tournamentMatchId,
        winnerId: getOrCreatePlayerId(),
      });
    }
  }, [
    isRoomSynced,
    state.matchWinner,
    state.lastMessage,
    state.roundNumber,
    state.turnId,
    config.mode,
    config.roomCode,
    config.matchId,
    config.localPlayerIndex,
    config.isSpectator,
    config.tournamentCode,
    config.tournamentMatchId,
  ]);

  const spectatorHydratedRef = useRef(false);
  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    spectatorHydratedRef.current = false;
    isRoomSyncedRef.current = false;
    setIsRoomSynced(false);
    const unsub = subscribeToRoom<DominoState>(config.roomCode, (room: RoomData<DominoState> | null) => {
      if (!room) return;
      const targetMatchId = room.matchId || activeMatchIdRef.current || config.matchId || null;
      if (targetMatchId) activeMatchIdRef.current = targetMatchId;

      if (
        !isRoomSyncedRef.current &&
        room.status !== 'playing' &&
        !(config.isSpectator && room.status === 'finished' && room.gameState)
      ) {
        return;
      }

      const incoming = room.gameState
        ? normalizeDominoState(room.gameState, config.playerNames)
        : null;
      const incomingMatchId = incoming?.matchId;
      const hasStaleOrMissingState =
        !incoming || (Boolean(targetMatchId) && incomingMatchId !== targetMatchId);

      if (
        hasStaleOrMissingState &&
        room.status === 'playing' &&
        config.isHost &&
        !config.isSpectator
      ) {
        const seeded: DominoState = {
          ...createDominoRound(ruleset, targetScore, [0, 0], 1, 0, 1, config.playerNames),
          ...(targetMatchId ? { matchId: targetMatchId } : {}),
        };
        isRoomSyncedRef.current = true;
        setIsRoomSynced(true);
        setState(seeded);
        updateRoomState(config.roomCode!, {
          gameState: seeded,
          status: 'playing',
          ...(targetMatchId ? { matchId: targetMatchId } : {}),
          winner: null,
          endReason: null,
          turnStartedAt: Date.now(),
        });
        return;
      }

      if (!incoming) return;
      if (targetMatchId && incomingMatchId !== targetMatchId) return;

      const needsInitialSync = !isRoomSyncedRef.current;
      const needsSpectatorInit = Boolean(config.isSpectator && !spectatorHydratedRef.current);
      if (needsInitialSync || needsSpectatorInit || incoming.turnId > stateRef.current.turnId) {
        if (!needsInitialSync && !needsSpectatorInit && incoming.turnId > stateRef.current.turnId) {
          const prev = stateRef.current;
          if (prev.currentPlayer !== viewerPlayer) {
            const prevChain = Array.isArray(prev.chain) ? prev.chain : [];
            const nextChain = Array.isArray(incoming.chain) ? incoming.chain : [];
            if (nextChain.length > prevChain.length) {
              const placedRight =
                prevChain.length === 0 ||
                nextChain[nextChain.length - 1]?.tile?.id !== prevChain[prevChain.length - 1]?.tile?.id;
              const placedNode = placedRight
                ? nextChain[nextChain.length - 1]
                : nextChain[0];
              if (placedNode?.tile) {
                triggerDominoHand(
                  'place',
                  'opponent',
                  placedNode.tile,
                  placedRight ? 'right' : 'left'
                );
              }
            } else if (
              Array.isArray(incoming.boneyard) &&
              Array.isArray(prev.boneyard) &&
              incoming.boneyard.length < prev.boneyard.length
            ) {
              triggerDominoHand('draw', 'opponent');
            }
          }
        }
        spectatorHydratedRef.current = true;
        isRoomSyncedRef.current = true;
        setIsRoomSynced(true);
        if (!needsInitialSync) {
          const prevScores = Array.isArray(stateRef.current.scores)
            ? stateRef.current.scores
            : [0, 0];
          const g0 = incoming.scores[0] - (prevScores[0] ?? 0);
          const g1 = incoming.scores[1] - (prevScores[1] ?? 0);
          if (g0 > 0) spawnScorePopup(g0, 0);
          if (g1 > 0) spawnScorePopup(g1, 1);
        }
        setState(incoming);
        setSelectedTileIdx(null);
      }
    });
    return () => unsub();
  }, [
    config.mode,
    config.roomCode,
    config.isHost,
    config.isSpectator,
    config.matchId,
    config.playerNames,
    ruleset,
    targetScore,
    viewerPlayer,
    spawnScorePopup,
    triggerDominoHand,
  ]);

  const snakeLayout = useMemo(
    () => computeSnakeLayout(safeChain, boxW, boxH),
    [safeChain, boxW, boxH]
  );

  const oppPlayer: 0 | 1 = viewerPlayer === 0 ? 1 : 0;
  const viewerHand = useMemo(
    () => (Array.isArray(state.hands?.[viewerPlayer]) ? state.hands[viewerPlayer] : []),
    [state.hands, viewerPlayer]
  );
  const oppHand = Array.isArray(state.hands?.[oppPlayer]) ? state.hands[oppPlayer] : [];

  const playableByIndex = useMemo(() => {
    if (!isHumanTurn) return new Map<number, ('left' | 'right')[]>();
    const map = new Map<number, ('left' | 'right')[]>();
    viewerHand.forEach((tile, idx) => {
      const ends = getPlayableEnds(safeChain, tile);
      if (ends.length > 0) map.set(idx, ends);
    });
    return map;
  }, [isHumanTurn, viewerHand, safeChain]);

  const selectedPlayableEnds =
    selectedTileIdx !== null ? playableByIndex.get(selectedTileIdx) || [] : [];

  const handlePlayTileOnEnd = useCallback(
    (tileIdx: number, side: 'left' | 'right') => {
      soundEngine.dominoClack();
      const prev = stateRef.current;
      const mover = prev.currentPlayer;
      const playedTile = prev.hands[mover]?.[tileIdx];
      if (playedTile) {
        triggerDominoHand('place', 'self', playedTile, side);
      }
      const next = playDominoTile(prev, tileIdx, side, config.playerNames);
      const gained = next.scores[mover] - prev.scores[mover];
      if (gained > 0 && ruleset === 'allFives') {
        spawnScorePopup(gained, mover, side);
      }
      const nextHasRoundWinner = next.roundWinner === 0 || next.roundWinner === 1;
      if (nextHasRoundWinner) soundEngine.winFanfare();
      setSelectedTileIdx(null);
      setState(next);
      syncOnline(next);
      if (config.mode === 'local' && !nextHasRoundWinner && next.currentPlayer !== prev.currentPlayer) {
        setLocalPassCurtain(true);
      }
    },
    [config.playerNames, config.mode, ruleset, spawnScorePopup, syncOnline, triggerDominoHand]
  );

  const handleSelectHandTile = (idx: number) => {
    if (!isHumanTurn) return;
    const ends = playableByIndex.get(idx);
    if (!ends || ends.length === 0) return;

    if (safeChain.length === 0) {
      handlePlayTileOnEnd(idx, 'right');
      return;
    }

    if (ends.length === 1) {
      handlePlayTileOnEnd(idx, ends[0]);
      return;
    }

    soundEngine.uiClick();
    setSelectedTileIdx(selectedTileIdx === idx ? null : idx);
  };

  const handleDraw = () => {
    if (!isHumanTurn || safeBoneyard.length === 0 || ruleset === 'block') return;
    soundEngine.dominoClack();
    triggerDominoHand('draw', 'self');
    const next = drawFromBoneyard(state, config.playerNames);
    setState(next);
    syncOnline(next);
  };

  const handlePass = () => {
    if (!isHumanTurn) return;
    soundEngine.uiClick();
    const next = passDominoTurn(state, config.playerNames);
    const nextHasRoundWinner = next.roundWinner === 0 || next.roundWinner === 1;
    if (nextHasRoundWinner) soundEngine.winFanfare();
    setSelectedTileIdx(null);
    setState(next);
    syncOnline(next);
    if (config.mode === 'local' && !nextHasRoundWinner) {
      setLocalPassCurtain(true);
    }
  };

  // AI Turn automation
  useEffect(() => {
    if (config.mode !== 'ai') return;
    if (hasRoundWinner || hasMatchWinner || state.currentPlayer !== 1) return;

    const t = setTimeout(() => {
      const prev = stateRef.current;
      const act = chooseAIDominoAction(prev, config.difficulty);
      if (act.type === 'play') {
        soundEngine.dominoClack();
        const aiTile = prev.hands[1]?.[act.tileIndex];
        if (aiTile) {
          triggerDominoHand('place', 'opponent', aiTile, act.side);
        }
        const next = playDominoTile(prev, act.tileIndex, act.side, config.playerNames);
        const gained = next.scores[1] - prev.scores[1];
        if (gained > 0 && ruleset === 'allFives') {
          spawnScorePopup(gained, 1, act.side);
        }
        if (next.roundWinner === 0 || next.roundWinner === 1) soundEngine.winFanfare();
        setState(next);
      } else if (act.type === 'draw') {
        soundEngine.dominoClack();
        triggerDominoHand('draw', 'opponent');
        setState(drawFromBoneyard(prev, config.playerNames));
      } else {
        const next = passDominoTurn(prev, config.playerNames);
        if (next.roundWinner === 0 || next.roundWinner === 1) soundEngine.winFanfare();
        setState(next);
      }
    }, 620);

    return () => clearTimeout(t);
  }, [config.mode, config.difficulty, config.playerNames, ruleset, spawnScorePopup, state, hasRoundWinner, hasMatchWinner, triggerDominoHand]);

  const handleNextRound = () => {
    soundEngine.uiClick();
    const starter: 0 | 1 = state.roundWinner === 1 ? 1 : 0;
    const next = createDominoRound(
      ruleset,
      targetScore,
      safeScores,
      state.roundNumber + 1,
      starter,
      state.turnId + 1,
      config.playerNames
    );
    setSelectedTileIdx(null);
    setState(next);
    syncOnline(next);
  };

  const handleRestartMatch = () => {
    const nextMatchId =
      config.mode === 'online' ? generateMatchId() : activeMatchIdRef.current || undefined;
    if (nextMatchId) activeMatchIdRef.current = nextMatchId;
    const fresh: DominoState = {
      ...createDominoRound(
        ruleset,
        targetScore,
        [0, 0],
        1,
        0,
        config.mode === 'online' ? Math.max(1, stateRef.current.turnId + 1) : state.turnId + 1,
        config.playerNames
      ),
      ...(nextMatchId ? { matchId: nextMatchId } : {}),
    };
    setSelectedTileIdx(null);
    setState(fresh);
    if (config.mode === 'online' && config.roomCode && !config.isSpectator) {
      void updateRoomState(config.roomCode, {
        gameState: fresh,
        status: 'playing',
        ...(nextMatchId ? { matchId: nextMatchId } : {}),
        winner: null,
        endReason: null,
        turnStartedAt: Date.now(),
      });
    }
  };

  const openEndSum = computeAllFivesOpenSum(safeChain);
  const canPlayAny = playableByIndex.size > 0;
  const mustDrawOrPass = isHumanTurn && !canPlayAny;

  return (
    <GameShell
      title="Dominoes"
      config={config}
      statusBanner={state.lastMessage}
      victoryActive={isRoomSynced && (hasRoundWinner || hasMatchWinner)}
      onExit={onExit}
      onRestart={handleRestartMatch}
      headerRightExtra={
        <button
          type="button"
          onClick={() => {
            soundEngine.uiClick();
            setShowTableCustomizer(true);
          }}
          aria-label="لون الطاولة"
          className="min-h-[40px] px-2.5 rounded-xl text-xs font-bold text-amber-100 bg-slate-900/75 border border-amber-400/35 hover:bg-amber-500/15 flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <Palette className="w-4 h-4 text-emerald-300 shrink-0" />
          <span>لون الطاولة</span>
        </button>
      }
    >
      <div className="flex-1 min-h-0 flex flex-col p-2 sm:p-3 gap-2 overflow-hidden">
        {/* Top Scoreboard & Opponent Hand Count */}
        <div className="shrink-0 grid grid-cols-3 items-center gap-2 px-3 py-1.5 rounded-xl glass-card">
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-amber-100 truncate">
              {config.playerNames[viewerPlayer]}
            </div>
            <div className="font-mono-tabular text-xs text-slate-300">
              Score: <strong className="text-amber-300">{safeScores[viewerPlayer]}</strong> / {targetScore}
            </div>
          </div>

          <div className="text-center">
            <div
              className={`text-[11px] font-semibold uppercase tracking-wide ${
                ruleset === 'allFives' && openEndSum > 0 && openEndSum % 5 === 0
                  ? 'text-amber-300'
                  : 'text-emerald-300'
              }`}
            >
              {ruleset === 'allFives' ? `Open Ends: ${openEndSum}` : ruleset}
            </div>
            <div className="text-[11px] text-slate-400 font-mono-tabular">
              Boneyard: {safeBoneyard.length}
            </div>
          </div>

          <div className="min-w-0 text-right">
            <div className="text-xs sm:text-sm font-bold text-slate-200 truncate">
              {config.playerNames[oppPlayer]} ({oppHand.length})
            </div>
            <div className="font-mono-tabular text-xs text-slate-300">
              Score: <strong className="text-amber-300">{safeScores[oppPlayer]}</strong> / {targetScore}
            </div>
          </div>
        </div>

        {/* Felt Domino Table with Smart Snake Auto-Wrap */}
        <div
          ref={boardBoxRef}
          className="flex-1 min-h-0 rounded-2xl relative overflow-hidden shadow-inner"
          style={{
            backgroundImage: `${WOVEN_BAIZE_GRAIN_CSS}, ${tableFelt.tableCss}`,
            border:
              tableFelt.id === 'obsidian'
                ? '2px solid rgba(212, 175, 55, 0.72)'
                : '2px solid rgba(146, 64, 14, 0.65)',
            boxShadow: 'inset 0 0 40px rgba(0,0,0,0.55)',
          }}
        >
          {safeChain.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <p className="text-xs sm:text-sm text-emerald-100/60 font-medium">
                Tap a domino below to open the table
              </p>
            </div>
          )}

          {snakeLayout.tiles.map((item) => (
            <div
              key={`${item.placed.tile.id}-${item.index}`}
              className="absolute rounded-md flex items-center justify-between transition-all duration-200"
              style={{
                left: item.cx,
                top: item.cy,
                width: item.w,
                height: item.h,
                transform: `translate(-50%, -50%) rotate(${item.rotationDeg}deg)`,
                background: 'linear-gradient(155deg, #FFFDF9 0%, #EFE5D3 65%, #DFD0B4 100%)',
                boxShadow:
                  '0 4px 10px rgba(0,0,0,0.52), 0 1px 2px rgba(0,0,0,0.4), inset 0 1px 0 #FFFFFF',
                border: '1px solid #B8A37E',
              }}
            >
              <div className="w-1/2 h-full p-0.5">
                <DominoHalf val={item.placed.leftPip} pipSize="w-1 h-1 sm:w-1.5 sm:h-1.5" />
              </div>
              <div className="relative w-px h-4/5 bg-slate-500/70 shrink-0 flex items-center justify-center">
                <span className="w-1 h-1 rounded-full bg-amber-600/80 shadow-xs" />
              </div>
              <div className="w-1/2 h-full p-0.5">
                <DominoHalf val={item.placed.rightPip} pipSize="w-1 h-1 sm:w-1.5 sm:h-1.5" />
              </div>
            </div>
          ))}

          {/* All Fives Floating Score Popups */}
          {scorePopups.map((popup) => (
            <div
              key={popup.id}
              className="absolute z-30 pointer-events-none -translate-x-1/2 -translate-y-1/2 animate-bounce"
              style={{ left: popup.x, top: popup.y }}
            >
              <div className="px-3 py-1 rounded-xl bg-amber-400 text-slate-950 font-display font-bold text-sm sm:text-base shadow-[0_0_24px_rgba(251,191,36,0.9)] border border-white/80 whitespace-nowrap">
                +{popup.points} pts!
              </div>
            </div>
          ))}

          {/* Left / Right Open End Selection Anchors when a multi-end tile is selected */}
          {selectedTileIdx !== null && selectedPlayableEnds.includes('left') && (
            <button
              type="button"
              onClick={() => handlePlayTileOnEnd(selectedTileIdx, 'left')}
              style={{
                left: snakeLayout.leftAnchor.x,
                top: snakeLayout.leftAnchor.y,
                transform: 'translate(-50%, -50%)',
              }}
              className="absolute z-20 min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-amber-400/90 text-slate-950 font-bold text-xs shadow-[0_0_20px_rgba(251,191,36,0.85)] border-2 border-white animate-pulse cursor-pointer"
            >
              Left
            </button>
          )}
          {selectedTileIdx !== null && selectedPlayableEnds.includes('right') && (
            <button
              type="button"
              onClick={() => handlePlayTileOnEnd(selectedTileIdx, 'right')}
              style={{
                left: snakeLayout.rightAnchor.x,
                top: snakeLayout.rightAnchor.y,
                transform: 'translate(-50%, -50%)',
              }}
              className="absolute z-20 min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-amber-400/90 text-slate-950 font-bold text-xs shadow-[0_0_20px_rgba(251,191,36,0.85)] border-2 border-white animate-pulse cursor-pointer"
            >
              Right
            </button>
          )}
          <RealisticCardHandOverlay cue={handCue} enabled={handPreferences.domino} />
        </div>

        {/* Bottom Hand Tray + Draw/Pass Action */}
        <div className="shrink-0 glass-card rounded-2xl p-2 sm:p-2.5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-[11px] sm:text-xs text-slate-300 truncate">
              {state.lastMessage}
            </span>
            {mustDrawOrPass && (
              <div className="flex items-center gap-1.5 shrink-0">
                {ruleset !== 'block' && safeBoneyard.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleDraw}
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl gold-button text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Draw ({safeBoneyard.length})</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePass}
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>Pass Turn</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Responsive Fan-Arranged Hand */}
          <div className="flex items-center justify-center gap-1.5 sm:gap-2 overflow-x-auto custom-scroll py-1">
            {viewerHand.map((tile: DominoTile, idx: number) => {
              const playable = playableByIndex.has(idx);
              const selected = selectedTileIdx === idx;
              const fanTilt =
                viewerHand.length > 1
                  ? ((idx - (viewerHand.length - 1) / 2) / viewerHand.length) * 6
                  : 0;
              return (
                <button
                  key={tile.id}
                  type="button"
                  disabled={!playable}
                  onClick={() => handleSelectHandTile(idx)}
                  style={{
                    transform: `rotate(${selected ? 0 : fanTilt}deg) translateY(${
                      selected ? '-6px' : '0px'
                    })`,
                    background: 'linear-gradient(160deg, #FFFDF8 0%, #EAE0CC 100%)',
                  }}
                  className={`w-11 h-[72px] sm:w-12 sm:h-[84px] shrink-0 rounded-lg flex flex-col items-center justify-between p-1 transition-transform duration-150 border-2 ${
                    selected
                      ? 'border-amber-400 shadow-[0_0_16px_rgba(251,191,36,0.7)] cursor-pointer'
                      : playable
                      ? 'border-emerald-400/80 shadow-md hover:-translate-y-1 cursor-pointer'
                      : 'border-slate-500/50 opacity-50 cursor-not-allowed'
                  }`}
                >
                  <div className="w-full h-1/2">
                    <DominoHalf val={tile.a} pipSize="w-1.5 h-1.5" />
                  </div>
                  <div className="w-4/5 h-px bg-slate-400/80" />
                  <div className="w-full h-1/2">
                    <DominoHalf val={tile.b} pipSize="w-1.5 h-1.5" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Pass & Play Hand Privacy Curtain */}
      {localPassCurtain && config.mode === 'local' && !hasRoundWinner && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/95 backdrop-blur-md p-4">
          <div className="glass-panel rounded-2xl w-full max-w-xs p-6 text-center space-y-4">
            <h3 className="font-display text-xl font-bold text-amber-100">
              Pass Device to {config.playerNames[state.currentPlayer]}
            </h3>
            <p className="text-xs text-slate-300">
              Tap below when ready to reveal your domino hand.
            </p>
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setLocalPassCurtain(false);
              }}
              className="w-full min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
            >
              Reveal Hand
            </button>
          </div>
        </div>
      )}

      {/* Round / Match Winner Modal */}
      {isRoomSynced && hasRoundWinner && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-2xl w-full max-w-sm p-6 text-center space-y-4">
            <Trophy className="w-12 h-12 text-amber-300 mx-auto" />
            <h3 className="font-display text-2xl font-bold text-amber-100">
              {hasMatchWinner && (state.matchWinner === 0 || state.matchWinner === 1)
                ? `${config.playerNames[state.matchWinner]} Wins the Match!`
                : state.roundWinner === 0 || state.roundWinner === 1
                ? `${config.playerNames[state.roundWinner]} Wins Round ${state.roundNumber}`
                : `Round ${state.roundNumber} Complete`}
            </h3>
            <p className="text-sm text-slate-300">{state.lastMessage}</p>
            <p className="font-mono-tabular text-base font-bold text-amber-300">
              {safeScores[0]} – {safeScores[1]}
            </p>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={onExit}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-700 text-sm font-semibold text-slate-200 hover:bg-white/5 cursor-pointer"
              >
                Lobby
              </button>
              <button
                type="button"
                onClick={hasMatchWinner ? handleRestartMatch : handleNextRound}
                className="flex-1 min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
              >
                {hasMatchWinner ? 'New Match' : 'Next Round'}
              </button>
            </div>
          </div>
        </div>
      )}
      <TableCustomizerPopover
        isOpen={showTableCustomizer}
        onClose={() => setShowTableCustomizer(false)}
        showTableFelt
        showVictoryFx
        titleAr="لون الطاولة وتأثير الفوز"
      />
    </GameShell>
  );
};
