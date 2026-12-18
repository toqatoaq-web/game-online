import { KoutchinaMode } from '../../types/game';

export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';
export type Rank =
  | 'A'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K';

export interface PlayingCard {
  id: string;
  suit: Suit;
  rank: Rank;
}

export type KoutchinaDeckId =
  | 'sovereignNavy'
  | 'cyberpunk'
  | 'darkFantasy'
  | 'pharaonic'
  | 'luxuryNoir'
  | 'emeraldSunburst';

export interface KoutchinaModeMeta {
  id: KoutchinaMode;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  supportsFourPlayers?: boolean;
}

export const KOUTCHINA_MODES: KoutchinaModeMeta[] = [
  {
    id: 'basra',
    titleAr: 'البصرة',
    titleEn: 'Basra',
    subtitleAr: 'التقاط الأرقام · الكوم 7♦ · البصرة +10',
  },
  {
    id: 'shayeb',
    titleAr: 'الشايب',
    titleEn: 'El-Shayeb',
    subtitleAr: 'اسحب وارمي الجوز · اهرب من الشايب Q♠',
  },
  {
    id: 'trenteEtUn',
    titleAr: '31 (واحد وتلاتين)',
    titleEn: '31',
    subtitleAr: 'اجمع أعلى مجموع في لون واحد · قفل عند الثقة',
  },
  {
    id: 'komy',
    titleAr: 'الكومي',
    titleEn: 'El-Komy (Rummy)',
    subtitleAr: 'انزل مجموعات وسيريا وارشق على الطاولة',
  },
  {
    id: 'estimation',
    titleAr: 'الاستيميشن',
    titleEn: 'Estimation',
    subtitleAr: 'توقع اللطات (المجموع ≠ 13) واختيار الأتو',
    supportsFourPlayers: true,
  },
];

export interface BasraPopup {
  id: number;
  text: string;
  seat: number;
}

export interface BasraSubState {
  stock: PlayingCard[];
  tableCards: PlayingCard[];
  hands: PlayingCard[][];
  capturedCount: number[];
  basras: number[];
  roundScores: number[];
  lastCapturerSeat: number | null;
  dealIndex: number;
  lastPopup?: BasraPopup;
}

export interface ShayebSubState {
  hands: PlayingCard[][];
  discardedPairs: number[];
  loserSeat: number | null;
}

export interface TrenteEtUnSubState {
  stock: PlayingCard[];
  discardPile: PlayingCard[];
  hands: PlayingCard[][];
  hasDrawn: boolean;
  knockerSeat: number | null;
  handTotals: number[];
}

export interface KomyMeld {
  id: string;
  ownerSeat: number;
  kind: 'set' | 'run';
  cards: PlayingCard[];
}

export interface KomySubState {
  stock: PlayingCard[];
  discardPile: PlayingCard[];
  hands: PlayingCard[][];
  melds: KomyMeld[];
  hasDrawn: boolean;
  deadwoodScores: number[];
}

export interface EstimationTrickEntry {
  seat: number;
  card: PlayingCard;
}

export interface EstimationSubState {
  hands: PlayingCard[][];
  bids: Array<number | null>;
  preferredTrumps: Array<Suit | null>;
  bidTurn: number;
  highestBid: number;
  callerSeat: number | null;
  trumpSuit: Suit | null;
  currentTrick: EstimationTrickEntry[];
  leadSuit: Suit | null;
  tricksWon: number[];
  scores: number[];
  trickNumber: number;
}

export interface KoutchinaState {
  mode: KoutchinaMode;
  playerCount: number;
  seatNames: string[];
  currentSeat: number;
  turnId: number;
  phase: 'bidding' | 'playing' | 'gameover';
  lastAction: string;
  winnerText: string | null;
  winnerSeats: number[];
  basra?: BasraSubState;
  shayeb?: ShayebSubState;
  trenteEtUn?: TrenteEtUnSubState;
  komy?: KomySubState;
  estimation?: EstimationSubState;
  matchId?: string;
}
