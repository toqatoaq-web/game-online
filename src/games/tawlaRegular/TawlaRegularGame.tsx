import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Dices, Palette, RotateCcw, Trophy } from 'lucide-react';
import { GameLaunchConfig, RoomData } from '../../types/game';
import { GameShell } from '../../components/GameShell';
import { useElementSize } from '../../hooks/useElementSize';
import { soundEngine } from '../../utils/soundEngine';
import { subscribeToRoom, updateRoomState } from '../../services/roomService';
import { awardMatchXp } from '../../services/playerProfileService';
import { rollTawlaDice } from '../tawla31/engine';
import { CarvedBoardRegular, TawlaWoodThemeReg } from './CarvedBoardRegular';
import { TumblingDice } from './TumblingDice';
import {
  chooseAIMoveRegular,
  confirmTurnRegular,
  createTawlaRegularState,
  executeMoveRegular,
  executeStepRegular,
  getLegalFirstMovesRegular,
  TawlaRegularState,
} from './engine';

interface Props {
  config: GameLaunchConfig;
  onExit: () => void;
}

export const TawlaRegularGame: React.FC<Props> = ({ config, onExit }) => {
  const [state, setState] = useState<TawlaRegularState>(() =>
    createTawlaRegularState([0, 0], 1, 0, 0, config.playerNames)
  );
  const [selectedPoint, setSelectedPoint] = useState<number | 'bar' | null>(null);
  const [rolling, setRolling] = useState(false);
  const [woodTheme, setWoodTheme] = useState<TawlaWoodThemeReg>('rosewood');
  const [turnUndoStack, setTurnUndoStack] = useState<TawlaRegularState[]>([]);
  const [turnMovesComplete, setTurnMovesComplete] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;

  const { ref: boardBoxRef, width: wrapW, height: wrapH } = useElementSize<HTMLDivElement>();
  const boardH = wrapW > 0 && wrapH > 0 ? Math.min(wrapH, Math.round(wrapW / 1.05)) : undefined;
  const boardW = boardH && wrapW > 0 ? Math.min(wrapW, Math.round(boardH * 1.58)) : undefined;

  const isHumanTurn =
    state.roundWinner === null &&
    (config.mode === 'local' ||
      (config.mode === 'ai' && state.currentPlayer === 0) ||
      (config.mode === 'online' && state.currentPlayer === (config.localPlayerIndex ?? 0)));

  const syncOnline = useCallback(
    async (next: TawlaRegularState) => {
      if (config.mode === 'online' && config.roomCode) {
        await updateRoomState(config.roomCode, {
          gameState: next,
          status: next.roundWinner !== null ? 'finished' : 'playing',
          turnStartedAt: Date.now(),
        });
      }
    },
    [config.mode, config.roomCode]
  );

  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    const unsub = subscribeToRoom<TawlaRegularState>(config.roomCode, (room: RoomData<TawlaRegularState> | null) => {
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
        setState(room.gameState);
        setSelectedPoint(null);
        setTurnUndoStack([]);
        setTurnMovesComplete(false);
      }
    });
    return () => unsub();
  }, [config.mode, config.roomCode, config.isHost]);

  const legalMoves = useMemo(
    () => (turnMovesComplete ? [] : getLegalFirstMovesRegular(state)),
    [state, turnMovesComplete]
  );

  const canMoveFromPoints = useMemo(() => {
    const s = new Set<number | 'bar'>();
    if (!isHumanTurn || !state.hasRolled || turnMovesComplete) return s;
    for (const m of legalMoves) s.add(m.from);
    return s;
  }, [legalMoves, isHumanTurn, state.hasRolled, turnMovesComplete]);

  useEffect(() => {
    if (isHumanTurn && state.hasRolled && !turnMovesComplete && state.bar[state.currentPlayer] > 0) {
      setSelectedPoint('bar');
    }
  }, [isHumanTurn, state.hasRolled, turnMovesComplete, state.bar, state.currentPlayer]);

  const matchXpAwardedRef = useRef(false);
  useEffect(() => {
    if (state.roundWinner === null) {
      matchXpAwardedRef.current = false;
      return;
    }
    if (matchXpAwardedRef.current) return;
    matchXpAwardedRef.current = true;
    const won =
      config.mode === 'local' ||
      (config.mode === 'ai' && state.roundWinner === 0) ||
      (config.mode === 'online' && state.roundWinner === (config.localPlayerIndex ?? 0));
    awardMatchXp({
      gameId: 'tawlaRegular',
      won,
      matchKey: `tawlaRegular-${config.roomCode || 'local'}-${state.roundNumber}-${state.turnId}-${state.roundWinner}`,
    });
  }, [state.roundWinner, state.roundNumber, state.turnId, config.mode, config.roomCode, config.localPlayerIndex]);

  const legalTargets = useMemo(() => {
    if (selectedPoint === null || !isHumanTurn || turnMovesComplete) return [];
    return legalMoves.filter((m) => m.from === selectedPoint).map((m) => m.to);
  }, [legalMoves, selectedPoint, isHumanTurn, turnMovesComplete]);

  const handleRollDice = useCallback(() => {
    const cur = stateRef.current;
    if (cur.hasRolled || cur.roundWinner !== null) return;

    soundEngine.diceRattle();
    setRolling(true);
    setTurnUndoStack([]);
    setTurnMovesComplete(false);
    const dice = rollTawlaDice();

    setTimeout(() => {
      setRolling(false);
      const rolled: TawlaRegularState = {
        ...stateRef.current,
        dice,
        usedDiceIndices: [],
        hasRolled: true,
        hitInHomePointsThisTurn: [],
        turnId: stateRef.current.turnId + 1,
      };
      const moves = getLegalFirstMovesRegular(rolled);
      if (moves.length === 0) {
        const opp: 0 | 1 = rolled.currentPlayer === 0 ? 1 : 0;
        const blocked: TawlaRegularState = {
          ...rolled,
          currentPlayer: opp,
          dice: [],
          usedDiceIndices: [],
          hasRolled: false,
          hitInHomePointsThisTurn: [],
          lastMessage: `Blocked — ${config.playerNames[opp]} to roll`,
          turnId: rolled.turnId + 1,
        };
        soundEngine.foulBuzz();
        setState(blocked);
        syncOnline(blocked);
      } else {
        setState(rolled);
        syncOnline(rolled);
      }
    }, 500);
  }, [config.playerNames, syncOnline]);

  // AI Turn automation
  useEffect(() => {
    if (config.mode !== 'ai') return;
    if (state.roundWinner !== null || state.currentPlayer !== 1 || rolling) return;

    if (!state.hasRolled) {
      const t = setTimeout(() => handleRollDice(), 550);
      return () => clearTimeout(t);
    }

    const t = setTimeout(() => {
      const move = chooseAIMoveRegular(stateRef.current, config.difficulty);
      if (!move) return;
      if (move.hitsBlot) {
        soundEngine.ludoCapture();
      } else {
        soundEngine.woodClack();
      }
      const next = executeMoveRegular(stateRef.current, move, config.playerNames);
      if (next.roundWinner !== null) soundEngine.winFanfare();
      setState(next);
    }, 520);

    return () => clearTimeout(t);
  }, [config.mode, config.difficulty, config.playerNames, state, rolling, handleRollDice]);

  const handlePointClick = (pt: number) => {
    if (!isHumanTurn || !state.hasRolled || rolling || turnMovesComplete) return;

    if (selectedPoint !== null) {
      const move = legalMoves.find((m) => m.from === selectedPoint && m.to === pt);
      if (move) {
        if (move.hitsBlot) soundEngine.ludoCapture();
        else soundEngine.woodClack();
        setTurnUndoStack((prev) => [...prev, state]);
        const { nextState, turnMovesComplete: done } = executeStepRegular(
          state,
          move,
          config.playerNames
        );
        setSelectedPoint(null);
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
    }

    if (canMoveFromPoints.has(pt)) {
      soundEngine.uiClick();
      setSelectedPoint(pt === selectedPoint ? null : pt);
    } else if (state.bar[state.currentPlayer] === 0) {
      setSelectedPoint(null);
    }
  };

  const handleBarClick = () => {
    if (!isHumanTurn || !state.hasRolled || turnMovesComplete) return;
    if (state.bar[state.currentPlayer] > 0) {
      soundEngine.uiClick();
      setSelectedPoint('bar');
    }
  };

  const handleBearOffClick = (player: 0 | 1) => {
    if (
      !isHumanTurn ||
      !state.hasRolled ||
      turnMovesComplete ||
      selectedPoint === null ||
      player !== state.currentPlayer
    ) {
      return;
    }
    const move = legalMoves.find((m) => m.from === selectedPoint && m.to === 'off');
    if (move) {
      soundEngine.woodClack();
      setTurnUndoStack((prev) => [...prev, state]);
      const { nextState, turnMovesComplete: done } = executeStepRegular(
        state,
        move,
        config.playerNames
      );
      setSelectedPoint(null);
      setState(nextState);
      if (nextState.roundWinner !== null) {
        soundEngine.winFanfare();
        setTurnUndoStack([]);
        setTurnMovesComplete(false);
        syncOnline(nextState);
      } else {
        setTurnMovesComplete(done);
      }
    }
  };

  const handleUndoStep = () => {
    if (!isHumanTurn || turnUndoStack.length === 0) return;
    soundEngine.uiClick();
    const prev = turnUndoStack[turnUndoStack.length - 1];
    setTurnUndoStack((s) => s.slice(0, -1));
    setTurnMovesComplete(false);
    setSelectedPoint(null);
    setState(prev);
  };

  const handleConfirmTurn = () => {
    if (!isHumanTurn || !turnMovesComplete) return;
    soundEngine.uiClick();
    const confirmed = confirmTurnRegular(state, config.playerNames);
    setTurnUndoStack([]);
    setTurnMovesComplete(false);
    setSelectedPoint(null);
    setState(confirmed);
    syncOnline(confirmed);
  };

  const handleNextRound = () => {
    soundEngine.uiClick();
    const starter: 0 | 1 = state.roundWinner ?? 0;
    const next = createTawlaRegularState(
      state.scores,
      state.roundNumber + 1,
      starter,
      state.turnId + 1,
      config.playerNames
    );
    setTurnUndoStack([]);
    setTurnMovesComplete(false);
    setSelectedPoint(null);
    setState(next);
    syncOnline(next);
  };

  const handleRestartMatch = () => {
    const fresh = createTawlaRegularState([0, 0], 1, 0, state.turnId + 1, config.playerNames);
    setTurnUndoStack([]);
    setTurnMovesComplete(false);
    setSelectedPoint(null);
    setState(fresh);
    syncOnline(fresh);
  };

  return (
    <GameShell
      title="Egyptian Tawla (El-Ada)"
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
            setWoodTheme((t) => (t === 'walnut' ? 'rosewood' : 'walnut'));
          }}
          aria-label="Toggle Wood Finish"
          className="min-h-[44px] px-2.5 rounded-xl text-xs font-medium text-slate-200 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
        >
          <Palette className="w-4 h-4 text-amber-300" />
          <span className="hidden sm:inline">Wood</span>
        </button>
      }
    >
      <div className="flex-1 min-h-0 flex flex-col p-2 sm:p-3 gap-2 overflow-hidden">
        {/* Match Scoreboard, 3D Tumbling Dice & Undo/Confirm Controls */}
        <div className="shrink-0 grid grid-cols-3 items-center gap-2 px-3 py-1.5 rounded-xl glass-card">
          <div className={`min-w-0 ${state.currentPlayer === 0 ? 'opacity-100' : 'opacity-65'}`}>
            <div className="text-xs sm:text-sm font-bold text-amber-100 truncate">
              {config.playerNames[0] || 'Ivory'}
            </div>
            <div className="font-mono-tabular text-xs text-slate-300">
              Wins: <strong className="text-amber-300">{state.scores[0]}</strong> · Bar: {state.bar[0]}
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 flex-wrap">
            {state.hasRolled ? (
              <>
                <TumblingDice
                  dice={state.dice}
                  usedIndices={state.usedDiceIndices}
                  rolling={rolling}
                  size="sm"
                />
                {isHumanTurn && turnUndoStack.length > 0 && (
                  <button
                    type="button"
                    onClick={handleUndoStep}
                    aria-label="Undo Move"
                    className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl border border-amber-400/45 bg-slate-900/80 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1 hover:bg-white/10 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span className="hidden sm:inline">Undo</span>
                  </button>
                )}
                {isHumanTurn && turnMovesComplete && (
                  <button
                    type="button"
                    onClick={handleConfirmTurn}
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl gold-button text-xs flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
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
              Wins: <strong className="text-amber-300">{state.scores[1]}</strong> · Bar: {state.bar[1]}
            </div>
          </div>
        </div>

        {/* Carved Rosewood & Mother-of-Pearl Egyptian El-Ada Board (ResizeObserver scaled) */}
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
            <CarvedBoardRegular
              points={state.points}
              bar={state.bar}
              borneOff={state.borneOff}
              selectedPoint={selectedPoint}
              legalTargets={legalTargets}
              canMoveFromPoints={canMoveFromPoints}
              currentPlayer={state.currentPlayer}
              woodTheme={woodTheme}
              onPointClick={handlePointClick}
              onBarClick={handleBarClick}
              onBearOffClick={handleBearOffClick}
            />
          </div>
        </div>

        {/* Egyptian El-Ada Rule Footer */}
        <div className="shrink-0 text-center text-[11px] text-slate-400 truncate">
          {state.lastMessage} · El-Ada: Hitting blots to bar, Doubles ×4, Home-board hit rule (No Mahbousa)
        </div>
      </div>

      {/* Round Winner Modal */}
      {state.roundWinner !== null && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-2xl w-full max-w-sm p-6 text-center space-y-4">
            <Trophy className="w-12 h-12 text-amber-300 mx-auto" />
            <h3 className="font-display text-2xl font-bold text-amber-100">
              {config.playerNames[state.roundWinner]} Wins!
            </h3>
            <p className="text-sm text-slate-300">
              {state.roundPointsAwarded === 2 ? 'Mars Victory (2 Points)!' : '+1 Point'} · Match:{' '}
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
                onClick={handleNextRound}
                className="flex-1 min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
              >
                Next Round
              </button>
            </div>
          </div>
        </div>
      )}
    </GameShell>
  );
};
