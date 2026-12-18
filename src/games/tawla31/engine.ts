import { AIDifficulty } from '../../types/game';

export interface Tawla31State {
  points: number[]; // length 24: +N = Player 0 (Ivory), -N = Player 1 (Obsidian)
  borneOff: [number, number];
  scores: [number, number]; // Race to 31
  roundNumber: number;
  currentPlayer: 0 | 1;
  dice: number[]; // expanded dice (length 2 or 4 for doubles)
  usedDiceIndices: number[];
  hasRolled: boolean;
  roundWinner: 0 | 1 | null;
  roundPointsAwarded: number;
  matchWinner: 0 | 1 | null;
  lastMessage: string;
  turnId: number;
  matchId?: string;
}

export interface Tawla31Move {
  from: number; // 0..23
  to: number | 'off';
  dieIndex: number;
}

export interface Tawla31TargetOption {
  to: number | 'off';
  steps: Tawla31Move[];
  pipLabel: string;
  totalPips: number;
  isCombined: boolean;
}

export function createTawla31RoundState(
  scores: [number, number] = [0, 0],
  roundNumber = 1,
  startingPlayer: 0 | 1 = 0,
  turnId = 0,
  names: string[] = ['Player 1', 'Player 2']
): Tawla31State {
  const points = new Array<number>(24).fill(0);
  // All 15 checkers stacked on opponent's 1-point corner
  points[23] = 15; // Player 0 (Ivory) starts at Point 24 (index 23), moves down to 0
  points[0] = -15; // Player 1 (Obsidian / AI) starts at Point 1 (index 0), moves up to 23

  return {
    points,
    borneOff: [0, 0],
    scores,
    roundNumber,
    currentPlayer: startingPlayer,
    dice: [],
    usedDiceIndices: [],
    hasRolled: false,
    roundWinner: null,
    roundPointsAwarded: 0,
    matchWinner: null,
    lastMessage: `Round ${roundNumber} · ${names[startingPlayer]} to roll`,
    turnId,
  };
}

export function rollTawlaDice(): number[] {
  const d1 = Math.floor(Math.random() * 6) + 1;
  const d2 = Math.floor(Math.random() * 6) + 1;
  return d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
}

/**
 * Returns true once the player's lead checker ("أول ورقة") has officially
 * entered the opponent's home quadrant (the final 6 points of that player's path)
 * or has already borne off at least one checker.
 * - Player 0 path: 23 -> 0 -> off (final 6 points: 0..5)
 * - Player 1 path: 0 -> 23 -> off (final 6 points: 18..23)
 */
export function hasFirstRunnerEnteredOppHome31(
  points: number[],
  borneOff: [number, number],
  player: 0 | 1
): boolean {
  if (borneOff[player] > 0) return true;
  if (player === 0) {
    for (let i = 0; i <= 5; i++) {
      if (points[i] > 0) return true;
    }
    return false;
  } else {
    for (let i = 18; i <= 23; i++) {
      if (points[i] < 0) return true;
    }
    return false;
  }
}

/**
 * Enforces the mandatory Single Lead Checker ("أول ورقة") opening rule:
 * While no checker has reached the final 6 points, ONLY the single lead checker
 * may be moved; the remaining 14 checkers on the starting corner stay locked.
 * Returns the single allowed `from` index, or `null` once unlocked.
 */
export function getLockedAllowedFrom31(
  points: number[],
  borneOff: [number, number],
  player: 0 | 1
): number | null {
  if (hasFirstRunnerEnteredOppHome31(points, borneOff, player)) {
    return null;
  }
  if (player === 0) {
    for (let i = 6; i <= 22; i++) {
      if (points[i] > 0) return i;
    }
    return 23;
  } else {
    for (let i = 17; i >= 1; i--) {
      if (points[i] < 0) return i;
    }
    return 0;
  }
}

export function allInHome31(points: number[], player: 0 | 1): boolean {
  if (player === 0) {
    // Home is 0..5
    for (let i = 6; i < 24; i++) {
      if (points[i] > 0) return false;
    }
    return true;
  } else {
    // Home is 18..23
    for (let i = 0; i < 18; i++) {
      if (points[i] < 0) return false;
    }
    return true;
  }
}

function getSingleDieMoves31(
  points: number[],
  borneOff: [number, number],
  player: 0 | 1,
  dieValue: number,
  dieIndex: number
): Tawla31Move[] {
  const moves: Tawla31Move[] = [];
  const dir = player === 0 ? -1 : 1;
  const canBearOff = allInHome31(points, player);
  const allowedFrom = getLockedAllowedFrom31(points, borneOff, player);

  for (let from = 0; from < 24; from++) {
    if (allowedFrom !== null && from !== allowedFrom) continue;

    const val = points[from];
    if (player === 0 && val <= 0) continue;
    if (player === 1 && val >= 0) continue;

    const target = from + dir * dieValue;
    if (target >= 0 && target < 24) {
      // In Tawla 31, ANY opponent checker (even 1!) blocks the point
      const oppHasHere = player === 0 ? points[target] < 0 : points[target] > 0;
      if (!oppHasHere) {
        moves.push({ from, to: target, dieIndex });
      }
    } else if (canBearOff) {
      if (player === 0) {
        if (target === -1) {
          moves.push({ from, to: 'off', dieIndex });
        } else if (target < -1) {
          // Only allowed if no checker sits higher in home (from+1..5)
          let hasHigher = false;
          for (let k = from + 1; k <= 5; k++) {
            if (points[k] > 0) {
              hasHigher = true;
              break;
            }
          }
          if (!hasHigher) {
            moves.push({ from, to: 'off', dieIndex });
          }
        }
      } else {
        if (target === 24) {
          moves.push({ from, to: 'off', dieIndex });
        } else if (target > 24) {
          let hasHigher = false;
          for (let k = from - 1; k >= 18; k--) {
            if (points[k] < 0) {
              hasHigher = true;
              break;
            }
          }
          if (!hasHigher) {
            moves.push({ from, to: 'off', dieIndex });
          }
        }
      }
    }
  }

  return moves;
}

function applySingleMove31(
  points: number[],
  borneOff: [number, number],
  player: 0 | 1,
  move: Tawla31Move
): { points: number[]; borneOff: [number, number] } {
  const nextPts = [...points];
  const nextOff: [number, number] = [...borneOff] as [number, number];
  const sign = player === 0 ? 1 : -1;

  nextPts[move.from] -= sign;
  if (move.to === 'off') {
    nextOff[player] += 1;
  } else {
    nextPts[move.to] += sign;
  }

  return { points: nextPts, borneOff: nextOff };
}

interface SequenceResult {
  moves: Tawla31Move[];
  points: number[];
  borneOff: [number, number];
  usedDiceSum: number;
}

function searchMaxSequences31(
  points: number[],
  borneOff: [number, number],
  player: 0 | 1,
  dice: number[],
  usedIndices: number[]
): SequenceResult[] {
  const remainingIndices = dice
    .map((_, idx) => idx)
    .filter((idx) => !usedIndices.includes(idx));

  if (remainingIndices.length === 0 || borneOff[player] === 15) {
    return [{ moves: [], points, borneOff, usedDiceSum: 0 }];
  }

  let results: SequenceResult[] = [];
  const triedValues = new Set<number>();

  for (const dIdx of remainingIndices) {
    const val = dice[dIdx];
    if (triedValues.has(val)) continue;
    triedValues.add(val);

    const singleMoves = getSingleDieMoves31(points, borneOff, player, val, dIdx);
    for (const m of singleMoves) {
      const applied = applySingleMove31(points, borneOff, player, m);
      const sub = searchMaxSequences31(
        applied.points,
        applied.borneOff,
        player,
        dice,
        [...usedIndices, dIdx]
      );
      for (const s of sub) {
        results.push({
          moves: [m, ...s.moves],
          points: s.points,
          borneOff: s.borneOff,
          usedDiceSum: val + s.usedDiceSum,
        });
      }
    }
  }

  if (results.length === 0) {
    return [{ moves: [], points, borneOff, usedDiceSum: 0 }];
  }

  // Enforce maximum dice count rule, then max pip sum if only 1 die playable
  const maxLen = Math.max(...results.map((r) => r.moves.length));
  results = results.filter((r) => r.moves.length === maxLen);
  if (maxLen === 1) {
    const maxSum = Math.max(...results.map((r) => r.usedDiceSum));
    results = results.filter((r) => r.usedDiceSum === maxSum);
  }
  return results;
}

export function getLegalFirstMoves31(state: Tawla31State): Tawla31Move[] {
  if (!state.hasRolled || state.roundWinner === 0 || state.roundWinner === 1) return [];
  const seqs = searchMaxSequences31(
    state.points,
    state.borneOff,
    state.currentPlayer,
    Array.isArray(state.dice) ? state.dice : [],
    Array.isArray(state.usedDiceIndices) ? state.usedDiceIndices : []
  );
  const firsts: Tawla31Move[] = [];
  const seen = new Set<string>();
  for (const seq of seqs) {
    if (seq.moves.length === 0) continue;
    const m = seq.moves[0];
    const key = `${m.from}->${m.to}:${m.dieIndex}`;
    if (!seen.has(key)) {
      seen.add(key);
      firsts.push(m);
    }
  }
  return firsts;
}

/**
 * Returns all legal destination options (single die 1st/2nd, combined total sum,
 * or 1x..4x double chains) for the selected checker at `fromPoint`.
 * When multiple step orders reach the same destination, `prioritizedDieIndex`
 * selects which die leads first.
 */
export function getLegalTargetOptionsFrom31(
  state: Tawla31State,
  fromPoint: number,
  prioritizedDieIndex: number | null = null
): Tawla31TargetOption[] {
  if (!state.hasRolled || state.roundWinner === 0 || state.roundWinner === 1) return [];

  const seqs = searchMaxSequences31(
    state.points,
    state.borneOff,
    state.currentPlayer,
    Array.isArray(state.dice) ? state.dice : [],
    Array.isArray(state.usedDiceIndices) ? state.usedDiceIndices : []
  );

  // Order sequences so ones starting with prioritizedDieIndex are evaluated first
  const orderedSeqs =
    prioritizedDieIndex !== null
      ? [...seqs].sort((a, b) => {
          const aMatch = a.moves[0]?.dieIndex === prioritizedDieIndex ? 0 : 1;
          const bMatch = b.moves[0]?.dieIndex === prioritizedDieIndex ? 0 : 1;
          return aMatch - bMatch;
        })
      : seqs;

  const byKey = new Map<string, Tawla31TargetOption>();
  let singleOffAdded = false;

  for (const seq of orderedSeqs) {
    if (seq.moves.length === 0 || seq.moves[0].from !== fromPoint) continue;

    let runningPips = 0;
    for (let k = 0; k < seq.moves.length; k++) {
      const mv = seq.moves[k];
      if (k > 0) {
        const prev = seq.moves[k - 1];
        if (prev.to === 'off' || mv.from !== prev.to) break;
      }

      runningPips += state.dice[mv.dieIndex] || 0;
      const isCombined = k > 0;

      // Prefer 1-die bear-off over combined bear-off if both reach 'off'
      if (mv.to === 'off') {
        if (!isCombined) {
          singleOffAdded = true;
        } else if (singleOffAdded) {
          continue;
        }
      }

      const key = `${mv.to}:${isCombined ? 'sum' : 'single'}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          to: mv.to,
          steps: seq.moves.slice(0, k + 1),
          pipLabel: String(runningPips),
          totalPips: runningPips,
          isCombined,
        });
      }
    }
  }

  // If both a single 'off' and combined 'off' slipped in (due to sequence order), keep shortest
  if (singleOffAdded && byKey.has('off:sum')) {
    byKey.delete('off:sum');
  }

  return Array.from(byKey.values());
}

export function executeMove31(
  state: Tawla31State,
  move: Tawla31Move,
  names: string[]
): Tawla31State {
  const p = state.currentPlayer;
  const opp: 0 | 1 = p === 0 ? 1 : 0;
  const applied = applySingleMove31(state.points, state.borneOff, p, move);
  const nextUsed = [...state.usedDiceIndices, move.dieIndex];

  // Check if player just bore off all 15 checkers
  if (applied.borneOff[p] >= 15) {
    const oppRemaining = 15 - applied.borneOff[opp];
    const multiplier = applied.borneOff[opp] === 0 ? 2 : 1; // Mars if opponent bore off 0
    const awarded = oppRemaining * multiplier;
    const nextScores: [number, number] = [...state.scores] as [number, number];
    nextScores[p] += awarded;
    const matchWin = nextScores[p] >= 31 ? p : null;

    return {
      ...state,
      points: applied.points,
      borneOff: applied.borneOff,
      scores: nextScores,
      usedDiceIndices: nextUsed,
      roundWinner: p,
      roundPointsAwarded: awarded,
      matchWinner: matchWin,
      lastMessage: `${names[p]} wins Round ${state.roundNumber} (+${awarded}${
        multiplier === 2 ? ' Mars!' : ' pts'
      })`,
      turnId: state.turnId + 1,
    };
  }

  // Check if any more moves remain for this turn
  const tempState: Tawla31State = {
    ...state,
    points: applied.points,
    borneOff: applied.borneOff,
    usedDiceIndices: nextUsed,
  };
  const nextLegal = getLegalFirstMoves31(tempState);

  if (nextLegal.length === 0) {
    return {
      ...tempState,
      currentPlayer: opp,
      dice: [],
      usedDiceIndices: [],
      hasRolled: false,
      lastMessage: `${names[opp]} to roll`,
      turnId: state.turnId + 1,
    };
  }

  return {
    ...tempState,
    turnId: state.turnId + 1,
  };
}

export function executeStep31(
  state: Tawla31State,
  move: Tawla31Move,
  names: string[]
): { nextState: Tawla31State; turnMovesComplete: boolean } {
  const p = state.currentPlayer;
  const opp: 0 | 1 = p === 0 ? 1 : 0;
  const applied = applySingleMove31(state.points, state.borneOff, p, move);
  const nextUsed = [...state.usedDiceIndices, move.dieIndex];

  if (applied.borneOff[p] >= 15) {
    const oppRemaining = 15 - applied.borneOff[opp];
    const multiplier = applied.borneOff[opp] === 0 ? 2 : 1;
    const awarded = oppRemaining * multiplier;
    const nextScores: [number, number] = [...state.scores] as [number, number];
    nextScores[p] += awarded;
    const matchWin = nextScores[p] >= 31 ? p : null;

    return {
      turnMovesComplete: true,
      nextState: {
        ...state,
        points: applied.points,
        borneOff: applied.borneOff,
        scores: nextScores,
        usedDiceIndices: nextUsed,
        roundWinner: p,
        roundPointsAwarded: awarded,
        matchWinner: matchWin,
        lastMessage: `${names[p]} wins Round ${state.roundNumber} (+${awarded}${
          multiplier === 2 ? ' Mars!' : ' pts'
        })`,
        turnId: state.turnId + 1,
      },
    };
  }

  const tempState: Tawla31State = {
    ...state,
    points: applied.points,
    borneOff: applied.borneOff,
    usedDiceIndices: nextUsed,
    turnId: state.turnId + 1,
  };

  const nextLegal = getLegalFirstMoves31(tempState);
  return {
    nextState: {
      ...tempState,
      lastMessage:
        nextLegal.length === 0
          ? `${names[p]}: Confirm turn or Undo`
          : `${names[p]}: Select next checker or Undo`,
    },
    turnMovesComplete: nextLegal.length === 0,
  };
}

export function confirmTurn31(state: Tawla31State, names: string[]): Tawla31State {
  const opp: 0 | 1 = state.currentPlayer === 0 ? 1 : 0;
  return {
    ...state,
    currentPlayer: opp,
    dice: [],
    usedDiceIndices: [],
    hasRolled: false,
    lastMessage: `${names[opp]} to roll`,
    turnId: state.turnId + 1,
  };
}

function evaluateBoard31(points: number[], borneOff: [number, number], player: 0 | 1): number {
  let score = borneOff[player] * 35;
  let pipCount = 0;
  let primeBonus = 0;
  let consecutive = 0;

  // Reward completing First Runner entry into opponent's home quadrant
  if (hasFirstRunnerEnteredOppHome31(points, borneOff, player)) {
    score += 90;
  }

  for (let i = 0; i < 24; i++) {
    const v = points[i];
    if (player === 0 && v > 0) {
      pipCount += v * (i + 1);
      consecutive++;
      if (consecutive >= 2) primeBonus += 8;
      if (i <= 5) score += v * 4;
    } else if (player === 1 && v < 0) {
      const cnt = -v;
      pipCount += cnt * (24 - i);
      consecutive++;
      if (consecutive >= 2) primeBonus += 8;
      if (i >= 18) score += cnt * 4;
    } else {
      consecutive = 0;
    }
  }

  return score + primeBonus - pipCount * 0.45;
}

export function chooseAIMove31(
  state: Tawla31State,
  difficulty: AIDifficulty
): Tawla31Move | null {
  const legal = getLegalFirstMoves31(state);
  if (legal.length === 0) return null;
  if (difficulty === 'easy') {
    return legal[Math.floor(Math.random() * legal.length)];
  }

  const seqs = searchMaxSequences31(
    state.points,
    state.borneOff,
    state.currentPlayer,
    state.dice,
    state.usedDiceIndices
  );

  let bestScore = -Infinity;
  let bestMove = legal[0];

  for (const seq of seqs) {
    if (seq.moves.length === 0) continue;
    let evalVal = evaluateBoard31(seq.points, seq.borneOff, state.currentPlayer);
    if (difficulty === 'medium') {
      evalVal += (Math.random() - 0.5) * 14;
    }
    if (evalVal > bestScore) {
      bestScore = evalVal;
      bestMove = seq.moves[0];
    }
  }

  return bestMove;
}
