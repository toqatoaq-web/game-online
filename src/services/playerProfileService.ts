import { get, onValue, ref, set, Unsubscribe } from 'firebase/database';
import { GameId } from '../types/game';
import {
  CUE_ARMORY,
  isCueUnlocked,
  loadEquippedCueId,
  loadPoolCareerStats,
  saveEquippedCueId,
  savePoolCareerStats,
} from '../games/pool/cueArmory';
import { getFirebaseDb, getPersistentPlayerId, isFirebaseConnected } from './roomService';

export const XP_PER_LEVEL = 250;
export const XP_WIN_REWARD = 100;
export const XP_MATCH_REWARD = 35;

export const PLAYER_AVATARS = ['👑', '🦁', '🦅', '💎', '♟️', '🎱', '🎲', '🌙'] as const;

const PROFILE_STORAGE_KEY = 'majlis_player_profile_v1';
const TAWLA31_ACTIVE_BOARD_KEY = 'majlis_tawla31_active_board_theme_v1';
const LUDO_ACTIVE_BOARD_KEY = 'ludo_selected_board';

export const DEFAULT_UNLOCKED_BOARDS: string[] = [
  'tawla31:roseMarble',
  'tawla31:lapisBlue',
  'tawla31:emeraldMarble',
  'ludo:classic',
  'ludo:pharaoh',
  'ludo:jewel',
  'ludo:steampunk',
];

export interface PlayerProfile {
  playerId: string;
  nickname: string;
  avatar: string;
  xp: number;
  level: number;
  totalWins: number;
  totalMatches: number;
  poolBallsPocketed: number;
  poolWins: number;
  unlockedCues: string[];
  unlockedBoards: string[];
  equippedCueId: string;
  selectedTawla31Board: string;
  selectedLudoBoard: string;
  updatedAt: number;
}

export interface XpAwardEventDetail {
  gameId: GameId;
  won: boolean;
  gainedXp: number;
  previousLevel: number;
  newLevel: number;
  leveledUp: boolean;
  profile: PlayerProfile;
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
  if (tawlaBoard && !tawlaBoard.startsWith('custom:')) {
    setBoards.add(`tawla31:${tawlaBoard}`);
  }
  if (ludoBoard && !ludoBoard.startsWith('custom:')) {
    setBoards.add(`ludo:${ludoBoard}`);
  }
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
  return {
    playerId,
    nickname: 'Player 1',
    avatar: '👑',
    xp: 0,
    level: 1,
    totalWins: poolStats.wins,
    totalMatches: poolStats.wins,
    poolBallsPocketed: poolStats.ballsPocketed,
    poolWins: poolStats.wins,
    unlockedCues: collectCurrentUnlockedCues(poolStats.ballsPocketed, poolStats.wins),
    unlockedBoards: boards.unlockedBoards,
    equippedCueId,
    selectedTawla31Board: boards.selectedTawla31Board,
    selectedLudoBoard: boards.selectedLudoBoard,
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
  const totalWins = Math.max(0, Number(raw.totalWins) || 0, poolWins);
  const totalMatches = Math.max(totalWins, Number(raw.totalMatches) || 0);
  return {
    playerId: raw.playerId || fallbackId,
    nickname: typeof raw.nickname === 'string' && raw.nickname.trim() ? raw.nickname.trim().slice(0, 18) : base.nickname,
    avatar: typeof raw.avatar === 'string' && raw.avatar.trim() ? raw.avatar : base.avatar,
    xp,
    level: calculateLevel(xp),
    totalWins,
    totalMatches,
    poolBallsPocketed,
    poolWins,
    unlockedCues,
    unlockedBoards,
    equippedCueId: typeof raw.equippedCueId === 'string' && raw.equippedCueId ? raw.equippedCueId : base.equippedCueId,
    selectedTawla31Board:
      typeof raw.selectedTawla31Board === 'string' && raw.selectedTawla31Board
        ? raw.selectedTawla31Board
        : base.selectedTawla31Board,
    selectedLudoBoard:
      typeof raw.selectedLudoBoard === 'string' && raw.selectedLudoBoard
        ? raw.selectedLudoBoard
        : base.selectedLudoBoard,
    updatedAt: Number(raw.updatedAt) || base.updatedAt,
  };
}

export function mergePlayerProfiles(local: PlayerProfile, remote: Partial<PlayerProfile> | null | undefined): PlayerProfile {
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

  return {
    playerId: local.playerId,
    nickname,
    avatar,
    xp,
    level: calculateLevel(xp),
    totalWins,
    totalMatches,
    poolBallsPocketed,
    poolWins,
    unlockedCues: Array.from(
      new Set([
        ...local.unlockedCues,
        ...normRemote.unlockedCues,
        ...collectCurrentUnlockedCues(poolBallsPocketed, poolWins),
      ])
    ),
    unlockedBoards: Array.from(new Set([...local.unlockedBoards, ...normRemote.unlockedBoards])),
    equippedCueId: remoteIsNewer ? normRemote.equippedCueId : local.equippedCueId,
    selectedTawla31Board: remoteIsNewer ? normRemote.selectedTawla31Board : local.selectedTawla31Board,
    selectedLudoBoard: remoteIsNewer ? normRemote.selectedLudoBoard : local.selectedLudoBoard,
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

  // Always reflect latest local cues & board unlocks/selections
  const poolStats = loadPoolCareerStats();
  const boards = collectCurrentBoards();
  const refreshed: PlayerProfile = {
    ...base,
    playerId,
    poolBallsPocketed: Math.max(base.poolBallsPocketed, poolStats.ballsPocketed),
    poolWins: Math.max(base.poolWins, poolStats.wins),
    unlockedCues: Array.from(
      new Set([
        ...base.unlockedCues,
        ...collectCurrentUnlockedCues(
          Math.max(base.poolBallsPocketed, poolStats.ballsPocketed),
          Math.max(base.poolWins, poolStats.wins)
        ),
      ])
    ),
    unlockedBoards: Array.from(new Set([...base.unlockedBoards, ...boards.unlockedBoards])),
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

  if (!isFirebaseConnected()) return false;
  const db = getFirebaseDb();
  if (!db) return false;

  try {
    await set(ref(db, `players/${profile.playerId}`), profile);
    return true;
  } catch {
    return false;
  }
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
  const cleanAvatar = avatar.trim() || '👑';
  const next: PlayerProfile = {
    ...current,
    nickname: cleanName,
    avatar: cleanAvatar,
    updatedAt: Date.now(),
  };
  await pushPlayerProfileToCloud(next);
  return next;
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
  const nextXp = current.xp + gainedXp;
  const newLevel = calculateLevel(nextXp);

  const poolStats = loadPoolCareerStats();
  const boards = collectCurrentBoards();

  const next: PlayerProfile = {
    ...current,
    xp: nextXp,
    level: newLevel,
    totalMatches: current.totalMatches + 1,
    totalWins: current.totalWins + (params.won ? 1 : 0),
    poolBallsPocketed: Math.max(current.poolBallsPocketed, poolStats.ballsPocketed),
    poolWins: Math.max(current.poolWins, poolStats.wins),
    unlockedCues: Array.from(
      new Set([
        ...current.unlockedCues,
        ...collectCurrentUnlockedCues(poolStats.ballsPocketed, poolStats.wins),
      ])
    ),
    unlockedBoards: Array.from(new Set([...current.unlockedBoards, ...boards.unlockedBoards])),
    equippedCueId: loadEquippedCueId(poolStats),
    selectedTawla31Board: boards.selectedTawla31Board,
    selectedLudoBoard: boards.selectedLudoBoard,
    updatedAt: Date.now(),
  };

  await pushPlayerProfileToCloud(next);

  const detail: XpAwardEventDetail = {
    gameId: params.gameId,
    won: params.won,
    gainedXp,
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
