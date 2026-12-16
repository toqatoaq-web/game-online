import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dices, ShieldCheck, Star, Trophy, Users } from 'lucide-react';
import { GameLaunchConfig, LudoVariant, RoomData } from '../../types/game';
import { GameShell } from '../../components/GameShell';
import { useElementSize } from '../../hooks/useElementSize';
import { soundEngine } from '../../utils/soundEngine';
import { subscribeToRoom, updateRoomState } from '../../services/roomService';
import { Dice3D } from '../tawlaCommon/Dice3D';
import {
  applyLudoRoll,
  chooseAILudoToken,
  createInitialLudoState,
  executeLudoTokenMove,
  getGlobalTrackIndex,
  getMovableTokenIndices,
  getTokenGridCoord,
  LudoState,
  OUTER_TRACK,
  SAFE_TRACK_INDICES,
  YARD_SLOTS,
} from './engine';

interface Props {
  config: GameLaunchConfig;
  onExit: () => void;
}

const COLOR_STYLES: Record<
  number,
  { name: string; bg: string; border: string; light: string; hex: string; darkHex: string; lightHex: string }
> = {
  0: {
    name: 'Ruby',
    bg: 'bg-rose-600',
    border: 'border-rose-300',
    light: 'bg-rose-500/20',
    hex: '#E11D48',
    darkHex: '#881337',
    lightHex: '#FDA4AF',
  },
  1: {
    name: 'Emerald',
    bg: 'bg-emerald-600',
    border: 'border-emerald-300',
    light: 'bg-emerald-500/20',
    hex: '#059669',
    darkHex: '#064E3B',
    lightHex: '#6EE7B7',
  },
  2: {
    name: 'Amber',
    bg: 'bg-amber-500',
    border: 'border-amber-200',
    light: 'bg-amber-500/20',
    hex: '#D97706',
    darkHex: '#78350F',
    lightHex: '#FDE68A',
  },
  3: {
    name: 'Sapphire',
    bg: 'bg-blue-600',
    border: 'border-blue-300',
    light: 'bg-blue-500/20',
    hex: '#2563EB',
    darkHex: '#1E3A8A',
    lightHex: '#93C5FD',
  },
};

export const LudoGame: React.FC<Props> = ({ config, onExit }) => {
  const [variant, setVariant] = useState<LudoVariant>(config.ludoVariant || '4p');
  const [state, setState] = useState<LudoState>(() =>
    createInitialLudoState(config.ludoVariant || '4p', config.playerNames)
  );
  const [rolling, setRolling] = useState(false);
  const [animatingToken, setAnimatingToken] = useState<{
    seat: number;
    tokenIdx: number;
    progress: number;
  } | null>(null);
  const [safeStarBurst, setSafeStarBurst] = useState<{ row: number; col: number; key: number } | null>(
    null
  );

  const stateRef = useRef(state);
  stateRef.current = state;

  const { ref: boardWrapRef, width: wrapW, height: wrapH } = useElementSize<HTMLDivElement>();
  const boardSize = wrapW > 0 && wrapH > 0 ? Math.floor(Math.min(wrapW, wrapH)) : 0;

  const currentSeat = state.activeSeats[state.currentSeatIndex];

  const isHumanTurn =
    !state.winnerText &&
    !animatingToken &&
    (config.mode === 'local' ||
      (config.mode === 'ai' && state.currentSeatIndex === 0) ||
      (config.mode === 'online' &&
        state.currentSeatIndex === (config.localPlayerIndex ?? 0)));

  const syncOnline = useCallback(
    async (next: LudoState) => {
      if (config.mode === 'online' && config.roomCode) {
        await updateRoomState(config.roomCode, {
          gameState: next,
          status: next.winnerText ? 'finished' : 'playing',
          turnStartedAt: Date.now(),
        });
      }
    },
    [config.mode, config.roomCode]
  );

  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    const unsub = subscribeToRoom<LudoState>(config.roomCode, (room: RoomData<LudoState> | null) => {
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
      }
    });
    return () => unsub();
  }, [config.mode, config.roomCode, config.isHost]);

  const movableTokens = useMemo(
    () => (isHumanTurn ? getMovableTokenIndices(state) : []),
    [isHumanTurn, state]
  );

  const handleRollDice = useCallback(() => {
    const cur = stateRef.current;
    if (cur.hasRolled || cur.winnerText || animatingToken) return;

    soundEngine.diceRattle();
    setRolling(true);
    const val = Math.floor(Math.random() * 6) + 1;

    setTimeout(() => {
      setRolling(false);
      const next = applyLudoRoll(stateRef.current, val);
      setState(next);
      syncOnline(next);
    }, 420);
  }, [animatingToken, syncOnline]);

  const runTokenMoveWithHop = useCallback(
    (tokenIdx: number) => {
      const cur = stateRef.current;
      const seat = cur.activeSeats[cur.currentSeatIndex];
      const startProg = cur.tokens[seat][tokenIdx];
      const dice = cur.diceValue ?? 1;
      const outcome = executeLudoTokenMove(cur, tokenIdx);

      const steps: number[] = [];
      if (startProg === -1) {
        steps.push(0);
      } else {
        for (let s = 1; s <= dice; s++) {
          steps.push(startProg + s);
        }
      }

      let i = 0;
      const stepNext = () => {
        if (i < steps.length) {
          soundEngine.ludoHop();
          setAnimatingToken({ seat, tokenIdx, progress: steps[i] });
          i++;
          setTimeout(stepNext, 95);
        } else {
          setAnimatingToken(null);
          const finalProg = steps[steps.length - 1];
          const landedGlobal = getGlobalTrackIndex(seat, finalProg);
          if (landedGlobal !== null && SAFE_TRACK_INDICES.has(landedGlobal)) {
            const [sr, sc] = OUTER_TRACK[landedGlobal];
            setSafeStarBurst({ row: sr, col: sc, key: Date.now() });
            setTimeout(() => setSafeStarBurst(null), 950);
          }
          if (outcome.capturedCount > 0) soundEngine.ludoCapture();
          if (outcome.nextState.winnerText) soundEngine.winFanfare();
          setState(outcome.nextState);
          syncOnline(outcome.nextState);
        }
      };
      stepNext();
    },
    [syncOnline]
  );

  // AI Turn automation
  useEffect(() => {
    if (config.mode !== 'ai') return;
    if (state.winnerText || state.currentSeatIndex === 0 || rolling || animatingToken) return;

    if (!state.hasRolled) {
      const t = setTimeout(() => handleRollDice(), 520);
      return () => clearTimeout(t);
    }

    const t = setTimeout(() => {
      const idx = chooseAILudoToken(stateRef.current, config.difficulty);
      if (idx !== null) {
        runTokenMoveWithHop(idx);
      }
    }, 480);

    return () => clearTimeout(t);
  }, [config.mode, config.difficulty, state, rolling, animatingToken, handleRollDice, runTokenMoveWithHop]);

  const handleRestart = (nextVar: LudoVariant = variant) => {
    const fresh = createInitialLudoState(nextVar, config.playerNames);
    setAnimatingToken(null);
    setSafeStarBurst(null);
    setState(fresh);
    syncOnline(fresh);
  };

  const renderCellBackground = (r: number, c: number) => {
    if (r >= 9 && c <= 5) return 'bg-rose-700/85';
    if (r <= 5 && c <= 5) return 'bg-emerald-700/85';
    if (r <= 5 && c >= 9) return 'bg-amber-600/85';
    if (r >= 9 && c >= 9) return 'bg-blue-700/85';

    if (r >= 6 && r <= 8 && c >= 6 && c <= 8) return 'bg-slate-900';

    if (c === 7 && r >= 9 && r <= 13) return 'bg-rose-600';
    if (r === 7 && c >= 1 && c <= 5) return 'bg-emerald-600';
    if (c === 7 && r >= 1 && r <= 5) return 'bg-amber-500';
    if (r === 7 && c >= 9 && c <= 13) return 'bg-blue-600';

    if (r === 13 && c === 6) return 'bg-rose-600';
    if (r === 6 && c === 1) return 'bg-emerald-600';
    if (r === 1 && c === 8) return 'bg-amber-500';
    if (r === 8 && c === 13) return 'bg-blue-600';

    return 'bg-[#F8F4EA]';
  };

  const isStarCell = (r: number, c: number): boolean => {
    const idx = OUTER_TRACK.findIndex(([tr, tc]) => tr === r && tc === c);
    return idx !== -1 && SAFE_TRACK_INDICES.has(idx);
  };

  const renderedTokens: {
    seat: number;
    tokenIdx: number;
    row: number;
    col: number;
    isMovable: boolean;
    offsetX: number;
    offsetY: number;
    scale: number;
    isHopping: boolean;
  }[] = [];

  const cellBuckets = new Map<string, { seat: number; tokenIdx: number; row: number; col: number; isHopping: boolean }[]>();
  for (const seat of state.activeSeats) {
    const arr = state.tokens[seat] || [];
    arr.forEach((prog, tokenIdx) => {
      const isHopping =
        Boolean(animatingToken && animatingToken.seat === seat && animatingToken.tokenIdx === tokenIdx);
      const activeProg = isHopping && animatingToken ? animatingToken.progress : prog;
      const [row, col] = getTokenGridCoord(seat, tokenIdx, activeProg);
      const key = `${row.toFixed(1)},${col.toFixed(1)}`;
      if (!cellBuckets.has(key)) cellBuckets.set(key, []);
      cellBuckets.get(key)!.push({ seat, tokenIdx, row, col, isHopping });
    });
  }

  for (const bucket of cellBuckets.values()) {
    const count = bucket.length;
    bucket.forEach((item, idx) => {
      const isMovable =
        item.seat === currentSeat && movableTokens.includes(item.tokenIdx);
      const angle = (idx / count) * Math.PI * 2;
      const spread = count > 1 ? 0.17 : 0;
      renderedTokens.push({
        ...item,
        isMovable,
        offsetX: Math.cos(angle) * spread,
        offsetY: Math.sin(angle) * spread,
        scale: count > 1 ? 0.8 : 1,
      });
    });
  }

  // Team Totals for 2v2 Mode: Team 1 = Seats 0 (Ruby) + 2 (Amber); Team 2 = Seats 1 (Emerald) + 3 (Sapphire)
  const team1Home =
    (state.tokens[0]?.filter((p) => p === 56).length || 0) +
    (state.tokens[2]?.filter((p) => p === 56).length || 0);
  const team2Home =
    (state.tokens[1]?.filter((p) => p === 56).length || 0) +
    (state.tokens[3]?.filter((p) => p === 56).length || 0);

  return (
    <GameShell
      title="Ludo Club"
      config={config}
      statusBanner={state.lastMessage}
      onExit={onExit}
      onRestart={() => handleRestart(variant)}
      headerRightExtra={
        config.mode !== 'online' ? (
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              const nextVar: LudoVariant = variant === '2v2' ? '4p' : '2v2';
              setVariant(nextVar);
              handleRestart(nextVar);
            }}
            aria-label="Toggle 2v2 Team Mode"
            className="min-h-[44px] px-2.5 rounded-xl text-xs font-medium text-amber-200 hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
          >
            <Users className="w-4 h-4 text-amber-300" />
            <span>{variant === '2v2' ? '2v2 Teams' : variant === '2p' ? '2P' : '4P'}</span>
          </button>
        ) : undefined
      }
    >
      <div className="flex-1 min-h-0 flex flex-col items-center justify-between p-2 sm:p-3 gap-1.5 sm:gap-2 overflow-hidden">
        {/* 2v2 Team Alliance Banner */}
        {state.variant === '2v2' && (
          <div className="w-full max-w-2xl shrink-0 grid grid-cols-2 gap-2">
            <div className="rounded-xl px-3 py-1 border border-amber-400/35 bg-gradient-to-r from-rose-950/60 to-amber-950/60 flex items-center justify-between">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 border border-white/60" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 border border-white/60 -ml-2" />
                <span className="text-[11px] font-bold text-amber-100 truncate">
                  Team A (Ruby + Amber)
                </span>
              </div>
              <span className="font-mono-tabular text-xs font-bold text-amber-300 shrink-0">
                {team1Home}/8
              </span>
            </div>
            <div className="rounded-xl px-3 py-1 border border-cyan-400/35 bg-gradient-to-r from-emerald-950/60 to-blue-950/60 flex items-center justify-between">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 border border-white/60" />
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500 border border-white/60 -ml-2" />
                <span className="text-[11px] font-bold text-cyan-100 truncate">
                  Team B (Emr + Saph)
                </span>
              </div>
              <span className="font-mono-tabular text-xs font-bold text-cyan-300 shrink-0">
                {team2Home}/8
              </span>
            </div>
          </div>
        )}

        {/* Top Row: Seated Players Summary */}
        <div className="w-full max-w-2xl shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
          {state.activeSeats.map((seat) => {
            const active = seat === currentSeat && !state.winnerText;
            const c = COLOR_STYLES[seat];
            const homeCount = (state.tokens[seat] || []).filter((p) => p === 56).length;
            const teamTag = state.variant === '2v2' ? (seat % 2 === 0 ? 'T1' : 'T2') : null;
            return (
              <div
                key={seat}
                className={`rounded-xl px-2.5 py-1.5 border flex items-center justify-between gap-2 transition ${
                  active
                    ? 'bg-slate-900/95 border-amber-400/75 shadow-[0_0_14px_rgba(212,175,55,0.28)]'
                    : 'bg-slate-900/60 border-slate-800 opacity-75'
                }`}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/70"
                    style={{
                      background: `radial-gradient(circle at 30% 25%, #FFFFFF 0%, ${c.hex} 50%, ${c.darkHex} 100%)`,
                    }}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-100 truncate flex items-center gap-1">
                      <span className="truncate">{state.seatNames[seat]}</span>
                      {teamTag && (
                        <span className="text-[9px] px-1 rounded bg-white/10 text-amber-200 font-mono-tabular shrink-0">
                          {teamTag}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono-tabular text-slate-400">
                      Home {homeCount}/4
                    </div>
                  </div>
                </div>
                {active && (
                  <span className="text-[10px] font-bold text-amber-300 shrink-0">TURN</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Center Square 15x15 Ludo Board (ResizeObserver scaled) */}
        <div
          ref={boardWrapRef}
          className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden"
        >
          <div
            className="aspect-square rounded-2xl p-1.5 sm:p-2 relative shadow-2xl"
            style={{
              width: boardSize ? `${boardSize}px` : 'min(100%, 420px)',
              height: boardSize ? `${boardSize}px` : 'min(100%, 420px)',
              background: 'linear-gradient(135deg, #E5C158 0%, #9E781E 50%, #D4AF37 100%)',
              boxShadow: '0 18px 45px rgba(0,0,0,0.65)',
            }}
          >
            <div className="w-full h-full rounded-xl overflow-hidden grid grid-cols-15 grid-rows-15 relative bg-slate-900 border border-amber-900/60">
              {Array.from({ length: 15 }).map((_, r) =>
                Array.from({ length: 15 }).map((__, c) => {
                  const isYardInner =
                    (r >= 1 && r <= 4 && c >= 1 && c <= 4) ||
                    (r >= 1 && r <= 4 && c >= 10 && c <= 13) ||
                    (r >= 10 && r <= 13 && c >= 1 && c <= 4) ||
                    (r >= 10 && r <= 13 && c >= 10 && c <= 13);
                  const star = isStarCell(r, c);
                  const isBurst = safeStarBurst && safeStarBurst.row === r && safeStarBurst.col === c;
                  return (
                    <div
                      key={`${r}-${c}`}
                      className={`relative border-[0.5px] border-slate-900/25 flex items-center justify-center ${renderCellBackground(
                        r,
                        c
                      )}`}
                    >
                      {isYardInner && <div className="w-full h-full bg-white/90" />}
                      {star && (
                        <>
                          <span className="absolute inset-1 rounded-full bg-amber-400/20 animate-pulse pointer-events-none" />
                          <Star className="w-3/5 h-3/5 text-amber-500 fill-amber-300/60 drop-shadow-[0_0_4px_rgba(245,158,11,0.7)] animate-[spin_14s_linear_infinite]" />
                        </>
                      )}
                      {isBurst && (
                        <div className="absolute inset-0 flex items-center justify-center z-40 pointer-events-none">
                          <span className="w-full h-full rounded-full border-2 border-amber-300 bg-amber-300/35 animate-ping" />
                          <ShieldCheck className="w-4/5 h-4/5 text-amber-200 drop-shadow-[0_0_8px_#FBBF24]" />
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {/* Corner Yard Token Rings */}
              {[0, 1, 2, 3].map((seat) =>
                YARD_SLOTS[seat].map(([yr, yc], idx) => (
                  <div
                    key={`ring-${seat}-${idx}`}
                    className="absolute pointer-events-none rounded-full border-2 border-slate-400/55 bg-slate-200/80 shadow-inner"
                    style={{
                      left: `${((yc + 0.5) / 15) * 100}%`,
                      top: `${((yr + 0.5) / 15) * 100}%`,
                      width: `${(1.15 / 15) * 100}%`,
                      height: `${(1.15 / 15) * 100}%`,
                      transform: 'translate(-50%, -50%)',
                    }}
                  />
                ))
              )}

              {/* Center 3x3 Home Goal Triangles */}
              <svg
                viewBox="0 0 100 100"
                className="absolute pointer-events-none"
                style={{
                  left: '40%',
                  top: '40%',
                  width: '20%',
                  height: '20%',
                }}
              >
                <polygon points="0,0 50,50 0,100" fill="#059669" stroke="#D4AF37" strokeWidth="1.5" />
                <polygon points="0,0 100,0 50,50" fill="#D97706" stroke="#D4AF37" strokeWidth="1.5" />
                <polygon points="100,0 100,100 50,50" fill="#2563EB" stroke="#D4AF37" strokeWidth="1.5" />
                <polygon points="0,100 100,100 50,50" fill="#DC2626" stroke="#D4AF37" strokeWidth="1.5" />
                <circle cx="50" cy="50" r="14" fill="#0B1120" stroke="#FDE68A" strokeWidth="2" />
              </svg>

              {/* Glossy 3D Sculpted Pawn Tokens */}
              {renderedTokens.map((t) => {
                const c = COLOR_STYLES[t.seat];
                return (
                  <button
                    key={`tok-${t.seat}-${t.tokenIdx}`}
                    type="button"
                    disabled={!t.isMovable}
                    onClick={() => t.isMovable && runTokenMoveWithHop(t.tokenIdx)}
                    aria-label={`${c.name} token ${t.tokenIdx + 1}`}
                    className={`absolute transition-all duration-100 flex items-center justify-center focus:outline-none ${
                      t.isMovable ? 'z-30 cursor-pointer' : 'z-20 cursor-default'
                    }`}
                    style={{
                      left: `${((t.col + 0.5 + t.offsetX) / 15) * 100}%`,
                      top: `${((t.row + 0.5 + t.offsetY) / 15) * 100}%`,
                      width: `${(0.95 / 15) * 100 * t.scale}%`,
                      height: `${(0.95 / 15) * 100 * t.scale}%`,
                      transform: `translate(-50%, -50%) scale(${t.isHopping ? 1.24 : 1})`,
                    }}
                  >
                    {t.isMovable && (
                      <span className="absolute -inset-1 rounded-full border-2 border-amber-300 animate-ping opacity-75 pointer-events-none" />
                    )}
                    {/* 3D Glossy Pawn Pedestal & Dome */}
                    <span
                      className="w-full h-full rounded-full relative flex items-center justify-center"
                      style={{
                        background: `radial-gradient(circle at 30% 25%, #FFFFFF 0%, ${c.lightHex} 18%, ${c.hex} 54%, ${c.darkHex} 100%)`,
                        border: t.isMovable ? '2px solid #FDE68A' : '1.5px solid rgba(255,255,255,0.85)',
                        boxShadow: t.isMovable
                          ? '0 0 14px #FBBF24, 0 5px 8px rgba(0,0,0,0.65), inset 0 -3px 4px rgba(0,0,0,0.45)'
                          : '0 4px 7px rgba(0,0,0,0.6), inset 0 -3px 4px rgba(0,0,0,0.45)',
                      }}
                    >
                      {/* Inner 3D Pawn Knob */}
                      <span
                        className="w-[54%] h-[54%] rounded-full"
                        style={{
                          background: `radial-gradient(circle at 32% 28%, #FFFFFF 0%, ${c.lightHex} 30%, ${c.hex} 85%)`,
                          boxShadow: '0 2px 3px rgba(0,0,0,0.5), inset 0 1px 1px rgba(255,255,255,0.85)',
                          border: '1px solid rgba(255,255,255,0.6)',
                        }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Dice & Status Action Bar */}
        <div className="w-full max-w-2xl shrink-0 rounded-xl glass-card px-3.5 py-2 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-amber-200 truncate">
              {state.lastMessage}
            </div>
            <div className="text-[11px] text-slate-400">
              {variant === '2v2'
                ? '2v2 Teams · Teammates never capture · Stars are safe'
                : 'Roll 6 to exit yard · Star squares are safe'}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {state.diceValue !== null && (
              <Dice3D dice={[state.diceValue]} rolling={rolling} size="sm" />
            )}
            <button
              type="button"
              onClick={handleRollDice}
              disabled={!isHumanTurn || state.hasRolled || rolling}
              className="min-h-[44px] px-4 rounded-xl gold-button text-xs sm:text-sm flex items-center gap-1.5 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Dices className="w-4 h-4" />
              <span>{state.hasRolled ? 'Pick Token' : 'Roll'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Winner Modal */}
      {state.winnerText && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-2xl w-full max-w-sm p-6 text-center space-y-4">
            <Trophy className="w-12 h-12 text-amber-300 mx-auto" />
            <h3 className="font-display text-2xl font-bold text-amber-100">
              {state.winnerText}
            </h3>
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
                onClick={() => handleRestart(variant)}
                className="flex-1 min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
              >
                Play Again
              </button>
            </div>
          </div>
        </div>
      )}
    </GameShell>
  );
};
