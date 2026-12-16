export type GameId =
  | 'pool'
  | 'tawla31'
  | 'tawlaRegular'
  | 'ludo'
  | 'domino'
  | 'chess';

export type PlayMode = 'ai' | 'local' | 'online';
export type AIDifficulty = 'easy' | 'medium' | 'hard';

export type LudoVariant = '2p' | '4p' | '2v2';
export type DominoRuleset = 'allFives' | 'draw' | 'block';
export type ChessTimeControl = 'blitz3' | 'rapid10' | 'unlimited';

export interface GameLaunchConfig {
  gameId: GameId;
  mode: PlayMode;
  difficulty: AIDifficulty;
  playerCount: number;
  playerNames: string[];
  ludoVariant?: LudoVariant;
  dominoRuleset?: DominoRuleset;
  dominoTarget?: number;
  chessTimeControl?: ChessTimeControl;
  roomCode?: string;
  localPlayerIndex?: number;
  isHost?: boolean;
}

export interface RoomPlayer {
  id: string;
  name: string;
  seatIndex: number;
  connected: boolean;
  lastSeen: number;
  disconnectedAt?: number | null;
  wantsRematch?: boolean;
  avatar?: string;
}

export interface RoomReaction {
  id: string;
  senderName: string;
  emoji: string;
  text?: string;
  timestamp: number;
}

export interface RoomMeta {
  code: string;
  gameId: GameId;
  hasPassword: boolean;
  passwordHash?: string;
  hostId: string;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  gameConfig: Partial<GameLaunchConfig>;
  rematchCount?: number;
  createdAt: number;
  updatedAt: number;
}

export interface RoomData<TState = unknown> {
  code: string;
  gameId: GameId;
  passwordHash?: string;
  hasPassword: boolean;
  hostId: string;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'finished';
  meta?: RoomMeta;
  players: Record<string, RoomPlayer>;
  gameConfig: Partial<GameLaunchConfig>;
  gameState: TState | null;
  turnStartedAt: number;
  turnTimestamp?: number;
  lastAction?: string;
  reactions: RoomReaction[];
  chatReactions?: RoomReaction[];
  rematchCount?: number;
  createdAt: number;
  updatedAt: number;
}

export interface GameCatalogItem {
  id: GameId;
  title: string;
  arabicSubtitle?: string;
  tagline: string;
  playersLabel: string;
  landscapeRecommended: boolean;
  coverImage: string;
  accentColor: string;
}
