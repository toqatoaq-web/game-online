import { AIDifficulty } from '../../types/game';

/**
 * Authentic Egyptian Standard Tawla ("El-Ada" / الطاولة العادية المصرية)
 * Strictly NOT Mahbousa/Plakoto:
 * - Classic starting setup: 2 on 24pt, 5 on 13pt, 3 on 8pt, 5 on 6pt
 * - Hitting blots sends them to the Bar; bar checkers must re-enter before moving others
 * - Egyptian Home-Board rule: hitting an opponent blot inside your own home board
 *   prevents covering that exact same point on the same turn (no hit-and-lock in home)
 * - Doubles (الدش) grant 4 moves
 */
export interface TawlaRegularState {
  points: number[]; // +N = Player 0 (Ivory), -N = Player 1 (Obsidian)
  bar: [number, number];
  borneOff: [number, number];
  scores: [number, number];
  roundNumber: number;
  currentPlayer: 0 | 1;
  dice: number[];
  usedDiceIndices: number[];
  hasRolled: boolean;
  hitInHomePointsThisTurn: number[]; // Egyptian El-Ada home-board hit points
  roundWinner: 0 | 1 | null;
  roundPointsAwarded: number;
  lastMessage: string;
  turnId: number;
}

export interface TawlaRegularMove {
  from: number | 'bar';
  to: number | 'off';
  dieIndex: number;
  hitsBlot: boolean;
}

export function createTawlaRegularState(
  scores: [number, number] = [0, 0],
  roundNumber = 1,
  startingPlayer: 0 | 1 = 0,
  turnId = 0,
  names: string[] = ['Player 1', 'Player 2']
): TawlaRegularState {
  const points = new Array<number>(24).fill(0);
  // White (Player 0) moves 23 -> 0 (Home 0..5)
  points[23] = 2;
  points[12] = 5;
  points[7] = 3;
  points[5] = 5;

  // Black (Player 1) moves 0 -> 23 (Home 18..23)
  points[0] = -2;
  points[11] = -5;
  points[16] = -3;
  points[18] = -5;

  return {
    points,
    bar: [0, 0],
    borneOff: [0, 0],
    scores,
    roundNumber,
    currentPlayer: startingPlayer,
    dice: [],
    usedDiceIndices: [],
    hasRolled: false,
    hitInHomePointsThisTurn: [],
    roundWinner: null,
    roundPointsAwarded: 0,
    lastMessage: `Round ${roundNumber} · ${names[startingPlayer]} to roll`,
    turnId,
  };
}

function isInOwnHome(player: 0 | 1, pt: number): boolean {
  return player === 0 ? pt >= 0 && pt <= 5 : pt >= 18 && pt <= 23;
}

function allInHomeRegular(points: number[], bar: [number, number], player: 0 | 1): boolean {
  if (bar[player] > 0) return false;
  if (player === 0) {
    for (let i = 6; i < 24; i++) {
      if (points[i] > 0) return false;
    }
    return true;
  } else {
    for (let i = 0; i < 18; i++) {
      if (points[i] < 0) return false;
    }
    return true;
  }
}

function getSingleDieMovesRegular(
  points: number[],
  bar: [number, number],
  player: 0 | 1,
  dieValue: number,
  dieIndex: number,
  hitInHomePointsThisTurn: number[]
): TawlaRegularMove[] {
  const moves: TawlaRegularMove[] = [];
  const oppValSign = player === 0 ? -1 : 1;

  // 1. Must re-enter from bar first
  if (bar[player] > 0) {
    const entryPt = player === 0 ? 24 - dieValue : dieValue - 1;
    const valAtEntry = points[entryPt];
    const oppCount = valAtEntry * oppValSign;
    if (oppCount <= 1) {
      moves.push({
        from: 'bar',
        to: entryPt,
        dieIndex,
        hitsBlot: oppCount === 1,
      });
    }
    return moves;
  }

  // 2. Normal board moves & bearing off
  const dir = player === 0 ? -1 : 1;
  const canBearOff = allInHomeRegular(points, bar, player);

  for (let from = 0; from < 24; from++) {
    const val = points[from];
    if (player === 0 && val <= 0) continue;
    if (player === 1 && val >= 0) continue;

    const target = from + dir * dieValue;
    if (target >= 0 && target < 24) {
      const oppCount = points[target] * oppValSign;
      if (oppCount <= 1) {
        // Egyptian El-Ada Home-Board Rule: cannot cover a point in own home board where we just hit a blot this turn
        if (hitInHomePointsThisTurn.includes(target) && isInOwnHome(player, target)) {
          continue;
        }
        moves.push({
          from,
          to: target,
          dieIndex,
          hitsBlot: oppCount === 1,
        });
      }
    } else if (canBearOff) {
      if (player === 0) {
        if (target === -1) {
          moves.push({ from, to: 'off', dieIndex, hitsBlot: false });
        } else if (target < -1) {
          let hasHigher = false;
          for (let k = from + 1; k <= 5; k++) {
            if (points[k] > 0) {
              hasHigher = true;
              break;
            }
          }
          if (!hasHigher) {
            moves.push({ from, to: 'off', dieIndex, hitsBlot: false });
          }
        }
      } else {
        if (target === 24) {
          moves.push({ from, to: 'off', dieIndex, hitsBlot: false });
        } else if (target > 24) {
          let hasHigher = false;
          for (let k = from - 1; k >= 18; k--) {
            if (points[k] < 0) {
              hasHigher = true;
              break;
            }
          }
          if (!hasHigher) {
            moves.push({ from, to: 'off', dieIndex, hitsBlot: false });
          }
        }
      }
    }
  }

  return moves;
}

function applySingleMoveRegular(
  points: number[],
  bar: [number, number],
  borneOff: [number, number],
  player: 0 | 1,
  move: TawlaRegularMove,
  hitInHomePointsThisTurn: number[]
): {
  points: number[];
  bar: [number, number];
  borneOff: [number, number];
  hitInHomePointsThisTurn: number[];
} {
  const nextPts = [...points];
  const nextBar: [number, number] = [...bar] as [number, number];
  const nextOff: [number, number] = [...borneOff] as [number, number];
  const nextHits = [...hitInHomePointsThisTurn];
  const sign = player === 0 ? 1 : -1;
  const opp: 0 | 1 = player === 0 ? 1 : 0;

  if (move.from === 'bar') {
    nextBar[player] -= 1;
  } else {
    nextPts[move.from] -= sign;
  }

  if (move.to === 'off') {
    nextOff[player] += 1;
  } else {
    if (move.hitsBlot) {
      nextPts[move.to] = 0;
      nextBar[opp] += 1;
      if (isInOwnHome(player, move.to)) {
        nextHits.push(move.to);
      }
    }
    nextPts[move.to] += sign;
  }

  return {
    points: nextPts,
    bar: nextBar,
    borneOff: nextOff,
    hitInHomePointsThisTurn: nextHits,
  };
}

interface SeqRegular {
  moves: TawlaRegularMove[];
  points: number[];
  bar: [number, number];
  borneOff: [number, number];
  usedDiceSum: number;
}

function searchMaxSequencesRegular(
  points: number[],
  bar: [number, number],
  borneOff: [number, number],
  player: 0 | 1,
  dice: number[],
  usedIndices: number[],
  hitInHome: number[]
): SeqRegular[] {
  const remaining = dice
    .map((_, idx) => idx)
    .filter((idx) => !usedIndices.includes(idx));

  if (remaining.length === 0 || borneOff[player] === 15) {
    return [{ moves: [], points, bar, borneOff, usedDiceSum: 0 }];
  }

  let results: SeqRegular[] = [];
  const triedValues = new Set<number>();

  for (const dIdx of remaining) {
    const val = dice[dIdx];
    if (triedValues.has(val)) continue;
    triedValues.add(val);

    const singles = getSingleDieMovesRegular(points, bar, player, val, dIdx, hitInHome);
    for (const m of singles) {
      const applied = applySingleMoveRegular(points, bar, borneOff, player, m, hitInHome);
      const sub = searchMaxSequencesRegular(
        applied.points,
        applied.bar,
        applied.borneOff,
        player,
        dice,
        [...usedIndices, dIdx],
        applied.hitInHomePointsThisTurn
      );
      for (const s of sub) {
        results.push({
          moves: [m, ...s.moves],
          points: s.points,
          bar: s.bar,
          borneOff: s.borneOff,
          usedDiceSum: val + s.usedDiceSum,
        });
      }
    }
  }

  if (results.length === 0) {
    return [{ moves: [], points, bar, borneOff, usedDiceSum: 0 }];
  }

  const maxLen = Math.max(...results.map((r) => r.moves.length));
  results = results.filter((r) => r.moves.length === maxLen);
  if (maxLen === 1) {
    const maxSum = Math.max(...results.map((r) => r.usedDiceSum));
    results = results.filter((r) => r.usedDiceSum === maxSum);
  }
  return results;
}

export function getLegalFirstMovesRegular(state: TawlaRegularState): TawlaRegularMove[] {
  if (!state.hasRolled || state.roundWinner !== null) return [];
  const seqs = searchMaxSequencesRegular(
    state.points,
    state.bar,
    state.borneOff,
    state.currentPlayer,
    state.dice,
    state.usedDiceIndices,
    state.hitInHomePointsThisTurn
  );

  const firsts: TawlaRegularMove[] = [];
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

export function executeMoveRegular(
  state: TawlaRegularState,
  move: TawlaRegularMove,
  names: string[]
): TawlaRegularState {
  const p = state.currentPlayer;
  const opp: 0 | 1 = p === 0 ? 1 : 0;
  const applied = applySingleMoveRegular(
    state.points,
    state.bar,
    state.borneOff,
    p,
    move,
    state.hitInHomePointsThisTurn
  );
  const nextUsed = [...state.usedDiceIndices, move.dieIndex];

  if (applied.borneOff[p] >= 15) {
    const isMars = applied.borneOff[opp] === 0;
    const awarded = isMars ? 2 : 1;
    const nextScores: [number, number] = [...state.scores] as [number, number];
    nextScores[p] += awarded;

    return {
      ...state,
      points: applied.points,
      bar: applied.bar,
      borneOff: applied.borneOff,
      scores: nextScores,
      usedDiceIndices: nextUsed,
      roundWinner: p,
      roundPointsAwarded: awarded,
      lastMessage: `${names[p]} wins${isMars ? ' with Mars (2x)!' : '!'}`,
      turnId: state.turnId + 1,
    };
  }

  const tempState: TawlaRegularState = {
    ...state,
    points: applied.points,
    bar: applied.bar,
    borneOff: applied.borneOff,
    usedDiceIndices: nextUsed,
    hitInHomePointsThisTurn: applied.hitInHomePointsThisTurn,
  };

  const nextLegal = getLegalFirstMovesRegular(tempState);
  if (nextLegal.length === 0) {
    return {
      ...tempState,
      currentPlayer: opp,
      dice: [],
      usedDiceIndices: [],
      hasRolled: false,
      hitInHomePointsThisTurn: [],
      lastMessage: `${names[opp]} to roll`,
      turnId: state.turnId + 1,
    };
  }

  return {
    ...tempState,
    turnId: state.turnId + 1,
  };
}

export function executeStepRegular(
  state: TawlaRegularState,
  move: TawlaRegularMove,
  names: string[]
): { nextState: TawlaRegularState; turnMovesComplete: boolean } {
  const p = state.currentPlayer;
  const opp: 0 | 1 = p === 0 ? 1 : 0;
  const applied = applySingleMoveRegular(
    state.points,
    state.bar,
    state.borneOff,
    p,
    move,
    state.hitInHomePointsThisTurn
  );
  const nextUsed = [...state.usedDiceIndices, move.dieIndex];

  if (applied.borneOff[p] >= 15) {
    const isMars = applied.borneOff[opp] === 0;
    const awarded = isMars ? 2 : 1;
    const nextScores: [number, number] = [...state.scores] as [number, number];
    nextScores[p] += awarded;

    return {
      turnMovesComplete: true,
      nextState: {
        ...state,
        points: applied.points,
        bar: applied.bar,
        borneOff: applied.borneOff,
        scores: nextScores,
        usedDiceIndices: nextUsed,
        roundWinner: p,
        roundPointsAwarded: awarded,
        lastMessage: `${names[p]} wins${isMars ? ' with Mars (2x)!' : '!'}`,
        turnId: state.turnId + 1,
      },
    };
  }

  const tempState: TawlaRegularState = {
    ...state,
    points: applied.points,
    bar: applied.bar,
    borneOff: applied.borneOff,
    usedDiceIndices: nextUsed,
    hitInHomePointsThisTurn: applied.hitInHomePointsThisTurn,
    turnId: state.turnId + 1,
  };

  const nextLegal = getLegalFirstMovesRegular(tempState);
  return {
    nextState: {
      ...tempState,
      lastMessage:
        nextLegal.length === 0
          ? `${names[p]}: Confirm turn or Undo`
          : move.hitsBlot
          ? `${names[p]} hit a blot to Bar! Next move or Undo`
          : `${names[p]}: Select next move or Undo`,
    },
    turnMovesComplete: nextLegal.length === 0,
  };
}

export function confirmTurnRegular(
  state: TawlaRegularState,
  names: string[]
): TawlaRegularState {
  const opp: 0 | 1 = state.currentPlayer === 0 ? 1 : 0;
  return {
    ...state,
    currentPlayer: opp,
    dice: [],
    usedDiceIndices: [],
    hasRolled: false,
    hitInHomePointsThisTurn: [],
    lastMessage: `${names[opp]} to roll`,
    turnId: state.turnId + 1,
  };
}

function evaluateBoardRegular(
  points: number[],
  bar: [number, number],
  borneOff: [number, number],
  player: 0 | 1
): number {
  const opp: 0 | 1 = player === 0 ? 1 : 0;
  let score = borneOff[player] * 40 + bar[opp] * 28 - bar[player] * 32;
  let pipCount = 0;

  for (let i = 0; i < 24; i++) {
    const v = points[i];
    if (player === 0 && v > 0) {
      pipCount += v * (i + 1);
      if (v >= 2) score += 10; // made point
      if (v === 1) score -= i > 5 ? 8 : 12; // exposed blot penalty
      if (i <= 5 && v >= 2) score += 6;
    } else if (player === 1 && v < 0) {
      const cnt = -v;
      pipCount += cnt * (24 - i);
      if (cnt >= 2) score += 10;
      if (cnt === 1) score -= i < 18 ? 8 : 12;
      if (i >= 18 && cnt >= 2) score += 6;
    }
  }

  return score - pipCount * 0.45;
}

export function chooseAIMoveRegular(
  state: TawlaRegularState,
  difficulty: AIDifficulty
): TawlaRegularMove | null {
  const legal = getLegalFirstMovesRegular(state);
  if (legal.length === 0) return null;
  if (difficulty === 'easy') {
    return legal[Math.floor(Math.random() * legal.length)];
  }

  const seqs = searchMaxSequencesRegular(
    state.points,
    state.bar,
    state.borneOff,
    state.currentPlayer,
    state.dice,
    state.usedDiceIndices,
    state.hitInHomePointsThisTurn
  );

  let bestScore = -Infinity;
  let bestMove = legal[0];

  for (const seq of seqs) {
    if (seq.moves.length === 0) continue;
    let evalVal = evaluateBoardRegular(seq.points, seq.bar, seq.borneOff, state.currentPlayer);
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
