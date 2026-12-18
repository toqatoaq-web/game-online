import { AIDifficulty, DominoRuleset } from '../../types/game';

export interface DominoTile {
  id: string;
  a: number;
  b: number;
}

export interface PlacedDomino {
  tile: DominoTile;
  leftPip: number;
  rightPip: number;
  isDouble: boolean;
}

export interface DominoState {
  ruleset: DominoRuleset;
  targetScore: number;
  roundNumber: number;
  scores: [number, number];
  hands: [DominoTile[], DominoTile[]];
  boneyard: DominoTile[];
  chain: PlacedDomino[];
  currentPlayer: 0 | 1;
  consecutivePasses: number;
  roundWinner: 0 | 1 | null;
  matchWinner: 0 | 1 | null;
  lastMessage: string;
  turnId: number;
  matchId?: string;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createDominoSet(): DominoTile[] {
  const tiles: DominoTile[] = [];
  for (let a = 0; a <= 6; a++) {
    for (let b = a; b <= 6; b++) {
      tiles.push({ id: `${a}-${b}`, a, b });
    }
  }
  return shuffle(tiles);
}

export function createDominoRound(
  ruleset: DominoRuleset,
  targetScore: number,
  scores: [number, number] = [0, 0],
  roundNumber = 1,
  startingPlayer: 0 | 1 = 0,
  turnId = 0,
  names: string[] = ['Player 1', 'Player 2']
): DominoState {
  const set = createDominoSet();
  const hand0 = set.slice(0, 7);
  const hand1 = set.slice(7, 14);
  const boneyard = set.slice(14);

  return {
    ruleset,
    targetScore,
    roundNumber,
    scores,
    hands: [hand0, hand1],
    boneyard,
    chain: [],
    currentPlayer: startingPlayer,
    consecutivePasses: 0,
    roundWinner: null,
    matchWinner: null,
    lastMessage: `Round ${roundNumber} · ${names[startingPlayer]} to open`,
    turnId,
  };
}

export function getOpenEnds(chain: PlacedDomino[]): { left: number; right: number } | null {
  const safeChain = Array.isArray(chain) ? chain : [];
  if (safeChain.length === 0) return null;
  return {
    left: safeChain[0].leftPip,
    right: safeChain[safeChain.length - 1].rightPip,
  };
}

export function computeAllFivesOpenSum(chain: PlacedDomino[]): number {
  const safeChain = Array.isArray(chain) ? chain : [];
  if (safeChain.length === 0) return 0;
  if (safeChain.length === 1) {
    return safeChain[0].leftPip + safeChain[0].rightPip;
  }
  const first = safeChain[0];
  const last = safeChain[safeChain.length - 1];
  const leftVal = first.isDouble ? first.leftPip * 2 : first.leftPip;
  const rightVal = last.isDouble ? last.rightPip * 2 : last.rightPip;
  return leftVal + rightVal;
}

export function getPlayableEnds(
  chain: PlacedDomino[],
  tile: DominoTile
): ('left' | 'right')[] {
  const safeChain = Array.isArray(chain) ? chain : [];
  if (safeChain.length === 0) return ['right'];
  const ends = getOpenEnds(safeChain)!;
  const res: ('left' | 'right')[] = [];
  if (tile.a === ends.left || tile.b === ends.left) res.push('left');
  if (tile.a === ends.right || tile.b === ends.right) res.push('right');
  return res;
}

export function handPipSum(hand: DominoTile[]): number {
  const safeHand = Array.isArray(hand) ? hand : [];
  return safeHand.reduce((sum, t) => sum + t.a + t.b, 0);
}

export function playDominoTile(
  state: DominoState,
  tileIndex: number,
  side: 'left' | 'right',
  names: string[]
): DominoState {
  const p = state.currentPlayer;
  const opp: 0 | 1 = p === 0 ? 1 : 0;
  const tile = state.hands[p][tileIndex];
  const nextHands: [DominoTile[], DominoTile[]] = [
    [...state.hands[0]],
    [...state.hands[1]],
  ];
  nextHands[p].splice(tileIndex, 1);

  const nextChain = [...state.chain];
  const isDouble = tile.a === tile.b;

  if (nextChain.length === 0) {
    nextChain.push({
      tile,
      leftPip: tile.a,
      rightPip: tile.b,
      isDouble,
    });
  } else if (side === 'left') {
    const targetPip = nextChain[0].leftPip;
    const oriented: PlacedDomino =
      tile.b === targetPip
        ? { tile, leftPip: tile.a, rightPip: tile.b, isDouble }
        : { tile, leftPip: tile.b, rightPip: tile.a, isDouble };
    nextChain.unshift(oriented);
  } else {
    const targetPip = nextChain[nextChain.length - 1].rightPip;
    const oriented: PlacedDomino =
      tile.a === targetPip
        ? { tile, leftPip: tile.a, rightPip: tile.b, isDouble }
        : { tile, leftPip: tile.b, rightPip: tile.a, isDouble };
    nextChain.push(oriented);
  }

  const nextScores: [number, number] = [...state.scores] as [number, number];
  let scoredNote = '';

  if (state.ruleset === 'allFives') {
    const openSum = computeAllFivesOpenSum(nextChain);
    if (openSum > 0 && openSum % 5 === 0) {
      nextScores[p] += openSum;
      scoredNote = ` (+${openSum} pts!)`;
    }
  }

  // Check Domino (hand emptied)
  if (nextHands[p].length === 0) {
    const oppPips = handPipSum(nextHands[opp]);
    const bonus =
      state.ruleset === 'allFives' ? Math.round(oppPips / 5) * 5 : oppPips;
    nextScores[p] += bonus;
    const matchWinner = nextScores[p] >= state.targetScore ? p : null;

    return {
      ...state,
      hands: nextHands,
      chain: nextChain,
      scores: nextScores,
      consecutivePasses: 0,
      roundWinner: p,
      matchWinner,
      lastMessage: `${names[p]} dominoes! +${bonus} hand pts${scoredNote}`,
      turnId: state.turnId + 1,
    };
  }

  if (state.ruleset === 'allFives' && nextScores[p] >= state.targetScore) {
    return {
      ...state,
      hands: nextHands,
      chain: nextChain,
      scores: nextScores,
      consecutivePasses: 0,
      roundWinner: p,
      matchWinner: p,
      lastMessage: `${names[p]} reached ${nextScores[p]} pts!`,
      turnId: state.turnId + 1,
    };
  }

  return {
    ...state,
    hands: nextHands,
    chain: nextChain,
    scores: nextScores,
    currentPlayer: opp,
    consecutivePasses: 0,
    lastMessage: `${names[p]} played [${tile.a}|${tile.b}]${scoredNote} · ${names[opp]}'s turn`,
    turnId: state.turnId + 1,
  };
}

export function drawFromBoneyard(state: DominoState, names: string[]): DominoState {
  if (state.boneyard.length === 0 || state.ruleset === 'block') return state;
  const p = state.currentPlayer;
  const nextBoneyard = [...state.boneyard];
  const drawn = nextBoneyard.pop()!;
  const nextHands: [DominoTile[], DominoTile[]] = [
    [...state.hands[0]],
    [...state.hands[1]],
  ];
  nextHands[p].push(drawn);

  return {
    ...state,
    hands: nextHands,
    boneyard: nextBoneyard,
    lastMessage: `${names[p]} drew a tile (${nextBoneyard.length} left)`,
    turnId: state.turnId + 1,
  };
}

export function passDominoTurn(state: DominoState, names: string[]): DominoState {
  const p = state.currentPlayer;
  const opp: 0 | 1 = p === 0 ? 1 : 0;
  const passes = state.consecutivePasses + 1;

  if (passes >= 2) {
    // Both players blocked -> lowest hand pips wins
    const sum0 = handPipSum(state.hands[0]);
    const sum1 = handPipSum(state.hands[1]);
    const winner: 0 | 1 = sum0 <= sum1 ? 0 : 1;
    const loser: 0 | 1 = winner === 0 ? 1 : 0;
    const diff = Math.abs(sum0 - sum1);
    const bonus = state.ruleset === 'allFives' ? Math.round(diff / 5) * 5 : diff;
    const nextScores: [number, number] = [...state.scores] as [number, number];
    nextScores[winner] += bonus;
    const matchWinner = nextScores[winner] >= state.targetScore ? winner : null;

    return {
      ...state,
      scores: nextScores,
      consecutivePasses: passes,
      roundWinner: winner,
      matchWinner,
      lastMessage: `Game blocked! ${names[winner]} wins +${bonus} pts (lower pips vs ${names[loser]})`,
      turnId: state.turnId + 1,
    };
  }

  return {
    ...state,
    currentPlayer: opp,
    consecutivePasses: passes,
    lastMessage: `${names[p]} passed · ${names[opp]}'s turn`,
    turnId: state.turnId + 1,
  };
}

export function chooseAIDominoAction(
  state: DominoState,
  difficulty: AIDifficulty
):
  | { type: 'play'; tileIndex: number; side: 'left' | 'right' }
  | { type: 'draw' }
  | { type: 'pass' } {
  const p = state.currentPlayer;
  const hand = state.hands[p];
  const candidates: { tileIndex: number; side: 'left' | 'right'; score: number }[] = [];

  hand.forEach((tile, tileIndex) => {
    const sides = getPlayableEnds(state.chain, tile);
    for (const side of sides) {
      let score = tile.a + tile.b; // Prefer shedding heavy tiles
      if (tile.a === tile.b) score += 4;
      if (state.ruleset === 'allFives') {
        const sim = playDominoTile(state, tileIndex, side, ['A', 'B']);
        const gained = sim.scores[p] - state.scores[p];
        score += gained * 4;
      }
      candidates.push({ tileIndex, side, score });
    }
  });

  if (candidates.length > 0) {
    if (difficulty === 'easy') {
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      return { type: 'play', tileIndex: pick.tileIndex, side: pick.side };
    }
    candidates.sort((x, y) => y.score - x.score);
    const pick =
      difficulty === 'medium' && candidates.length > 1 && Math.random() < 0.25
        ? candidates[1]
        : candidates[0];
    return { type: 'play', tileIndex: pick.tileIndex, side: pick.side };
  }

  if (state.ruleset !== 'block' && state.boneyard.length > 0) {
    return { type: 'draw' };
  }

  return { type: 'pass' };
}
