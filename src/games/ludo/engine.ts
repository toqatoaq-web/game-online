import { AIDifficulty, LudoVariant } from '../../types/game';

export type LudoSeatColor = 'red' | 'green' | 'yellow' | 'blue';

export const SEAT_COLORS: LudoSeatColor[] = ['red', 'green', 'blue', 'yellow'];
// Seat 0 = Red (Top-Left, starts at [6,1] = 13)
// Seat 1 = Green (Top-Right, starts at [1,8] = 26)
// Seat 2 = Blue (Bottom-Right, starts at [8,13] = 39)
// Seat 3 = Yellow (Bottom-Left, starts at [13,6] = 0)
export const SEAT_START_OFFSETS = [13, 26, 39, 0];
export const SAFE_TRACK_INDICES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

// 52 outer track [row, col] coordinates on a 15x15 grid
export const OUTER_TRACK: [number, number][] = [
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0],
  [6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7],
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14],
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7],
  [14, 6],
];

// Home stretch (progress 51..55) + center goal triangle (56)
export const HOME_PATHS: Record<number, [number, number][]> = {
  0: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6.35]],       // Red (Top-Left -> Left arm)
  1: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6.35, 7]],       // Green (Top-Right -> Top arm)
  2: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 7.65]],   // Blue (Bottom-Right -> Right arm)
  3: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [7.65, 7]],   // Yellow (Bottom-Left -> Bottom arm)
};

// Calibrated to match circular corner sockets on all 15x15 Ludo boards (center +/- 1.2 cells)
export const YARD_SLOTS: Record<number, [number, number][]> = {
  0: [[1.3, 1.3], [1.3, 3.7], [3.7, 1.3], [3.7, 3.7]],         // Top-Left Red
  1: [[1.3, 10.3], [1.3, 12.7], [3.7, 10.3], [3.7, 12.7]],     // Top-Right Green
  2: [[10.3, 10.3], [10.3, 12.7], [12.7, 10.3], [12.7, 12.7]], // Bottom-Right Blue
  3: [[10.3, 1.3], [10.3, 3.7], [12.7, 1.3], [12.7, 3.7]],     // Bottom-Left Yellow
};

export interface LudoState {
  variant: LudoVariant;
  activeSeats: number[]; // e.g. [0, 2] for 2p, [0, 1, 2, 3] for 4p/2v2
  seatNames: Record<number, string>;
  tokens: Record<number, number[]>; // -1 = yard, 0..55 = track/home, 56 = finished
  currentSeatIndex: number; // index into activeSeats
  diceValue: number | null;
  hasRolled: boolean;
  consecutiveSixes: number;
  winnerText: string | null;
  lastMessage: string;
  turnId: number;
  matchId?: string;
}

export function createInitialLudoState(
  variant: LudoVariant,
  playerNames: string[]
): LudoState {
  const activeSeats = variant === '2p' ? [0, 2] : [0, 1, 2, 3];
  const seatNames: Record<number, string> = {};
  const tokens: Record<number, number[]> = {};

  activeSeats.forEach((seat, idx) => {
    seatNames[seat] = playerNames[idx] || `Player ${idx + 1}`;
    tokens[seat] = [-1, -1, -1, -1];
  });

  return {
    variant,
    activeSeats,
    seatNames,
    tokens,
    currentSeatIndex: 0,
    diceValue: null,
    hasRolled: false,
    consecutiveSixes: 0,
    winnerText: null,
    lastMessage: `${seatNames[activeSeats[0]]} to roll`,
    turnId: 0,
  };
}

export function getTokenGridCoord(
  seat: number,
  tokenIdx: number,
  progress: number
): [number, number] {
  if (progress < 0) {
    return YARD_SLOTS[seat][tokenIdx];
  }
  if (progress <= 50) {
    const g = (SEAT_START_OFFSETS[seat] + progress) % 52;
    return OUTER_TRACK[g];
  }
  const homeIdx = Math.min(5, progress - 51);
  return HOME_PATHS[seat][homeIdx];
}

export function getGlobalTrackIndex(seat: number, progress: number): number | null {
  if (progress < 0 || progress > 50) return null;
  return (SEAT_START_OFFSETS[seat] + progress) % 52;
}

export function areTeammates(variant: LudoVariant, seatA: number, seatB: number): boolean {
  if (seatA === seatB) return true;
  if (variant !== '2v2') return false;
  return seatA % 2 === seatB % 2; // Red(0)+Blue(2) vs Green(1)+Yellow(3)
}

export function getMovableTokenIndices(state: LudoState): number[] {
  if (
    !state.hasRolled ||
    typeof state.diceValue !== 'number' ||
    state.diceValue < 1 ||
    state.diceValue > 6 ||
    (typeof state.winnerText === 'string' && state.winnerText.trim().length > 0)
  ) {
    return [];
  }
  const seat = state.activeSeats[state.currentSeatIndex];
  const dice = state.diceValue;
  const list = state.tokens?.[seat] || [];
  const movable: number[] = [];

  list.forEach((prog, idx) => {
    if (prog === -1) {
      if (dice === 6) movable.push(idx);
    } else if (prog < 56 && prog + dice <= 56) {
      movable.push(idx);
    }
  });

  return movable;
}

export interface LudoMoveOutcome {
  nextState: LudoState;
  capturedCount: number;
  reachedHome: boolean;
  hopSteps: number;
}

export function applyLudoRoll(state: LudoState, rolledValue: number): LudoState {
  const seat = state.activeSeats[state.currentSeatIndex];
  const name = state.seatNames[seat];

  if (rolledValue === 6 && state.consecutiveSixes >= 2) {
    // 3rd consecutive 6 forfeits turn
    const nextIdx = (state.currentSeatIndex + 1) % state.activeSeats.length;
    const nextSeat = state.activeSeats[nextIdx];
    return {
      ...state,
      diceValue: 6,
      hasRolled: false,
      consecutiveSixes: 0,
      currentSeatIndex: nextIdx,
      lastMessage: `${name} rolled three 6s — turn forfeited! ${state.seatNames[nextSeat]} to roll.`,
      turnId: state.turnId + 1,
    };
  }

  const rolledState: LudoState = {
    ...state,
    diceValue: rolledValue,
    hasRolled: true,
    consecutiveSixes: rolledValue === 6 ? state.consecutiveSixes + 1 : 0,
    turnId: state.turnId + 1,
  };

  const movable = getMovableTokenIndices(rolledState);
  if (movable.length === 0) {
    const nextIdx = (state.currentSeatIndex + 1) % state.activeSeats.length;
    const nextSeat = state.activeSeats[nextIdx];
    return {
      ...rolledState,
      hasRolled: false,
      consecutiveSixes: 0,
      currentSeatIndex: nextIdx,
      lastMessage: `${name} rolled ${rolledValue} (no moves) · ${state.seatNames[nextSeat]} to roll`,
      turnId: rolledState.turnId + 1,
    };
  }

  return {
    ...rolledState,
    lastMessage: `${name} rolled ${rolledValue} — choose a token`,
  };
}

export function executeLudoTokenMove(state: LudoState, tokenIdx: number): LudoMoveOutcome {
  const seat = state.activeSeats[state.currentSeatIndex];
  const dice = state.diceValue ?? 0;
  const oldProg = state.tokens[seat][tokenIdx];
  const newProg = oldProg === -1 ? 0 : oldProg + dice;
  const hopSteps = oldProg === -1 ? 1 : dice;

  const nextTokens: Record<number, number[]> = {};
  for (const s of state.activeSeats) {
    nextTokens[s] = [...state.tokens[s]];
  }
  nextTokens[seat][tokenIdx] = newProg;

  // Check capture on non-star outer track squares
  let capturedCount = 0;
  const landedGlobal = getGlobalTrackIndex(seat, newProg);
  if (landedGlobal !== null && !SAFE_TRACK_INDICES.has(landedGlobal)) {
    for (const otherSeat of state.activeSeats) {
      if (areTeammates(state.variant, seat, otherSeat)) continue;
      nextTokens[otherSeat] = nextTokens[otherSeat].map((p) => {
        const g = getGlobalTrackIndex(otherSeat, p);
        if (g === landedGlobal) {
          capturedCount++;
          return -1;
        }
        return p;
      });
    }
  }

  const reachedHome = newProg === 56;

  // Check win condition
  let winnerText: string | null = null;
  if (state.variant === '2v2') {
    const teamSeats = state.activeSeats.filter((s) => s % 2 === seat % 2);
    const teamDone = teamSeats.every((s) => nextTokens[s].every((p) => p === 56));
    if (teamDone) {
      winnerText = `${state.seatNames[teamSeats[0]]} & ${state.seatNames[teamSeats[1]]} Win!`;
    }
  } else {
    if (nextTokens[seat].every((p) => p === 56)) {
      winnerText = `${state.seatNames[seat]} Wins the Match!`;
    }
  }

  const bonusRoll = dice === 6 || capturedCount > 0 || reachedHome;
  const nextSeatIdx = bonusRoll
    ? state.currentSeatIndex
    : (state.currentSeatIndex + 1) % state.activeSeats.length;
  const nextSeat = state.activeSeats[nextSeatIdx];

  const reason =
    capturedCount > 0
      ? 'Capture! Bonus roll'
      : reachedHome
      ? 'Token Home! Bonus roll'
      : dice === 6
      ? 'Rolled 6! Bonus roll'
      : `${state.seatNames[nextSeat]} to roll`;

  return {
    nextState: {
      ...state,
      tokens: nextTokens,
      hasRolled: false,
      diceValue: bonusRoll ? state.diceValue : null,
      consecutiveSixes: dice === 6 ? state.consecutiveSixes : 0,
      currentSeatIndex: nextSeatIdx,
      winnerText,
      lastMessage: winnerText || `${state.seatNames[seat]}: ${reason}`,
      turnId: state.turnId + 1,
    },
    capturedCount,
    reachedHome,
    hopSteps,
  };
}

export function chooseAILudoToken(state: LudoState, difficulty: AIDifficulty): number | null {
  const movable = getMovableTokenIndices(state);
  if (movable.length === 0) return null;
  if (difficulty === 'easy' || movable.length === 1) {
    return movable[Math.floor(Math.random() * movable.length)];
  }

  const seat = state.activeSeats[state.currentSeatIndex];
  const dice = state.diceValue ?? 0;

  let bestScore = -Infinity;
  let bestIdx = movable[0];

  for (const idx of movable) {
    const cur = state.tokens[seat][idx];
    const nxt = cur === -1 ? 0 : cur + dice;
    let score = nxt * 1.2;

    if (cur === -1) score += 45; // Bring out of yard
    if (nxt === 56) score += 85; // Enter center home
    if (nxt > 50 && cur <= 50) score += 40; // Enter safe home stretch

    const g = getGlobalTrackIndex(seat, nxt);
    if (g !== null) {
      if (SAFE_TRACK_INDICES.has(g)) score += 28;
      else {
        // Check capture opportunity
        for (const other of state.activeSeats) {
          if (areTeammates(state.variant, seat, other)) continue;
          if (state.tokens[other].some((p) => getGlobalTrackIndex(other, p) === g)) {
            score += 90;
          }
        }
      }
    }

    if (difficulty === 'medium') score += (Math.random() - 0.5) * 20;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }

  return bestIdx;
}
