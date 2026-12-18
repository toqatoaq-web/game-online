import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpDown, Box, Clock, Eye, RotateCw, Sparkles, Trophy } from 'lucide-react';
import { GameLaunchConfig, RoomData } from '../../types/game';
import { GameShell } from '../../components/GameShell';
import { CardHandCue, RealisticCardHandOverlay } from '../../components/RealisticCardHandOverlay';
import { TableCustomizerPopover } from '../../components/TableCustomizerPopover';
import { useElementSize } from '../../hooks/useElementSize';
import { useCosmeticsPreferences } from '../../services/cosmeticsService';
import { soundEngine } from '../../utils/soundEngine';
import { generateMatchId, getOrCreatePlayerId, subscribeToRoom, updateRoomState } from '../../services/roomService';
import { normalizeChessState } from '../../services/gameStateNormalizer';
import { reportTournamentMatchWinner } from '../../services/tournamentService';
import { awardMatchXp } from '../../services/playerProfileService';
import {
  ChessMove,
  ChessState,
  chooseAIChessMove,
  createInitialChessState,
  executeChessMove,
  getLegalMovesForColor,
  getMaterialAdvantage,
  PieceColor,
  PieceType,
} from './engine';
import { StauntonPiece } from './StauntonPieces';

interface Props {
  config: GameLaunchConfig;
  onExit: () => void;
}

type TimePreset = 'blitz3' | 'rapid10' | 'unlimited';

const CHESS_FINISHED_STATUSES = new Set<ChessState['status']>([
  'checkmate',
  'stalemate',
  'draw50',
  'drawRepetition',
  'drawMaterial',
  'timeout',
]);

const CAPTURE_ORDER: Record<PieceType, number> = {
  q: 5,
  r: 4,
  b: 3,
  n: 2,
  p: 1,
  k: 0,
};

function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped > 0 && clamped < 10000) {
    const secs = Math.floor(clamped / 1000);
    const tenths = Math.floor((clamped % 1000) / 100);
    return `0:0${secs}.${tenths}`;
  }
  const totalSec = Math.ceil(clamped / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const ChessGame: React.FC<Props> = ({ config, onExit }) => {
  const [timeCtrl, setTimeCtrl] = useState<TimePreset>(config.chessTimeControl || 'rapid10');
  const [state, setState] = useState<ChessState>(() =>
    createInitialChessState(config.chessTimeControl || 'rapid10')
  );
  const [is3D, setIs3D] = useState<boolean>(true);
  const [flipped, setFlipped] = useState<boolean>(
    config.mode === 'online' && (config.localPlayerIndex ?? 0) === 1
  );
  const [selectedSq, setSelectedSq] = useState<{ row: number; col: number } | null>(null);
  const [pendingPromo, setPendingPromo] = useState<ChessMove[] | null>(null);
  const [showFxModal, setShowFxModal] = useState(false);
  const { handPreferences } = useCosmeticsPreferences();
  const [handCue, setHandCue] = useState<CardHandCue | null>(null);
  const handCueIdRef = useRef(0);

  const stateRef = useRef(state);
  stateRef.current = state;

  const { ref: boardWrapRef, width: wrapW, height: wrapH } = useElementSize<HTMLDivElement>();
  const boardSize =
    wrapW > 0 && wrapH > 0 ? Math.floor(Math.min(wrapW, wrapH) * (is3D ? 0.94 : 1)) : 0;

  const triggerChessHand = useCallback(
    (
      move: { toRow: number; toCol: number },
      piece: { color: PieceColor; type: PieceType } | null | undefined,
      actor: 'self' | 'opponent'
    ) => {
      if (!handPreferences.chess || !piece) return;
      const visRow = flipped ? 7 - move.toRow : move.toRow;
      const visCol = flipped ? 7 - move.toCol : move.toCol;
      const sizePx = boardSize || Math.min(wrapW || 420, wrapH || 420);
      const targetXPct =
        wrapW > 0
          ? 50 + (((visCol + 0.5) / 8 - 0.5) * sizePx * 100) / wrapW
          : ((visCol + 0.5) / 8) * 100;
      const targetYPct =
        wrapH > 0
          ? 50 + (((visRow + 0.5) / 8 - 0.5) * sizePx * 100) / wrapH
          : ((visRow + 0.5) / 8) * 100;
      handCueIdRef.current += 1;
      setHandCue({
        id: handCueIdRef.current,
        game: 'chess',
        action: 'place',
        actor,
        chessPiece: {
          color: piece.color,
          type: piece.type,
        },
        targetXPct,
        targetYPct,
      });
    },
    [handPreferences.chess, flipped, boardSize, wrapW, wrapH]
  );

  const myColor: PieceColor =
    config.mode === 'online'
      ? (config.localPlayerIndex ?? 0) === 0
        ? 'w'
        : 'b'
      : 'w';

  const [isRoomSynced, setIsRoomSynced] = useState<boolean>(config.mode !== 'online');
  const isRoomSyncedRef = useRef<boolean>(config.mode !== 'online');
  isRoomSyncedRef.current = isRoomSynced;
  const activeMatchIdRef = useRef<string | null>(config.matchId || null);

  const isMatchFinished =
    CHESS_FINISHED_STATUSES.has(state.status) &&
    (state.winner === 'w' || state.winner === 'b' || state.winner === 'draw');

  const isHumanTurn =
    isRoomSynced &&
    !config.isSpectator &&
    state.status === 'playing' &&
    (config.mode === 'local' ||
      (config.mode === 'ai' && state.turn === 'w') ||
      (config.mode === 'online' && state.turn === myColor));

  const syncOnline = useCallback(
    async (next: ChessState) => {
      if (config.isSpectator) return;
      if (config.mode === 'online' && config.roomCode) {
        const matchId = activeMatchIdRef.current || config.matchId || undefined;
        const payload: ChessState = matchId ? { ...next, matchId } : next;
        const finished =
          CHESS_FINISHED_STATUSES.has(payload.status) &&
          (payload.winner === 'w' || payload.winner === 'b' || payload.winner === 'draw');
        await updateRoomState(config.roomCode, {
          gameState: payload,
          status: finished ? 'finished' : 'playing',
          ...(matchId ? { matchId } : {}),
          ...(finished
            ? { winner: payload.winner, endReason: payload.status }
            : {}),
          turnStartedAt: Date.now(),
        });
      }
    },
    [config.mode, config.roomCode, config.isSpectator, config.matchId]
  );

  const spectatorHydratedRef = useRef(false);
  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    spectatorHydratedRef.current = false;
    isRoomSyncedRef.current = false;
    setIsRoomSynced(false);
    const unsub = subscribeToRoom<ChessState>(config.roomCode, (room: RoomData<ChessState> | null) => {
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

      const incoming = room.gameState ? normalizeChessState(room.gameState) : null;
      const incomingMatchId = incoming?.matchId;
      const hasStaleOrMissingState =
        !incoming || (Boolean(targetMatchId) && incomingMatchId !== targetMatchId);

      if (
        hasStaleOrMissingState &&
        room.status === 'playing' &&
        config.isHost &&
        !config.isSpectator
      ) {
        const seeded: ChessState = {
          ...createInitialChessState(config.chessTimeControl || 'rapid10'),
          turnId: 1,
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
        if (
          !needsInitialSync &&
          !needsSpectatorInit &&
          incoming.turnId > stateRef.current.turnId &&
          incoming.lastMove
        ) {
          const movedPiece =
            incoming.board[incoming.lastMove.toRow]?.[incoming.lastMove.toCol] ?? null;
          if (movedPiece && movedPiece.color !== myColor) {
            triggerChessHand(incoming.lastMove, movedPiece, 'opponent');
          }
        }
        spectatorHydratedRef.current = true;
        isRoomSyncedRef.current = true;
        setIsRoomSynced(true);
        setState(incoming);
        setSelectedSq(null);
        setPendingPromo(null);
      }
    });
    return () => unsub();
  }, [
    config.mode,
    config.roomCode,
    config.isHost,
    config.isSpectator,
    config.matchId,
    config.chessTimeControl,
    myColor,
    triggerChessHand,
  ]);

  const matchXpAwardedRef = useRef(false);
  useEffect(() => {
    if (!isRoomSynced || !isMatchFinished) {
      matchXpAwardedRef.current = false;
      return;
    }
    if (config.isSpectator || matchXpAwardedRef.current) return;
    matchXpAwardedRef.current = true;
    const matchId = activeMatchIdRef.current || config.matchId || 'local';
    console.info('[MatchEnd]', {
      game: 'chess',
      roomCode: config.roomCode || 'offline',
      matchId,
      winner: state.winner,
      endReason: state.status,
    });
    const won =
      state.winner !== 'draw' &&
      (config.mode === 'local' ||
        (config.mode === 'ai' && state.winner === 'w') ||
        (config.mode === 'online' && state.winner === myColor));
    awardMatchXp({
      gameId: 'chess',
      won,
      matchKey: `chess-${config.roomCode || 'local'}-${matchId}-${state.turnId}-${state.status}-${state.winner}`,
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
    isMatchFinished,
    state.status,
    state.winner,
    state.turnId,
    myColor,
    config.mode,
    config.roomCode,
    config.matchId,
    config.isSpectator,
    config.tournamentCode,
    config.tournamentMatchId,
  ]);

  // Chess Clocks tick (100ms precision for <10s tenths display)
  useEffect(() => {
    if (!isRoomSynced || state.unlimitedClock || state.status !== 'playing') return;
    const iv = setInterval(() => {
      setState((prev) => {
        if (prev.status !== 'playing' || prev.unlimitedClock) return prev;
        const active = prev.turn;
        const nextMs = Math.max(0, prev.clocksMs[active] - 100);
        const nextClocks = { ...prev.clocksMs, [active]: nextMs };
        if (nextMs === 0) {
          if (config.mode === 'online' && !config.isHost) {
            return { ...prev, clocksMs: { ...prev.clocksMs, [active]: 100 } };
          }
          soundEngine.foulBuzz();
          const matchId = activeMatchIdRef.current || config.matchId || undefined;
          const timedOut: ChessState = {
            ...prev,
            clocksMs: nextClocks,
            status: 'timeout',
            winner: active === 'w' ? 'b' : 'w',
            turnId: prev.turnId + 1,
            ...(matchId ? { matchId } : {}),
          };
          if (config.mode === 'online' && config.isHost) {
            syncOnline(timedOut);
          }
          return timedOut;
        }
        return { ...prev, clocksMs: nextClocks };
      });
    }, 100);
    return () => clearInterval(iv);
  }, [isRoomSynced, state.unlimitedClock, state.status, config.mode, config.isHost, config.matchId, syncOnline]);

  const legalMoves = useMemo(
    () =>
      state.status === 'playing'
        ? getLegalMovesForColor(state.board, state.turn, state.castling, state.enPassant)
        : [],
    [state.board, state.turn, state.castling, state.enPassant, state.status]
  );

  const movesFromSelected = useMemo(() => {
    if (!selectedSq) return [];
    return legalMoves.filter(
      (m) => m.fromRow === selectedSq.row && m.fromCol === selectedSq.col
    );
  }, [legalMoves, selectedSq]);

  const applyMove = useCallback(
    (move: ChessMove) => {
      const movingPiece = stateRef.current.board[move.fromRow]?.[move.fromCol] ?? null;
      const resolvedPiece = movingPiece
        ? { color: movingPiece.color, type: move.promotion || movingPiece.type }
        : null;
      const actor: 'self' | 'opponent' =
        config.mode === 'ai'
          ? movingPiece?.color === 'b'
            ? 'opponent'
            : 'self'
          : config.mode === 'online'
          ? movingPiece?.color === myColor
            ? 'self'
            : 'opponent'
          : 'self';
      triggerChessHand(move, resolvedPiece, actor);
      const next = executeChessMove(stateRef.current, move);
      if (move.captured || move.isEnPassant) soundEngine.chessCapture();
      else soundEngine.chessTap();
      if (next.status !== 'playing') {
        if (next.winner !== 'draw') soundEngine.winFanfare();
      }
      setSelectedSq(null);
      setPendingPromo(null);
      setState(next);
      syncOnline(next);
    },
    [syncOnline, config.mode, myColor, triggerChessHand]
  );

  // AI Turn automation
  useEffect(() => {
    if (config.mode !== 'ai') return;
    if (state.status !== 'playing' || state.turn !== 'b') return;

    const t = setTimeout(() => {
      const aiMove = chooseAIChessMove(stateRef.current, config.difficulty);
      if (aiMove) applyMove(aiMove);
    }, 450);

    return () => clearTimeout(t);
  }, [config.mode, config.difficulty, state.status, state.turn, applyMove]);

  const handleSquareClick = (r: number, c: number) => {
    if (!isHumanTurn || pendingPromo) return;

    if (selectedSq) {
      const matching = movesFromSelected.filter((m) => m.toRow === r && m.toCol === c);
      if (matching.length > 0) {
        if (matching.length > 1 && matching[0].promotion) {
          setPendingPromo(matching);
          return;
        }
        applyMove(matching[0]);
        return;
      }
    }

    const piece = state.board[r][c];
    if (piece && piece.color === state.turn) {
      soundEngine.uiClick();
      if (selectedSq && selectedSq.row === r && selectedSq.col === c) {
        setSelectedSq(null);
      } else {
        setSelectedSq({ row: r, col: c });
      }
    } else {
      setSelectedSq(null);
    }
  };

  const handleRestart = (nextTime: TimePreset = timeCtrl) => {
    const nextMatchId =
      config.mode === 'online' ? generateMatchId() : activeMatchIdRef.current || undefined;
    if (nextMatchId) activeMatchIdRef.current = nextMatchId;
    const fresh: ChessState = {
      ...createInitialChessState(nextTime),
      turnId: config.mode === 'online' ? Math.max(1, stateRef.current.turnId + 1) : 0,
      ...(nextMatchId ? { matchId: nextMatchId } : {}),
    };
    setTimeCtrl(nextTime);
    setSelectedSq(null);
    setPendingPromo(null);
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

  const rowIndices = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const colIndices = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  const matAdv = getMaterialAdvantage(state.board);
  const whiteName = config.playerNames[0] || 'White';
  const blackName = config.playerNames[1] || 'Black';

  const safeHistory = Array.isArray(state.history) ? state.history : [];
  const sortedWhiteCaps = useMemo(
    () =>
      [...(Array.isArray(state.capturedByWhite) ? state.capturedByWhite : [])].sort(
        (a, b) => CAPTURE_ORDER[b] - CAPTURE_ORDER[a]
      ),
    [state.capturedByWhite]
  );
  const sortedBlackCaps = useMemo(
    () =>
      [...(Array.isArray(state.capturedByBlack) ? state.capturedByBlack : [])].sort(
        (a, b) => CAPTURE_ORDER[b] - CAPTURE_ORDER[a]
      ),
    [state.capturedByBlack]
  );

  const renderPlayerBar = (side: PieceColor) => {
    const isWhite = side === 'w';
    const isTurn = state.turn === side && state.status === 'playing';
    const advForSide = isWhite ? (matAdv > 0 ? matAdv : 0) : matAdv < 0 ? Math.abs(matAdv) : 0;
    const capturedList = isWhite ? sortedWhiteCaps : sortedBlackCaps;
    const capturedColor: PieceColor = isWhite ? 'b' : 'w';
    const clockMs = state.clocksMs[side];
    const lowTime = !state.unlimitedClock && clockMs <= 20000;

    return (
      <div
        className={`w-full max-w-xl shrink-0 rounded-xl glass-card px-3 py-1.5 flex items-center justify-between gap-2 border ${
          isTurn ? 'border-amber-400/50' : 'border-white/5'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-3 h-3 rounded-full shrink-0 border ${
              isWhite ? 'bg-amber-50 border-amber-600' : 'bg-slate-800 border-slate-400'
            }`}
          />
          <span
            className={`text-xs sm:text-sm font-bold truncate ${
              isWhite ? 'text-amber-100' : 'text-slate-100'
            }`}
          >
            {isWhite ? whiteName : blackName}
          </span>
          {advForSide > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 font-mono-tabular text-[11px] font-bold text-emerald-300 shrink-0">
              +{advForSide}
            </span>
          )}
          <div className="flex items-center -space-x-1 overflow-hidden">
            {capturedList.slice(0, 10).map((pt, i) => (
              <div key={i} className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0">
                <StauntonPiece color={capturedColor} type={pt} sizeClass="w-full h-full" />
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isTurn && <span className="text-[10px] font-bold text-amber-300">TURN</span>}
          {!state.unlimitedClock && (
            <div
              className={`px-2 py-0.5 rounded-lg font-mono-tabular text-xs font-bold flex items-center gap-1 border ${
                isTurn && lowTime
                  ? 'bg-rose-500/25 border-rose-400 text-rose-200 animate-pulse'
                  : isTurn
                  ? 'bg-amber-400/20 border-amber-400/40 text-amber-200'
                  : 'bg-slate-900/80 border-slate-800 text-slate-400'
              }`}
            >
              <Clock className="w-3 h-3" />
              <span>{formatClock(clockMs)}</span>
            </div>
          )}
        </div>
      </div>
    );
  };

  const topColor: PieceColor = flipped ? 'w' : 'b';
  const bottomColor: PieceColor = flipped ? 'b' : 'w';

  const resultTitle =
    state.status === 'checkmate'
      ? `Checkmate · ${state.winner === 'w' ? whiteName : blackName} Wins`
      : state.status === 'timeout'
      ? `Time Expired · ${state.winner === 'w' ? whiteName : blackName} Wins`
      : state.status === 'stalemate'
      ? 'Stalemate · Draw'
      : state.status !== 'playing'
      ? 'Draw'
      : '';

  return (
    <GameShell
      title="3D Chess Realm"
      config={config}
      statusBanner={state.inCheck ? 'Check!' : `${state.turn === 'w' ? whiteName : blackName}'s Turn`}
      victoryActive={isRoomSynced && (state.status === 'checkmate' || state.status === 'timeout')}
      onExit={onExit}
      onRestart={() => handleRestart(timeCtrl)}
      headerRightExtra={
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowFxModal(true);
            }}
            aria-label="تأثير الفوز"
            className="min-h-[40px] px-2.5 rounded-xl text-xs font-bold text-amber-100 bg-slate-900/75 border border-amber-400/35 hover:bg-amber-500/15 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>تأثير الفوز</span>
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setIs3D((v) => !v);
            }}
            aria-label="Toggle 3D Perspective Camera"
            className={`min-h-[40px] px-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              is3D ? 'bg-amber-400/15 text-amber-200' : 'text-slate-200 hover:bg-white/5'
            }`}
          >
            {is3D ? <Box className="w-4 h-4 text-amber-300" /> : <Eye className="w-4 h-4 text-emerald-300" />}
            <span>{is3D ? '3D' : '2D'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setFlipped((f) => !f);
            }}
            aria-label="Flip Chessboard Perspective"
            className="min-h-[40px] px-2.5 rounded-xl text-xs font-medium text-slate-200 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
          >
            <ArrowUpDown className="w-4 h-4 text-amber-300" />
            <span className="hidden sm:inline">Flip</span>
          </button>
        </div>
      }
    >
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row p-2 sm:p-3 gap-2 sm:gap-3 overflow-hidden">
        {/* Left/Main Column: Player Strips + 3D/2D Board */}
        <div className="flex-1 min-h-0 flex flex-col items-center justify-between gap-2 overflow-hidden">
          {renderPlayerBar(topColor)}

          {/* 3D / 2D Perspective Chessboard (ResizeObserver scaled) */}
          <div
            ref={boardWrapRef}
            className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden py-1 relative"
            style={{ perspective: is3D ? '1050px' : 'none' }}
          >
            <div
              className="aspect-square rounded-xl p-1.5 sm:p-2 transition-transform duration-300 relative"
              style={{
                width: boardSize ? `${boardSize}px` : 'min(100%, 420px)',
                height: boardSize ? `${boardSize}px` : 'min(100%, 420px)',
                background: 'linear-gradient(145deg, #542F1A 0%, #2C160A 100%)',
                border: '2px solid rgba(212, 175, 55, 0.5)',
                boxShadow: is3D
                  ? '0 28px 50px rgba(0,0,0,0.82), 0 12px 0 #1C0D05'
                  : '0 16px 35px rgba(0,0,0,0.6)',
                transform: is3D ? 'rotateX(27deg) scale(0.95)' : 'rotateX(0deg) scale(1)',
                transformStyle: 'preserve-3d',
              }}
            >
              <div className="w-full h-full grid grid-cols-8 grid-rows-8 rounded-md overflow-hidden border border-amber-900/75">
                {rowIndices.map((r, visR) =>
                  colIndices.map((c, visC) => {
                    const isLight = (r + c) % 2 === 0;
                    const piece = state.board[r][c];
                    const isSelected = selectedSq?.row === r && selectedSq?.col === c;
                    const isLast =
                      state.lastMove &&
                      ((state.lastMove.fromRow === r && state.lastMove.fromCol === c) ||
                        (state.lastMove.toRow === r && state.lastMove.toCol === c));
                    const isLegalDest = movesFromSelected.some(
                      (m) => m.toRow === r && m.toCol === c
                    );
                    const isKingInCheck =
                      state.inCheck && piece?.type === 'k' && piece?.color === state.turn;

                    return (
                      <button
                        key={`${r}-${c}`}
                        type="button"
                        onClick={() => handleSquareClick(r, c)}
                        aria-label={`Square ${'abcdefgh'[c]}${8 - r}`}
                        className="relative w-full h-full flex items-center justify-center cursor-pointer focus:outline-none"
                        style={{
                          background: isKingInCheck
                            ? 'radial-gradient(circle, #EF4444 0%, #991B1B 100%)'
                            : isSelected
                            ? '#D4AF37'
                            : isLast
                            ? isLight
                              ? '#E6D690'
                              : '#8A7336'
                            : isLight
                            ? 'linear-gradient(135deg, #F3EAD8 0%, #DFD0B2 100%)'
                            : 'linear-gradient(135deg, #6E472B 0%, #4A2C18 100%)',
                        }}
                      >
                        {/* Algebraic Rank & File Labels */}
                        {visC === 0 && (
                          <span
                            className={`absolute top-0.5 left-0.5 text-[8px] sm:text-[9px] font-mono-tabular font-bold pointer-events-none leading-none ${
                              isLight ? 'text-amber-950/60' : 'text-amber-100/55'
                            }`}
                          >
                            {8 - r}
                          </span>
                        )}
                        {visR === 7 && (
                          <span
                            className={`absolute bottom-0.5 right-0.5 text-[8px] sm:text-[9px] font-mono-tabular font-bold pointer-events-none leading-none ${
                              isLight ? 'text-amber-950/60' : 'text-amber-100/55'
                            }`}
                          >
                            {'abcdefgh'[c]}
                          </span>
                        )}

                        {isLegalDest && !piece && (
                          <span className="w-[28%] h-[28%] rounded-full bg-emerald-500/75 shadow-[0_0_8px_rgba(16,185,129,0.85)] pointer-events-none" />
                        )}
                        {isLegalDest && piece && (
                          <span className="absolute inset-1 rounded-full border-[3px] border-emerald-400/90 pointer-events-none" />
                        )}

                        {piece && (
                          <div
                            className="w-full h-full flex items-center justify-center transition-transform duration-200"
                            style={{
                              transform: is3D
                                ? 'rotateX(-22deg) translateY(-6%) scale(1.07)'
                                : 'none',
                            }}
                          >
                            <StauntonPiece color={piece.color} type={piece.type} />
                          </div>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
            <RealisticCardHandOverlay cue={handCue} enabled={handPreferences.chess} />
          </div>

          {renderPlayerBar(bottomColor)}
        </div>

        {/* Right Side Panel (Desktop) / Compact Bar (Mobile): Camera, Blitz/Rapid Clocks & Moves */}
        <aside className="lg:w-64 shrink-0 flex flex-row lg:flex-col gap-2 overflow-hidden">
          {/* Blitz / Rapid Clock Selector */}
          <div className="glass-card rounded-xl p-1.5 flex lg:grid lg:grid-cols-3 gap-1 shrink-0">
            {(
              [
                { id: 'blitz3', label: 'Blitz 3m' },
                { id: 'rapid10', label: 'Rapid 10m' },
                { id: 'unlimited', label: 'No Clock' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  soundEngine.uiClick();
                  handleRestart(preset.id);
                }}
                className={`min-h-[44px] min-w-[44px] px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  timeCtrl === preset.id
                    ? 'bg-amber-400/20 text-amber-200 border border-amber-400/45'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex-1 min-w-0 glass-card rounded-xl p-2.5 flex flex-col overflow-hidden max-h-14 lg:max-h-none">
            <div className="hidden lg:flex items-center justify-between text-xs font-semibold text-slate-300 mb-2">
              <span>Move History</span>
              <span className="font-mono-tabular text-slate-400">#{state.fullmoveNumber}</span>
            </div>
            <div className="flex-1 overflow-x-auto lg:overflow-y-auto custom-scroll flex lg:grid lg:grid-cols-2 gap-x-2 gap-y-1 items-center lg:items-start text-xs font-mono-tabular">
              {safeHistory.length === 0 ? (
                <span className="text-slate-500 text-[11px] lg:col-span-2">
                  White to open
                </span>
              ) : (
                safeHistory.map((san, idx) => (
                  <span key={idx} className="text-slate-200 whitespace-nowrap">
                    {idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ` : ''}
                    {san}
                  </span>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Pawn Promotion Modal */}
      {pendingPromo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-2xl p-5 w-full max-w-xs text-center space-y-4">
            <h3 className="font-display text-lg font-bold text-amber-100">
              Promote Pawn
            </h3>
            <div className="grid grid-cols-4 gap-2">
              {(['q', 'r', 'b', 'n'] as PieceType[]).map((pt) => {
                const move = pendingPromo.find((m) => m.promotion === pt);
                if (!move) return null;
                return (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => applyMove(move)}
                    className="aspect-square rounded-xl bg-slate-900/90 border border-amber-400/40 hover:bg-amber-400/15 flex items-center justify-center p-2 cursor-pointer"
                  >
                    <StauntonPiece color={state.turn} type={pt} sizeClass="w-full h-full" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Game Over Modal */}
      {isRoomSynced && isMatchFinished && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-2xl w-full max-w-sm p-6 text-center space-y-4">
            <Trophy className="w-12 h-12 text-amber-300 mx-auto" />
            <h3 className="font-display text-2xl font-bold text-amber-100">
              {resultTitle}
            </h3>
            <p className="text-xs text-slate-300 font-mono-tabular">
              {safeHistory.length} half-moves played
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
                onClick={() => handleRestart(timeCtrl)}
                className="flex-1 min-h-[44px] rounded-xl gold-button text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
                <span>Play Again</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <TableCustomizerPopover
        isOpen={showFxModal}
        onClose={() => setShowFxModal(false)}
        showVictoryFx
        titleAr="تأثير الفوز"
      />
    </GameShell>
  );
};
