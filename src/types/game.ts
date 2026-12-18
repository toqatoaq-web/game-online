export type GameId =
  | 'pool'
  | 'tawla31'
  | 'koutchina'
  | 'ludo'
  | 'domino'
  | 'chess';

export type PlayMode = 'ai' | 'local' | 'online';
export type AIDifficulty = 'easy' | 'medium' | 'hard';

export type LudoVariant = '2p' | '4p' | '2v2';
export type DominoRuleset = 'allFives' | 'draw' | 'block';
export type ChessTimeControl = 'blitz3' | 'rapid10' | 'unlimited';
export type KoutchinaMode = 'basra' | 'shayeb' | 'trenteEtUn' | 'komy' | 'estimation';

export type VoiceTauntId = 'laugh' | 'angry' | 'tease' | 'clap' | 'shock';

export interface RoomSocialEvent {
  id: string;
  senderId: string;
  senderName: string;
  type: 'chat' | 'emoji' | 'taunt';
  text?: string;
  emoji?: string;
  tauntId?: VoiceTauntId;
  timestamp: number;
}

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
  koutchinaMode?: KoutchinaMode;
  roomCode?: string;
  matchId?: string;
  localPlayerIndex?: number;
  isHost?: boolean;
  isSpectator?: boolean;
  tournamentCode?: string;
  tournamentMatchId?: string;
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
  titleLabel?: string;
}

export interface RoomSpectator {
  id: string;
  name: string;
  joinedAt: number;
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
  matchId?: string;
  winner?: number | string | null;
  endReason?: string | null;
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
  matchId?: string;
  winner?: number | string | null;
  endReason?: string | null;
  meta?: RoomMeta;
  players: Record<string, RoomPlayer>;
  spectators?: Record<string, RoomSpectator>;
  gameConfig: Partial<GameLaunchConfig>;
  gameState: TState | null;
  turnStartedAt: number;
  turnTimestamp?: number;
  lastAction?: string;
  reactions: RoomReaction[];
  chatReactions?: RoomReaction[];
  socialEvents?: RoomSocialEvent[];
  rematchCount?: number;
  createdAt: number;
  updatedAt: number;
}

export type TournamentSize = 4 | 8;

export interface TournamentParticipant {
  id: string;
  name: string;
  avatar: string;
  seed: number;
  connected: boolean;
  joinedAt: number;
}

export interface TournamentMatch {
  matchId: string;
  roundIndex: number;
  slotIndex: number;
  p0Id: string | null;
  p1Id: string | null;
  roomCode: string | null;
  winnerId: string | null;
  status: 'pending' | 'ready' | 'playing' | 'finished';
}

export interface TournamentData {
  code: string;
  gameId: GameId;
  size: TournamentSize;
  hasPassword: boolean;
  passwordHash?: string;
  hostId: string;
  status: 'waiting' | 'active' | 'finished';
  gameConfig: Partial<GameLaunchConfig>;
  participants: Record<string, TournamentParticipant>;
  matches: Record<string, TournamentMatch>;
  championId: string | null;
  championRewardClaimed?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface DailyQuest {
  id: string;
  titleAr: string;
  target: number;
  progress: number;
  rewardCoins: number;
  rewardXp: number;
  claimed: boolean;
  kind: 'win_game' | 'basra_or_round' | 'play_matches';
  gameId?: GameId;
}

export interface TitleBadge {
  id: string;
  titleAr: string;
  requirementAr: string;
  icon: string;
}

export interface RecentOpponent {
  playerId: string;
  nickname: string;
  avatar: string;
  gameId: GameId;
  lastPlayedAt: number;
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
