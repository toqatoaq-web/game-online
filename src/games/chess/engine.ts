import { AIDifficulty } from '../../types/game';

export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export interface ChessPiece {
  color: PieceColor;
  type: PieceType;
}

export type ChessSquare = ChessPiece | null;

export interface CastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface ChessMove {
  fromRow: number;
  fromCol: number;
  toRow: number;
  toCol: number;
  promotion?: PieceType;
  isCastle?: 'K' | 'Q';
  isEnPassant?: boolean;
  captured?: ChessPiece | null;
}

export interface ChessState {
  board: ChessSquare[][]; // 8x8: row 0 = rank 8 (black back rank), row 7 = rank 1 (white back rank)
  turn: PieceColor;
  castling: CastlingRights;
  enPassant: { row: number; col: number } | null;
  halfmoveClock: number;
  fullmoveNumber: number;
  positionCounts: Record<string, number>;
  history: string[]; // algebraic notation
  capturedByWhite: PieceType[];
  capturedByBlack: PieceType[];
  lastMove: { fromRow: number; fromCol: number; toRow: number; toCol: number } | null;
  inCheck: boolean;
  status: 'playing' | 'checkmate' | 'stalemate' | 'draw50' | 'drawRepetition' | 'drawMaterial' | 'timeout';
  winner: PieceColor | 'draw' | null;
  clocksMs: { w: number; b: number };
  unlimitedClock: boolean;
  turnId: number;
  matchId?: string;
}

const PIECE_VALUES: Record<PieceType, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

const PAWN_PST = [
  [0,  0,  0,  0,  0,  0,  0,  0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [5,  5, 10, 25, 25, 10,  5,  5],
  [0,  0,  0, 20, 20,  0,  0,  0],
  [5, -5,-10,  0,  0,-10, -5,  5],
  [5, 10, 10,-20,-20, 10, 10,  5],
  [0,  0,  0,  0,  0,  0,  0,  0],
];

const KNIGHT_PST = [
  [-50,-40,-30,-30,-30,-30,-40,-50],
  [-40,-20,  0,  0,  0,  0,-20,-40],
  [-30,  0, 10, 15, 15, 10,  0,-30],
  [-30,  5, 15, 20, 20, 15,  5,-30],
  [-30,  0, 15, 20, 20, 15,  0,-30],
  [-30,  5, 10, 15, 15, 10,  5,-30],
  [-40,-20,  0,  5,  5,  0,-20,-40],
  [-50,-40,-30,-30,-30,-30,-40,-50],
];

function positionKey(
  board: ChessSquare[][],
  turn: PieceColor,
  castling: CastlingRights,
  ep: { row: number; col: number } | null
): string {
  let s = '';
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      s += p ? `${p.color}${p.type}` : '.';
    }
  }
  s += `|${turn}|${castling.wK ? 1 : 0}${castling.wQ ? 1 : 0}${castling.bK ? 1 : 0}${castling.bQ ? 1 : 0}`;
  if (ep) s += `|${ep.row},${ep.col}`;
  return s;
}

export function createInitialChessState(
  timeControl: 'blitz3' | 'rapid10' | 'unlimited' = 'rapid10'
): ChessState {
  const empty = (): ChessSquare[][] =>
    Array.from({ length: 8 }, () => Array<ChessSquare>(8).fill(null));
  const board = empty();

  const backRank: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  for (let c = 0; c < 8; c++) {
    board[0][c] = { color: 'b', type: backRank[c] };
    board[1][c] = { color: 'b', type: 'p' };
    board[6][c] = { color: 'w', type: 'p' };
    board[7][c] = { color: 'w', type: backRank[c] };
  }

  const castling: CastlingRights = { wK: true, wQ: true, bK: true, bQ: true };
  const key = positionKey(board, 'w', castling, null);
  const startMs = timeControl === 'blitz3' ? 180000 : timeControl === 'rapid10' ? 600000 : 0;

  return {
    board,
    turn: 'w',
    castling,
    enPassant: null,
    halfmoveClock: 0,
    fullmoveNumber: 1,
    positionCounts: { [key]: 1 },
    history: [],
    capturedByWhite: [],
    capturedByBlack: [],
    lastMove: null,
    inCheck: false,
    status: 'playing',
    winner: null,
    clocksMs: { w: startMs, b: startMs },
    unlimitedClock: timeControl === 'unlimited',
    turnId: 0,
  };
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

export function isSquareAttacked(
  board: ChessSquare[][],
  targetR: number,
  targetC: number,
  byColor: PieceColor
): boolean {
  // Pawn attacks
  const pawnDir = byColor === 'w' ? 1 : -1; // Pawns of byColor attack from targetR + pawnDir
  for (const dc of [-1, 1]) {
    const pr = targetR + pawnDir;
    const pc = targetC + dc;
    if (inBounds(pr, pc)) {
      const p = board[pr][pc];
      if (p && p.color === byColor && p.type === 'p') return true;
    }
  }

  // Knight attacks
  const knightSteps = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of knightSteps) {
    const nr = targetR + dr;
    const nc = targetC + dc;
    if (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p && p.color === byColor && p.type === 'n') return true;
    }
  }

  // King attacks
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const kr = targetR + dr;
      const kc = targetC + dc;
      if (inBounds(kr, kc)) {
        const p = board[kr][kc];
        if (p && p.color === byColor && p.type === 'k') return true;
      }
    }
  }

  // Orthogonal rays (Rook / Queen)
  const ortho = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of ortho) {
    let r = targetR + dr;
    let c = targetC + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === byColor && (p.type === 'r' || p.type === 'q')) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // Diagonal rays (Bishop / Queen)
  const diag = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (const [dr, dc] of diag) {
    let r = targetR + dr;
    let c = targetC + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === byColor && (p.type === 'b' || p.type === 'q')) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  return false;
}

function findKing(board: ChessSquare[][], color: PieceColor): { row: number; col: number } | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'k') return { row: r, col: c };
    }
  }
  return null;
}

function cloneBoard(board: ChessSquare[][]): ChessSquare[][] {
  return board.map((row) => row.map((sq) => (sq ? { ...sq } : null)));
}

function applyRawMove(board: ChessSquare[][], move: ChessMove): ChessSquare[][] {
  const next = cloneBoard(board);
  const piece = next[move.fromRow][move.fromCol]!;
  next[move.fromRow][move.fromCol] = null;

  if (move.isEnPassant) {
    next[move.fromRow][move.toCol] = null;
  }

  if (move.isCastle === 'K') {
    next[move.fromRow][5] = next[move.fromRow][7];
    next[move.fromRow][7] = null;
  } else if (move.isCastle === 'Q') {
    next[move.fromRow][3] = next[move.fromRow][0];
    next[move.fromRow][0] = null;
  }

  next[move.toRow][move.toCol] = move.promotion
    ? { color: piece.color, type: move.promotion }
    : piece;

  return next;
}

export function getLegalMovesForColor(
  board: ChessSquare[][],
  color: PieceColor,
  castling: CastlingRights,
  enPassant: { row: number; col: number } | null
): ChessMove[] {
  const opp: PieceColor = color === 'w' ? 'b' : 'w';
  const pseudo: ChessMove[] = [];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.color !== color) continue;

      if (p.type === 'p') {
        const dir = color === 'w' ? -1 : 1;
        const startRow = color === 'w' ? 6 : 1;
        const promoRow = color === 'w' ? 0 : 7;

        // Forward 1
        const r1 = r + dir;
        if (inBounds(r1, c) && !board[r1][c]) {
          if (r1 === promoRow) {
            (['q', 'r', 'b', 'n'] as PieceType[]).forEach((promo) =>
              pseudo.push({ fromRow: r, fromCol: c, toRow: r1, toCol: c, promotion: promo })
            );
          } else {
            pseudo.push({ fromRow: r, fromCol: c, toRow: r1, toCol: c });
            // Forward 2
            const r2 = r + dir * 2;
            if (r === startRow && inBounds(r2, c) && !board[r2][c]) {
              pseudo.push({ fromRow: r, fromCol: c, toRow: r2, toCol: c });
            }
          }
        }

        // Captures + En Passant
        for (const dc of [-1, 1]) {
          const tc = c + dc;
          if (!inBounds(r1, tc)) continue;
          const target = board[r1][tc];
          if (target && target.color === opp) {
            if (r1 === promoRow) {
              (['q', 'r', 'b', 'n'] as PieceType[]).forEach((promo) =>
                pseudo.push({
                  fromRow: r,
                  fromCol: c,
                  toRow: r1,
                  toCol: tc,
                  promotion: promo,
                  captured: target,
                })
              );
            } else {
              pseudo.push({
                fromRow: r,
                fromCol: c,
                toRow: r1,
                toCol: tc,
                captured: target,
              });
            }
          } else if (enPassant && enPassant.row === r1 && enPassant.col === tc) {
            pseudo.push({
              fromRow: r,
              fromCol: c,
              toRow: r1,
              toCol: tc,
              isEnPassant: true,
              captured: board[r][tc],
            });
          }
        }
      } else if (p.type === 'n') {
        const steps = [
          [-2, -1], [-2, 1], [-1, -2], [-1, 2],
          [1, -2], [1, 2], [2, -1], [2, 1],
        ];
        for (const [dr, dc] of steps) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const t = board[nr][nc];
          if (!t || t.color === opp) {
            pseudo.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, captured: t });
          }
        }
      } else if (p.type === 'b' || p.type === 'r' || p.type === 'q') {
        const dirs: number[][] = [];
        if (p.type === 'b' || p.type === 'q') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
        if (p.type === 'r' || p.type === 'q') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);

        for (const [dr, dc] of dirs) {
          let nr = r + dr;
          let nc = c + dc;
          while (inBounds(nr, nc)) {
            const t = board[nr][nc];
            if (!t) {
              pseudo.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc });
            } else {
              if (t.color === opp) {
                pseudo.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, captured: t });
              }
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      } else if (p.type === 'k') {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const t = board[nr][nc];
            if (!t || t.color === opp) {
              pseudo.push({ fromRow: r, fromCol: c, toRow: nr, toCol: nc, captured: t });
            }
          }
        }

        // Castling
        const homeRow = color === 'w' ? 7 : 0;
        if (r === homeRow && c === 4 && !isSquareAttacked(board, homeRow, 4, opp)) {
          const canK = color === 'w' ? castling.wK : castling.bK;
          if (
            canK &&
            !board[homeRow][5] &&
            !board[homeRow][6] &&
            board[homeRow][7]?.type === 'r' &&
            board[homeRow][7]?.color === color &&
            !isSquareAttacked(board, homeRow, 5, opp) &&
            !isSquareAttacked(board, homeRow, 6, opp)
          ) {
            pseudo.push({ fromRow: homeRow, fromCol: 4, toRow: homeRow, toCol: 6, isCastle: 'K' });
          }

          const canQ = color === 'w' ? castling.wQ : castling.bQ;
          if (
            canQ &&
            !board[homeRow][3] &&
            !board[homeRow][2] &&
            !board[homeRow][1] &&
            board[homeRow][0]?.type === 'r' &&
            board[homeRow][0]?.color === color &&
            !isSquareAttacked(board, homeRow, 3, opp) &&
            !isSquareAttacked(board, homeRow, 2, opp)
          ) {
            pseudo.push({ fromRow: homeRow, fromCol: 4, toRow: homeRow, toCol: 2, isCastle: 'Q' });
          }
        }
      }
    }
  }

  // Filter moves that leave own king in check
  return pseudo.filter((m) => {
    const nextBoard = applyRawMove(board, m);
    const kingPos = findKing(nextBoard, color);
    if (!kingPos) return false;
    return !isSquareAttacked(nextBoard, kingPos.row, kingPos.col, opp);
  });
}

function hasInsufficientMaterial(board: ChessSquare[][]): boolean {
  const pieces: { color: PieceColor; type: PieceType; sqColor: number }[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type !== 'k') {
        pieces.push({ color: p.color, type: p.type, sqColor: (r + c) % 2 });
      }
    }
  }
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && (pieces[0].type === 'n' || pieces[0].type === 'b')) return true;
  if (
    pieces.length === 2 &&
    pieces[0].type === 'b' &&
    pieces[1].type === 'b' &&
    pieces[0].color !== pieces[1].color &&
    pieces[0].sqColor === pieces[1].sqColor
  ) {
    return true;
  }
  return false;
}

const FILES = 'abcdefgh';
function toSquareName(r: number, c: number): string {
  return `${FILES[c]}${8 - r}`;
}

export function executeChessMove(state: ChessState, move: ChessMove): ChessState {
  const piece = state.board[move.fromRow][move.fromCol]!;
  const opp: PieceColor = state.turn === 'w' ? 'b' : 'w';
  const nextBoard = applyRawMove(state.board, move);

  // Update castling rights
  const nextCastling: CastlingRights = { ...state.castling };
  if (piece.type === 'k') {
    if (piece.color === 'w') {
      nextCastling.wK = false;
      nextCastling.wQ = false;
    } else {
      nextCastling.bK = false;
      nextCastling.bQ = false;
    }
  }
  if (move.fromRow === 7 && move.fromCol === 0) nextCastling.wQ = false;
  if (move.fromRow === 7 && move.fromCol === 7) nextCastling.wK = false;
  if (move.fromRow === 0 && move.fromCol === 0) nextCastling.bQ = false;
  if (move.fromRow === 0 && move.fromCol === 7) nextCastling.bK = false;
  if (move.toRow === 7 && move.toCol === 0) nextCastling.wQ = false;
  if (move.toRow === 7 && move.toCol === 7) nextCastling.wK = false;
  if (move.toRow === 0 && move.toCol === 0) nextCastling.bQ = false;
  if (move.toRow === 0 && move.toCol === 7) nextCastling.bK = false;

  // Update en passant square
  const nextEp =
    piece.type === 'p' && Math.abs(move.toRow - move.fromRow) === 2
      ? { row: (move.fromRow + move.toRow) / 2, col: move.fromCol }
      : null;

  const isCapture = !!move.captured || !!move.isEnPassant;
  const nextHalfmove = piece.type === 'p' || isCapture ? 0 : state.halfmoveClock + 1;

  const capturedByWhite = [...state.capturedByWhite];
  const capturedByBlack = [...state.capturedByBlack];
  if (move.captured) {
    if (state.turn === 'w') capturedByWhite.push(move.captured.type);
    else capturedByBlack.push(move.captured.type);
  }

  // Check opponent legal moves & check status
  const oppKing = findKing(nextBoard, opp);
  const oppInCheck = oppKing ? isSquareAttacked(nextBoard, oppKing.row, oppKing.col, state.turn) : false;
  const oppLegal = getLegalMovesForColor(nextBoard, opp, nextCastling, nextEp);

  const key = positionKey(nextBoard, opp, nextCastling, nextEp);
  const nextCounts = { ...state.positionCounts, [key]: (state.positionCounts[key] || 0) + 1 };

  let status: ChessState['status'] = 'playing';
  let winner: ChessState['winner'] = null;

  if (oppLegal.length === 0) {
    if (oppInCheck) {
      status = 'checkmate';
      winner = state.turn;
    } else {
      status = 'stalemate';
      winner = 'draw';
    }
  } else if (nextHalfmove >= 100) {
    status = 'draw50';
    winner = 'draw';
  } else if (nextCounts[key] >= 3) {
    status = 'drawRepetition';
    winner = 'draw';
  } else if (hasInsufficientMaterial(nextBoard)) {
    status = 'drawMaterial';
    winner = 'draw';
  }

  // Format Algebraic Notation
  let san = '';
  if (move.isCastle === 'K') {
    san = 'O-O';
  } else if (move.isCastle === 'Q') {
    san = 'O-O-O';
  } else {
    const pieceLetter = piece.type === 'p' ? '' : piece.type.toUpperCase();
    const capturePrefix = isCapture && piece.type === 'p' ? FILES[move.fromCol] : '';
    const captureMark = isCapture ? 'x' : '';
    const dest = toSquareName(move.toRow, move.toCol);
    const promo = move.promotion ? `=${move.promotion.toUpperCase()}` : '';
    san = `${pieceLetter}${capturePrefix}${captureMark}${dest}${promo}`;
  }
  if (status === 'checkmate') san += '#';
  else if (oppInCheck) san += '+';

  return {
    board: nextBoard,
    turn: opp,
    castling: nextCastling,
    enPassant: nextEp,
    halfmoveClock: nextHalfmove,
    fullmoveNumber: state.turn === 'b' ? state.fullmoveNumber + 1 : state.fullmoveNumber,
    positionCounts: nextCounts,
    history: [...state.history, san],
    capturedByWhite,
    capturedByBlack,
    lastMove: {
      fromRow: move.fromRow,
      fromCol: move.fromCol,
      toRow: move.toRow,
      toCol: move.toCol,
    },
    inCheck: oppInCheck,
    status,
    winner,
    clocksMs: state.clocksMs,
    unlimitedClock: state.unlimitedClock,
    turnId: state.turnId + 1,
  };
}

export function getMaterialAdvantage(board: ChessSquare[][]): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.type === 'k') continue;
      const val = PIECE_VALUES[p.type] / 100;
      score += p.color === 'w' ? val : -val;
    }
  }
  return Math.round(score);
}

// Fast Evaluation + Alpha-Beta Minimax Bot
function evaluateChessBoard(board: ChessSquare[][], perspective: PieceColor): number {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      let val = PIECE_VALUES[p.type];
      const pstRow = p.color === 'w' ? r : 7 - r;
      if (p.type === 'p') val += PAWN_PST[pstRow][c];
      else if (p.type === 'n') val += KNIGHT_PST[pstRow][c];
      else if (p.type === 'b' || p.type === 'q') {
        // Subtle center control bonus
        const centerDist = Math.abs(3.5 - r) + Math.abs(3.5 - c);
        val += Math.round((7 - centerDist) * 4);
      }
      score += p.color === perspective ? val : -val;
    }
  }
  return score;
}

function updateCastlingForSearch(
  castling: CastlingRights,
  piece: ChessPiece,
  move: ChessMove
): CastlingRights {
  const next = { ...castling };
  if (piece.type === 'k') {
    if (piece.color === 'w') { next.wK = false; next.wQ = false; }
    else { next.bK = false; next.bQ = false; }
  }
  if (move.fromRow === 7 && move.fromCol === 0) next.wQ = false;
  if (move.fromRow === 7 && move.fromCol === 7) next.wK = false;
  if (move.fromRow === 0 && move.fromCol === 0) next.bQ = false;
  if (move.fromRow === 0 && move.fromCol === 7) next.bK = false;
  return next;
}

function alphaBeta(
  board: ChessSquare[][],
  turn: PieceColor,
  castling: CastlingRights,
  ep: { row: number; col: number } | null,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  aiColor: PieceColor
): number {
  if (depth === 0) {
    return evaluateChessBoard(board, aiColor);
  }

  const moves = getLegalMovesForColor(board, turn, castling, ep);
  if (moves.length === 0) {
    const k = findKing(board, turn);
    const opp: PieceColor = turn === 'w' ? 'b' : 'w';
    const check = k ? isSquareAttacked(board, k.row, k.col, opp) : false;
    if (check) {
      return maximizing ? -50000 - depth : 50000 + depth;
    }
    return 0; // stalemate
  }

  // Order captures and promotions first for faster pruning
  moves.sort((a, b) => {
    const sa = (a.captured ? PIECE_VALUES[a.captured.type] : 0) + (a.promotion ? 800 : 0);
    const sb = (b.captured ? PIECE_VALUES[b.captured.type] : 0) + (b.promotion ? 800 : 0);
    return sb - sa;
  });

  const nextTurn: PieceColor = turn === 'w' ? 'b' : 'w';

  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const piece = board[m.fromRow][m.fromCol]!;
      const nextB = applyRawMove(board, m);
      const nextC = updateCastlingForSearch(castling, piece, m);
      const nextEp =
        piece.type === 'p' && Math.abs(m.toRow - m.fromRow) === 2
          ? { row: (m.fromRow + m.toRow) / 2, col: m.fromCol }
          : null;
      const val = alphaBeta(nextB, nextTurn, nextC, nextEp, depth - 1, alpha, beta, false, aiColor);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of moves) {
      const piece = board[m.fromRow][m.fromCol]!;
      const nextB = applyRawMove(board, m);
      const nextC = updateCastlingForSearch(castling, piece, m);
      const nextEp =
        piece.type === 'p' && Math.abs(m.toRow - m.fromRow) === 2
          ? { row: (m.fromRow + m.toRow) / 2, col: m.fromCol }
          : null;
      const val = alphaBeta(nextB, nextTurn, nextC, nextEp, depth - 1, alpha, beta, true, aiColor);
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

export function chooseAIChessMove(
  state: ChessState,
  difficulty: AIDifficulty
): ChessMove | null {
  const moves = getLegalMovesForColor(state.board, state.turn, state.castling, state.enPassant);
  if (moves.length === 0) return null;

  if (difficulty === 'easy') {
    const captures = moves.filter((m) => m.captured);
    if (captures.length > 0 && Math.random() < 0.65) {
      return captures[Math.floor(Math.random() * captures.length)];
    }
    return moves[Math.floor(Math.random() * moves.length)];
  }

  const depth = difficulty === 'hard' ? 3 : 2;
  const aiColor = state.turn;
  const opp: PieceColor = aiColor === 'w' ? 'b' : 'w';

  moves.sort((a, b) => {
    const sa = (a.captured ? PIECE_VALUES[a.captured.type] : 0) + (a.promotion ? 800 : 0);
    const sb = (b.captured ? PIECE_VALUES[b.captured.type] : 0) + (b.promotion ? 800 : 0);
    return sb - sa;
  });

  let bestScore = -Infinity;
  let bestMoves: ChessMove[] = [];

  for (const m of moves) {
    const piece = state.board[m.fromRow][m.fromCol]!;
    const nextB = applyRawMove(state.board, m);
    const nextC = updateCastlingForSearch(state.castling, piece, m);
    const nextEp =
      piece.type === 'p' && Math.abs(m.toRow - m.fromRow) === 2
        ? { row: (m.fromRow + m.toRow) / 2, col: m.fromCol }
        : null;
    const score = alphaBeta(nextB, opp, nextC, nextEp, depth - 1, -Infinity, Infinity, false, aiColor);

    if (score > bestScore) {
      bestScore = score;
      bestMoves = [m];
    } else if (score === bestScore) {
      bestMoves.push(m);
    }
  }

  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}
