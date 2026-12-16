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
}

export interface Tawla31Move {
  from: number; // 0..23
  to: number | 'off';
  dieIndex: number;
}

export function createTawla31RoundState(
  scores: [number, number] = [0, 0],
  roundNumber = 1,
  startingPlayer: 0 | 1 = 0,
  turnId = 0,
  names: string[] = ['Player 1', 'Player 2']
): Tawla31State {
  const points = new Array<number>(24).fill(0);
  // All 15 checkers stacked on opponent's 1-point
  points[23] = 15; // Player 0 (Ivory) starts at 23, moves down to 0
  points[0] = -15; // Player 1 (Obsidian) starts at 0, moves up to 23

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
  player: 0 | 1,
  dieValue: number,
  dieIndex: number
): Tawla31Move[] {
  const moves: Tawla31Move[] = [];
  const dir = player === 0 ? -1 : 1;
  const canBearOff = allInHome31(points, player);

  for (let from = 0; from < 24; from++) {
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

    const singleMoves = getSingleDieMoves31(points, player, val, dIdx);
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
  if (!state.hasRolled || state.roundWinner !== null) return [];
  const seqs = searchMaxSequences31(
    state.points,
    state.borneOff,
    state.currentPlayer,
    state.dice,
    state.usedDiceIndices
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
