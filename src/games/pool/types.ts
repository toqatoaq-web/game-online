export type BallGroup = 'solids' | 'stripes' | null;
export type FeltTheme = 'emerald' | 'tournamentBlue';

export type CueArtVariant =
  | 'royal-monarch'
  | 'dragons-breath'
  | 'cyber-phantom'
  | 'golden-pharaoh'
  | 'glacier-frost'
  | 'steampunk-chrono'
  | 'emerald-celtic'
  | 'archangel'
  | 'crimson-racer'
  | 'tiger-imperial';

export interface CueStickSpec {
  id: CueArtVariant;
  name: string;
  subtitle: string;
  powerMultiplier: number; // 0.94 - 1.20
  aimLength: number; // 1.20 - 2.35
  spinControl: number; // 0.85 - 1.38
  shotTimerSec: number; // 28 - 46
  shaftColor: string;
  buttColor: string;
  wrapColor: string;
  accentColor: string;
  isCarbonShaft?: boolean;
  unlockRequirementText: string;
  requiredBalls: number;
  requiredWins: number;
}

export interface PoolBall {
  id: number; // 0 = cue ball, 1..7 solids, 8 = 8-ball, 9..15 stripes
  x: number; // logical table coords: 0..1000
  y: number; // logical table coords: 0..500
  vx: number;
  vy: number;
  pocketed: boolean;
  spinAngle: number; // cumulative roll radians
  rollHeading: number; // last movement direction in radians
}

export interface PocketDropAnim {
  ballId: number;
  startX: number;
  startY: number;
  pocketX: number;
  pocketY: number;
  spinAngle: number;
  rollHeading: number;
  progress: number; // 0..1
}

export interface SpinOffset {
  x: number; // -1..1 (left/right English)
  y: number; // -1..1 (top/back spin: +y = topspin, -y = draw/backspin)
}

export interface ShotRecord {
  firstHitBallId: number | null;
  pocketedBallIds: number[];
  railTouchedAfterHit: boolean;
  cuePocketed: boolean;
}

export interface PoolMatchState {
  balls: PoolBall[];
  currentPlayer: 0 | 1;
  playerGroups: [BallGroup, BallGroup];
  isBreakShot: boolean;
  ballInHand: boolean;
  foulReason: string | null;
  winner: 0 | 1 | null;
  winReason: string | null;
  lastMessage: string;
  calledPocket: number | null; // 0..5 for 8-ball pocket call
  turnId: number;
  matchId?: string;
}

export interface PoolCareerStats {
  ballsPocketed: number;
  wins: number;
}
