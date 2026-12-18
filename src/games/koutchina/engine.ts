import { AIDifficulty, KoutchinaMode } from '../../types/game';
import {
  KomyMeld,
  KoutchinaState,
  PlayingCard,
  Rank,
  Suit,
} from './types';

const SUITS: Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
const RANKS: Rank[] = [
  'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K',
];

export const RANK_ORDER_RUN: Record<Rank, number> = {
  A: 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
  '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13,
};

export const TRICK_RANK_STRENGTH: Record<Rank, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8,
  '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14,
};

export function createShuffledDeck(): PlayingCard[] {
  const deck: PlayingCard[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ id: `${rank}_${suit}`, suit, rank });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function createKoutchinaGame(
  mode: KoutchinaMode,
  seatNames: string[],
  playerCountInput = 2
): KoutchinaState {
  if (mode === 'basra') {
    const names = [seatNames[0] || 'Player 1', seatNames[1] || 'Player 2'];
    const deck = createShuffledDeck();
    const hands = [deck.slice(0, 4), deck.slice(4, 8)];
    let stock = deck.slice(8);
    // Deal 4 initial table cards, burying any Jacks back into the stock
    const tableCards: PlayingCard[] = [];
    while (tableCards.length < 4 && stock.length > 0) {
      const c = stock.shift()!;
      if (c.rank === 'J' && stock.some((s) => s.rank !== 'J')) {
        const insertAt = Math.floor(stock.length / 2);
        stock.splice(insertAt, 0, c);
      } else {
        tableCards.push(c);
      }
    }
    return {
      mode: 'basra',
      playerCount: 2,
      seatNames: names,
      currentSeat: 0,
      turnId: 0,
      phase: 'playing',
      lastAction: 'بدأت البصرة! اختر ورقة للعب',
      winnerText: null,
      winnerSeats: [],
      basra: {
        stock,
        tableCards,
        hands,
        capturedCount: [0, 0],
        basras: [0, 0],
        roundScores: [0, 0],
        lastCapturerSeat: null,
        dealIndex: 1,
      },
    };
  }

  if (mode === 'shayeb') {
    const count = Math.max(2, Math.min(4, playerCountInput));
    const names = Array.from({ length: count }, (_, i) => seatNames[i] || `Player ${i + 1}`);
    // 49 cards: remove Q♥, Q♦, Q♣ and keep only Q♠ (الشايب)
    const deck = createShuffledDeck().filter(
      (c) => !(c.rank === 'Q' && c.suit !== 'spades')
    );
    const hands: PlayingCard[][] = Array.from({ length: count }, () => []);
    deck.forEach((c, idx) => {
      hands[idx % count].push(c);
    });
    const discardedPairs: number[] = Array(count).fill(0);
    for (let i = 0; i < count; i++) {
      const res = removeRankPairs(hands[i]);
      hands[i] = res.remaining;
      discardedPairs[i] = res.pairsRemoved;
    }
    const firstTurn = hands.findIndex((h) => h.length > 0);
    return {
      mode: 'shayeb',
      playerCount: count,
      seatNames: names,
      currentSeat: firstTurn >= 0 ? firstTurn : 0,
      turnId: 0,
      phase: 'playing',
      lastAction: 'تم توزيع ورق الشايب وإسقاط الجوز المكرر!',
      winnerText: null,
      winnerSeats: [],
      shayeb: {
        hands,
        discardedPairs,
        loserSeat: null,
      },
    };
  }

  if (mode === 'trenteEtUn') {
    const names = [seatNames[0] || 'Player 1', seatNames[1] || 'Player 2'];
    const deck = createShuffledDeck();
    const hands = [deck.slice(0, 3), deck.slice(3, 6)];
    const discardPile = [deck[6]];
    const stock = deck.slice(7);
    return {
      mode: 'trenteEtUn',
      playerCount: 2,
      seatNames: names,
      currentSeat: 0,
      turnId: 0,
      phase: 'playing',
      lastAction: 'اسحب من الكومة أو الأرض ثم ارمي ورقة',
      winnerText: null,
      winnerSeats: [],
      trenteEtUn: {
        stock,
        discardPile,
        hands,
        hasDrawn: false,
        knockerSeat: null,
        handTotals: hands.map(evaluateHand31),
      },
    };
  }

  if (mode === 'komy') {
    const names = [seatNames[0] || 'Player 1', seatNames[1] || 'Player 2'];
    const deck = createShuffledDeck();
    const hands = [deck.slice(0, 7), deck.slice(7, 14)];
    const discardPile = [deck[14]];
    const stock = deck.slice(15);
    return {
      mode: 'komy',
      playerCount: 2,
      seatNames: names,
      currentSeat: 0,
      turnId: 0,
      phase: 'playing',
      lastAction: 'اسحب ورقة ثم نزّل سيري/ثلاثيات أو ارمي ورقة',
      winnerText: null,
      winnerSeats: [],
      komy: {
        stock,
        discardPile,
        hands,
        melds: [],
        hasDrawn: false,
        deadwoodScores: [0, 0],
      },
    };
  }

  // Estimation (Always 4 seats: fill extra seats with AI Bots when fewer than 4 humans)
  const estNames = [
    seatNames[0] || 'Player 1',
    seatNames[1] || 'Player 2',
    seatNames[2] || 'Partner AI',
    seatNames[3] || 'Rival AI',
  ];
  const deck = createShuffledDeck();
  const hands: PlayingCard[][] = [
    sortCardsBySuitAndRank(deck.slice(0, 13)),
    sortCardsBySuitAndRank(deck.slice(13, 26)),
    sortCardsBySuitAndRank(deck.slice(26, 39)),
    sortCardsBySuitAndRank(deck.slice(39, 52)),
  ];
  return {
    mode: 'estimation',
    playerCount: 4,
    seatNames: estNames,
    currentSeat: 0,
    turnId: 0,
    phase: 'bidding',
    lastAction: 'مرحلة التقدير: اختر عدد اللطات والأتو المفضل',
    winnerText: null,
    winnerSeats: [],
    estimation: {
      hands,
      bids: [null, null, null, null],
      preferredTrumps: [null, null, null, null],
      bidTurn: 0,
      highestBid: -1,
      callerSeat: null,
      trumpSuit: null,
      currentTrick: [],
      leadSuit: null,
      tricksWon: [0, 0, 0, 0],
      scores: [0, 0, 0, 0],
      trickNumber: 1,
    },
  };
}

export function sortCardsBySuitAndRank(cards: PlayingCard[]): PlayingCard[] {
  const suitOrder: Record<Suit, number> = {
    spades: 0,
    hearts: 1,
    clubs: 2,
    diamonds: 3,
  };
  return [...cards].sort((a, b) => {
    if (suitOrder[a.suit] !== suitOrder[b.suit]) {
      return suitOrder[a.suit] - suitOrder[b.suit];
    }
    return TRICK_RANK_STRENGTH[b.rank] - TRICK_RANK_STRENGTH[a.rank];
  });
}

// ======================= 1. BASRA ENGINE =======================

function basraCardNumeric(rank: Rank): number | null {
  if (rank === 'A') return 1;
  const n = Number(rank);
  return Number.isFinite(n) && n >= 2 && n <= 10 ? n : null;
}

/**
 * Finds the maximum set of disjoint table card subsets that match the played card
 * in Egyptian Basra (identical face rank OR additive combinations summing to target).
 */
export function findBasraCaptureIds(
  played: PlayingCard,
  tableCards: PlayingCard[]
): string[] {
  if (tableCards.length === 0) return [];
  const isKom = played.rank === '7' && played.suit === 'diamonds';
  if (played.rank === 'J' || isKom) {
    return tableCards.map((c) => c.id);
  }

  if (played.rank === 'Q' || played.rank === 'K') {
    return tableCards.filter((c) => c.rank === played.rank).map((c) => c.id);
  }

  const target = basraCardNumeric(played.rank);
  if (target === null) return [];

  const capturedIds = new Set<string>();
  const available = tableCards.filter((c) => basraCardNumeric(c.rank) !== null);

  // First take exact rank/value matches
  const remaining: PlayingCard[] = [];
  for (const c of available) {
    if (basraCardNumeric(c.rank) === target) {
      capturedIds.add(c.id);
    } else {
      remaining.push(c);
    }
  }

  // Then backtrack to pack maximal disjoint subsets summing to target
  const vals = remaining.map((c) => basraCardNumeric(c.rank)!);
  let bestComboIndices: number[] = [];

  const search = (usedMask: number, picked: number[]) => {
    if (picked.length > bestComboIndices.length) {
      bestComboIndices = [...picked];
    }
    // Find one subset summing to target from unused elements
    const unused: number[] = [];
    for (let i = 0; i < remaining.length; i++) {
      if ((usedMask & (1 << i)) === 0) unused.push(i);
    }
    if (unused.length < 2) return;

    const findSubsets = (
      pos: number,
      curSum: number,
      curIndices: number[]
    ) => {
      if (curSum === target && curIndices.length >= 2) {
        let nextMask = usedMask;
        for (const idx of curIndices) nextMask |= 1 << idx;
        search(nextMask, [...picked, ...curIndices]);
        return;
      }
      if (curSum >= target || pos >= unused.length) return;
      for (let i = pos; i < unused.length; i++) {
        const idx = unused[i];
        if (curSum + vals[idx] <= target) {
          curIndices.push(idx);
          findSubsets(i + 1, curSum + vals[idx], curIndices);
          curIndices.pop();
        }
      }
    };

    findSubsets(0, 0, []);
  };

  search(0, []);
  for (const idx of bestComboIndices) {
    capturedIds.add(remaining[idx].id);
  }
  return Array.from(capturedIds);
}

export function playBasraCard(
  state: KoutchinaState,
  seat: number,
  cardId: string
): KoutchinaState {
  if (!state.basra || state.phase === 'gameover' || state.currentSeat !== seat) {
    return state;
  }
  const b = state.basra;
  const hand = b.hands[seat];
  const cardIdx = hand.findIndex((c) => c.id === cardId);
  if (cardIdx === -1) return state;

  const played = hand[cardIdx];
  const nextHands = b.hands.map((h, i) =>
    i === seat ? h.filter((c) => c.id !== cardId) : [...h]
  );
  const captureIds = findBasraCaptureIds(played, b.tableCards);
  const captureSet = new Set(captureIds);

  let nextTable: PlayingCard[];
  const nextCaptured = [...b.capturedCount];
  const nextBasras = [...b.basras];
  let lastCapturer = b.lastCapturerSeat;
  let popup = b.lastPopup;
  let actionMsg = '';

  const isKom7D = played.rank === '7' && played.suit === 'diamonds';
  const wasTableEmpty = b.tableCards.length === 0;

  if (captureIds.length > 0) {
    nextTable = b.tableCards.filter((c) => !captureSet.has(c.id));
    nextCaptured[seat] += captureIds.length + 1;
    lastCapturer = seat;

    const clearedTable = nextTable.length === 0 && !wasTableEmpty;
    const isBasraSweep =
      clearedTable && (played.rank !== 'J' || b.tableCards.every((c) => c.rank === 'J'));

    if (isBasraSweep || (isKom7D && clearedTable)) {
      nextBasras[seat] += 1;
      popup = {
        id: state.turnId + 1,
        text: isKom7D ? 'كوم وبصرة! +10' : 'بصرة! +10',
        seat,
      };
      actionMsg = `${state.seatNames[seat]} عمل بصرة بـ ${played.rank}! (+10)`;
    } else {
      actionMsg = `${state.seatNames[seat]} التقط ${captureIds.length} ورقات بـ ${played.rank}`;
    }
  } else {
    nextTable = [...b.tableCards, played];
    actionMsg = `${state.seatNames[seat]} رمى ${played.rank} على الأرض`;
  }

  let nextStock = [...b.stock];
  let dealIndex = b.dealIndex;
  let phase: KoutchinaState['phase'] = 'playing';
  let winnerText: string | null = null;
  let winnerSeats: number[] = [];
  const roundScores = [...b.roundScores];

  // Re-deal if both hands are empty
  if (nextHands[0].length === 0 && nextHands[1].length === 0) {
    if (nextStock.length >= 8) {
      nextHands[0] = nextStock.slice(0, 4);
      nextHands[1] = nextStock.slice(4, 8);
      nextStock = nextStock.slice(8);
      dealIndex += 1;
      actionMsg += ` · توزيع الدور ${dealIndex}`;
    } else {
      // End of round: remaining table cards go to lastCapturer
      if (nextTable.length > 0 && typeof lastCapturer === 'number') {
        nextCaptured[lastCapturer] += nextTable.length;
        nextTable = [];
      }
      // Calculate final scores
      const majority0 = nextCaptured[0] > nextCaptured[1] ? 3 : 0;
      const majority1 = nextCaptured[1] > nextCaptured[0] ? 3 : 0;
      roundScores[0] = nextBasras[0] * 10 + majority0;
      roundScores[1] = nextBasras[1] * 10 + majority1;
      phase = 'gameover';
      if (roundScores[0] > roundScores[1]) {
        winnerSeats = [0];
        winnerText = `${state.seatNames[0]} فاز بالبصرة (${roundScores[0]} - ${roundScores[1]})`;
      } else if (roundScores[1] > roundScores[0]) {
        winnerSeats = [1];
        winnerText = `${state.seatNames[1]} فاز بالبصرة (${roundScores[1]} - ${roundScores[0]})`;
      } else {
        winnerSeats = [0, 1];
        winnerText = `تعادل في البصرة (${roundScores[0]} - ${roundScores[1]})`;
      }
    }
  }

  return {
    ...state,
    currentSeat: phase === 'gameover' ? seat : (seat + 1) % 2,
    turnId: state.turnId + 1,
    phase,
    lastAction: actionMsg,
    winnerText,
    winnerSeats,
    basra: {
      stock: nextStock,
      tableCards: nextTable,
      hands: nextHands,
      capturedCount: nextCaptured,
      basras: nextBasras,
      roundScores,
      lastCapturerSeat: lastCapturer,
      dealIndex,
      lastPopup: popup,
    },
  };
}

// ======================= 2. EL-SHAYEB ENGINE =======================

export function removeRankPairs(hand: PlayingCard[]): {
  remaining: PlayingCard[];
  pairsRemoved: number;
} {
  const byRank = new Map<Rank, PlayingCard[]>();
  for (const c of hand) {
    const arr = byRank.get(c.rank) || [];
    arr.push(c);
    byRank.set(c.rank, arr);
  }
  const remaining: PlayingCard[] = [];
  let pairsRemoved = 0;
  for (const [, list] of byRank.entries()) {
    pairsRemoved += Math.floor(list.length / 2);
    if (list.length % 2 === 1) {
      remaining.push(list[list.length - 1]);
    }
  }
  return { remaining, pairsRemoved };
}

export function getShayebTargetSeat(state: KoutchinaState, pickerSeat: number): number {
  if (!state.shayeb) return (pickerSeat + 1) % state.playerCount;
  for (let offset = 1; offset < state.playerCount; offset++) {
    const candidate = (pickerSeat - offset + state.playerCount) % state.playerCount;
    if (state.shayeb.hands[candidate].length > 0) return candidate;
  }
  return (pickerSeat + 1) % state.playerCount;
}

export function pickShayebCard(
  state: KoutchinaState,
  pickerSeat: number,
  targetCardIndex: number
): KoutchinaState {
  if (!state.shayeb || state.phase === 'gameover' || state.currentSeat !== pickerSeat) {
    return state;
  }
  const s = state.shayeb;
  const targetSeat = getShayebTargetSeat(state, pickerSeat);
  const targetHand = s.hands[targetSeat];
  if (targetHand.length === 0) return state;

  const clampedIdx = Math.max(0, Math.min(targetHand.length - 1, targetCardIndex));
  const pickedCard = targetHand[clampedIdx];

  const nextHands = s.hands.map((h) => [...h]);
  nextHands[targetSeat] = targetHand.filter((_, i) => i !== clampedIdx);
  nextHands[pickerSeat] = [...nextHands[pickerSeat], pickedCard];

  const pairRes = removeRankPairs(nextHands[pickerSeat]);
  nextHands[pickerSeat] = pairRes.remaining;
  const nextPairs = [...s.discardedPairs];
  nextPairs[pickerSeat] += pairRes.pairsRemoved;

  // Check how many seats still hold cards
  const activeSeatsWithCards = nextHands
    .map((h, i) => ({ i, len: h.length }))
    .filter((x) => x.len > 0);

  if (activeSeatsWithCards.length <= 1) {
    const loserSeat =
      activeSeatsWithCards.length === 1 ? activeSeatsWithCards[0].i : pickerSeat;
    const winners = Array.from({ length: state.playerCount }, (_, i) => i).filter(
      (i) => i !== loserSeat
    );
    return {
      ...state,
      turnId: state.turnId + 1,
      phase: 'gameover',
      winnerSeats: winners,
      winnerText: `${state.seatNames[loserSeat]} اتبقى معاه الشايب (Q♠)!`,
      lastAction: `انتهت اللعبة · ${state.seatNames[loserSeat]} هو الشايب`,
      shayeb: {
        hands: nextHands,
        discardedPairs: nextPairs,
        loserSeat,
      },
    };
  }

  let nextSeat = (pickerSeat + 1) % state.playerCount;
  for (let k = 0; k < state.playerCount; k++) {
    const cand = (pickerSeat + 1 + k) % state.playerCount;
    if (nextHands[cand].length > 0) {
      nextSeat = cand;
      break;
    }
  }

  const pairMsg =
    pairRes.pairsRemoved > 0
      ? ` وأسقط جوز ${pickedCard.rank}!`
      : '';

  return {
    ...state,
    currentSeat: nextSeat,
    turnId: state.turnId + 1,
    lastAction: `${state.seatNames[pickerSeat]} سحب ورقة من ${state.seatNames[targetSeat]}${pairMsg}`,
    shayeb: {
      hands: nextHands,
      discardedPairs: nextPairs,
      loserSeat: null,
    },
  };
}

// ======================= 3. 31 (TRENTE ET UN) ENGINE =======================

export function cardPoints31(rank: Rank): number {
  if (rank === 'A') return 11;
  if (rank === 'K' || rank === 'Q' || rank === 'J' || rank === '10') return 10;
  return Number(rank) || 0;
}

export function evaluateHand31(cards: PlayingCard[]): number {
  const bySuit: Record<Suit, number> = {
    spades: 0,
    hearts: 0,
    diamonds: 0,
    clubs: 0,
  };
  for (const c of cards) {
    bySuit[c.suit] += cardPoints31(c.rank);
  }
  return Math.max(bySuit.spades, bySuit.hearts, bySuit.diamonds, bySuit.clubs);
}

export function draw31Card(
  state: KoutchinaState,
  seat: number,
  source: 'stock' | 'discard'
): KoutchinaState {
  if (
    !state.trenteEtUn ||
    state.phase === 'gameover' ||
    state.currentSeat !== seat ||
    state.trenteEtUn.hasDrawn
  ) {
    return state;
  }
  const t = state.trenteEtUn;
  let nextStock = [...t.stock];
  let nextDiscard = [...t.discardPile];
  let drawn: PlayingCard | undefined;

  if (source === 'discard' && nextDiscard.length > 0) {
    drawn = nextDiscard.pop();
  } else {
    if (nextStock.length === 0 && nextDiscard.length > 1) {
      const top = nextDiscard.pop()!;
      nextStock = nextDiscard.reverse();
      nextDiscard = [top];
    }
    drawn = nextStock.shift();
  }

  if (!drawn) return state;

  const nextHands = t.hands.map((h, i) => (i === seat ? [...h, drawn!] : [...h]));
  return {
    ...state,
    turnId: state.turnId + 1,
    lastAction: `${state.seatNames[seat]} سحب ورقة من ${
      source === 'discard' ? 'الأرض' : 'الكومة'
    }`,
    trenteEtUn: {
      ...t,
      stock: nextStock,
      discardPile: nextDiscard,
      hands: nextHands,
      hasDrawn: true,
    },
  };
}

export function discard31Card(
  state: KoutchinaState,
  seat: number,
  cardId: string
): KoutchinaState {
  if (
    !state.trenteEtUn ||
    state.phase === 'gameover' ||
    state.currentSeat !== seat ||
    !state.trenteEtUn.hasDrawn
  ) {
    return state;
  }
  const t = state.trenteEtUn;
  const hand = t.hands[seat];
  const card = hand.find((c) => c.id === cardId);
  if (!card) return state;

  const nextHands = t.hands.map((h, i) =>
    i === seat ? h.filter((c) => c.id !== cardId) : [...h]
  );
  const nextDiscard = [...t.discardPile, card];
  const totals = nextHands.map(evaluateHand31);
  const nextSeat = (seat + 1) % 2;

  const instant31 = totals[seat] === 31;
  const showdownAfterKnock = typeof t.knockerSeat === 'number' && nextSeat === t.knockerSeat;

  if (instant31 || showdownAfterKnock) {
    const winner =
      totals[0] > totals[1] ? [0] : totals[1] > totals[0] ? [1] : [0, 1];
    return {
      ...state,
      turnId: state.turnId + 1,
      phase: 'gameover',
      winnerSeats: winner,
      winnerText: instant31
        ? `${state.seatNames[seat]} حقق 31 كاملة!`
        : winner.length === 2
        ? `تعادل عند ${totals[0]} نقطة`
        : `${state.seatNames[winner[0]]} فاز (${totals[0]} مقابل ${totals[1]})`,
      lastAction: `كشف الورق: ${totals[0]} vs ${totals[1]}`,
      trenteEtUn: {
        ...t,
        hands: nextHands,
        discardPile: nextDiscard,
        hasDrawn: false,
        handTotals: totals,
      },
    };
  }

  return {
    ...state,
    currentSeat: nextSeat,
    turnId: state.turnId + 1,
    lastAction: `${state.seatNames[seat]} رمى ${card.rank}`,
    trenteEtUn: {
      ...t,
      hands: nextHands,
      discardPile: nextDiscard,
      hasDrawn: false,
      handTotals: totals,
    },
  };
}

export function knock31(state: KoutchinaState, seat: number): KoutchinaState {
  if (
    !state.trenteEtUn ||
    state.phase === 'gameover' ||
    state.currentSeat !== seat ||
    state.trenteEtUn.hasDrawn ||
    typeof state.trenteEtUn.knockerSeat === 'number'
  ) {
    return state;
  }
  const nextSeat = (seat + 1) % 2;
  return {
    ...state,
    currentSeat: nextSeat,
    turnId: state.turnId + 1,
    lastAction: `${state.seatNames[seat]} قفل الترابيزة! آخر دور للمنافس`,
    trenteEtUn: {
      ...state.trenteEtUn,
      knockerSeat: seat,
    },
  };
}

// ======================= 4. EL-KOMY (EGYPTIAN RUMMY) ENGINE =======================

export function validateKomyMeld(cards: PlayingCard[]): 'set' | 'run' | null {
  if (cards.length < 3) return null;

  // Set: 3 or 4 cards of same rank, distinct suits
  if (cards.length <= 4) {
    const firstRank = cards[0].rank;
    const suits = new Set(cards.map((c) => c.suit));
    if (cards.every((c) => c.rank === firstRank) && suits.size === cards.length) {
      return 'set';
    }
  }

  // Run: 3+ consecutive cards of same suit (A low or A high)
  const firstSuit = cards[0].suit;
  if (!cards.every((c) => c.suit === firstSuit)) return null;

  const checkConsecutive = (vals: number[]): boolean => {
    const sorted = [...vals].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] !== sorted[i - 1] + 1) return false;
    }
    return true;
  };

  const lowVals = cards.map((c) => RANK_ORDER_RUN[c.rank]);
  if (checkConsecutive(lowVals)) return 'run';

  const highVals = cards.map((c) => (c.rank === 'A' ? 14 : RANK_ORDER_RUN[c.rank]));
  if (checkConsecutive(highVals)) return 'run';

  return null;
}

function komyDeadwood(hand: PlayingCard[]): number {
  return hand.reduce((acc, c) => {
    if (c.rank === 'A') return acc + 1;
    if (c.rank === 'J' || c.rank === 'Q' || c.rank === 'K' || c.rank === '10') {
      return acc + 10;
    }
    return acc + (Number(c.rank) || 0);
  }, 0);
}

export function drawKomyCard(
  state: KoutchinaState,
  seat: number,
  source: 'stock' | 'discard'
): KoutchinaState {
  if (
    !state.komy ||
    state.phase === 'gameover' ||
    state.currentSeat !== seat ||
    state.komy.hasDrawn
  ) {
    return state;
  }
  const k = state.komy;
  let nextStock = [...k.stock];
  let nextDiscard = [...k.discardPile];
  let drawn: PlayingCard | undefined;

  if (source === 'discard' && nextDiscard.length > 0) {
    drawn = nextDiscard.pop();
  } else {
    if (nextStock.length === 0 && nextDiscard.length > 1) {
      const top = nextDiscard.pop()!;
      nextStock = nextDiscard.reverse();
      nextDiscard = [top];
    }
    drawn = nextStock.shift();
  }

  if (!drawn) {
    // Stock completely exhausted: finish by lowest deadwood
    const dw = k.hands.map(komyDeadwood);
    const winners = dw[0] < dw[1] ? [0] : dw[1] < dw[0] ? [1] : [0, 1];
    return {
      ...state,
      phase: 'gameover',
      winnerSeats: winners,
      winnerText: `نفد الورق! الفائز بأقل نقاط (${Math.min(...dw)})`,
      komy: { ...k, deadwoodScores: dw },
    };
  }

  const nextHands = k.hands.map((h, i) => (i === seat ? [...h, drawn!] : [...h]));
  return {
    ...state,
    turnId: state.turnId + 1,
    lastAction: `${state.seatNames[seat]} سحب ورقة من ${
      source === 'discard' ? 'الأرض' : 'الكومة'
    }`,
    komy: {
      ...k,
      stock: nextStock,
      discardPile: nextDiscard,
      hands: nextHands,
      hasDrawn: true,
    },
  };
}

export function meldKomyCards(
  state: KoutchinaState,
  seat: number,
  cardIds: string[]
): KoutchinaState {
  if (
    !state.komy ||
    state.phase === 'gameover' ||
    state.currentSeat !== seat ||
    !state.komy.hasDrawn
  ) {
    return state;
  }
  const k = state.komy;
  const hand = k.hands[seat];
  const chosen = hand.filter((c) => cardIds.includes(c.id));
  const kind = validateKomyMeld(chosen);
  if (!kind) return state;

  const sortedChosen = [...chosen].sort(
    (a, b) => RANK_ORDER_RUN[a.rank] - RANK_ORDER_RUN[b.rank]
  );
  const nextHands = k.hands.map((h, i) =>
    i === seat ? h.filter((c) => !cardIds.includes(c.id)) : [...h]
  );
  const nextMeld: KomyMeld = {
    id: `m_${state.turnId}_${k.melds.length}`,
    ownerSeat: seat,
    kind,
    cards: sortedChosen,
  };

  if (nextHands[seat].length === 0) {
    const dw = nextHands.map(komyDeadwood);
    return {
      ...state,
      turnId: state.turnId + 1,
      phase: 'gameover',
      winnerSeats: [seat],
      winnerText: `${state.seatNames[seat]} قفل كومي بدون ورق!`,
      lastAction: `كومي! ${state.seatNames[seat]} فاز باللعبة`,
      komy: {
        ...k,
        hands: nextHands,
        melds: [...k.melds, nextMeld],
        hasDrawn: false,
        deadwoodScores: dw,
      },
    };
  }

  return {
    ...state,
    turnId: state.turnId + 1,
    lastAction: `${state.seatNames[seat]} نزّل ${
      kind === 'set' ? 'مجموعة' : 'سيريا'
    } (${chosen.length} ورقات)`,
    komy: {
      ...k,
      hands: nextHands,
      melds: [...k.melds, nextMeld],
    },
  };
}

export function layoffKomyCard(
  state: KoutchinaState,
  seat: number,
  cardId: string,
  meldId: string
): KoutchinaState {
  if (
    !state.komy ||
    state.phase === 'gameover' ||
    state.currentSeat !== seat ||
    !state.komy.hasDrawn
  ) {
    return state;
  }
  const k = state.komy;
  const hand = k.hands[seat];
  const card = hand.find((c) => c.id === cardId);
  const targetMeld = k.melds.find((m) => m.id === meldId);
  if (!card || !targetMeld) return state;

  const combined = [...targetMeld.cards, card];
  if (!validateKomyMeld(combined)) return state;

  const nextHands = k.hands.map((h, i) =>
    i === seat ? h.filter((c) => c.id !== cardId) : [...h]
  );
  const nextMelds = k.melds.map((m) =>
    m.id === meldId
      ? {
          ...m,
          cards: [...combined].sort(
            (a, b) => RANK_ORDER_RUN[a.rank] - RANK_ORDER_RUN[b.rank]
          ),
        }
      : m
  );

  if (nextHands[seat].length === 0) {
    const dw = nextHands.map(komyDeadwood);
    return {
      ...state,
      turnId: state.turnId + 1,
      phase: 'gameover',
      winnerSeats: [seat],
      winnerText: `${state.seatNames[seat]} رشق آخر ورقة وفاز كومي!`,
      lastAction: `كومي! ${state.seatNames[seat]} انتصر`,
      komy: {
        ...k,
        hands: nextHands,
        melds: nextMelds,
        hasDrawn: false,
        deadwoodScores: dw,
      },
    };
  }

  return {
    ...state,
    turnId: state.turnId + 1,
    lastAction: `${state.seatNames[seat]} رشق ${card.rank} على الطاولة`,
    komy: {
      ...k,
      hands: nextHands,
      melds: nextMelds,
    },
  };
}

export function discardKomyCard(
  state: KoutchinaState,
  seat: number,
  cardId: string
): KoutchinaState {
  if (
    !state.komy ||
    state.phase === 'gameover' ||
    state.currentSeat !== seat ||
    !state.komy.hasDrawn
  ) {
    return state;
  }
  const k = state.komy;
  const hand = k.hands[seat];
  const card = hand.find((c) => c.id === cardId);
  if (!card) return state;

  const nextHands = k.hands.map((h, i) =>
    i === seat ? h.filter((c) => c.id !== cardId) : [...h]
  );
  const nextDiscard = [...k.discardPile, card];
  const dw = nextHands.map(komyDeadwood);

  if (nextHands[seat].length === 0) {
    return {
      ...state,
      turnId: state.turnId + 1,
      phase: 'gameover',
      winnerSeats: [seat],
      winnerText: `${state.seatNames[seat]} قفل كومي! (+${dw[(seat + 1) % 2]} نقطة)`,
      lastAction: `كومي! ${state.seatNames[seat]} خلّص ورقه`,
      komy: {
        ...k,
        hands: nextHands,
        discardPile: nextDiscard,
        hasDrawn: false,
        deadwoodScores: dw,
      },
    };
  }

  return {
    ...state,
    currentSeat: (seat + 1) % 2,
    turnId: state.turnId + 1,
    lastAction: `${state.seatNames[seat]} رمى ${card.rank}`,
    komy: {
      ...k,
      hands: nextHands,
      discardPile: nextDiscard,
      hasDrawn: false,
      deadwoodScores: dw,
    },
  };
}

// ======================= 5. ESTIMATION ENGINE =======================

export function submitEstimationBid(
  state: KoutchinaState,
  seat: number,
  bid: number,
  preferredTrump: Suit
): KoutchinaState {
  if (!state.estimation || state.phase !== 'bidding' || state.currentSeat !== seat) {
    return state;
  }
  const e = state.estimation;
  const isLastBidder = e.bidTurn === 3;
  const currentSum = e.bids.reduce<number>((acc, v) => acc + (v ?? 0), 0);

  // Authentic Estimation rule: total bids cannot equal 13
  let validBid = Math.max(0, Math.min(13, bid));
  if (isLastBidder && currentSum + validBid === 13) {
    validBid = validBid === 0 ? 1 : validBid - 1;
  }

  const nextBids = [...e.bids];
  nextBids[seat] = validBid;
  const nextPrefs = [...e.preferredTrumps];
  nextPrefs[seat] = preferredTrump;

  let highestBid = e.highestBid;
  let callerSeat = e.callerSeat;
  if (validBid > highestBid) {
    highestBid = validBid;
    callerSeat = seat;
  }

  if (isLastBidder) {
    const startSeat = callerSeat ?? 0;
    const trump = nextPrefs[startSeat] || 'spades';
    return {
      ...state,
      currentSeat: startSeat,
      turnId: state.turnId + 1,
      phase: 'playing',
      lastAction: `الأتو هو ${trump === 'spades' ? '♠' : trump === 'hearts' ? '♥' : trump === 'diamonds' ? '♦' : '♣'} · ${state.seatNames[startSeat]} يبدأ`,
      estimation: {
        ...e,
        bids: nextBids,
        preferredTrumps: nextPrefs,
        bidTurn: 4,
        highestBid,
        callerSeat: startSeat,
        trumpSuit: trump,
      },
    };
  }

  const nextSeat = (seat + 1) % 4;
  return {
    ...state,
    currentSeat: nextSeat,
    turnId: state.turnId + 1,
    lastAction: `${state.seatNames[seat]} طلب ${validBid} لطات`,
    estimation: {
      ...e,
      bids: nextBids,
      preferredTrumps: nextPrefs,
      bidTurn: e.bidTurn + 1,
      highestBid,
      callerSeat,
    },
  };
}

export function getLegalEstimationCardIds(
  hand: PlayingCard[],
  leadSuit: Suit | null
): Set<string> {
  if (!leadSuit) return new Set(hand.map((c) => c.id));
  const sameSuit = hand.filter((c) => c.suit === leadSuit);
  if (sameSuit.length > 0) return new Set(sameSuit.map((c) => c.id));
  return new Set(hand.map((c) => c.id));
}

export function playEstimationCard(
  state: KoutchinaState,
  seat: number,
  cardId: string
): KoutchinaState {
  if (!state.estimation || state.phase !== 'playing' || state.currentSeat !== seat) {
    return state;
  }
  const e = state.estimation;
  const hand = e.hands[seat];
  const card = hand.find((c) => c.id === cardId);
  if (!card) return state;

  const legal = getLegalEstimationCardIds(hand, e.leadSuit);
  if (!legal.has(cardId)) return state;

  const nextHands = e.hands.map((h, i) =>
    i === seat ? h.filter((c) => c.id !== cardId) : [...h]
  );
  const nextLead = e.leadSuit ?? card.suit;
  const nextTrick = [...e.currentTrick, { seat, card }];

  if (nextTrick.length < 4) {
    return {
      ...state,
      currentSeat: (seat + 1) % 4,
      turnId: state.turnId + 1,
      lastAction: `${state.seatNames[seat]} لعب ${card.rank}`,
      estimation: {
        ...e,
        hands: nextHands,
        currentTrick: nextTrick,
        leadSuit: nextLead,
      },
    };
  }

  // Evaluate trick winner
  const trump = e.trumpSuit;
  let winEntry = nextTrick[0];
  for (let i = 1; i < nextTrick.length; i++) {
    const cur = nextTrick[i];
    const curIsTrump = trump !== null && cur.card.suit === trump;
    const winIsTrump = trump !== null && winEntry.card.suit === trump;

    if (curIsTrump && !winIsTrump) {
      winEntry = cur;
    } else if (cur.card.suit === winEntry.card.suit) {
      if (TRICK_RANK_STRENGTH[cur.card.rank] > TRICK_RANK_STRENGTH[winEntry.card.rank]) {
        winEntry = cur;
      }
    }
  }

  const nextTricksWon = [...e.tricksWon];
  nextTricksWon[winEntry.seat] += 1;

  // All 13 tricks finished -> score round
  if (nextHands.every((h) => h.length === 0)) {
    const nextScores = nextTricksWon.map((won, i) => {
      const bid = e.bids[i] ?? 0;
      if (won === bid) {
        return 10 + bid + (bid === 0 ? 10 : 0);
      }
      return -(10 + Math.abs(won - bid));
    });
    const bestScore = Math.max(...nextScores);
    const winners = nextScores
      .map((sc, idx) => (sc === bestScore ? idx : -1))
      .filter((idx) => idx >= 0);

    return {
      ...state,
      currentSeat: winEntry.seat,
      turnId: state.turnId + 1,
      phase: 'gameover',
      winnerSeats: winners,
      winnerText: `${state.seatNames[winners[0]]} فاز بالاستيميشن (${bestScore} نقطة)`,
      lastAction: 'انتهت الـ 13 لطة!',
      estimation: {
        ...e,
        hands: nextHands,
        currentTrick: [],
        leadSuit: null,
        tricksWon: nextTricksWon,
        scores: nextScores,
        trickNumber: 13,
      },
    };
  }

  return {
    ...state,
    currentSeat: winEntry.seat,
    turnId: state.turnId + 1,
    lastAction: `${state.seatNames[winEntry.seat]} كسب اللطة ${e.trickNumber}`,
    estimation: {
      ...e,
      hands: nextHands,
      currentTrick: [],
      leadSuit: null,
      tricksWon: nextTricksWon,
      trickNumber: e.trickNumber + 1,
    },
  };
}

// ======================= SMART AI MOVE RUNNER =======================

export function stepKoutchinaAI(
  state: KoutchinaState,
  difficulty: AIDifficulty
): KoutchinaState {
  if (state.phase === 'gameover') return state;
  const seat = state.currentSeat;

  if (state.mode === 'basra' && state.basra) {
    const hand = state.basra.hands[seat];
    if (hand.length === 0) return state;

    let bestCard = hand[0];
    let bestScore = -999;

    for (const c of hand) {
      const cap = findBasraCaptureIds(c, state.basra.tableCards);
      const isClears =
        cap.length === state.basra.tableCards.length &&
        state.basra.tableCards.length > 0 &&
        c.rank !== 'J';
      let score = cap.length * 10 + (isClears ? 45 : 0);
      if (c.rank === 'J' && state.basra.tableCards.length < 3) score -= 8;
      if (c.rank === '7' && c.suit === 'diamonds' && state.basra.tableCards.length < 2) {
        score -= 10;
      }
      if (difficulty === 'easy') score += Math.random() * 18;
      if (score > bestScore) {
        bestScore = score;
        bestCard = c;
      }
    }
    return playBasraCard(state, seat, bestCard.id);
  }

  if (state.mode === 'shayeb' && state.shayeb) {
    const targetSeat = getShayebTargetSeat(state, seat);
    const len = state.shayeb.hands[targetSeat].length;
    if (len === 0) return state;
    const idx = Math.floor(Math.random() * len);
    return pickShayebCard(state, seat, idx);
  }

  if (state.mode === 'trenteEtUn' && state.trenteEtUn) {
    const t = state.trenteEtUn;
    const hand = t.hands[seat];
    const currentScore = evaluateHand31(hand);

    if (!t.hasDrawn) {
      if (
        typeof t.knockerSeat !== 'number' &&
        currentScore >= (difficulty === 'hard' ? 27 : 25)
      ) {
        return knock31(state, seat);
      }
      const topDiscard = t.discardPile[t.discardPile.length - 1];
      if (topDiscard) {
        const testBest = Math.max(
          ...hand.map((_, idx) =>
            evaluateHand31([
              ...hand.filter((__, j) => j !== idx),
              topDiscard,
            ])
          )
        );
        if (testBest > currentScore + 1) {
          return draw31Card(state, seat, 'discard');
        }
      }
      return draw31Card(state, seat, 'stock');
    } else {
      // Discard whichever card leaves highest 3-card suit total
      let dropId = hand[0].id;
      let bestRemain = -1;
      for (const candidate of hand) {
        const remaining = hand.filter((c) => c.id !== candidate.id);
        const sc = evaluateHand31(remaining);
        if (sc > bestRemain) {
          bestRemain = sc;
          dropId = candidate.id;
        }
      }
      return discard31Card(state, seat, dropId);
    }
  }

  if (state.mode === 'komy' && state.komy) {
    const k = state.komy;
    const hand = k.hands[seat];

    if (!k.hasDrawn) {
      const top = k.discardPile[k.discardPile.length - 1];
      const matchesMeld =
        top &&
        (k.melds.some((m) => validateKomyMeld([...m.cards, top]) !== null) ||
          hand.filter((c) => c.rank === top.rank).length >= 2);
      return drawKomyCard(state, seat, matchesMeld ? 'discard' : 'stock');
    }

    // Try laying off 1 card onto existing table melds
    for (const c of hand) {
      for (const m of k.melds) {
        if (validateKomyMeld([...m.cards, c])) {
          return layoffKomyCard(state, seat, c.id, m.id);
        }
      }
    }

    // Try melding a set or run from hand
    for (let i = 0; i < hand.length; i++) {
      for (let j = i + 1; j < hand.length; j++) {
        for (let m = j + 1; m < hand.length; m++) {
          const trio = [hand[i], hand[j], hand[m]];
          if (validateKomyMeld(trio)) {
            return meldKomyCards(state, seat, trio.map((c) => c.id));
          }
        }
      }
    }

    // Otherwise discard highest deadwood card
    const sorted = [...hand].sort(
      (a, b) => TRICK_RANK_STRENGTH[b.rank] - TRICK_RANK_STRENGTH[a.rank]
    );
    return discardKomyCard(state, seat, sorted[0].id);
  }

  if (state.mode === 'estimation' && state.estimation) {
    const e = state.estimation;
    const hand = e.hands[seat];

    if (state.phase === 'bidding') {
      // Count high cards & longest suit
      const suitCounts: Record<Suit, number> = {
        spades: 0, hearts: 0, diamonds: 0, clubs: 0,
      };
      let strong = 0;
      for (const c of hand) {
        suitCounts[c.suit] += 1;
        if (c.rank === 'A' || c.rank === 'K') strong += 1;
        else if (c.rank === 'Q') strong += 0.5;
      }
      const bestSuit = (Object.entries(suitCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ||
        'spades') as Suit;
      let bid = Math.max(0, Math.min(8, Math.round(strong)));
      if (e.bidTurn === 3) {
        const sum = e.bids.reduce<number>((acc, v) => acc + (v ?? 0), 0);
        if (sum + bid === 13) bid = bid > 0 ? bid - 1 : 1;
      }
      return submitEstimationBid(state, seat, bid, bestSuit);
    }

    const legalIds = getLegalEstimationCardIds(hand, e.leadSuit);
    const legalCards = hand.filter((c) => legalIds.has(c.id));
    if (legalCards.length === 0) return state;

    const wantMore = e.tricksWon[seat] < (e.bids[seat] ?? 0);
    const sorted = [...legalCards].sort((a, b) =>
      wantMore
        ? TRICK_RANK_STRENGTH[b.rank] - TRICK_RANK_STRENGTH[a.rank]
        : TRICK_RANK_STRENGTH[a.rank] - TRICK_RANK_STRENGTH[b.rank]
    );
    return playEstimationCard(state, seat, sorted[0].id);
  }

  return state;
}
