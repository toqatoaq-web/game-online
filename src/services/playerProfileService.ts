import { get, limitToLast, onValue, orderByChild, query, ref, set, Unsubscribe } from 'firebase/database';
import { DailyQuest, GameId, RecentOpponent, RoomPlayer, TitleBadge } from '../types/game';
import {
  CUE_ARMORY,
  isCueUnlocked,
  loadEquippedCueId,
  loadPoolCareerStats,
  saveEquippedCueId,
  savePoolCareerStats,
} from '../games/pool/cueArmory';
import {
  getFirebaseDb,
  getPersistentPlayerId,
  isFirebaseConnected,
  resetPersistentPlayerId,
} from './roomService';
import { ensureServerBackendChecked, isServerBackendConnected, serverApiJson } from './serverRealtimeClient';

export const XP_PER_LEVEL = 250;
export const XP_WIN_REWARD = 100;
export const XP_MATCH_REWARD = 35;
export const COINS_STARTING_BALANCE = 500;
export const COINS_WIN_REWARD = 75;
export const COINS_MATCH_REWARD = 20;
export const DAILY_REWARD_SCHEDULE = [100000, 200000, 500000, 1000000] as const;

export interface CharacterAvatarDef {
  id: string;
  nameAr: string;
  nameEn: string;
  imageUrl: string;
}

export const CHARACTER_AVATARS: readonly CharacterAvatarDef[] = [
  { id: 'tawla_master', nameAr: 'أستاذ الطاولة', nameEn: 'Tawla Master', imageUrl: '/avatars/tawla_master.webp' },
  { id: 'pool_pro', nameAr: 'قناص البلياردو', nameEn: 'Pool Pro', imageUrl: '/avatars/pool_pro.webp' },
  { id: 'pharaoh_queen', nameAr: 'الملكة الفرعونية', nameEn: 'Pharaoh Queen', imageUrl: '/avatars/pharaoh_queen.webp' },
  { id: 'card_shark', nameAr: 'مخادع الكوتشينة', nameEn: 'Card Shark', imageUrl: '/avatars/card_shark.webp' },
  { id: 'grandmaster', nameAr: 'أستاذة الشطرنج', nameEn: 'Grandmaster', imageUrl: '/avatars/grandmaster.webp' },
  { id: 'ludo_star', nameAr: 'نجمة الليدو', nameEn: 'Ludo Star', imageUrl: '/avatars/ludo_star.webp' },
  { id: 'domino_king', nameAr: 'ملك الدومينو', nameEn: 'Domino King', imageUrl: '/avatars/domino_king.webp' },
  { id: 'cyber_cue', nameAr: 'لاعبة البلياردو السيبرانية', nameEn: 'Cyber Cue', imageUrl: '/avatars/cyber_cue.webp' },
  { id: 'royal_sultan', nameAr: 'السلطان الملكي', nameEn: 'Royal Sultan', imageUrl: '/avatars/royal_sultan.webp' },
  { id: 'strategist', nameAr: 'المخطط الذكي', nameEn: 'Strategist', imageUrl: '/avatars/strategist.webp' },
  { id: 'card_queen', nameAr: 'ملكة الكوتشينة', nameEn: 'Card Queen', imageUrl: '/avatars/card_queen.webp' },
  { id: 'backgammon_pro', nameAr: 'محترف الطاولة 31', nameEn: 'Backgammon Pro', imageUrl: '/avatars/backgammon_pro.webp' },
] as const;

export const DEFAULT_AVATAR_ID = 'tawla_master';

const CHARACTER_AVATAR_MAP = new Map<string, CharacterAvatarDef>(
  CHARACTER_AVATARS.map((a) => [a.id, a])
);

export function getCharacterAvatarById(avatar?: string | null): CharacterAvatarDef | null {
  if (!avatar || typeof avatar !== 'string') return null;
  return CHARACTER_AVATAR_MAP.get(avatar.trim()) ?? null;
}

export const PLAYER_AVATARS = ['👑', '🦁', '🦅', '💎', '♟️', '🎱', '🎲', '🌙'] as const;

const PROFILE_STORAGE_KEY = 'majlis_player_profile_v1';
const TAWLA31_ACTIVE_BOARD_KEY = 'majlis_tawla31_active_board_theme_v1';
const LUDO_ACTIVE_BOARD_KEY = 'ludo_selected_board';
const RECENT_OPPONENTS_KEY = 'majlis_recent_opponents_v1';

export const TITLE_BADGES: TitleBadge[] = [
  { id: 'tawla-king', titleAr: 'ملك الطاولة', requirementAr: 'فُز بمباراة في طاولة ٣١', icon: '🎲' },
  { id: 'pool-sniper', titleAr: 'قناص البلياردو', requirementAr: 'فُز بمباراة في البلياردو', icon: '🎱' },
  { id: 'koutchina-master', titleAr: 'أستاذ الكوتشينة', requirementAr: 'فُز بمباراة في الكوتشينة', icon: '🃏' },
  { id: 'chess-grandmaster', titleAr: 'جراند ماستر الشطرنج', requirementAr: 'فُز بمباراة في الشطرنج', icon: '♟️' },
  { id: 'domino-boss', titleAr: 'زعيم الدومينو', requirementAr: 'فُز بمباراة في الدومينو', icon: '🁣' },
  { id: 'ludo-legend', titleAr: 'أسطورة الليدو', requirementAr: 'فُز بمباراة في الليدو', icon: '🎯' },
  { id: 'majlis-champion', titleAr: 'بطل المجلس', requirementAr: 'حقق 5 انتصارات في أي لعبة', icon: '👑' },
];

export const DEFAULT_FREE_ITEMS: string[] = [
  // First 2 Pool cues free
  'cue:royal-monarch',
  'cue:dragons-breath',
  // First 2 Tawla 31 boards free
  'tawla31:roseMarble',
  'tawla31:lapisBlue',
  // First 2 Ludo boards free
  'ludo:classic',
  'ludo:pharaoh',
  // First 2 Koutchina decks free
  'koutchina:sovereignNavy',
  'koutchina:cyberpunk',
];

export const COSMETIC_PRICES: Record<string, number> = {
  // Pool Cues (3..10)
  'cue:cyber-phantom': 150,
  'cue:golden-pharaoh': 200,
  'cue:glacier-frost': 250,
  'cue:steampunk-chrono': 300,
  'cue:emerald-celtic': 350,
  'cue:archangel': 400,
  'cue:crimson-racer': 450,
  'cue:tiger-imperial': 600,
  // Tawla 31 Boards (3..5)
  'tawla31:emeraldMarble': 200,
  'tawla31:walnut': 250,
  'tawla31:rosewood': 300,
  // Ludo Boards (3..4)
  'ludo:jewel': 250,
  'ludo:steampunk': 350,
  // Koutchina Card Decks (3..6)
  'koutchina:darkFantasy': 200,
  'koutchina:pharaonic': 300,
  'koutchina:luxuryNoir': 400,
  'koutchina:emeraldSunburst': 500,
};

export const DEFAULT_UNLOCKED_BOARDS: string[] = [
  'tawla31:roseMarble',
  'tawla31:lapisBlue',
  'ludo:classic',
  'ludo:pharaoh',
];

export interface PlayerProfile {
  playerId: string;
  nickname: string;
  avatar: string;
  xp: number;
  level: number;
  coins: number;
  winStreak: number;
  bestWinStreak: number;
  dailyStreak: number;
  lastDailyClaim: string;
  totalWins: number;
  totalMatches: number;
  gameWins: Record<GameId, number>;
  poolBallsPocketed: number;
  poolWins: number;
  unlockedCues: string[];
  unlockedBoards: string[];
  unlockedItems: string[];
  equippedCueId: string;
  selectedTawla31Board: string;
  selectedLudoBoard: string;
  unlockedTitles: string[];
  equippedTitleId: string;
  dailyQuestsDate: string;
  dailyQuests: DailyQuest[];
  claimedTournamentCodes?: string[];
  updatedAt: number;
}

export interface LeaderboardEntry {
  playerId: string;
  nickname: string;
  avatar: string;
  xp: number;
  level: number;
  totalWins: number;
  coins: number;
}

export interface XpAwardEventDetail {
  gameId: GameId;
  won: boolean;
  gainedXp: number;
  gainedCoins: number;
  previousLevel: number;
  newLevel: number;
  leveledUp: boolean;
  profile: PlayerProfile;
}

const EMPTY_GAME_WINS = (): Record<GameId, number> => ({
  pool: 0,
  tawla31: 0,
  koutchina: 0,
  ludo: 0,
  domino: 0,
  chess: 0,
});

function normalizeGameWins(raw: unknown): Record<GameId, number> {
  const base = EMPTY_GAME_WINS();
  if (!raw || typeof raw !== 'object') return base;
  const rec = raw as Record<string, unknown>;
  (['pool', 'tawla31', 'koutchina', 'ludo', 'domino', 'chess'] as GameId[]).forEach((g) => {
    base[g] = Math.max(0, Math.floor(Number(rec[g]) || 0));
  });
  return base;
}

export function calculateLevel(xp: number): number {
  return Math.floor(Math.max(0, Number(xp) || 0) / XP_PER_LEVEL) + 1;
}

export function getLevelProgress(xp: number): {
  level: number;
  currentLevelXp: number;
  xpForNextLevel: number;
  progressPct: number;
} {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  const level = calculateLevel(safeXp);
  const currentLevelXp = safeXp % XP_PER_LEVEL;
  return {
    level,
    currentLevelXp,
    xpForNextLevel: XP_PER_LEVEL,
    progressPct: Math.min(100, Math.round((currentLevelXp / XP_PER_LEVEL) * 100)),
  };
}

function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayDateKey(): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - 1);
  return getLocalDateKey(dt);
}

const ROTATING_WIN_GAMES: Array<{ id: GameId; titleAr: string }> = [
  { id: 'tawla31', titleAr: 'فُز في طاولة ٣١ اليوم' },
  { id: 'pool', titleAr: 'فُز في مباراة بلياردو اليوم' },
  { id: 'ludo', titleAr: 'فُز في مباراة ليدو اليوم' },
  { id: 'domino', titleAr: 'فُز في مباراة دومينو اليوم' },
  { id: 'chess', titleAr: 'فُز في مباراة شطرنج اليوم' },
];

export function generateDailyQuestsForDate(dateKey = getLocalDateKey()): DailyQuest[] {
  const seedNum = dateKey
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const picked = ROTATING_WIN_GAMES[seedNum % ROTATING_WIN_GAMES.length];
  return [
    {
      id: `q_win_${picked.id}`,
      titleAr: picked.titleAr,
      target: 1,
      progress: 0,
      rewardCoins: 120,
      rewardXp: 80,
      claimed: false,
      kind: 'win_game',
      gameId: picked.id,
    },
    {
      id: 'q_basra_or_round',
      titleAr: 'حقق بَصرة في الكوتشينة أو فُز في الكوتشينة',
      target: 1,
      progress: 0,
      rewardCoins: 140,
      rewardXp: 90,
      claimed: false,
      kind: 'basra_or_round',
      gameId: 'koutchina',
    },
    {
      id: 'q_play_3',
      titleAr: 'أكمل ٣ مباريات في أي لعبة',
      target: 3,
      progress: 0,
      rewardCoins: 160,
      rewardXp: 110,
      claimed: false,
      kind: 'play_matches',
    },
  ];
}

export function computeUnlockedTitles(
  gameWins: Record<GameId, number>,
  totalWins: number,
  existing: string[] = []
): string[] {
  const set = new Set<string>(existing);
  if ((gameWins.tawla31 || 0) >= 1) set.add('tawla-king');
  if ((gameWins.pool || 0) >= 1) set.add('pool-sniper');
  if ((gameWins.koutchina || 0) >= 1) set.add('koutchina-master');
  if ((gameWins.chess || 0) >= 1) set.add('chess-grandmaster');
  if ((gameWins.domino || 0) >= 1) set.add('domino-boss');
  if ((gameWins.ludo || 0) >= 1) set.add('ludo-legend');
  if (totalWins >= 5) set.add('majlis-champion');
  return Array.from(set);
}

export function getEquippedTitleBadge(profile: PlayerProfile): TitleBadge | null {
  if (!profile.equippedTitleId) return null;
  return TITLE_BADGES.find((b) => b.id === profile.equippedTitleId) || null;
}

export function getEquippedTitleLabel(profile: PlayerProfile): string {
  const badge = getEquippedTitleBadge(profile);
  return badge ? `${badge.icon} ${badge.titleAr}` : '';
}

export function getDailyRewardStatus(profile: PlayerProfile): {
  canClaim: boolean;
  nextStreak: number;
  rewardCoins: number;
  schedule: readonly number[];
} {
  const today = getLocalDateKey();
  const yesterday = getYesterdayDateKey();
  const canClaim = profile.lastDailyClaim !== today;
  const continued = profile.lastDailyClaim === yesterday;
  const nextStreak = canClaim
    ? continued
      ? (profile.dailyStreak || 0) + 1
      : 1
    : profile.dailyStreak || 1;
  const rewardCoins =
    DAILY_REWARD_SCHEDULE[Math.min(DAILY_REWARD_SCHEDULE.length - 1, Math.max(0, nextStreak - 1))];
  return {
    canClaim,
    nextStreak,
    rewardCoins,
    schedule: DAILY_REWARD_SCHEDULE,
  };
}

function safeReadLocalStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeWriteLocalStorage(key: string, val: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, val);
    }
  } catch {
    // ignore quota errors
  }
}

function collectCurrentUnlockedCues(ballsPocketed: number, wins: number): string[] {
  const stats = { ballsPocketed, wins };
  return CUE_ARMORY.filter((cue) => isCueUnlocked(cue, stats)).map((cue) => cue.id);
}

function collectCurrentBoards(): {
  unlockedBoards: string[];
  selectedTawla31Board: string;
  selectedLudoBoard: string;
} {
  const tawlaBoard = safeReadLocalStorage(TAWLA31_ACTIVE_BOARD_KEY) || 'roseMarble';
  const ludoBoard = safeReadLocalStorage(LUDO_ACTIVE_BOARD_KEY) || 'pharaoh';
  const setBoards = new Set<string>(DEFAULT_UNLOCKED_BOARDS);
  return {
    unlockedBoards: Array.from(setBoards),
    selectedTawla31Board: tawlaBoard,
    selectedLudoBoard: ludoBoard,
  };
}

function createDefaultProfile(playerId: string): PlayerProfile {
  const poolStats = loadPoolCareerStats();
  const equippedCueId = loadEquippedCueId(poolStats);
  const boards = collectCurrentBoards();
  const unlockedCues = collectCurrentUnlockedCues(poolStats.ballsPocketed, poolStats.wins);
  const unlockedItems = Array.from(
    new Set([
      ...DEFAULT_FREE_ITEMS,
      ...unlockedCues.map((id) => `cue:${id}`),
      ...boards.unlockedBoards,
    ])
  );
  const gw = EMPTY_GAME_WINS();
  gw.pool = poolStats.wins;

  return {
    playerId,
    nickname: 'Player 1',
    avatar: DEFAULT_AVATAR_ID,
    xp: 0,
    level: 1,
    coins: COINS_STARTING_BALANCE,
    winStreak: 0,
    bestWinStreak: 0,
    dailyStreak: 0,
    lastDailyClaim: '',
    totalWins: poolStats.wins,
    totalMatches: poolStats.wins,
    gameWins: gw,
    poolBallsPocketed: poolStats.ballsPocketed,
    poolWins: poolStats.wins,
    unlockedCues,
    unlockedBoards: boards.unlockedBoards,
    unlockedItems,
    equippedCueId,
    selectedTawla31Board: boards.selectedTawla31Board,
    selectedLudoBoard: boards.selectedLudoBoard,
    unlockedTitles: computeUnlockedTitles(gw, poolStats.wins),
    equippedTitleId: '',
    dailyQuestsDate: getLocalDateKey(),
    dailyQuests: generateDailyQuestsForDate(),
    claimedTournamentCodes: [],
    updatedAt: Date.now(),
  };
}

export function normalizePlayerProfile(
  raw: Partial<PlayerProfile> | null | undefined,
  fallbackId: string
): PlayerProfile {
  const base = createDefaultProfile(fallbackId);
  if (!raw) return base;
  const xp = Math.max(0, Math.floor(Number(raw.xp) || 0));
  const poolBallsPocketed = Math.max(base.poolBallsPocketed, Number(raw.poolBallsPocketed) || 0);
  const poolWins = Math.max(base.poolWins, Number(raw.poolWins) || 0);
  const unlockedCues = Array.from(
    new Set([
      ...base.unlockedCues,
      ...(Array.isArray(raw.unlockedCues) ? raw.unlockedCues : []),
      ...collectCurrentUnlockedCues(poolBallsPocketed, poolWins),
    ])
  );
  const unlockedBoards = Array.from(
    new Set([
      ...base.unlockedBoards,
      ...(Array.isArray(raw.unlockedBoards) ? raw.unlockedBoards : []),
    ])
  );
  const unlockedItems = Array.from(
    new Set([
      ...DEFAULT_FREE_ITEMS,
      ...(Array.isArray(raw.unlockedItems) ? raw.unlockedItems : []),
      ...unlockedCues.map((id) => `cue:${id}`),
      ...unlockedBoards,
    ])
  );
  const gameWins = normalizeGameWins(raw.gameWins);
  gameWins.pool = Math.max(gameWins.pool, poolWins);
  const totalWins = Math.max(0, Number(raw.totalWins) || 0, poolWins);
  const totalMatches = Math.max(totalWins, Number(raw.totalMatches) || 0);
  const coins =
    typeof raw.coins === 'number' && Number.isFinite(raw.coins)
      ? Math.max(0, Math.floor(raw.coins))
      : COINS_STARTING_BALANCE;
  const winStreak = Math.max(0, Math.floor(Number(raw.winStreak) || 0));
  const bestWinStreak = Math.max(winStreak, Math.floor(Number(raw.bestWinStreak) || 0));
  const dailyStreak = Math.max(0, Math.floor(Number(raw.dailyStreak) || 0));

  return {
    playerId: raw.playerId || fallbackId,
    nickname:
      typeof raw.nickname === 'string' && raw.nickname.trim()
        ? raw.nickname.trim().slice(0, 18)
        : base.nickname,
    avatar: typeof raw.avatar === 'string' && raw.avatar.trim() ? raw.avatar : base.avatar,
    xp,
    level: calculateLevel(xp),
    coins,
    winStreak,
    bestWinStreak,
    dailyStreak,
    lastDailyClaim: typeof raw.lastDailyClaim === 'string' ? raw.lastDailyClaim : '',
    totalWins,
    totalMatches,
    gameWins,
    poolBallsPocketed,
    poolWins,
    unlockedCues,
    unlockedBoards,
    unlockedItems,
    equippedCueId:
      typeof raw.equippedCueId === 'string' && raw.equippedCueId
        ? raw.equippedCueId
        : base.equippedCueId,
    selectedTawla31Board:
      typeof raw.selectedTawla31Board === 'string' && raw.selectedTawla31Board
        ? raw.selectedTawla31Board
        : base.selectedTawla31Board,
    selectedLudoBoard:
      typeof raw.selectedLudoBoard === 'string' && raw.selectedLudoBoard
        ? raw.selectedLudoBoard
        : base.selectedLudoBoard,
    unlockedTitles: computeUnlockedTitles(
      gameWins,
      totalWins,
      Array.isArray(raw.unlockedTitles) ? raw.unlockedTitles : []
    ),
    equippedTitleId:
      typeof raw.equippedTitleId === 'string' ? raw.equippedTitleId : '',
    dailyQuestsDate:
      raw.dailyQuestsDate === getLocalDateKey() ? raw.dailyQuestsDate : getLocalDateKey(),
    dailyQuests:
      raw.dailyQuestsDate === getLocalDateKey() && Array.isArray(raw.dailyQuests) && raw.dailyQuests.length === 3
        ? raw.dailyQuests
        : generateDailyQuestsForDate(),
    claimedTournamentCodes: Array.isArray(raw.claimedTournamentCodes)
      ? raw.claimedTournamentCodes
      : [],
    updatedAt: Number(raw.updatedAt) || base.updatedAt,
  };
}

export function mergePlayerProfiles(
  local: PlayerProfile,
  remote: Partial<PlayerProfile> | null | undefined
): PlayerProfile {
  if (!remote) return local;
  const normRemote = normalizePlayerProfile(remote, local.playerId);
  const xp = Math.max(local.xp, normRemote.xp);
  const poolBallsPocketed = Math.max(local.poolBallsPocketed, normRemote.poolBallsPocketed);
  const poolWins = Math.max(local.poolWins, normRemote.poolWins);
  const totalWins = Math.max(local.totalWins, normRemote.totalWins, poolWins);
  const totalMatches = Math.max(local.totalMatches, normRemote.totalMatches, totalWins);
  const remoteIsNewer = normRemote.updatedAt > local.updatedAt;

  const nickname =
    remoteIsNewer && normRemote.nickname !== 'Player 1'
      ? normRemote.nickname
      : local.nickname !== 'Player 1'
      ? local.nickname
      : normRemote.nickname;

  const avatar = remoteIsNewer ? normRemote.avatar : local.avatar;
  const coins = remoteIsNewer ? normRemote.coins : local.coins;
  const winStreak = remoteIsNewer ? normRemote.winStreak : local.winStreak;
  const bestWinStreak = Math.max(local.bestWinStreak, normRemote.bestWinStreak, winStreak);
  const claimRemoteNewer = normRemote.lastDailyClaim > local.lastDailyClaim;
  const lastDailyClaim = claimRemoteNewer ? normRemote.lastDailyClaim : local.lastDailyClaim;
  const dailyStreak = claimRemoteNewer ? normRemote.dailyStreak : local.dailyStreak;

  const gameWins = EMPTY_GAME_WINS();
  (['pool', 'tawla31', 'koutchina', 'ludo', 'domino', 'chess'] as GameId[]).forEach((g) => {
    gameWins[g] = Math.max(local.gameWins[g] || 0, normRemote.gameWins[g] || 0);
  });

  const unlockedCues = Array.from(
    new Set([
      ...local.unlockedCues,
      ...normRemote.unlockedCues,
      ...collectCurrentUnlockedCues(poolBallsPocketed, poolWins),
    ])
  );
  const unlockedBoards = Array.from(new Set([...local.unlockedBoards, ...normRemote.unlockedBoards]));
  const unlockedItems = Array.from(
    new Set([
      ...DEFAULT_FREE_ITEMS,
      ...local.unlockedItems,
      ...normRemote.unlockedItems,
      ...unlockedCues.map((id) => `cue:${id}`),
      ...unlockedBoards,
    ])
  );

  return {
    playerId: local.playerId,
    nickname,
    avatar,
    xp,
    level: calculateLevel(xp),
    coins,
    winStreak,
    bestWinStreak,
    dailyStreak,
    lastDailyClaim,
    totalWins,
    totalMatches,
    gameWins,
    poolBallsPocketed,
    poolWins,
    unlockedCues,
    unlockedBoards,
    unlockedItems,
    equippedCueId: remoteIsNewer ? normRemote.equippedCueId : local.equippedCueId,
    selectedTawla31Board: remoteIsNewer ? normRemote.selectedTawla31Board : local.selectedTawla31Board,
    selectedLudoBoard: remoteIsNewer ? normRemote.selectedLudoBoard : local.selectedLudoBoard,
    unlockedTitles: computeUnlockedTitles(gameWins, totalWins, [
      ...local.unlockedTitles,
      ...normRemote.unlockedTitles,
    ]),
    equippedTitleId: remoteIsNewer ? normRemote.equippedTitleId : local.equippedTitleId,
    dailyQuestsDate: getLocalDateKey(),
    dailyQuests:
      local.dailyQuestsDate === getLocalDateKey()
        ? local.dailyQuests
        : normRemote.dailyQuestsDate === getLocalDateKey()
        ? normRemote.dailyQuests
        : generateDailyQuestsForDate(),
    claimedTournamentCodes: Array.from(
      new Set([
        ...(local.claimedTournamentCodes || []),
        ...(normRemote.claimedTournamentCodes || []),
      ])
    ),
    updatedAt: Math.max(local.updatedAt, normRemote.updatedAt),
  };
}

function hydrateLocalGameStoresFromProfile(profile: PlayerProfile): void {
  const curPool = loadPoolCareerStats();
  if (
    profile.poolBallsPocketed > curPool.ballsPocketed ||
    profile.poolWins > curPool.wins
  ) {
    savePoolCareerStats({
      ballsPocketed: Math.max(curPool.ballsPocketed, profile.poolBallsPocketed),
      wins: Math.max(curPool.wins, profile.poolWins),
    });
  }
  if (!safeReadLocalStorage('majlis_pool_equipped_cue_v2') && profile.equippedCueId) {
    saveEquippedCueId(profile.equippedCueId);
  }
  if (!safeReadLocalStorage(TAWLA31_ACTIVE_BOARD_KEY) && profile.selectedTawla31Board) {
    safeWriteLocalStorage(TAWLA31_ACTIVE_BOARD_KEY, profile.selectedTawla31Board);
  }
  if (!safeReadLocalStorage(LUDO_ACTIVE_BOARD_KEY) && profile.selectedLudoBoard) {
    safeWriteLocalStorage(LUDO_ACTIVE_BOARD_KEY, profile.selectedLudoBoard);
  }
}

export function loadPlayerProfile(): PlayerProfile {
  const playerId = getPersistentPlayerId();
  const raw = safeReadLocalStorage(PROFILE_STORAGE_KEY);
  let base: PlayerProfile;
  if (raw) {
    try {
      base = normalizePlayerProfile(JSON.parse(raw) as Partial<PlayerProfile>, playerId);
    } catch {
      base = createDefaultProfile(playerId);
    }
  } else {
    base = createDefaultProfile(playerId);
  }

  const poolStats = loadPoolCareerStats();
  const boards = collectCurrentBoards();
  const unlockedCues = Array.from(
    new Set([
      ...base.unlockedCues,
      ...collectCurrentUnlockedCues(
        Math.max(base.poolBallsPocketed, poolStats.ballsPocketed),
        Math.max(base.poolWins, poolStats.wins)
      ),
    ])
  );
  const unlockedBoards = Array.from(new Set([...base.unlockedBoards, ...boards.unlockedBoards]));
  const unlockedItems = Array.from(
    new Set([
      ...DEFAULT_FREE_ITEMS,
      ...base.unlockedItems,
      ...unlockedCues.map((id) => `cue:${id}`),
      ...unlockedBoards,
    ])
  );

  const refreshed: PlayerProfile = {
    ...base,
    playerId,
    poolBallsPocketed: Math.max(base.poolBallsPocketed, poolStats.ballsPocketed),
    poolWins: Math.max(base.poolWins, poolStats.wins),
    unlockedCues,
    unlockedBoards,
    unlockedItems,
    equippedCueId: loadEquippedCueId({
      ballsPocketed: Math.max(base.poolBallsPocketed, poolStats.ballsPocketed),
      wins: Math.max(base.poolWins, poolStats.wins),
    }),
    selectedTawla31Board: boards.selectedTawla31Board,
    selectedLudoBoard: boards.selectedLudoBoard,
  };

  safeWriteLocalStorage(PROFILE_STORAGE_KEY, JSON.stringify(refreshed));
  return refreshed;
}

function emitProfileUpdated(profile: PlayerProfile): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('majlis-profile-updated', { detail: profile }));
  }
}

export async function pushPlayerProfileToCloud(profile: PlayerProfile): Promise<boolean> {
  safeWriteLocalStorage(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  emitProfileUpdated(profile);

  if (isFirebaseConnected()) {
    const db = getFirebaseDb();
    if (db) {
      try {
        await set(ref(db, `players/${profile.playerId}`), profile);
        return true;
      } catch {
        return false;
      }
    }
  }

  if (isServerBackendConnected() || (await ensureServerBackendChecked())) {
    try {
      await serverApiJson(`/api/players/${profile.playerId}`, {
        method: 'PUT',
        body: JSON.stringify(profile),
      });
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

export function subscribePlayerProfile(
  onChange: (profile: PlayerProfile) => void
): () => void {
  const initial = loadPlayerProfile();
  onChange(initial);

  const onWindowUpdate = (e: Event) => {
    const detail = (e as CustomEvent<PlayerProfile>).detail;
    if (detail && detail.playerId) {
      onChange(detail);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('majlis-profile-updated', onWindowUpdate);
  }

  let unsubRtdb: Unsubscribe | null = null;
  if (isFirebaseConnected()) {
    const db = getFirebaseDb();
    if (db) {
      const playerRef = ref(db, `players/${initial.playerId}`);
      get(playerRef)
        .then((snap) => {
          const localLatest = loadPlayerProfile();
          if (snap.exists()) {
            const merged = mergePlayerProfiles(
              localLatest,
              snap.val() as Partial<PlayerProfile>
            );
            hydrateLocalGameStoresFromProfile(merged);
            safeWriteLocalStorage(PROFILE_STORAGE_KEY, JSON.stringify(merged));
            onChange(merged);
            if (
              merged.xp > Number(snap.val()?.xp || 0) ||
              merged.totalMatches > Number(snap.val()?.totalMatches || 0)
            ) {
              set(playerRef, merged).catch(() => {});
            }
          } else {
            set(playerRef, localLatest).catch(() => {});
          }
        })
        .catch(() => {});

      unsubRtdb = onValue(
        playerRef,
        (snap) => {
          if (!snap.exists()) return;
          const localLatest = loadPlayerProfile();
          const merged = mergePlayerProfiles(localLatest, snap.val() as Partial<PlayerProfile>);
          hydrateLocalGameStoresFromProfile(merged);
          safeWriteLocalStorage(PROFILE_STORAGE_KEY, JSON.stringify(merged));
          onChange(merged);
        },
        () => {}
      );
    }
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('majlis-profile-updated', onWindowUpdate);
    }
    if (unsubRtdb) unsubRtdb();
  };
}

export async function updatePlayerIdentity(
  nickname: string,
  avatar: string
): Promise<PlayerProfile> {
  const current = loadPlayerProfile();
  const cleanName = nickname.trim().slice(0, 18) || 'Player 1';
  const cleanAvatar = avatar.trim() || DEFAULT_AVATAR_ID;
  const next: PlayerProfile = {
    ...current,
    nickname: cleanName,
    avatar: cleanAvatar,
    updatedAt: Date.now(),
  };
  await pushPlayerProfileToCloud(next);
  return next;
}

export async function createNewPlayerCharacter(
  nickname: string,
  avatar: string
): Promise<PlayerProfile> {
  const newPlayerId = resetPersistentPlayerId();
  savePoolCareerStats({ ballsPocketed: 0, wins: 0 });
  saveEquippedCueId(CUE_ARMORY[0].id);
  const cleanName = nickname.trim().slice(0, 18) || 'Player 1';
  const cleanAvatar = avatar.trim() || DEFAULT_AVATAR_ID;
  const unlockedCues = collectCurrentUnlockedCues(0, 0);
  const unlockedBoards = [...DEFAULT_UNLOCKED_BOARDS];
  const unlockedItems = Array.from(
    new Set([
      ...DEFAULT_FREE_ITEMS,
      ...unlockedCues.map((id) => `cue:${id}`),
      ...unlockedBoards,
    ])
  );
  const gw = EMPTY_GAME_WINS();

  const fresh: PlayerProfile = {
    playerId: newPlayerId,
    nickname: cleanName,
    avatar: cleanAvatar,
    xp: 0,
    level: 1,
    coins: COINS_STARTING_BALANCE,
    winStreak: 0,
    bestWinStreak: 0,
    dailyStreak: 0,
    lastDailyClaim: '',
    totalWins: 0,
    totalMatches: 0,
    gameWins: gw,
    poolBallsPocketed: 0,
    poolWins: 0,
    unlockedCues,
    unlockedBoards,
    unlockedItems,
    equippedCueId: CUE_ARMORY[0].id,
    selectedTawla31Board: 'roseMarble',
    selectedLudoBoard: 'pharaoh',
    unlockedTitles: [],
    equippedTitleId: '',
    dailyQuestsDate: getLocalDateKey(),
    dailyQuests: generateDailyQuestsForDate(),
    claimedTournamentCodes: [],
    updatedAt: Date.now(),
  };

  safeWriteLocalStorage(RECENT_OPPONENTS_KEY, JSON.stringify([]));
  await pushPlayerProfileToCloud(fresh);
  return fresh;
}

export async function syncProfileUnlocks(): Promise<PlayerProfile> {
  const current = loadPlayerProfile();
  const next: PlayerProfile = {
    ...current,
    updatedAt: Date.now(),
  };
  await pushPlayerProfileToCloud(next);
  return next;
}

export function getItemPrice(itemKey: string): number {
  if (DEFAULT_FREE_ITEMS.includes(itemKey)) return 0;
  return COSMETIC_PRICES[itemKey] ?? 0;
}

export function isProfileItemUnlocked(profile: PlayerProfile, itemKey: string): boolean {
  if (DEFAULT_FREE_ITEMS.includes(itemKey)) return true;
  if (itemKey.startsWith('tawla31:custom:') || itemKey.startsWith('ludo:custom:')) return true;
  if (profile.unlockedItems.includes(itemKey)) return true;
  if (itemKey.startsWith('cue:') && profile.unlockedCues.includes(itemKey.slice(4))) return true;
  if (profile.unlockedBoards.includes(itemKey)) return true;
  return false;
}

export async function purchaseCosmeticItem(
  itemKey: string
): Promise<{ ok: true; profile: PlayerProfile } | { ok: false; error: string }> {
  const current = loadPlayerProfile();
  if (isProfileItemUnlocked(current, itemKey)) {
    return { ok: true, profile: current };
  }
  const price = getItemPrice(itemKey);
  if (current.coins < price) {
    return { ok: false, error: `تحتاج ${price - current.coins} عملة إضافية` };
  }

  const nextUnlockedItems = Array.from(new Set([...current.unlockedItems, itemKey]));
  const nextUnlockedCues = itemKey.startsWith('cue:')
    ? Array.from(new Set([...current.unlockedCues, itemKey.slice(4)]))
    : current.unlockedCues;
  const nextUnlockedBoards =
    itemKey.startsWith('tawla31:') || itemKey.startsWith('ludo:')
      ? Array.from(new Set([...current.unlockedBoards, itemKey]))
      : current.unlockedBoards;

  const next: PlayerProfile = {
    ...current,
    coins: current.coins - price,
    unlockedItems: nextUnlockedItems,
    unlockedCues: nextUnlockedCues,
    unlockedBoards: nextUnlockedBoards,
    updatedAt: Date.now(),
  };

  await pushPlayerProfileToCloud(next);
  return { ok: true, profile: next };
}

export async function claimDailyReward(): Promise<{
  claimed: boolean;
  coinsAwarded: number;
  newStreak: number;
  profile: PlayerProfile;
}> {
  const current = loadPlayerProfile();
  const status = getDailyRewardStatus(current);
  if (!status.canClaim) {
    return {
      claimed: false,
      coinsAwarded: 0,
      newStreak: current.dailyStreak,
      profile: current,
    };
  }

  const today = getLocalDateKey();
  const next: PlayerProfile = {
    ...current,
    coins: current.coins + status.rewardCoins,
    dailyStreak: status.nextStreak,
    lastDailyClaim: today,
    updatedAt: Date.now(),
  };

  await pushPlayerProfileToCloud(next);
  return {
    claimed: true,
    coinsAwarded: status.rewardCoins,
    newStreak: status.nextStreak,
    profile: next,
  };
}

const awardedMatchKeys = new Set<string>();

export async function awardMatchXp(params: {
  gameId: GameId;
  won: boolean;
  matchKey?: string;
}): Promise<XpAwardEventDetail | null> {
  if (params.matchKey) {
    if (awardedMatchKeys.has(params.matchKey)) {
      return null;
    }
    awardedMatchKeys.add(params.matchKey);
    if (awardedMatchKeys.size > 200) {
      const first = awardedMatchKeys.values().next().value;
      if (first) awardedMatchKeys.delete(first);
    }
  }

  const current = loadPlayerProfile();
  const previousLevel = current.level;
  const gainedXp = params.won ? XP_WIN_REWARD : XP_MATCH_REWARD;
  const gainedCoins = params.won ? COINS_WIN_REWARD : COINS_MATCH_REWARD;
  const nextXp = current.xp + gainedXp;
  const newLevel = calculateLevel(nextXp);
  const nextWinStreak = params.won ? current.winStreak + 1 : 0;
  const nextBestStreak = Math.max(current.bestWinStreak, nextWinStreak);
  const nextGameWins = {
    ...current.gameWins,
    [params.gameId]: (current.gameWins[params.gameId] || 0) + (params.won ? 1 : 0),
  };

  const poolStats = loadPoolCareerStats();
  const boards = collectCurrentBoards();
  const nextUnlockedCues = Array.from(
    new Set([
      ...current.unlockedCues,
      ...collectCurrentUnlockedCues(poolStats.ballsPocketed, poolStats.wins),
    ])
  );
  const nextUnlockedBoards = Array.from(new Set([...current.unlockedBoards, ...boards.unlockedBoards]));
  const nextUnlockedItems = Array.from(
    new Set([
      ...DEFAULT_FREE_ITEMS,
      ...current.unlockedItems,
      ...nextUnlockedCues.map((id) => `cue:${id}`),
      ...nextUnlockedBoards,
    ])
  );

  const today = getLocalDateKey();
  const baseQuests =
    current.dailyQuestsDate === today && current.dailyQuests.length === 3
      ? current.dailyQuests
      : generateDailyQuestsForDate(today);

  const updatedQuests = baseQuests.map((q) => {
    if (q.claimed) return q;
    let inc = 0;
    if (q.kind === 'play_matches') inc = 1;
    else if (q.kind === 'win_game' && params.won && q.gameId === params.gameId) inc = 1;
    else if (q.kind === 'basra_or_round' && params.won && params.gameId === 'koutchina') inc = 1;
    if (inc === 0) return q;
    return { ...q, progress: Math.min(q.target, q.progress + inc) };
  });

  const nextTotalWins = current.totalWins + (params.won ? 1 : 0);
  const nextUnlockedTitles = computeUnlockedTitles(
    nextGameWins,
    nextTotalWins,
    current.unlockedTitles
  );

  const next: PlayerProfile = {
    ...current,
    xp: nextXp,
    level: newLevel,
    coins: current.coins + gainedCoins,
    winStreak: nextWinStreak,
    bestWinStreak: nextBestStreak,
    totalMatches: current.totalMatches + 1,
    totalWins: nextTotalWins,
    gameWins: nextGameWins,
    poolBallsPocketed: Math.max(current.poolBallsPocketed, poolStats.ballsPocketed),
    poolWins: Math.max(current.poolWins, poolStats.wins),
    unlockedCues: nextUnlockedCues,
    unlockedBoards: nextUnlockedBoards,
    unlockedItems: nextUnlockedItems,
    equippedCueId: loadEquippedCueId(poolStats),
    selectedTawla31Board: boards.selectedTawla31Board,
    selectedLudoBoard: boards.selectedLudoBoard,
    unlockedTitles: nextUnlockedTitles,
    dailyQuestsDate: today,
    dailyQuests: updatedQuests,
    updatedAt: Date.now(),
  };

  await pushPlayerProfileToCloud(next);

  const detail: XpAwardEventDetail = {
    gameId: params.gameId,
    won: params.won,
    gainedXp,
    gainedCoins,
    previousLevel,
    newLevel,
    leveledUp: newLevel > previousLevel,
    profile: next,
  };

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('majlis-xp-awarded', { detail }));
  }

  return detail;
}

export async function recordBasraEvent(): Promise<PlayerProfile> {
  const current = loadPlayerProfile();
  const today = getLocalDateKey();
  const baseQuests =
    current.dailyQuestsDate === today && current.dailyQuests.length === 3
      ? current.dailyQuests
      : generateDailyQuestsForDate(today);

  const updatedQuests = baseQuests.map((q) => {
    if (q.kind === 'basra_or_round' && !q.claimed) {
      return { ...q, progress: Math.min(q.target, q.progress + 1) };
    }
    return q;
  });

  const next: PlayerProfile = {
    ...current,
    dailyQuestsDate: today,
    dailyQuests: updatedQuests,
    updatedAt: Date.now(),
  };
  await pushPlayerProfileToCloud(next);
  return next;
}

export async function claimDailyQuest(
  questId: string
): Promise<{ ok: true; profile: PlayerProfile; coins: number; xp: number } | { ok: false }> {
  const current = loadPlayerProfile();
  const today = getLocalDateKey();
  const quests =
    current.dailyQuestsDate === today
      ? current.dailyQuests
      : generateDailyQuestsForDate(today);
  const target = quests.find((q) => q.id === questId);
  if (!target || target.claimed || target.progress < target.target) {
    return { ok: false };
  }

  const nextQuests = quests.map((q) => (q.id === questId ? { ...q, claimed: true } : q));
  const nextXp = current.xp + target.rewardXp;
  const next: PlayerProfile = {
    ...current,
    xp: nextXp,
    level: calculateLevel(nextXp),
    coins: current.coins + target.rewardCoins,
    dailyQuestsDate: today,
    dailyQuests: nextQuests,
    updatedAt: Date.now(),
  };
  await pushPlayerProfileToCloud(next);
  return { ok: true, profile: next, coins: target.rewardCoins, xp: target.rewardXp };
}

export async function equipTitleBadge(titleId: string): Promise<PlayerProfile> {
  const current = loadPlayerProfile();
  if (titleId && !current.unlockedTitles.includes(titleId)) {
    return current;
  }
  const next: PlayerProfile = {
    ...current,
    equippedTitleId: titleId,
    updatedAt: Date.now(),
  };
  await pushPlayerProfileToCloud(next);
  return next;
}

export async function awardTournamentChampionBonus(params: {
  gameId: GameId;
  tournamentCode: string;
}): Promise<{ awarded: boolean; xp: number; coins: number; profile: PlayerProfile }> {
  const current = loadPlayerProfile();
  const already = (current.claimedTournamentCodes || []).includes(params.tournamentCode);
  if (already) {
    return { awarded: false, xp: 0, coins: 0, profile: current };
  }
  const bonusXp = XP_WIN_REWARD * 3;
  const bonusCoins = COINS_WIN_REWARD * 3;
  const nextXp = current.xp + bonusXp;
  const next: PlayerProfile = {
    ...current,
    xp: nextXp,
    level: calculateLevel(nextXp),
    coins: current.coins + bonusCoins,
    claimedTournamentCodes: [
      ...(current.claimedTournamentCodes || []).slice(-29),
      params.tournamentCode,
    ],
    updatedAt: Date.now(),
  };
  await pushPlayerProfileToCloud(next);
  return { awarded: true, xp: bonusXp, coins: bonusCoins, profile: next };
}

export function loadRecentOpponents(): RecentOpponent[] {
  const raw = safeReadLocalStorage(RECENT_OPPONENTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as RecentOpponent[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordRecentOpponents(gameId: GameId, opponents: RoomPlayer[]): void {
  if (!opponents || opponents.length === 0) return;
  const current = loadRecentOpponents();
  const now = Date.now();
  const map = new Map<string, RecentOpponent>();
  for (const item of current) {
    map.set(item.playerId, item);
  }
  for (const op of opponents) {
    map.set(op.id, {
      playerId: op.id,
      nickname: op.name,
      avatar: op.avatar || '🦁',
      gameId,
      lastPlayedAt: now,
    });
  }
  const sorted = Array.from(map.values())
    .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
    .slice(0, 15);
  safeWriteLocalStorage(RECENT_OPPONENTS_KEY, JSON.stringify(sorted));
}

/**
 * Fetches ONLY the top 20 players sorted by XP (`orderByChild('xp').limitToLast(20)`)
 * from Firebase Realtime Database to keep bandwidth usage negligible.
 */
export async function fetchTopPlayersLeaderboard(maxCount = 20): Promise<LeaderboardEntry[]> {
  const local = loadPlayerProfile();
  const toEntry = (p: Partial<PlayerProfile>, id: string): LeaderboardEntry => ({
    playerId: p.playerId || id,
    nickname: typeof p.nickname === 'string' && p.nickname.trim() ? p.nickname.trim() : 'Player',
    avatar: typeof p.avatar === 'string' && p.avatar.trim() ? p.avatar : DEFAULT_AVATAR_ID,
    xp: Math.max(0, Math.floor(Number(p.xp) || 0)),
    level: calculateLevel(Number(p.xp) || 0),
    totalWins: Math.max(0, Math.floor(Number(p.totalWins) || 0)),
    coins: Math.max(0, Math.floor(Number(p.coins) || COINS_STARTING_BALANCE)),
  });

  if (!isFirebaseConnected()) {
    if (isServerBackendConnected() || (await ensureServerBackendChecked())) {
      try {
        const { status, data } = await serverApiJson<{ players?: Array<Partial<PlayerProfile>> }>(
          `/api/players/leaderboard/top?limit=${maxCount}`
        );
        if (status === 200 && Array.isArray(data.players)) {
          const list = data.players.map((p) => toEntry(p, p.playerId || 'unknown'));
          if (!list.some((e) => e.playerId === local.playerId) && list.length < maxCount) {
            list.push(toEntry(local, local.playerId));
          }
          return list
            .sort((a, b) => (b.xp !== a.xp ? b.xp - a.xp : b.totalWins - a.totalWins))
            .slice(0, maxCount);
        }
      } catch {
        // fall through to local entry
      }
    }
    return [toEntry(local, local.playerId)];
  }

  const db = getFirebaseDb();
  if (!db) {
    return [toEntry(local, local.playerId)];
  }

  try {
    const q = query(ref(db, 'players'), orderByChild('xp'), limitToLast(maxCount));
    const snap = await get(q);
    const list: LeaderboardEntry[] = [];
    if (snap.exists()) {
      snap.forEach((child) => {
        const val = child.val() as Partial<PlayerProfile> | null;
        if (val) {
          list.push(toEntry(val, child.key || val.playerId || 'unknown'));
        }
      });
    }
    if (!list.some((e) => e.playerId === local.playerId) && list.length < maxCount) {
      list.push(toEntry(local, local.playerId));
    }
    return list
      .sort((a, b) => (b.xp !== a.xp ? b.xp - a.xp : b.totalWins - a.totalWins))
      .slice(0, maxCount);
  } catch {
    return [toEntry(local, local.playerId)];
  }
}
