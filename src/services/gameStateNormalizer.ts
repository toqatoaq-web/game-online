import { GameId } from '../types/game';
import { ChessPiece, ChessSquare, ChessState, PieceColor, PieceType } from '../games/chess/engine';
import { DominoState, DominoTile, PlacedDomino } from '../games/domino/engine';
import {
  BasraSubState,
  EstimationSubState,
  EstimationTrickEntry,
  KomyMeld,
  KomySubState,
  KoutchinaState,
  PlayingCard,
  ShayebSubState,
  Suit,
  TrenteEtUnSubState,
} from '../games/koutchina/types';
import { LudoState } from '../games/ludo/engine';
import { createInitialRack } from '../games/pool/physics';
import { BallGroup, PoolBall, PoolMatchState } from '../games/pool/types';
import { Tawla31State } from '../games/tawla31/engine';

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function getIndexedSlot(raw: unknown, index: number): unknown {
  if (Array.isArray(raw)) return raw[index];
  if (isRecord(raw)) return raw[String(index)];
  return undefined;
}

/**
 * Restores a sparse array or RTDB numeric-keyed object into an array of non-nullish items,
 * preserving numeric key order. Always returns a valid array (never undefined).
 */
export function toLooseArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is T => item !== undefined && item !== null);
  }
  if (isRecord(raw)) {
    return Object.keys(raw)
      .filter((k) => /^\d+$/.test(k))
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => raw[k])
      .filter((item): item is T => item !== undefined && item !== null);
  }
  return [];
}

/**
 * Restores a fixed-length array where RTDB may have deleted null/empty elements or converted
 * the array into a sparse object `{ "0": ..., "7": ... }`.
 */
export function toDenseArray<T>(
  raw: unknown,
  length: number,
  normalizeItem: (item: unknown, index: number) => T
): T[] {
  return Array.from({ length }, (_, idx) => normalizeItem(getIndexedSlot(raw, idx), idx));
}

function toFiniteNumber(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function toSeatWinner(val: unknown): 0 | 1 | null {
  return val === 0 || val === 1 ? val : null;
}

function normalizeBallGroup(val: unknown): BallGroup {
  return val === 'solids' || val === 'stripes' ? val : null;
}

export function normalizePoolState(raw: unknown, playerNames?: string[]): PoolMatchState {
  const src = isRecord(raw) ? raw : {};
  const rawBalls = toLooseArray<Partial<PoolBall>>(src.balls);
  const balls: PoolBall[] =
    rawBalls.length > 0
      ? rawBalls.map((b, idx) => ({
          id: toFiniteNumber(b.id, idx),
          x: toFiniteNumber(b.x, 250),
          y: toFiniteNumber(b.y, 250),
          vx: toFiniteNumber(b.vx, 0),
          vy: toFiniteNumber(b.vy, 0),
          pocketed: Boolean(b.pocketed),
          spinAngle: toFiniteNumber(b.spinAngle, 0),
          rollHeading: toFiniteNumber(b.rollHeading, 0),
        }))
      : createInitialRack();

  const p0Group = normalizeBallGroup(getIndexedSlot(src.playerGroups, 0));
  const p1Group = normalizeBallGroup(getIndexedSlot(src.playerGroups, 1));
  const calledPocket =
    typeof src.calledPocket === 'number' &&
    Number.isInteger(src.calledPocket) &&
    src.calledPocket >= 0 &&
    src.calledPocket <= 5
      ? src.calledPocket
      : null;

  return {
    balls,
    currentPlayer: src.currentPlayer === 1 ? 1 : 0,
    playerGroups: [p0Group, p1Group],
    isBreakShot: typeof src.isBreakShot === 'boolean' ? src.isBreakShot : false,
    ballInHand: Boolean(src.ballInHand),
    foulReason: typeof src.foulReason === 'string' && src.foulReason ? src.foulReason : null,
    winner: toSeatWinner(src.winner),
    winReason: typeof src.winReason === 'string' && src.winReason ? src.winReason : null,
    lastMessage:
      typeof src.lastMessage === 'string'
        ? src.lastMessage
        : `${playerNames?.[0] || 'Player 1'}'s turn`,
    calledPocket,
    turnId: toFiniteNumber(src.turnId, 0),
    ...(typeof src.matchId === 'string' && src.matchId ? { matchId: src.matchId } : {}),
  };
}

function normalizeDominoTile(raw: unknown): DominoTile | null {
  if (!isRecord(raw)) return null;
  const a = toFiniteNumber(raw.a, -1);
  const b = toFiniteNumber(raw.b, -1);
  if (a < 0 || a > 6 || b < 0 || b > 6) return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : `${a}-${b}`;
  return { id, a, b };
}

function normalizePlacedDomino(raw: unknown): PlacedDomino | null {
  if (!isRecord(raw)) return null;
  const tile = normalizeDominoTile(raw.tile);
  if (!tile) return null;
  const leftPip = toFiniteNumber(raw.leftPip, tile.a);
  const rightPip = toFiniteNumber(raw.rightPip, tile.b);
  const isDouble = typeof raw.isDouble === 'boolean' ? raw.isDouble : tile.a === tile.b;
  return { tile, leftPip, rightPip, isDouble };
}

export function normalizeDominoState(raw: unknown, playerNames?: string[]): DominoState {
  const src = isRecord(raw) ? raw : {};
  const ruleset =
    src.ruleset === 'block' || src.ruleset === 'draw' || src.ruleset === 'allFives'
      ? src.ruleset
      : 'allFives';

  const hand0 = toLooseArray<unknown>(getIndexedSlot(src.hands, 0))
    .map(normalizeDominoTile)
    .filter((t): t is DominoTile => t !== null);
  const hand1 = toLooseArray<unknown>(getIndexedSlot(src.hands, 1))
    .map(normalizeDominoTile)
    .filter((t): t is DominoTile => t !== null);

  const boneyard = toLooseArray<unknown>(src.boneyard)
    .map(normalizeDominoTile)
    .filter((t): t is DominoTile => t !== null);

  const chain = toLooseArray<unknown>(src.chain)
    .map(normalizePlacedDomino)
    .filter((p): p is PlacedDomino => p !== null);

  const s0 = toFiniteNumber(getIndexedSlot(src.scores, 0), 0);
  const s1 = toFiniteNumber(getIndexedSlot(src.scores, 1), 0);

  return {
    ruleset,
    targetScore: toFiniteNumber(src.targetScore, 100),
    roundNumber: toFiniteNumber(src.roundNumber, 1),
    scores: [s0, s1],
    hands: [hand0, hand1],
    boneyard,
    chain,
    currentPlayer: src.currentPlayer === 1 ? 1 : 0,
    consecutivePasses: toFiniteNumber(src.consecutivePasses, 0),
    roundWinner: toSeatWinner(src.roundWinner),
    matchWinner: toSeatWinner(src.matchWinner),
    lastMessage:
      typeof src.lastMessage === 'string'
        ? src.lastMessage
        : `Round ${toFiniteNumber(src.roundNumber, 1)} · ${playerNames?.[0] || 'Player 1'}`,
    turnId: toFiniteNumber(src.turnId, 0),
    ...(typeof src.matchId === 'string' && src.matchId ? { matchId: src.matchId } : {}),
  };
}

export function normalizeTawla31State(raw: unknown, playerNames?: string[]): Tawla31State {
  const src = isRecord(raw) ? raw : {};
  const points = toDenseArray<number>(src.points, 24, (v) => toFiniteNumber(v, 0));
  const borneOff: [number, number] = [
    toFiniteNumber(getIndexedSlot(src.borneOff, 0), 0),
    toFiniteNumber(getIndexedSlot(src.borneOff, 1), 0),
  ];
  const scores: [number, number] = [
    toFiniteNumber(getIndexedSlot(src.scores, 0), 0),
    toFiniteNumber(getIndexedSlot(src.scores, 1), 0),
  ];
  const dice = toLooseArray<unknown>(src.dice)
    .map((d) => toFiniteNumber(d, 0))
    .filter((d) => d >= 1 && d <= 6);
  const usedDiceIndices = toLooseArray<unknown>(src.usedDiceIndices)
    .map((i) => toFiniteNumber(i, -1))
    .filter((i) => i >= 0);

  return {
    points,
    borneOff,
    scores,
    roundNumber: toFiniteNumber(src.roundNumber, 1),
    currentPlayer: src.currentPlayer === 1 ? 1 : 0,
    dice,
    usedDiceIndices,
    hasRolled: Boolean(src.hasRolled),
    roundWinner: toSeatWinner(src.roundWinner),
    roundPointsAwarded: toFiniteNumber(src.roundPointsAwarded, 0),
    matchWinner: toSeatWinner(src.matchWinner),
    lastMessage:
      typeof src.lastMessage === 'string'
        ? src.lastMessage
        : `${playerNames?.[0] || 'Player 1'} to roll`,
    turnId: toFiniteNumber(src.turnId, 0),
    ...(typeof src.matchId === 'string' && src.matchId ? { matchId: src.matchId } : {}),
  };
}

const VALID_CHESS_STATUSES = new Set<ChessState['status']>([
  'playing',
  'checkmate',
  'stalemate',
  'draw50',
  'drawRepetition',
  'drawMaterial',
  'timeout',
]);
const VALID_PIECE_TYPES = new Set<PieceType>(['p', 'n', 'b', 'r', 'q', 'k']);

function normalizeChessSquare(val: unknown): ChessSquare {
  if (!isRecord(val)) return null;
  const color: PieceColor | null = val.color === 'w' || val.color === 'b' ? val.color : null;
  const type = typeof val.type === 'string' && VALID_PIECE_TYPES.has(val.type as PieceType)
    ? (val.type as PieceType)
    : null;
  if (!color || !type) return null;
  const piece: ChessPiece = { color, type };
  return piece;
}

export function normalizeChessState(raw: unknown): ChessState {
  const src = isRecord(raw) ? raw : {};
  const board: ChessSquare[][] = toDenseArray(src.board, 8, (rowRaw) =>
    toDenseArray(rowRaw, 8, normalizeChessSquare)
  );

  const castlingSrc = isRecord(src.castling) ? src.castling : {};
  const clocksSrc = isRecord(src.clocksMs) ? src.clocksMs : {};
  const epSrc = isRecord(src.enPassant) ? src.enPassant : null;
  const lastMoveSrc = isRecord(src.lastMove) ? src.lastMove : null;

  const status: ChessState['status'] =
    typeof src.status === 'string' && VALID_CHESS_STATUSES.has(src.status as ChessState['status'])
      ? (src.status as ChessState['status'])
      : 'playing';

  const winner: ChessState['winner'] =
    src.winner === 'w' || src.winner === 'b' || src.winner === 'draw' ? src.winner : null;

  const posCountsRaw = isRecord(src.positionCounts) ? src.positionCounts : {};
  const positionCounts: Record<string, number> = {};
  for (const [k, v] of Object.entries(posCountsRaw)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      positionCounts[k] = v;
    }
  }

  return {
    board,
    turn: src.turn === 'b' ? 'b' : 'w',
    castling: {
      wK: typeof castlingSrc.wK === 'boolean' ? castlingSrc.wK : false,
      wQ: typeof castlingSrc.wQ === 'boolean' ? castlingSrc.wQ : false,
      bK: typeof castlingSrc.bK === 'boolean' ? castlingSrc.bK : false,
      bQ: typeof castlingSrc.bQ === 'boolean' ? castlingSrc.bQ : false,
    },
    enPassant:
      epSrc && typeof epSrc.row === 'number' && typeof epSrc.col === 'number'
        ? { row: epSrc.row, col: epSrc.col }
        : null,
    halfmoveClock: toFiniteNumber(src.halfmoveClock, 0),
    fullmoveNumber: toFiniteNumber(src.fullmoveNumber, 1),
    positionCounts,
    history: toLooseArray<unknown>(src.history).filter((h): h is string => typeof h === 'string'),
    capturedByWhite: toLooseArray<unknown>(src.capturedByWhite).filter(
      (pt): pt is PieceType => typeof pt === 'string' && VALID_PIECE_TYPES.has(pt as PieceType)
    ),
    capturedByBlack: toLooseArray<unknown>(src.capturedByBlack).filter(
      (pt): pt is PieceType => typeof pt === 'string' && VALID_PIECE_TYPES.has(pt as PieceType)
    ),
    lastMove:
      lastMoveSrc &&
      typeof lastMoveSrc.fromRow === 'number' &&
      typeof lastMoveSrc.fromCol === 'number' &&
      typeof lastMoveSrc.toRow === 'number' &&
      typeof lastMoveSrc.toCol === 'number'
        ? {
            fromRow: lastMoveSrc.fromRow,
            fromCol: lastMoveSrc.fromCol,
            toRow: lastMoveSrc.toRow,
            toCol: lastMoveSrc.toCol,
          }
        : null,
    inCheck: Boolean(src.inCheck),
    status,
    winner,
    clocksMs: {
      w: toFiniteNumber(clocksSrc.w, 600000),
      b: toFiniteNumber(clocksSrc.b, 600000),
    },
    unlimitedClock: Boolean(src.unlimitedClock),
    turnId: toFiniteNumber(src.turnId, 0),
    ...(typeof src.matchId === 'string' && src.matchId ? { matchId: src.matchId } : {}),
  };
}

export function normalizeLudoState(raw: unknown, playerNames?: string[]): LudoState {
  const src = isRecord(raw) ? raw : {};
  const variant = src.variant === '2p' || src.variant === '2v2' || src.variant === '4p' ? src.variant : '4p';
  const rawSeats = toLooseArray<unknown>(src.activeSeats)
    .map((s) => toFiniteNumber(s, -1))
    .filter((s) => s >= 0 && s <= 3);
  const activeSeats =
    rawSeats.length >= 2 ? rawSeats : variant === '2p' ? [0, 2] : [0, 1, 2, 3];

  const seatNamesRaw = isRecord(src.seatNames) || Array.isArray(src.seatNames) ? src.seatNames : {};
  const seatNames: Record<number, string> = {};
  const tokensRaw = isRecord(src.tokens) || Array.isArray(src.tokens) ? src.tokens : {};
  const tokens: Record<number, number[]> = {};

  activeSeats.forEach((seat, idx) => {
    const rawName = getIndexedSlot(seatNamesRaw, seat);
    seatNames[seat] =
      typeof rawName === 'string' && rawName
        ? rawName
        : playerNames?.[idx] || `Player ${idx + 1}`;
    const seatTokensRaw = getIndexedSlot(tokensRaw, seat);
    tokens[seat] = toDenseArray<number>(seatTokensRaw, 4, (val) => toFiniteNumber(val, -1));
  });

  const diceValue =
    typeof src.diceValue === 'number' &&
    Number.isInteger(src.diceValue) &&
    src.diceValue >= 1 &&
    src.diceValue <= 6
      ? src.diceValue
      : null;

  const currentSeatIndex = Math.max(
    0,
    Math.min(activeSeats.length - 1, toFiniteNumber(src.currentSeatIndex, 0))
  );

  return {
    variant,
    activeSeats,
    seatNames,
    tokens,
    currentSeatIndex,
    diceValue,
    hasRolled: Boolean(src.hasRolled),
    consecutiveSixes: toFiniteNumber(src.consecutiveSixes, 0),
    winnerText: typeof src.winnerText === 'string' && src.winnerText.trim() ? src.winnerText : null,
    lastMessage:
      typeof src.lastMessage === 'string'
        ? src.lastMessage
        : `${seatNames[activeSeats[currentSeatIndex]] || 'Player 1'} to roll`,
    turnId: toFiniteNumber(src.turnId, 0),
    ...(typeof src.matchId === 'string' && src.matchId ? { matchId: src.matchId } : {}),
  };
}

const VALID_SUITS = new Set<Suit>(['spades', 'hearts', 'diamonds', 'clubs']);

function normalizeSuit(val: unknown): Suit | null {
  return typeof val === 'string' && VALID_SUITS.has(val as Suit) ? (val as Suit) : null;
}

function normalizePlayingCard(raw: unknown): PlayingCard | null {
  if (!isRecord(raw)) return null;
  const suit = normalizeSuit(raw.suit);
  const rank = typeof raw.rank === 'string' ? raw.rank : '';
  if (!suit || !rank) return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : `${rank}_${suit}`;
  return { id, suit, rank: rank as PlayingCard['rank'] };
}

function normalizeCardArray(raw: unknown): PlayingCard[] {
  return toLooseArray<unknown>(raw)
    .map(normalizePlayingCard)
    .filter((c): c is PlayingCard => c !== null);
}

function normalizeBasraSub(raw: unknown): BasraSubState | undefined {
  if (!isRecord(raw)) return undefined;
  const lastPop = isRecord(raw.lastPopup)
    ? {
        id: toFiniteNumber(raw.lastPopup.id, 0),
        text: typeof raw.lastPopup.text === 'string' ? raw.lastPopup.text : '',
        seat: toFiniteNumber(raw.lastPopup.seat, 0),
      }
    : undefined;
  return {
    stock: normalizeCardArray(raw.stock),
    tableCards: normalizeCardArray(raw.tableCards),
    hands: toDenseArray(raw.hands, 2, (h) => normalizeCardArray(h)),
    capturedCount: toDenseArray(raw.capturedCount, 2, (v) => toFiniteNumber(v, 0)),
    basras: toDenseArray(raw.basras, 2, (v) => toFiniteNumber(v, 0)),
    roundScores: toDenseArray(raw.roundScores, 2, (v) => toFiniteNumber(v, 0)),
    lastCapturerSeat: toSeatWinner(raw.lastCapturerSeat),
    dealIndex: toFiniteNumber(raw.dealIndex, 1),
    ...(lastPop ? { lastPopup: lastPop } : {}),
  };
}

function normalizeShayebSub(raw: unknown, playerCount: number): ShayebSubState | undefined {
  if (!isRecord(raw)) return undefined;
  const count = Math.max(2, Math.min(4, playerCount));
  const loserSeat =
    typeof raw.loserSeat === 'number' && Number.isInteger(raw.loserSeat) && raw.loserSeat >= 0
      ? raw.loserSeat
      : null;
  return {
    hands: toDenseArray(raw.hands, count, (h) => normalizeCardArray(h)),
    discardedPairs: toDenseArray(raw.discardedPairs, count, (v) => toFiniteNumber(v, 0)),
    loserSeat,
  };
}

function normalizeTrenteEtUnSub(raw: unknown): TrenteEtUnSubState | undefined {
  if (!isRecord(raw)) return undefined;
  return {
    stock: normalizeCardArray(raw.stock),
    discardPile: normalizeCardArray(raw.discardPile),
    hands: toDenseArray(raw.hands, 2, (h) => normalizeCardArray(h)),
    hasDrawn: Boolean(raw.hasDrawn),
    knockerSeat: toSeatWinner(raw.knockerSeat),
    handTotals: toDenseArray(raw.handTotals, 2, (v) => toFiniteNumber(v, 0)),
  };
}

function normalizeKomySub(raw: unknown): KomySubState | undefined {
  if (!isRecord(raw)) return undefined;
  const melds: KomyMeld[] = toLooseArray<unknown>(raw.melds)
    .filter(isRecord)
    .map((m, idx) => ({
      id: typeof m.id === 'string' && m.id ? m.id : `meld_${idx}`,
      ownerSeat: toFiniteNumber(m.ownerSeat, 0),
      kind: m.kind === 'run' ? 'run' : 'set',
      cards: normalizeCardArray(m.cards),
    }));
  return {
    stock: normalizeCardArray(raw.stock),
    discardPile: normalizeCardArray(raw.discardPile),
    hands: toDenseArray(raw.hands, 2, (h) => normalizeCardArray(h)),
    melds,
    hasDrawn: Boolean(raw.hasDrawn),
    deadwoodScores: toDenseArray(raw.deadwoodScores, 2, (v) => toFiniteNumber(v, 0)),
  };
}

function normalizeEstimationSub(raw: unknown): EstimationSubState | undefined {
  if (!isRecord(raw)) return undefined;
  const currentTrick: EstimationTrickEntry[] = toLooseArray<unknown>(raw.currentTrick)
    .filter(isRecord)
    .map((entry) => {
      const card = normalizePlayingCard(entry.card);
      if (!card) return null;
      return { seat: toFiniteNumber(entry.seat, 0), card };
    })
    .filter((e): e is EstimationTrickEntry => e !== null);

  const callerSeat =
    typeof raw.callerSeat === 'number' &&
    Number.isInteger(raw.callerSeat) &&
    raw.callerSeat >= 0 &&
    raw.callerSeat <= 3
      ? raw.callerSeat
      : null;

  return {
    hands: toDenseArray(raw.hands, 4, (h) => normalizeCardArray(h)),
    bids: toDenseArray<number | null>(raw.bids, 4, (v) =>
      typeof v === 'number' && Number.isFinite(v) ? v : null
    ),
    preferredTrumps: toDenseArray<Suit | null>(raw.preferredTrumps, 4, normalizeSuit),
    bidTurn: toFiniteNumber(raw.bidTurn, 0),
    highestBid: toFiniteNumber(raw.highestBid, -1),
    callerSeat,
    trumpSuit: normalizeSuit(raw.trumpSuit),
    currentTrick,
    leadSuit: normalizeSuit(raw.leadSuit),
    tricksWon: toDenseArray(raw.tricksWon, 4, (v) => toFiniteNumber(v, 0)),
    scores: toDenseArray(raw.scores, 4, (v) => toFiniteNumber(v, 0)),
    trickNumber: toFiniteNumber(raw.trickNumber, 1),
  };
}

export function normalizeKoutchinaState(raw: unknown, playerNames?: string[]): KoutchinaState {
  const src = isRecord(raw) ? raw : {};
  const mode =
    src.mode === 'basra' ||
    src.mode === 'shayeb' ||
    src.mode === 'trenteEtUn' ||
    src.mode === 'komy' ||
    src.mode === 'estimation'
      ? src.mode
      : 'basra';
  const playerCount = toFiniteNumber(src.playerCount, mode === 'estimation' ? 4 : 2);
  const seatNames = toDenseArray<string>(src.seatNames, playerCount, (v, i) =>
    typeof v === 'string' && v ? v : playerNames?.[i] || `Player ${i + 1}`
  );
  const phase =
    src.phase === 'bidding' || src.phase === 'playing' || src.phase === 'gameover'
      ? src.phase
      : 'playing';
  const winnerSeats = toLooseArray<unknown>(src.winnerSeats)
    .map((s) => toFiniteNumber(s, -1))
    .filter((s) => s >= 0 && s < 4);

  return {
    mode,
    playerCount,
    seatNames,
    currentSeat: toFiniteNumber(src.currentSeat, 0),
    turnId: toFiniteNumber(src.turnId, 0),
    phase,
    lastAction: typeof src.lastAction === 'string' ? src.lastAction : '',
    winnerText: typeof src.winnerText === 'string' && src.winnerText.trim() ? src.winnerText : null,
    winnerSeats,
    ...(src.basra ? { basra: normalizeBasraSub(src.basra) } : {}),
    ...(src.shayeb ? { shayeb: normalizeShayebSub(src.shayeb, playerCount) } : {}),
    ...(src.trenteEtUn ? { trenteEtUn: normalizeTrenteEtUnSub(src.trenteEtUn) } : {}),
    ...(src.komy ? { komy: normalizeKomySub(src.komy) } : {}),
    ...(src.estimation ? { estimation: normalizeEstimationSub(src.estimation) } : {}),
    ...(typeof src.matchId === 'string' && src.matchId ? { matchId: src.matchId } : {}),
  };
}

export function normalizeGameState<TState = unknown>(
  gameId: GameId,
  raw: unknown,
  playerNames?: string[]
): TState | null {
  if (raw === null || raw === undefined) return null;
  switch (gameId) {
    case 'pool':
      return normalizePoolState(raw, playerNames) as unknown as TState;
    case 'domino':
      return normalizeDominoState(raw, playerNames) as unknown as TState;
    case 'tawla31':
      return normalizeTawla31State(raw, playerNames) as unknown as TState;
    case 'chess':
      return normalizeChessState(raw) as unknown as TState;
    case 'ludo':
      return normalizeLudoState(raw, playerNames) as unknown as TState;
    case 'koutchina':
      return normalizeKoutchinaState(raw, playerNames) as unknown as TState;
    default:
      return raw as TState;
  }
}
