import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Dices,
  ImagePlus,
  Palette,
  RotateCcw,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { GameLaunchConfig, RoomData } from '../../types/game';
import { GameShell } from '../../components/GameShell';
import { useElementSize } from '../../hooks/useElementSize';
import { soundEngine } from '../../utils/soundEngine';
import { subscribeToRoom, updateRoomState } from '../../services/roomService';
import { awardMatchXp, syncProfileUnlocks } from '../../services/playerProfileService';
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

  const [boardTheme, setBoardTheme] = useState<Tawla31BoardThemeId>(() =>
    loadActiveBoardThemeId()
  );
  const [customBoards, setCustomBoards] = useState<CustomTawlaBoard[]>(() =>
    loadCustomTawlaBoards()
  );
  const [showWoodModal, setShowWoodModal] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const matchXpAwardedRef = useRef(false);
  useEffect(() => {
    if (state.matchWinner === null) {
      matchXpAwardedRef.current = false;
      return;
    }
    if (matchXpAwardedRef.current) return;
    matchXpAwardedRef.current = true;
    const won =
      config.mode === 'local' ||
      (config.mode === 'ai' && state.matchWinner === 0) ||
      (config.mode === 'online' && state.matchWinner === (config.localPlayerIndex ?? 0));
    awardMatchXp({
      gameId: 'tawla31',
      won,
      matchKey: `tawla31-${config.roomCode || 'local'}-${state.roundNumber}-${state.turnId}-${state.matchWinner}`,
    });
  }, [state.matchWinner, state.roundNumber, state.turnId, config.mode, config.roomCode, config.localPlayerIndex]);

  const { ref: boardBoxRef, width: wrapW, height: wrapH } = useElementSize<HTMLDivElement>();
  const boardH = wrapW > 0 && wrapH > 0 ? Math.min(wrapH, Math.round(wrapW / 1.05)) : undefined;
  const boardW = boardH && wrapW > 0 ? Math.min(wrapW, Math.round(boardH * 1.58)) : undefined;

  const isHumanTurn =
    state.roundWinner === null &&
    state.matchWinner === null &&
    (config.mode === 'local' ||
      (config.mode === 'ai' && state.currentPlayer === 0) ||
      (config.mode === 'online' && state.currentPlayer === (config.localPlayerIndex ?? 0)));

  const syncOnline = useCallback(
    async (next: Tawla31State) => {
      if (config.mode === 'online' && config.roomCode) {
        await updateRoomState(config.roomCode, {
          gameState: next,
          status: next.matchWinner !== null ? 'finished' : 'playing',
          turnStartedAt: Date.now(),
        });
      }
    },
    [config.mode, config.roomCode]
  );

  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    const unsub = subscribeToRoom<Tawla31State>(config.roomCode, (room: RoomData<Tawla31State> | null) => {
      if (!room) return;
      if (!room.gameState && config.isHost) {
        const seeded = { ...stateRef.current, turnId: Math.max(1, stateRef.current.turnId) };
        setState(seeded);
        updateRoomState(config.roomCode!, {
          gameState: seeded,
          status: 'playing',
          turnStartedAt: Date.now(),
        });
        return;
      }
      if (room.gameState && room.gameState.turnId > stateRef.current.turnId) {
        clearPendingTimers();
        setState(room.gameState);
        setSelectedPoint(null);
        setSelectedDieIndex(null);
        setTurnUndoStack([]);
        setTurnMovesComplete(false);
      }
    });
    return () => unsub();
  }, [config.mode, config.roomCode, config.isHost, clearPendingTimers]);

  // Keep selectedDieIndex synced to an unused die automatically
  useEffect(() => {
    if (!state.hasRolled || turnMovesComplete) {
      if (selectedDieIndex !== null) setSelectedDieIndex(null);
      return;
    }
    const unused = state.dice
      .map((_, i) => i)
      .filter((i) => !state.usedDiceIndices.includes(i));
    if (unused.length === 0) {
      if (selectedDieIndex !== null) setSelectedDieIndex(null);
    } else if (selectedDieIndex === null || !unused.includes(selectedDieIndex)) {
      setSelectedDieIndex(unused[0]);
    }
  }, [state.hasRolled, state.dice, state.usedDiceIndices, turnMovesComplete, selectedDieIndex]);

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
    if (cur.hasRolled || cur.roundWinner !== null || isStepping) return;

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
    if (state.roundWinner !== null || state.matchWinner !== null || state.currentPlayer !== 1) return;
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
      if (next.roundWinner !== null) soundEngine.winFanfare();
      setState(next);
    }, 520);

    return () => clearTimeout(t);
  }, [config.mode, config.difficulty, config.playerNames, state, rolling, isStepping, handleRollDice]);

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
      if (nextState.roundWinner !== null) {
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

      if (nextState.roundWinner !== null) {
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
    if (state.usedDiceIndices.includes(dieIdx)) return;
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
    const starter: 0 | 1 = state.roundWinner ?? 0;
    const next = createTawla31RoundState(
      state.scores,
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
    const fresh = createTawla31RoundState([0, 0], 1, 0, state.turnId + 1, config.playerNames);
    setTurnUndoStack([]);
    setTurnMovesComplete(false);
    setSelectedPoint(null);
    setSelectedDieIndex(null);
    setState(fresh);
    syncOnline(fresh);
  };

  const handleSelectTheme = (id: Tawla31BoardThemeId) => {
    soundEngine.uiClick();
    setBoardTheme(id);
    saveActiveBoardThemeId(id);
    syncProfileUnlocks();
    setShowWoodModal(false);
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
      onExit={onExit}
      onRestart={handleRestartMatch}
      headerRightExtra={
        <button
          type="button"
          onClick={() => {
            soundEngine.uiClick();
            setShowWoodModal(true);
          }}
          aria-label="Wood & Board Surface Themes"
          className="min-h-[44px] px-2.5 rounded-xl text-xs font-medium text-amber-200 hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
        >
          <Palette className="w-4 h-4 text-amber-300" />
          <span className="hidden sm:inline">Wood</span>
        </button>
      }
    >
      <div className="flex-1 min-h-0 flex flex-col p-2 sm:p-3 gap-2 overflow-hidden">
        {/* Match Scoreboard, Interactive Priority Dice & Undo/Confirm Controls */}
        <div className="shrink-0 grid grid-cols-3 items-center gap-2 px-3 py-1.5 rounded-xl glass-card">
          <div className={`min-w-0 ${state.currentPlayer === 0 ? 'opacity-100' : 'opacity-65'}`}>
            <div className="text-xs sm:text-sm font-bold text-amber-100 truncate">
              {config.playerNames[0] || 'Ivory'}
            </div>
            <div className="font-mono-tabular text-xs text-slate-300">
              Score: <strong className="text-amber-300">{state.scores[0]}</strong> / 31
            </div>
          </div>

          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            {state.hasRolled ? (
              <>
                <TumblingDice
                  dice={state.dice}
                  usedIndices={state.usedDiceIndices}
                  rolling={rolling}
                  size="sm"
                  selectedDieIndex={isHumanTurn ? selectedDieIndex : null}
                  onSelectDie={isHumanTurn ? handleSelectDiePriority : undefined}
                />
                {isHumanTurn && turnUndoStack.length > 0 && (
                  <button
                    type="button"
                    onClick={handleUndoStep}
                    disabled={isStepping}
                    aria-label="Undo Move"
                    className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl border border-amber-400/45 bg-slate-900/80 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1 hover:bg-white/10 disabled:opacity-45 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span className="hidden sm:inline">Undo</span>
                  </button>
                )}
                {isHumanTurn && turnMovesComplete && (
                  <button
                    type="button"
                    onClick={handleConfirmTurn}
                    disabled={isStepping}
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl gold-button text-xs flex items-center justify-center gap-1 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    <Check className="w-4 h-4" />
                    <span>Confirm</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={handleRollDice}
                disabled={!isHumanTurn || rolling}
                className="min-h-[44px] min-w-[44px] px-4 rounded-xl gold-button text-xs sm:text-sm flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                <Dices className="w-4 h-4" />
                <span>{isHumanTurn ? 'Roll Dice' : 'Waiting...'}</span>
              </button>
            )}
          </div>

          <div className={`min-w-0 text-right ${state.currentPlayer === 1 ? 'opacity-100' : 'opacity-65'}`}>
            <div className="text-xs sm:text-sm font-bold text-slate-200 truncate">
              {config.playerNames[1] || 'Obsidian'}
            </div>
            <div className="font-mono-tabular text-xs text-slate-300">
              Score: <strong className="text-amber-300">{state.scores[1]}</strong> / 31
            </div>
          </div>
        </div>

        {/* Carved / Luxury Marble Tawla 31 Board (ResizeObserver scaled) */}
        <div
          ref={boardBoxRef}
          className="flex-1 min-h-0 w-full max-w-5xl mx-auto flex items-center justify-center overflow-hidden"
        >
          <div
            className="w-full h-full"
            style={{
              width: boardW ? `${boardW}px` : '100%',
              height: boardH ? `${boardH}px` : '100%',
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
            />
          </div>
        </div>

        {/* Compact Rule & Active Surface Hint Bar */}
        <div className="shrink-0 text-center text-[11px] text-slate-400 truncate">
          {lockedStartPoint !== null
            ? 'أول ورقة: Advance your lead checker into opponent home to unlock stack'
            : state.lastMessage}{' '}
          · {activeThemeLabel}
        </div>
      </div>

      {/* Wood & Luxury Marble Board Surface Selector Modal */}
      {showWoodModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
          <div className="glass-panel rounded-2xl w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-amber-400/15 flex items-center justify-between gap-2 shrink-0">
              <div>
                <h3 className="font-display text-base sm:text-lg font-bold text-amber-100">
                  Wood &amp; Board Surfaces
                </h3>
                <p className="text-[11px] text-slate-400">
                  Luxury marble boards, classic wood &amp; custom uploads
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWoodModal(false)}
                aria-label="Close Board Themes"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/5 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 sm:p-4 space-y-2.5 overflow-y-auto custom-scroll">
              {BUILTIN_BOARD_PRESETS.map((preset) => {
                const selected = boardTheme === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectTheme(preset.id)}
                    className={`w-full min-h-[60px] rounded-xl p-2.5 border flex items-center gap-3 text-left transition cursor-pointer ${
                      selected
                        ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_16px_rgba(251,191,36,0.2)]'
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

                    {selected && (
                      <Check className="w-4 h-4 text-amber-300 shrink-0" />
                    )}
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
      {state.roundWinner !== null && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-2xl w-full max-w-sm p-6 text-center space-y-4">
            <Trophy className="w-12 h-12 text-amber-300 mx-auto" />
            <h3 className="font-display text-2xl font-bold text-amber-100">
              {state.matchWinner !== null
                ? `${config.playerNames[state.matchWinner]} Wins the 31 Match!`
                : `${config.playerNames[state.roundWinner]} Wins Round ${state.roundNumber}`}
            </h3>
            <p className="text-sm text-slate-300">
              Awarded +{state.roundPointsAwarded} points · Match Score:{' '}
              <span className="font-mono-tabular font-bold text-amber-300">
                {state.scores[0]} – {state.scores[1]}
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
                onClick={state.matchWinner !== null ? handleRestartMatch : handleNextRound}
                className="flex-1 min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
              >
                {state.matchWinner !== null ? 'New Match' : 'Next Round'}
              </button>
            </div>
          </div>
        </div>
      )}
    </GameShell>
  );
};
