import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Dices,
  ImagePlus,
  Lock,
  Palette,
  RotateCcw,
  RotateCw,
  Trash2,
  Trophy,
  X,
  ZoomIn,
} from 'lucide-react';
import { GameLaunchConfig, RoomData } from '../../types/game';
import { GameShell } from '../../components/GameShell';
import { TableCustomizerPopover } from '../../components/TableCustomizerPopover';
import { useElementSize } from '../../hooks/useElementSize';
import { soundEngine } from '../../utils/soundEngine';
import { generateMatchId, getOrCreatePlayerId, subscribeToRoom, updateRoomState } from '../../services/roomService';
import { normalizeTawla31State } from '../../services/gameStateNormalizer';
import { reportTournamentMatchWinner } from '../../services/tournamentService';
import {
  awardMatchXp,
  getItemPrice,
  isProfileItemUnlocked,
  loadPlayerProfile,
  PlayerProfile,
  purchaseCosmeticItem,
  subscribePlayerProfile,
  syncProfileUnlocks,
} from '../../services/playerProfileService';
import {
  BUILTIN_BOARD_PRESETS,
  CustomTawlaBoard,
  loadActiveBoardThemeId,
  loadCustomTawlaBoards,
  processCustomBoardUpload,
  saveActiveBoardThemeId,
  saveCustomTawlaBoards,
  Tawla31BoardThemeId,
} from './boardThemes';
import { CarvedBoard31 } from './CarvedBoard31';
import { TumblingDice } from './TumblingDice';
import {
  chooseAIMove31,
  confirmTurn31,
  createTawla31RoundState,
  executeMove31,
  executeStep31,
  getLegalFirstMoves31,
  getLegalTargetOptionsFrom31,
  getLockedAllowedFrom31,
  rollTawlaDice,
  Tawla31State,
  Tawla31TargetOption,
} from './engine';

interface Props {
  config: GameLaunchConfig;
  onExit: () => void;
}

export const Tawla31Game: React.FC<Props> = ({ config, onExit }) => {
  const [state, setState] = useState<Tawla31State>(() =>
    createTawla31RoundState([0, 0], 1, 0, 0, config.playerNames)
  );
  const [selectedPoint, setSelectedPoint] = useState<number | null>(null);
  const [selectedDieIndex, setSelectedDieIndex] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const [isStepping, setIsStepping] = useState(false);

  const [profile, setProfile] = useState<PlayerProfile>(() => loadPlayerProfile());
  const [boardTheme, setBoardTheme] = useState<Tawla31BoardThemeId>(() => {
    const saved = loadActiveBoardThemeId();
    const prof = loadPlayerProfile();
    return isProfileItemUnlocked(prof, `tawla31:${saved}`) ? saved : 'roseMarble';
  });
  const [customBoards, setCustomBoards] = useState<CustomTawlaBoard[]>(() =>
    loadCustomTawlaBoards()
  );
  const [showWoodModal, setShowWoodModal] = useState(false);
  const [showDiceCustomizer, setShowDiceCustomizer] = useState(false);
  const [boardRotation, setBoardRotation] = useState<0 | 90 | 180 | 270>(0);
  const [zoomScale, setZoomScale] = useState<1 | 1.35 | 1.7>(1);
  const [themeMsg, setThemeMsg] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => subscribePlayerProfile(setProfile), []);

  const [turnUndoStack, setTurnUndoStack] = useState<Tawla31State[]>([]);
  const [turnMovesComplete, setTurnMovesComplete] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const stepSessionRef = useRef(0);
  const timersRef = useRef<number[]>([]);

  const clearPendingTimers = useCallback(() => {
    stepSessionRef.current += 1;
    for (const tid of timersRef.current) {
      window.clearTimeout(tid);
    }
    timersRef.current = [];
    setIsStepping(false);
    setRolling(false);
  }, []);

  useEffect(() => {
    return () => {
      for (const tid of timersRef.current) {
        window.clearTimeout(tid);
      }
      timersRef.current = [];
    };
  }, []);

  const [isRoomSynced, setIsRoomSynced] = useState<boolean>(config.mode !== 'online');
  const isRoomSyncedRef = useRef<boolean>(config.mode !== 'online');
  isRoomSyncedRef.current = isRoomSynced;
  const activeMatchIdRef = useRef<string | null>(config.matchId || null);

  const hasRoundWinner = state.roundWinner === 0 || state.roundWinner === 1;
  const hasMatchWinner = state.matchWinner === 0 || state.matchWinner === 1;
  const safeDice = useMemo(() => (Array.isArray(state.dice) ? state.dice : []), [state.dice]);
  const safeUsedDice = useMemo(
    () => (Array.isArray(state.usedDiceIndices) ? state.usedDiceIndices : []),
    [state.usedDiceIndices]
  );
  const safeScores: [number, number] = [
    typeof state.scores?.[0] === 'number' ? state.scores[0] : 0,
    typeof state.scores?.[1] === 'number' ? state.scores[1] : 0,
  ];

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
      game: 'tawla31',
      roomCode: config.roomCode || 'offline',
      matchId,
      winner: state.matchWinner,
      endReason: 'race_to_31',
    });
    const won =
      config.mode === 'local' ||
      (config.mode === 'ai' && state.matchWinner === 0) ||
      (config.mode === 'online' && state.matchWinner === (config.localPlayerIndex ?? 0));
    awardMatchXp({
      gameId: 'tawla31',
      won,
      matchKey: `tawla31-${config.roomCode || 'local'}-${matchId}-${state.roundNumber}-${state.turnId}-${state.matchWinner}`,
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

  const { ref: boardBoxRef, width: wrapW, height: wrapH } = useElementSize<HTMLDivElement>();
  const isRotatedQuarter = boardRotation === 90 || boardRotation === 270;
  const availW = isRotatedQuarter ? wrapH : wrapW;
  const availH = isRotatedQuarter ? wrapW : wrapH;
  const boardH = availW > 0 && availH > 0 ? Math.min(availH, Math.round(availW / 1.05)) : undefined;
  const boardW = boardH && availW > 0 ? Math.min(availW, Math.round(boardH * 1.58)) : undefined;
  const visualW = boardW && boardH ? (isRotatedQuarter ? boardH : boardW) : undefined;
  const visualH = boardW && boardH ? (isRotatedQuarter ? boardW : boardH) : undefined;

  const isHumanTurn =
    isRoomSynced &&
    !config.isSpectator &&
    !hasRoundWinner &&
    !hasMatchWinner &&
    (config.mode === 'local' ||
      (config.mode === 'ai' && state.currentPlayer === 0) ||
      (config.mode === 'online' && state.currentPlayer === (config.localPlayerIndex ?? 0)));

  const syncOnline = useCallback(
    async (next: Tawla31State) => {
      if (config.isSpectator) return;
      if (config.mode === 'online' && config.roomCode) {
        const matchId = activeMatchIdRef.current || config.matchId || undefined;
        const payload: Tawla31State = matchId ? { ...next, matchId } : next;
        const finished = payload.matchWinner === 0 || payload.matchWinner === 1;
        await updateRoomState(config.roomCode, {
          gameState: payload,
          status: finished ? 'finished' : 'playing',
          ...(matchId ? { matchId } : {}),
          ...(finished
            ? { winner: payload.matchWinner, endReason: 'race_to_31' }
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
    const unsub = subscribeToRoom<Tawla31State>(config.roomCode, (room: RoomData<Tawla31State> | null) => {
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
        ? normalizeTawla31State(room.gameState, config.playerNames)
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
        const seeded: Tawla31State = {
          ...createTawla31RoundState([0, 0], 1, 0, 1, config.playerNames),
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
        spectatorHydratedRef.current = true;
        isRoomSyncedRef.current = true;
        setIsRoomSynced(true);
        clearPendingTimers();
        setState(incoming);
        setSelectedPoint(null);
        setSelectedDieIndex(null);
        setTurnUndoStack([]);
        setTurnMovesComplete(false);
      }
    });
    return () => unsub();
  }, [config.mode, config.roomCode, config.isHost, config.isSpectator, config.matchId, config.playerNames, clearPendingTimers]);

  // Keep selectedDieIndex synced to an unused die automatically
  useEffect(() => {
    if (!state.hasRolled || turnMovesComplete) {
      if (selectedDieIndex !== null) setSelectedDieIndex(null);
      return;
    }
    const unused = safeDice
      .map((_, i) => i)
      .filter((i) => !safeUsedDice.includes(i));
    if (unused.length === 0) {
      if (selectedDieIndex !== null) setSelectedDieIndex(null);
    } else if (selectedDieIndex === null || !unused.includes(selectedDieIndex)) {
      setSelectedDieIndex(unused[0]);
    }
  }, [state.hasRolled, safeDice, safeUsedDice, turnMovesComplete, selectedDieIndex]);

  const legalMoves = useMemo(
    () => (turnMovesComplete ? [] : getLegalFirstMoves31(state)),
    [state, turnMovesComplete]
  );

  const canMoveFromPoints = useMemo(() => {
    const s = new Set<number | 'bar'>();
    if (!isHumanTurn || !state.hasRolled || turnMovesComplete || isStepping) return s;
    for (const m of legalMoves) s.add(m.from);
    return s;
  }, [legalMoves, isHumanTurn, state.hasRolled, turnMovesComplete, isStepping]);

  const targetOptions = useMemo(() => {
    if (selectedPoint === null || !isHumanTurn || turnMovesComplete || isStepping) return [];
    return getLegalTargetOptionsFrom31(state, selectedPoint, selectedDieIndex);
  }, [state, selectedPoint, isHumanTurn, turnMovesComplete, isStepping, selectedDieIndex]);

  const lockedStartPoint = useMemo(() => {
    const allowed = getLockedAllowedFrom31(state.points, state.borneOff, state.currentPlayer);
    if (allowed === null) return null;
    const startIdx = state.currentPlayer === 0 ? 23 : 0;
    const countOnStart = Math.abs(state.points[startIdx]);
    // Show lock indicator on starting corner whenever lead checker is already out on board
    return allowed !== startIdx && countOnStart > 0 ? startIdx : null;
  }, [state.points, state.borneOff, state.currentPlayer]);

  const handleRollDice = useCallback(() => {
    const cur = stateRef.current;
    if (cur.hasRolled || cur.roundWinner === 0 || cur.roundWinner === 1 || isStepping) return;

    const session = stepSessionRef.current;
    soundEngine.diceRattle();
    setRolling(true);
    setTurnUndoStack([]);
    setTurnMovesComplete(false);
    setSelectedPoint(null);
    const dice = rollTawlaDice();

    const tid = window.setTimeout(() => {
      if (stepSessionRef.current !== session) return;
      setRolling(false);
      const rolledState: Tawla31State = {
        ...stateRef.current,
        dice,
        usedDiceIndices: [],
        hasRolled: true,
        turnId: stateRef.current.turnId + 1,
      };
      const moves = getLegalFirstMoves31(rolledState);
      if (moves.length === 0) {
        const opp: 0 | 1 = rolledState.currentPlayer === 0 ? 1 : 0;
        const blocked: Tawla31State = {
          ...rolledState,
          currentPlayer: opp,
          dice: [],
          usedDiceIndices: [],
          hasRolled: false,
          lastMessage: `No legal moves — ${config.playerNames[opp]} to roll`,
          turnId: rolledState.turnId + 1,
        };
        soundEngine.foulBuzz();
        setState(blocked);
        syncOnline(blocked);
      } else {
        setSelectedDieIndex(0);
        setState(rolledState);
        syncOnline(rolledState);
      }
    }, 500);
    timersRef.current.push(tid);
  }, [config.playerNames, isStepping, syncOnline]);

  // AI Turn automation (strictly obeys First Runner opening rule via engine.ts)
  useEffect(() => {
    if (config.mode !== 'ai') return;
    if (hasRoundWinner || hasMatchWinner || state.currentPlayer !== 1) return;
    if (rolling || isStepping) return;

    if (!state.hasRolled) {
      const t = setTimeout(() => handleRollDice(), 550);
      return () => clearTimeout(t);
    }

    const t = setTimeout(() => {
      const move = chooseAIMove31(stateRef.current, config.difficulty);
      if (!move) return;
      soundEngine.woodClack();
      const next = executeMove31(stateRef.current, move, config.playerNames);
      if (next.roundWinner === 0 || next.roundWinner === 1) soundEngine.winFanfare();
      setState(next);
    }, 520);

    return () => clearTimeout(t);
  }, [config.mode, config.difficulty, config.playerNames, state, hasRoundWinner, hasMatchWinner, rolling, isStepping, handleRollDice]);

  const executeTargetOption = (option: Tawla31TargetOption) => {
    if (option.steps.length === 0 || isStepping) return;

    const preTapState = stateRef.current;
    setTurnUndoStack((prev) => [...prev, preTapState]);
    setSelectedPoint(null);

    if (option.steps.length === 1) {
      soundEngine.woodClack();
      const { nextState, turnMovesComplete: done } = executeStep31(
        preTapState,
        option.steps[0],
        config.playerNames
      );
      setState(nextState);
      if (nextState.roundWinner === 0 || nextState.roundWinner === 1) {
        soundEngine.winFanfare();
        setTurnUndoStack([]);
        setTurnMovesComplete(false);
        syncOnline(nextState);
      } else {
        setTurnMovesComplete(done);
      }
      return;
    }

    // Smooth sequential hop animation for Combined Total Sum or multi-step Double
    const session = stepSessionRef.current;
    setIsStepping(true);
    let current = preTapState;
    let idx = 0;

    const runNextHop = () => {
      if (stepSessionRef.current !== session) return;
      const mv = option.steps[idx];
      soundEngine.woodClack();
      const { nextState, turnMovesComplete: done } = executeStep31(
        current,
        mv,
        config.playerNames
      );
      current = nextState;
      setState(nextState);
      idx++;

      if (nextState.roundWinner === 0 || nextState.roundWinner === 1) {
        soundEngine.winFanfare();
        setIsStepping(false);
        setTurnUndoStack([]);
        setTurnMovesComplete(false);
        syncOnline(nextState);
        return;
      }

      if (idx < option.steps.length) {
        const tid = window.setTimeout(runNextHop, 120);
        timersRef.current.push(tid);
      } else {
        setIsStepping(false);
        setTurnMovesComplete(done);
      }
    };

    runNextHop();
  };

  const handlePointClick = (pt: number) => {
    if (!isHumanTurn || !state.hasRolled || rolling || turnMovesComplete || isStepping) return;

    if (selectedPoint !== null) {
      const matchedOpt = targetOptions.find((opt) => opt.to === pt);
      if (matchedOpt) {
        executeTargetOption(matchedOpt);
        return;
      }
    }

    if (canMoveFromPoints.has(pt)) {
      soundEngine.uiClick();
      setSelectedPoint(pt === selectedPoint ? null : pt);
    } else {
      setSelectedPoint(null);
    }
  };

  const handleBearOffClick = (player: 0 | 1) => {
    if (
      !isHumanTurn ||
      !state.hasRolled ||
      turnMovesComplete ||
      isStepping ||
      selectedPoint === null ||
      player !== state.currentPlayer
    ) {
      return;
    }
    const offOpt = targetOptions.find((opt) => opt.to === 'off');
    if (offOpt) {
      executeTargetOption(offOpt);
    }
  };

  const handleSelectDiePriority = (dieIdx: number) => {
    if (!isHumanTurn || rolling || isStepping || turnMovesComplete) return;
    if (safeUsedDice.includes(dieIdx)) return;
    soundEngine.uiClick();
    setSelectedDieIndex(dieIdx);
  };

  const handleUndoStep = () => {
    if (!isHumanTurn || turnUndoStack.length === 0 || isStepping) return;
    soundEngine.uiClick();
    const prev = turnUndoStack[turnUndoStack.length - 1];
    setTurnUndoStack((s) => s.slice(0, -1));
    setTurnMovesComplete(false);
    setSelectedPoint(null);
    setState(prev);
  };

  const handleConfirmTurn = () => {
    if (!isHumanTurn || !turnMovesComplete || isStepping) return;
    soundEngine.uiClick();
    const confirmed = confirmTurn31(state, config.playerNames);
    setTurnUndoStack([]);
    setTurnMovesComplete(false);
    setSelectedPoint(null);
    setSelectedDieIndex(null);
    setState(confirmed);
    syncOnline(confirmed);
  };

  const handleNextRound = () => {
    clearPendingTimers();
    soundEngine.uiClick();
    const starter: 0 | 1 = state.roundWinner === 1 ? 1 : 0;
    const next = createTawla31RoundState(
      safeScores,
      state.roundNumber + 1,
      starter,
      state.turnId + 1,
      config.playerNames
    );
    setTurnUndoStack([]);
    setTurnMovesComplete(false);
    setSelectedPoint(null);
    setSelectedDieIndex(null);
    setState(next);
    syncOnline(next);
  };

  const handleRestartMatch = () => {
    clearPendingTimers();
    const nextMatchId =
      config.mode === 'online' ? generateMatchId() : activeMatchIdRef.current || undefined;
    if (nextMatchId) activeMatchIdRef.current = nextMatchId;
    const fresh: Tawla31State = {
      ...createTawla31RoundState(
        [0, 0],
        1,
        0,
        config.mode === 'online' ? Math.max(1, stateRef.current.turnId + 1) : state.turnId + 1,
        config.playerNames
      ),
      ...(nextMatchId ? { matchId: nextMatchId } : {}),
    };
    setTurnUndoStack([]);
    setTurnMovesComplete(false);
    setSelectedPoint(null);
    setSelectedDieIndex(null);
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

  const handleSelectTheme = async (id: Tawla31BoardThemeId) => {
    const itemKey = `tawla31:${id}`;
    if (isProfileItemUnlocked(profile, itemKey)) {
      soundEngine.uiClick();
      setBoardTheme(id);
      saveActiveBoardThemeId(id);
      syncProfileUnlocks();
      setThemeMsg(null);
      setShowWoodModal(false);
      return;
    }
    const res = await purchaseCosmeticItem(itemKey);
    if (res.ok) {
      soundEngine.winFanfare();
      setBoardTheme(id);
      saveActiveBoardThemeId(id);
      setThemeMsg(null);
      setShowWoodModal(false);
    } else {
      soundEngine.uiClick();
      setThemeMsg(res.error);
      window.setTimeout(() => setThemeMsg(null), 2400);
    }
  };

  const handleCustomUploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a valid image file (PNG, JPG, WebP).');
      return;
    }
    try {
      setUploadError(null);
      const custom = await processCustomBoardUpload(file);
      const updated = [custom, ...customBoards].slice(0, 6);
      setCustomBoards(updated);
      saveCustomTawlaBoards(updated);
      const nextId: Tawla31BoardThemeId = `custom:${custom.id}`;
      setBoardTheme(nextId);
      saveActiveBoardThemeId(nextId);
      syncProfileUnlocks();
      soundEngine.uiClick();
      setShowWoodModal(false);
    } catch {
      setUploadError('Could not load this image file. Please try another photo.');
    }
  };

  const handleDeleteCustomBoard = (id: string) => {
    soundEngine.uiClick();
    const updated = customBoards.filter((b) => b.id !== id);
    setCustomBoards(updated);
    saveCustomTawlaBoards(updated);
    if (boardTheme === `custom:${id}`) {
      setBoardTheme('roseMarble');
      saveActiveBoardThemeId('roseMarble');
      syncProfileUnlocks();
    }
  };

  const activeThemeLabel = useMemo(() => {
    if (boardTheme.startsWith('custom:')) {
      return customBoards.find((b) => `custom:${b.id}` === boardTheme)?.name || 'Custom';
    }
    return BUILTIN_BOARD_PRESETS.find((p) => p.id === boardTheme)?.nameEn || 'Wood';
  }, [boardTheme, customBoards]);

  return (
    <GameShell
      title="Tawla 31"
      config={config}
      landscapeRecommended
      statusBanner={state.lastMessage}
      victoryActive={isRoomSynced && (hasRoundWinner || hasMatchWinner)}
      onExit={onExit}
      onRestart={handleRestartMatch}
      headerRightExtra={
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setBoardRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270));
            }}
            aria-label="تدوير اللوحة"
            title="تدوير اللوحة"
            className="min-h-[40px] px-2 rounded-xl text-xs font-medium text-amber-200 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
          >
            <RotateCw className="w-4 h-4 text-amber-300" />
            <span className="hidden sm:inline">تدوير</span>
            {boardRotation !== 0 && (
              <span className="text-[10px] font-mono-tabular text-amber-300">{boardRotation}°</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setZoomScale((z) => (z === 1 ? 1.35 : z === 1.35 ? 1.7 : 1));
            }}
            aria-label="تقريب اللوحة"
            title="تقريب اللوحة"
            className={`min-h-[40px] px-2 rounded-xl text-xs font-medium flex items-center gap-1 cursor-pointer ${
              zoomScale > 1 ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40' : 'text-amber-200 hover:bg-white/5'
            }`}
          >
            <ZoomIn className="w-4 h-4 text-amber-300" />
            <span className="hidden sm:inline">تقريب</span>
            {zoomScale > 1 && (
              <span className="text-[10px] font-mono-tabular text-amber-300">{zoomScale}x</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowDiceCustomizer(true);
            }}
            aria-label="شكل الزهر"
            className="min-h-[40px] px-2.5 rounded-xl text-xs font-bold text-amber-100 bg-slate-900/75 border border-amber-400/35 hover:bg-amber-500/15 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Dices className="w-4 h-4 text-amber-300 shrink-0" />
            <span>شكل الزهر</span>
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowWoodModal(true);
            }}
            aria-label="Wood & Board Surface Themes"
            className="min-h-[40px] px-2.5 rounded-xl text-xs font-medium text-amber-200 hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
          >
            <Palette className="w-4 h-4 text-amber-300" />
            <span className="hidden sm:inline">Wood</span>
          </button>
        </div>
      }
    >
      <div className="flex-1 min-h-0 flex flex-col p-1 sm:p-2 gap-1.5 overflow-hidden">
        {/* Fixed-Height Match Scoreboard (Never shifts when dice roll or confirm appears) */}
        <div className="h-10 sm:h-11 shrink-0 grid grid-cols-3 items-center gap-2 px-3 rounded-xl glass-card">
          <div className={`min-w-0 flex items-center gap-2 ${state.currentPlayer === 0 ? 'opacity-100' : 'opacity-65'}`}>
            <span className="w-2.5 h-2.5 rounded-full bg-amber-200 border border-amber-600 shrink-0" />
            <div className="min-w-0 leading-tight">
              <div className="text-xs font-bold text-amber-100 truncate">
                {config.playerNames[0] || 'Ivory'}
              </div>
              <div className="font-mono-tabular text-[10px] text-slate-300">
                <strong className="text-amber-300">{safeScores[0]}</strong> / 31
              </div>
            </div>
          </div>

          <div className="text-center min-w-0 leading-tight">
            <div className="text-[10px] font-semibold text-amber-300 truncate">
              {state.currentPlayer === 0
                ? `${config.playerNames[0] || 'Ivory'} Turn`
                : `${config.playerNames[1] || 'Obsidian'} Turn`}
            </div>
            <div className="text-[10px] text-slate-400 font-mono-tabular">
              Round {state.roundNumber} · {activeThemeLabel}
            </div>
          </div>

          <div className={`min-w-0 flex items-center justify-end gap-2 text-right ${state.currentPlayer === 1 ? 'opacity-100' : 'opacity-65'}`}>
            <div className="min-w-0 leading-tight">
              <div className="text-xs font-bold text-slate-200 truncate">
                {config.playerNames[1] || 'Obsidian'}
              </div>
              <div className="font-mono-tabular text-[10px] text-slate-300">
                <strong className="text-amber-300">{safeScores[1]}</strong> / 31
              </div>
            </div>
            <span className="w-2.5 h-2.5 rounded-full bg-slate-800 border border-amber-300/70 shrink-0" />
          </div>
        </div>

        {/* Carved / Luxury Marble Tawla 31 Board (ResizeObserver + Rotation + Zoom + Inside Dice + Floating Confirm/Undo) */}
        <div
          ref={boardBoxRef}
          className="flex-1 min-h-0 w-full max-w-5xl mx-auto relative flex items-center justify-center overflow-hidden"
        >
          <div
            className={`w-full h-full flex ${
              zoomScale > 1 ? 'overflow-auto items-start justify-start p-2 custom-scroll' : 'items-center justify-center overflow-hidden'
            }`}
          >
            <div
              className="relative flex items-center justify-center shrink-0 mx-auto my-auto"
              style={{
                width: visualW ? `${Math.round(visualW * zoomScale)}px` : '100%',
                height: visualH ? `${Math.round(visualH * zoomScale)}px` : '100%',
              }}
            >
              <div
                style={{
                  width: boardW ? `${boardW}px` : '100%',
                  height: boardH ? `${boardH}px` : '100%',
                  transform: `rotate(${boardRotation}deg) scale(${zoomScale})`,
                  transformOrigin: 'center center',
                  transition: 'transform 220ms ease',
                }}
              >
                <CarvedBoard31
                  points={state.points}
                  borneOff={state.borneOff}
                  selectedPoint={selectedPoint}
                  targetOptions={targetOptions}
                  canMoveFromPoints={canMoveFromPoints}
                  lockedStartPoint={lockedStartPoint}
                  currentPlayer={state.currentPlayer}
                  boardTheme={boardTheme}
                  customBoards={customBoards}
                  onPointClick={handlePointClick}
                  onBearOffClick={handleBearOffClick}
                  centerOverlay={
                    !hasRoundWinner && !hasMatchWinner ? (
                      <div
                        className="pointer-events-auto flex items-center justify-center"
                        style={{ transform: `rotate(${-boardRotation}deg)` }}
                      >
                        {state.hasRolled ? (
                          <div className="px-2.5 py-1.5 rounded-2xl bg-slate-950/75 backdrop-blur-md border border-amber-400/45 shadow-[0_8px_24px_rgba(0,0,0,0.7)] flex items-center gap-1.5">
                            <TumblingDice
                              dice={safeDice}
                              usedIndices={safeUsedDice}
                              rolling={rolling}
                              size="sm"
                              selectedDieIndex={isHumanTurn ? selectedDieIndex : null}
                              onSelectDie={isHumanTurn ? handleSelectDiePriority : undefined}
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={handleRollDice}
                            disabled={!isHumanTurn || rolling}
                            className="min-h-[44px] min-w-[44px] px-4 rounded-xl gold-button text-xs sm:text-sm shadow-[0_10px_28px_rgba(0,0,0,0.75)] flex items-center justify-center gap-1.5 disabled:opacity-55 cursor-pointer whitespace-nowrap"
                          >
                            <Dices className="w-4 h-4" />
                            <span>{isHumanTurn ? 'Roll Dice' : 'Waiting...'}</span>
                          </button>
                        )}
                      </div>
                    ) : null
                  }
                />
              </div>
            </div>
          </div>

          {/* Floating Confirm & Undo Popup Overlay (زر منبثق inside board frame without resizing board) */}
          {isHumanTurn && state.hasRolled && (turnUndoStack.length > 0 || turnMovesComplete) && (
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-2.5 py-1.5 rounded-2xl bg-slate-950/88 backdrop-blur-md border border-amber-400/45 shadow-[0_10px_30px_rgba(0,0,0,0.75)] pointer-events-auto">
              {turnUndoStack.length > 0 && (
                <button
                  type="button"
                  onClick={handleUndoStep}
                  disabled={isStepping}
                  aria-label="Undo Move"
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-amber-400/45 bg-slate-900/90 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-white/10 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Undo</span>
                </button>
              )}
              {turnMovesComplete && (
                <button
                  type="button"
                  onClick={handleConfirmTurn}
                  disabled={isStepping}
                  className="min-h-[44px] min-w-[44px] px-4 rounded-xl gold-button text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4" />
                  <span>Confirm</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Fixed Compact Bottom Hint Strip */}
        <div className="h-5 shrink-0 text-center text-[11px] text-slate-400 truncate leading-5">
          {lockedStartPoint !== null
            ? 'أول ورقة: Advance your lead checker into opponent home to unlock stack'
            : state.lastMessage}
        </div>
      </div>

      {/* Wood & Luxury Marble Board Surface Selector Modal */}
      {showWoodModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
          <div className="glass-panel rounded-2xl w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-amber-400/15 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="font-display text-base sm:text-lg font-bold text-amber-100">
                  Wood &amp; Board Surfaces
                </h3>
                <p className="text-[11px] text-slate-400">
                  Luxury marble boards, classic wood &amp; custom uploads
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-xs font-mono-tabular font-bold text-amber-200">
                  {profile.coins.toLocaleString()} 🪙
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setThemeMsg(null);
                    setShowWoodModal(false);
                  }}
                  aria-label="Close Board Themes"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/5 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {themeMsg && (
              <div className="mx-3.5 sm:mx-4 mt-2.5 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-200 text-center shrink-0">
                {themeMsg}
              </div>
            )}

            <div className="p-3.5 sm:p-4 space-y-2.5 overflow-y-auto custom-scroll">
              {BUILTIN_BOARD_PRESETS.map((preset) => {
                const selected = boardTheme === preset.id;
                const itemKey = `tawla31:${preset.id}`;
                const unlocked = isProfileItemUnlocked(profile, itemKey);
                const price = getItemPrice(itemKey);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectTheme(preset.id)}
                    className={`w-full min-h-[60px] rounded-xl p-2.5 border flex items-center gap-3 text-left transition cursor-pointer ${
                      selected
                        ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_16px_rgba(251,191,36,0.2)]'
                        : !unlocked
                        ? 'bg-slate-950/75 border-slate-800/85 hover:border-amber-400/45'
                        : 'bg-slate-900/75 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    {/* Preview Swatch */}
                    <div
                      className="w-16 h-11 rounded-lg shrink-0 overflow-hidden border border-amber-400/40 relative flex items-center justify-center"
                      style={{ background: preset.bedBg }}
                    >
                      {preset.imageUrl ? (
                        <img
                          src={preset.imageUrl}
                          alt={preset.nameEn}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center gap-1" style={{ background: preset.frameBg }}>
                          <span className="w-3 h-3 rounded-full bg-amber-100 border border-amber-700" />
                          <span className="w-3 h-3 rounded-full bg-slate-900 border border-slate-500" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                          {preset.nameEn}
                        </span>
                        <span className="text-xs font-semibold text-amber-300/90 shrink-0">
                          {preset.nameAr}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate">{preset.subtitle}</p>
                    </div>

                    {selected ? (
                      <Check className="w-4 h-4 text-amber-300 shrink-0" />
                    ) : !unlocked && price > 0 ? (
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[11px] font-bold text-amber-200 flex items-center gap-1 shrink-0 font-mono-tabular">
                        <Lock className="w-3 h-3" />
                        <span>{price} 🪙</span>
                      </span>
                    ) : null}
                  </button>
                );
              })}

              {/* Custom Uploaded Boards */}
              {customBoards.map((cb) => {
                const cid: Tawla31BoardThemeId = `custom:${cb.id}`;
                const selected = boardTheme === cid;
                return (
                  <div
                    key={cb.id}
                    className={`w-full rounded-xl p-2 border flex items-center gap-2.5 transition ${
                      selected
                        ? 'bg-amber-500/15 border-amber-400'
                        : 'bg-slate-900/75 border-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectTheme(cid)}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                    >
                      <img
                        src={cb.dataUrl}
                        alt={cb.name}
                        className="w-16 h-11 rounded-lg object-cover border border-amber-400/40 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                          {cb.name}
                        </div>
                        <div className="text-[11px] text-slate-400">Custom Board Image</div>
                      </div>
                      {selected && <Check className="w-4 h-4 text-amber-300 shrink-0" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomBoard(cb.id)}
                      aria-label={`Remove ${cb.name}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}

              {uploadError && (
                <p className="text-xs text-rose-400 px-1">{uploadError}</p>
              )}

              {/* + Custom Wood/Board Image Upload */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleCustomUploadChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[48px] rounded-xl border border-dashed border-amber-400/50 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <ImagePlus className="w-4 h-4 shrink-0" />
                <span>+ Custom Wood/Board Image · إضافة أرضية بصورة</span>
              </button>
            </div>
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
                ? `${config.playerNames[state.matchWinner]} Wins the 31 Match!`
                : state.roundWinner === 0 || state.roundWinner === 1
                ? `${config.playerNames[state.roundWinner]} Wins Round ${state.roundNumber}`
                : `Round ${state.roundNumber} Complete`}
            </h3>
            <p className="text-sm text-slate-300">
              Awarded +{state.roundPointsAwarded} points · Match Score:{' '}
              <span className="font-mono-tabular font-bold text-amber-300">
                {safeScores[0]} – {safeScores[1]}
              </span>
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
        isOpen={showDiceCustomizer}
        onClose={() => setShowDiceCustomizer(false)}
        showDiceSkin
        showVictoryFx
        titleAr="شكل الزهر وتأثير الفوز"
      />
    </GameShell>
  );
};
