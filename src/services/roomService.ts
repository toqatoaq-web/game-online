import { initializeApp, getApps, deleteApp, FirebaseApp } from 'firebase/app';
import {
  getDatabase,
  ref,
  set,
  get,
  update,
  onValue,
  onDisconnect,
  push,
  query,
  orderByChild,
  limitToLast,
  Database,
  Unsubscribe,
} from 'firebase/database';
import {
  GameId,
  GameLaunchConfig,
  RoomData,
  RoomMeta,
  RoomPlayer,
  RoomReaction,
  RoomSocialEvent,
  VoiceTauntId,
} from '../types/game';
import {
  ensureServerBackendChecked,
  isServerBackendConnected,
  serverApiJson,
  subscribeServerQuickMatch,
  subscribeServerRoom,
  subscribeServerSocial,
  subscribeServerVoicePair,
  subscribeServerVoicePeers,
} from './serverRealtimeClient';
import { normalizeGameState } from './gameStateNormalizer';

export interface FirebaseUserConfig {
  apiKey: string;
  authDomain?: string;
  databaseURL: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
}

export const RECONNECT_GRACE_MS = 45_000;
export const STALE_ROOM_TTL_MS = 3 * 60 * 60 * 1000; // 3 hours (10,800,000 ms)

const FIREBASE_CFG_KEY = 'majlis_firebase_config_v1';
const LOCAL_ROOMS_KEY = 'majlis_local_rooms_v1';
const PLAYER_ID_KEY = 'majlis_player_id_v1';
const PERSISTENT_PLAYER_ID_KEY = 'majlis_persistent_player_id_v1';

function sanitizeConfigString(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val
    .trim()
    .replace(/\\+["']/g, '')
    .replace(/^["'`]+|["'`,;]+$/g, '')
    .trim();
}

/**
 * Firebase Realtime Database requires `databaseURL` to point strictly to the
 * database root origin (e.g. `https://app-default-rtdb.firebaseio.com`), with
 * no child path or trailing fragment. Strips stray quotes, child paths, and
 * unnecessary query params while preserving `?ns=...` for custom/emulator URLs.
 */
export function normalizeFirebaseDatabaseUrl(rawUrl: unknown): string {
  let cleaned = sanitizeConfigString(rawUrl);
  if (!cleaned) return '';

  if (!/^https?:\/\//i.test(cleaned) && !/^wss?:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned.replace(/^\/+/, '')}`;
  }

  try {
    const parsed = new URL(cleaned);
    if (!parsed.host) return '';
    const protocol =
      parsed.protocol === 'ws:'
        ? 'http:'
        : parsed.protocol === 'wss:'
        ? 'https:'
        : parsed.protocol;
    if (protocol !== 'http:' && protocol !== 'https:') return '';

    const hostname = parsed.hostname.toLowerCase();
    const ns = parsed.searchParams.get('ns');
    const isValidRtdbHost =
      hostname.endsWith('.firebaseio.com') ||
      hostname.endsWith('.firebasedatabase.app') ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      Boolean(ns);

    if (!isValidRtdbHost) return '';

    const rootOrigin = `${protocol}//${parsed.host}`;
    return ns ? `${rootOrigin}?ns=${encodeURIComponent(ns)}` : rootOrigin;
  } catch {
    return '';
  }
}

const DEFAULT_FIREBASE_CONFIG: FirebaseUserConfig = {
  apiKey: sanitizeConfigString(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: sanitizeConfigString(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  databaseURL: normalizeFirebaseDatabaseUrl(import.meta.env.VITE_FIREBASE_DATABASE_URL),
  projectId: sanitizeConfigString(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: sanitizeConfigString(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: sanitizeConfigString(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: sanitizeConfigString(import.meta.env.VITE_FIREBASE_APP_ID),
  measurementId: sanitizeConfigString(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID),
};

let firebaseApp: FirebaseApp | null = null;
let firebaseDb: Database | null = null;
let lastFailedConfigSig = '';
let warnedInvalidLocalConfig = false;
let firebaseAppCounter = 0;
const broadcastChannel =
  typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel('majlis_royale_rooms')
    : null;

export function getOrCreatePlayerId(): string {
  try {
    let id = sessionStorage.getItem(PLAYER_ID_KEY);
    if (!id) {
      id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      sessionStorage.setItem(PLAYER_ID_KEY, id);
    }
    return id;
  } catch {
    return 'p_' + Math.random().toString(36).slice(2, 10);
  }
}

export function getPersistentPlayerId(): string {
  try {
    let id = localStorage.getItem(PERSISTENT_PLAYER_ID_KEY);
    if (!id) {
      id = 'plr_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      localStorage.setItem(PERSISTENT_PLAYER_ID_KEY, id);
    }
    return id;
  } catch {
    return getOrCreatePlayerId();
  }
}

export function resetPersistentPlayerId(): string {
  const newId =
    'plr_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  try {
    localStorage.setItem(PERSISTENT_PLAYER_ID_KEY, newId);
  } catch {
    // ignore storage limits
  }
  return newId;
}

function normalizeFirebaseConfig(
  cfg: Partial<FirebaseUserConfig> | null | undefined
): FirebaseUserConfig | null {
  if (!cfg) return null;
  const apiKey = sanitizeConfigString(cfg.apiKey);
  const databaseURL = normalizeFirebaseDatabaseUrl(cfg.databaseURL);
  if (!apiKey || !databaseURL) return null;
  const authDomain = sanitizeConfigString(cfg.authDomain);
  const projectId = sanitizeConfigString(cfg.projectId);
  const storageBucket = sanitizeConfigString(cfg.storageBucket);
  const messagingSenderId = sanitizeConfigString(cfg.messagingSenderId);
  const appId = sanitizeConfigString(cfg.appId);
  const measurementId = sanitizeConfigString(cfg.measurementId);
  return {
    apiKey,
    databaseURL,
    ...(authDomain ? { authDomain } : {}),
    ...(projectId ? { projectId } : {}),
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
    ...(appId ? { appId } : {}),
    ...(measurementId ? { measurementId } : {}),
  };
}

export function getSavedFirebaseConfig(): FirebaseUserConfig | null {
  try {
    const raw = localStorage.getItem(FIREBASE_CFG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FirebaseUserConfig>;
    const normalized = normalizeFirebaseConfig(parsed);
    if (!normalized) {
      if (!warnedInvalidLocalConfig) {
        warnedInvalidLocalConfig = true;
        let reason = 'invalid-config';
        if (typeof parsed?.databaseURL === 'string' && parsed.databaseURL.trim()) {
          try {
            const host = new URL(parsed.databaseURL.trim()).hostname || 'invalid-host';
            reason = `invalid-rtdb-host:${host}`;
          } catch {
            reason = 'malformed-databaseURL';
          }
        } else {
          reason = 'missing-databaseURL';
        }
        console.warn(
          `[Majlis] Ignoring invalid localStorage Firebase config (${reason}); falling back to env config.`
        );
      }
      return null;
    }
    return normalized;
  } catch {
    return null;
  }
}

export function getActiveFirebaseConfig(): FirebaseUserConfig | null {
  const saved = getSavedFirebaseConfig();
  if (saved) return saved;
  return normalizeFirebaseConfig(DEFAULT_FIREBASE_CONFIG);
}

export function isFirebaseConfigured(): boolean {
  return Boolean(getActiveFirebaseConfig());
}

/**
 * Parses either strict JSON or a pasted Firebase Console JS config snippet.
 */
export function parseFirebaseConfigInput(rawInput: string): FirebaseUserConfig | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as Partial<FirebaseUserConfig>;
    const normalized = normalizeFirebaseConfig(parsed);
    if (normalized) return normalized;
  } catch {
    // Fallback: extract object literal keys from JS snippet
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      const body = trimmed.slice(start, end + 1);
      const extract = (key: string): string | undefined => {
        const re = new RegExp(`["']?${key}["']?\\s*:\\s*["']([^"']+)["']`, 'i');
        const m = body.match(re);
        return m ? m[1].trim() : undefined;
      };
      const normalized = normalizeFirebaseConfig({
        apiKey: extract('apiKey'),
        databaseURL: extract('databaseURL'),
        projectId: extract('projectId'),
        authDomain: extract('authDomain'),
        storageBucket: extract('storageBucket'),
        messagingSenderId: extract('messagingSenderId'),
        appId: extract('appId'),
        measurementId: extract('measurementId'),
      });
      if (normalized) return normalized;
    }
  }
  return null;
}

export async function saveFirebaseConfig(config: FirebaseUserConfig | null): Promise<boolean> {
  try {
    lastFailedConfigSig = '';
    if (firebaseApp) {
      await deleteApp(firebaseApp).catch(() => {});
      firebaseApp = null;
      firebaseDb = null;
    }
    if (!config) {
      localStorage.removeItem(FIREBASE_CFG_KEY);
      return initFirebaseFromSaved();
    }
    const normalized = normalizeFirebaseConfig(config);
    if (!normalized) return false;
    localStorage.setItem(FIREBASE_CFG_KEY, JSON.stringify(normalized));
    return initFirebaseFromSaved();
  } catch {
    return false;
  }
}

export function initFirebaseFromSaved(): boolean {
  const cfg = getActiveFirebaseConfig();
  if (!cfg) return false;
  const normalizedUrl = normalizeFirebaseDatabaseUrl(cfg.databaseURL);
  if (!normalizedUrl) return false;

  // Double-check root path before calling Firebase SDK so @firebase/database never logs fatal child-path errors
  try {
    const check = new URL(normalizedUrl);
    if (check.pathname !== '/' && check.pathname !== '') {
      return false;
    }
  } catch {
    return false;
  }

  const safeCfg: FirebaseUserConfig = { ...cfg, databaseURL: normalizedUrl };
  const sig = `${safeCfg.apiKey}|${safeCfg.databaseURL}`;
  if (lastFailedConfigSig === sig) return false;

  let candidateApp: FirebaseApp | null = null;
  try {
    const majlisApps = getApps().filter(
      (a) => a.name === 'majlis-rtdb' || a.name.startsWith('majlis-rtdb-')
    );
    const matching = majlisApps.find(
      (a) =>
        a.options.databaseURL === safeCfg.databaseURL &&
        a.options.apiKey === safeCfg.apiKey
    );

    if (matching) {
      candidateApp = matching;
    } else {
      for (const stale of majlisApps) {
        void deleteApp(stale).catch(() => {});
      }
      const primaryInUse = getApps().some((a) => a.name === 'majlis-rtdb');
      const appName = primaryInUse
        ? `majlis-rtdb-${++firebaseAppCounter}`
        : 'majlis-rtdb';
      candidateApp = initializeApp(safeCfg, appName);
    }

    firebaseApp = candidateApp;
    firebaseDb = getDatabase(firebaseApp, safeCfg.databaseURL);
    lastFailedConfigSig = '';
    return true;
  } catch {
    lastFailedConfigSig = sig;
    if (candidateApp) {
      void deleteApp(candidateApp).catch(() => {});
    }
    firebaseApp = null;
    firebaseDb = null;
    return false;
  }
}

export function getFirebaseDb(): Database | null {
  if (!firebaseDb) {
    initFirebaseFromSaved();
  }
  return firebaseDb;
}

export function isFirebaseConnected(): boolean {
  if (firebaseDb) return true;
  return initFirebaseFromSaved();
}

export function isRealtimeBackendConnected(): boolean {
  return isFirebaseConnected() || isServerBackendConnected();
}

export async function ensureRealtimeBackendConnected(): Promise<'firebase' | 'server' | 'none'> {
  if (isFirebaseConnected()) return 'firebase';
  const serverOk = await ensureServerBackendChecked();
  return serverOk ? 'server' : 'none';
}

export function extractRoomCodeInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('://') || trimmed.includes('room=') || trimmed.includes('tournament=')) {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://example.com/?${trimmed.replace(/^\?/, '')}`);
      const param = url.searchParams.get('room') || url.searchParams.get('tournament');
      if (param) {
        return param.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
      }
    }
  } catch {
    // fallback to alphanumeric extraction
  }
  return trimmed.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
}

if (typeof window !== 'undefined') {
  initFirebaseFromSaved();
  void ensureServerBackendChecked();
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function hashRoomPassword(pwd: string): string {
  let hash = 5381;
  for (let i = 0; i < pwd.length; i++) {
    hash = (hash * 33) ^ pwd.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}
const hashPassword = hashRoomPassword;

export function generateMatchId(): string {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

interface RawRtdbRoom<TState = unknown> {
  meta?: RoomMeta;
  players?: Record<string, RoomPlayer>;
  gameState?: TState | null;
  turnTimestamp?: number;
  lastAction?: string;
  chatReactions?: RoomReaction[] | Record<string, RoomReaction>;
  socialEvents?: RoomSocialEvent[] | Record<string, RoomSocialEvent>;
  // Legacy flat fields fallback
  code?: string;
  gameId?: GameId;
  passwordHash?: string;
  hasPassword?: boolean;
  hostId?: string;
  maxPlayers?: number;
  status?: 'waiting' | 'playing' | 'finished';
  matchId?: string;
  winner?: number | string | null;
  endReason?: string | null;
  gameConfig?: Partial<GameLaunchConfig>;
  turnStartedAt?: number;
  reactions?: RoomReaction[];
  rematchCount?: number;
  createdAt?: number;
  updatedAt?: number;
}

function toReactionArray(val: RoomReaction[] | Record<string, RoomReaction> | undefined): RoomReaction[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.filter(Boolean);
  return Object.values(val).filter(Boolean).sort((a, b) => a.timestamp - b.timestamp);
}

function toSocialArray(val: RoomSocialEvent[] | Record<string, RoomSocialEvent> | undefined): RoomSocialEvent[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.filter(Boolean);
  return Object.values(val).filter(Boolean).sort((a, b) => a.timestamp - b.timestamp);
}

function normalizeRoomData<TState = unknown>(
  raw: RawRtdbRoom<TState> | null | undefined,
  fallbackCode?: string
): RoomData<TState> | null {
  if (!raw) return null;
  const meta: RoomMeta = raw.meta ?? {
    code: raw.code || fallbackCode || '',
    gameId: raw.gameId || 'pool',
    hasPassword: Boolean(raw.hasPassword),
    ...(raw.passwordHash ? { passwordHash: raw.passwordHash } : {}),
    hostId: raw.hostId || '',
    maxPlayers: raw.maxPlayers || 2,
    status: raw.status || 'waiting',
    ...(raw.matchId ? { matchId: raw.matchId } : {}),
    winner: raw.winner ?? null,
    endReason: raw.endReason ?? null,
    gameConfig: raw.gameConfig || {},
    rematchCount: raw.rematchCount || 0,
    createdAt: raw.createdAt || Date.now(),
    updatedAt: raw.updatedAt || Date.now(),
  };

  const resolvedMatchId = meta.matchId ?? raw.matchId;
  const resolvedWinner = meta.winner !== undefined ? meta.winner : raw.winner ?? null;
  const resolvedEndReason = meta.endReason !== undefined ? meta.endReason : raw.endReason ?? null;
  const reactions = toReactionArray(raw.chatReactions ?? raw.reactions);
  const socialEvents = toSocialArray(raw.socialEvents);
  const turnTs = raw.turnTimestamp ?? raw.turnStartedAt ?? meta.updatedAt;

  const playersMap = raw.players || {};
  const seatNames = Object.values(playersMap)
    .sort((a, b) => a.seatIndex - b.seatIndex)
    .map((p) => p.name);
  const normalizedGameState =
    raw.gameState !== null && raw.gameState !== undefined
      ? normalizeGameState<TState>(meta.gameId, raw.gameState, seatNames)
      : null;

  return {
    code: meta.code,
    gameId: meta.gameId,
    hasPassword: meta.hasPassword,
    ...(meta.passwordHash ? { passwordHash: meta.passwordHash } : {}),
    hostId: meta.hostId,
    maxPlayers: meta.maxPlayers,
    status: meta.status,
    ...(resolvedMatchId ? { matchId: resolvedMatchId } : {}),
    winner: resolvedWinner,
    endReason: resolvedEndReason,
    meta: {
      ...meta,
      ...(resolvedMatchId ? { matchId: resolvedMatchId } : {}),
      winner: resolvedWinner,
      endReason: resolvedEndReason,
    },
    players: playersMap,
    gameConfig: meta.gameConfig || {},
    gameState: normalizedGameState,
    turnStartedAt: turnTs,
    turnTimestamp: turnTs,
    lastAction: raw.lastAction || '',
    reactions,
    chatReactions: reactions,
    socialEvents,
    rematchCount: meta.rematchCount || 0,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
  };
}

function toRtdbPayload<TState>(room: RoomData<TState>): RawRtdbRoom<TState> {
  const baseMeta = room.meta ?? {
    code: room.code,
    gameId: room.gameId,
    hasPassword: room.hasPassword,
    ...(room.passwordHash ? { passwordHash: room.passwordHash } : {}),
    hostId: room.hostId,
    maxPlayers: room.maxPlayers,
    status: room.status,
    ...(room.matchId ? { matchId: room.matchId } : {}),
    winner: room.winner ?? null,
    endReason: room.endReason ?? null,
    gameConfig: room.gameConfig,
    rematchCount: room.rematchCount || 0,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
  const meta: RoomMeta = {
    ...baseMeta,
    ...(baseMeta.matchId || room.matchId ? { matchId: baseMeta.matchId || room.matchId } : {}),
    winner: baseMeta.winner !== undefined ? baseMeta.winner : room.winner ?? null,
    endReason: baseMeta.endReason !== undefined ? baseMeta.endReason : room.endReason ?? null,
  };

  return {
    meta,
    players: room.players,
    gameState: room.gameState,
    turnTimestamp: room.turnTimestamp ?? room.turnStartedAt,
    lastAction: room.lastAction || '',
    chatReactions: room.chatReactions ?? room.reactions ?? [],
    ...(room.socialEvents && room.socialEvents.length > 0 ? { socialEvents: room.socialEvents } : {}),
  };
}

// Local BroadcastChannel + localStorage store for zero-config multi-tab testing
function readLocalRooms(): Record<string, RoomData> {
  try {
    const raw = localStorage.getItem(LOCAL_ROOMS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, RawRtdbRoom>;
    const normalized: Record<string, RoomData> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const norm = normalizeRoomData(v, k);
      if (norm) normalized[k] = norm;
    }
    return normalized;
  } catch {
    return {};
  }
}

function writeLocalRooms(rooms: Record<string, RoomData>): void {
  try {
    const cutoff = Date.now() - STALE_ROOM_TTL_MS;
    const pruned: Record<string, RawRtdbRoom> = {};
    for (const [k, v] of Object.entries(rooms)) {
      const lastActivity = v.updatedAt || v.turnTimestamp || v.createdAt || 0;
      if (lastActivity > cutoff) {
        pruned[k] = toRtdbPayload(v);
      }
    }
    localStorage.setItem(LOCAL_ROOMS_KEY, JSON.stringify(pruned));
  } catch {
    // ignore storage quota errors
  }
}

let lastCleanupRunAt = 0;

/**
 * Deletes any rooms whose createdAt / updatedAt / lastActivity is older than 3 hours (10,800,000 ms)
 * to keep Firebase Realtime Database lean and protect quota.
 */
export async function cleanupExpiredRooms(force = false): Promise<number> {
  const now = Date.now();
  if (!force && now - lastCleanupRunAt < 30_000) return 0;
  lastCleanupRunAt = now;
  const cutoff = now - STALE_ROOM_TTL_MS;

  // Clean local fallback rooms
  try {
    const local = readLocalRooms();
    let localRemoved = 0;
    for (const [code, room] of Object.entries(local)) {
      const ts = room.updatedAt || room.turnTimestamp || room.createdAt || 0;
      if (ts < cutoff) {
        delete local[code];
        localRemoved++;
      }
    }
    if (localRemoved > 0) {
      writeLocalRooms(local);
    }
  } catch {
    // ignore local cleanup errors
  }

  if (!isFirebaseConnected() || !firebaseDb) return 0;

  try {
    const db = firebaseDb;
    const snap = await get(ref(db, 'rooms'));
    if (!snap.exists()) return 0;
    const rawRooms = snap.val() as Record<string, RawRtdbRoom | null>;
    const deletions: Record<string, null> = {};
    let count = 0;

    for (const [code, raw] of Object.entries(rawRooms)) {
      if (!raw) {
        deletions[code] = null;
        count++;
        continue;
      }
      const ts =
        raw.meta?.updatedAt ||
        raw.updatedAt ||
        raw.turnTimestamp ||
        raw.turnStartedAt ||
        raw.meta?.createdAt ||
        raw.createdAt ||
        0;
      if (ts === 0 || ts < cutoff) {
        deletions[code] = null;
        count++;
      }
    }

    if (count > 0) {
      await update(ref(db, 'rooms'), deletions);
    }
    return count;
  } catch {
    return 0;
  }
}

// Keep reference to orderByChild exported cleanly if needed
export { orderByChild };

function notifyLocalListeners(code: string, room: RoomData): void {
  broadcastChannel?.postMessage({ type: 'ROOM_UPDATE', code, room });
  window.dispatchEvent(new CustomEvent('majlis-room-update', { detail: { code, room } }));
}

function registerPresence(code: string, playerId: string): () => void {
  const cleanCode = code.trim().toUpperCase();

  if (isFirebaseConnected() && firebaseDb) {
    const db = firebaseDb;
    const connectedRef = ref(db, '.info/connected');
    const playerRef = ref(db, `rooms/${cleanCode}/players/${playerId}`);

    const unsub = onValue(connectedRef, (snap) => {
      if (snap.val() === true) {
        onDisconnect(playerRef)
          .update({ connected: false, disconnectedAt: Date.now() })
          .catch(() => {});
        update(playerRef, {
          connected: true,
          disconnectedAt: null,
          lastSeen: Date.now(),
        }).catch(() => {});
      }
    });
    return () => unsub();
  }

  // Local BroadcastChannel disconnect handler on tab close/hide
  const markOffline = () => {
    const rooms = readLocalRooms();
    const current = rooms[cleanCode];
    if (!current || !current.players[playerId]) return;
    current.players[playerId] = {
      ...current.players[playerId],
      connected: false,
      disconnectedAt: Date.now(),
    };
    writeLocalRooms(rooms);
    notifyLocalListeners(cleanCode, current);
  };
  window.addEventListener('beforeunload', markOffline);
  return () => window.removeEventListener('beforeunload', markOffline);
}

export interface CreateRoomParams {
  gameId: GameId;
  hostName: string;
  password?: string;
  maxPlayers: number;
  gameConfig: Partial<GameLaunchConfig>;
  desiredCode?: string;
  avatar?: string;
  titleLabel?: string;
}

export async function createRoom(
  params: CreateRoomParams
): Promise<{ room: RoomData; backend: 'firebase' | 'server' | 'local' }> {
  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'none') {
    throw new Error('تعذر الاتصال بسيرفر اللعب الأونلاين. تأكد من الاتصال بالإنترنت أو إعدادات Firebase.');
  }

  void cleanupExpiredRooms();
  const code = (params.desiredCode?.trim().toUpperCase() || generateRoomCode()).slice(0, 6);
  const hostId = getOrCreatePlayerId();
  const now = Date.now();
  const cleanPwd = params.password?.trim() || '';

  if (backend === 'server') {
    const { data } = await serverApiJson<{ room: RoomData }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify({
        gameId: params.gameId,
        hostId,
        hostName: params.hostName.trim() || 'Player 1',
        password: cleanPwd,
        maxPlayers: params.maxPlayers,
        gameConfig: params.gameConfig,
        desiredCode: code,
        avatar: params.avatar,
        titleLabel: params.titleLabel,
      }),
    });
    if (!data?.room) {
      throw new Error('فشل إنشاء الغرفة على السيرفر.');
    }
    return { room: data.room, backend: 'server' };
  }

  const hostPlayer: RoomPlayer = {
    id: hostId,
    name: params.hostName.trim() || 'Player 1',
    seatIndex: 0,
    connected: true,
    lastSeen: now,
    disconnectedAt: null,
    wantsRematch: false,
    ...(params.avatar ? { avatar: params.avatar } : {}),
    ...(params.titleLabel ? { titleLabel: params.titleLabel } : {}),
  };

  const matchId = generateMatchId();

  const meta: RoomMeta = {
    code,
    gameId: params.gameId,
    hasPassword: cleanPwd.length > 0,
    ...(cleanPwd.length > 0 ? { passwordHash: hashPassword(cleanPwd) } : {}),
    hostId,
    maxPlayers: params.maxPlayers,
    status: 'waiting',
    matchId,
    winner: null,
    endReason: null,
    gameConfig: params.gameConfig,
    rematchCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const room: RoomData = {
    code,
    gameId: params.gameId,
    hasPassword: meta.hasPassword,
    ...(meta.passwordHash ? { passwordHash: meta.passwordHash } : {}),
    hostId,
    maxPlayers: params.maxPlayers,
    status: 'waiting',
    matchId,
    winner: null,
    endReason: null,
    meta,
    players: { [hostId]: hostPlayer },
    gameConfig: params.gameConfig,
    gameState: null,
    turnStartedAt: now,
    turnTimestamp: now,
    lastAction: `${hostPlayer.name} created the room`,
    reactions: [],
    chatReactions: [],
    rematchCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  if (isFirebaseConnected() && firebaseDb) {
    await set(ref(firebaseDb, `rooms/${code}`), toRtdbPayload(room));
    return { room, backend: 'firebase' };
  }

  throw new Error('تعذر الاتصال بسيرفر اللعب الأونلاين.');
}

export type JoinRoomError =
  | 'Room Not Found'
  | 'Incorrect Password'
  | 'Room Already Full'
  | 'Match Already Started'
  | 'Game Mismatch'
  | 'Server Unavailable';

export async function peekRoom(code: string): Promise<RoomData | null> {
  const cleanCode = extractRoomCodeInput(code);
  if (!cleanCode || cleanCode.length !== 6) return null;

  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'firebase' && firebaseDb) {
    const snap = await get(ref(firebaseDb, `rooms/${cleanCode}`));
    if (!snap.exists()) return null;
    return normalizeRoomData(snap.val() as RawRtdbRoom, cleanCode);
  }
  if (backend === 'server') {
    try {
      const { status, data } = await serverApiJson<{ room?: RoomData }>(`/api/rooms/${cleanCode}`);
      if (status === 200 && data.room) return data.room;
      return null;
    } catch {
      return null;
    }
  }

  return null;
}

export async function joinRoom(params: {
  code: string;
  playerName: string;
  password?: string;
  expectedGameId?: GameId;
  avatar?: string;
  titleLabel?: string;
}): Promise<
  | { ok: true; room: RoomData; seatIndex: number; backend: 'firebase' | 'server' | 'local' }
  | { ok: false; error: JoinRoomError }
> {
  const cleanCode = extractRoomCodeInput(params.code);
  if (!cleanCode || cleanCode.length !== 6) {
    return { ok: false, error: 'Room Not Found' };
  }

  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'none') {
    return { ok: false, error: 'Server Unavailable' };
  }

  const playerId = getOrCreatePlayerId();
  const now = Date.now();

  if (backend === 'server') {
    const { data } = await serverApiJson<
      | { ok: true; room: RoomData; seatIndex: number }
      | { ok: false; error: JoinRoomError }
    >(`/api/rooms/${cleanCode}/join`, {
      method: 'POST',
      body: JSON.stringify({
        playerId,
        playerName: params.playerName.trim() || 'Guest',
        password: params.password || '',
        expectedGameId: params.expectedGameId,
        avatar: params.avatar,
        titleLabel: params.titleLabel,
      }),
    });
    if (data && data.ok) {
      return { ok: true, room: data.room, seatIndex: data.seatIndex, backend: 'server' };
    }
    return { ok: false, error: (data && 'error' in data && data.error) || 'Room Not Found' };
  }

  const useFirebase = isFirebaseConnected() && firebaseDb;

  let room: RoomData | null = null;
  if (useFirebase && firebaseDb) {
    const snap = await get(ref(firebaseDb, `rooms/${cleanCode}`));
    if (snap.exists()) {
      room = normalizeRoomData(snap.val() as RawRtdbRoom, cleanCode);
    }
  }

  if (!room) {
    return { ok: false, error: 'Room Not Found' };
  }

  if (params.expectedGameId && room.gameId !== params.expectedGameId) {
    return { ok: false, error: 'Game Mismatch' };
  }

  if (room.hasPassword) {
    const enteredHash = hashPassword((params.password || '').trim());
    if (enteredHash !== room.passwordHash) {
      return { ok: false, error: 'Incorrect Password' };
    }
  }

  const existingPlayers = { ...(room.players || {}) };
  const existingMe = existingPlayers[playerId];

  if (existingMe) {
    // 45-second disconnect grace check if match already running
    if (
      room.status === 'playing' &&
      existingMe.disconnectedAt &&
      now - existingMe.disconnectedAt > RECONNECT_GRACE_MS
    ) {
      return { ok: false, error: 'Match Already Started' };
    }

    const updatedPlayer: RoomPlayer = {
      ...existingMe,
      name: params.playerName.trim() || existingMe.name,
      connected: true,
      disconnectedAt: null,
      lastSeen: now,
      ...(params.avatar ? { avatar: params.avatar } : {}),
      ...(params.titleLabel ? { titleLabel: params.titleLabel } : {}),
    };
    existingPlayers[playerId] = updatedPlayer;
    room.players = existingPlayers;
    room.updatedAt = now;
    if (room.meta) room.meta.updatedAt = now;
    room.lastAction = `${updatedPlayer.name} reconnected`;

    if (useFirebase && firebaseDb) {
      await update(ref(firebaseDb, `rooms/${cleanCode}/players/${playerId}`), updatedPlayer);
      await update(ref(firebaseDb, `rooms/${cleanCode}/meta`), { updatedAt: now });
      await update(ref(firebaseDb, `rooms/${cleanCode}`), {
        lastAction: room.lastAction,
      });
    }

    return {
      ok: true,
      room,
      seatIndex: updatedPlayer.seatIndex,
      backend: useFirebase ? 'firebase' : 'local',
    };
  }

  if (room.status === 'playing' || room.status === 'finished') {
    return { ok: false, error: 'Match Already Started' };
  }

  // Filter active seats (release seats whose owners disconnected > 45s ago while waiting)
  const activeEntries = Object.entries(existingPlayers).filter(([, p]) => {
    if (!p.connected && p.disconnectedAt && now - p.disconnectedAt > RECONNECT_GRACE_MS) {
      return false;
    }
    return true;
  });

  const takenSeats = new Set(activeEntries.map(([, p]) => p.seatIndex));
  let nextSeat = -1;
  for (let i = 0; i < room.maxPlayers; i++) {
    if (!takenSeats.has(i)) {
      nextSeat = i;
      break;
    }
  }

  if (nextSeat === -1) {
    return { ok: false, error: 'Room Already Full' };
  }

  const newPlayer: RoomPlayer = {
    id: playerId,
    name: params.playerName.trim() || `Player ${nextSeat + 1}`,
    seatIndex: nextSeat,
    connected: true,
    lastSeen: now,
    disconnectedAt: null,
    wantsRematch: false,
    ...(params.avatar ? { avatar: params.avatar } : {}),
    ...(params.titleLabel ? { titleLabel: params.titleLabel } : {}),
  };

  const nextPlayers: Record<string, RoomPlayer> = {};
  for (const [k, p] of activeEntries) {
    nextPlayers[k] = p;
  }
  nextPlayers[playerId] = newPlayer;

  room.players = nextPlayers;
  room.updatedAt = now;
  if (room.meta) room.meta.updatedAt = now;
  room.lastAction = `${newPlayer.name} joined the table`;

  if (useFirebase && firebaseDb) {
    await update(ref(firebaseDb, `rooms/${cleanCode}/players`), { [playerId]: newPlayer });
    await update(ref(firebaseDb, `rooms/${cleanCode}/meta`), { updatedAt: now });
    await update(ref(firebaseDb, `rooms/${cleanCode}`), { lastAction: room.lastAction });
  }

  return {
    ok: true,
    room,
    seatIndex: nextSeat,
    backend: 'firebase',
  };
}

export async function updateRoomState<TState>(
  code: string,
  patch: Partial<
    Pick<
      RoomData<TState>,
      'status' | 'gameState' | 'turnStartedAt' | 'gameConfig' | 'lastAction' | 'matchId' | 'winner' | 'endReason'
    >
  >
): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  const now = Date.now();

  if (isFirebaseConnected() && firebaseDb) {
    const combinedUpdates: Record<string, unknown> = {
      'meta/updatedAt': now,
    };

    if (patch.status !== undefined) combinedUpdates['meta/status'] = patch.status;
    if (patch.matchId !== undefined) combinedUpdates['meta/matchId'] = patch.matchId;
    if (patch.winner !== undefined) combinedUpdates['meta/winner'] = patch.winner;
    if (patch.endReason !== undefined) combinedUpdates['meta/endReason'] = patch.endReason;
    if (patch.gameConfig !== undefined) combinedUpdates['meta/gameConfig'] = patch.gameConfig;
    if (patch.gameState !== undefined) combinedUpdates.gameState = patch.gameState;
    if (patch.turnStartedAt !== undefined) combinedUpdates.turnTimestamp = patch.turnStartedAt;
    if (patch.lastAction !== undefined) combinedUpdates.lastAction = patch.lastAction;

    await update(ref(firebaseDb, `rooms/${cleanCode}`), combinedUpdates);
    return;
  }

  if (isServerBackendConnected() || (await ensureServerBackendChecked())) {
    await serverApiJson(`/api/rooms/${cleanCode}/state`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return;
  }

  const rooms = readLocalRooms();
  const current = rooms[cleanCode];
  if (!current) return;
  const nextStatus = patch.status ?? current.status;
  const nextMatchId = patch.matchId !== undefined ? patch.matchId : current.matchId;
  const nextWinner = patch.winner !== undefined ? patch.winner : current.winner ?? null;
  const nextEndReason = patch.endReason !== undefined ? patch.endReason : current.endReason ?? null;
  const nextGameConfig = patch.gameConfig ?? current.gameConfig;
  const nextTurnTs = patch.turnStartedAt ?? current.turnTimestamp ?? current.turnStartedAt;

  const updated: RoomData = {
    ...current,
    ...patch,
    status: nextStatus,
    ...(nextMatchId ? { matchId: nextMatchId } : {}),
    winner: nextWinner,
    endReason: nextEndReason,
    gameConfig: nextGameConfig,
    turnStartedAt: nextTurnTs,
    turnTimestamp: nextTurnTs,
    updatedAt: now,
    meta: {
      ...(current.meta || {
        code: current.code,
        gameId: current.gameId,
        hasPassword: current.hasPassword,
        ...(current.passwordHash ? { passwordHash: current.passwordHash } : {}),
        hostId: current.hostId,
        maxPlayers: current.maxPlayers,
        status: nextStatus,
        gameConfig: nextGameConfig,
        rematchCount: current.rematchCount || 0,
        createdAt: current.createdAt,
        updatedAt: now,
      }),
      status: nextStatus,
      ...(nextMatchId ? { matchId: nextMatchId } : {}),
      winner: nextWinner,
      endReason: nextEndReason,
      gameConfig: nextGameConfig,
      updatedAt: now,
    },
  };
  rooms[cleanCode] = updated;
  writeLocalRooms(rooms);
  notifyLocalListeners(cleanCode, updated);
}

export async function forfeitOnlineRoom(
  code: string,
  params?: {
    leavingPlayerId?: string;
    leavingName?: string;
    winnerSeat?: number;
  }
): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return;
  const leavingId = params?.leavingPlayerId || getOrCreatePlayerId();
  const now = Date.now();

  if (isFirebaseConnected() && firebaseDb) {
    try {
      const snap = await get(ref(firebaseDb, `rooms/${cleanCode}`));
      if (!snap.exists()) return;
      const room = normalizeRoomData(snap.val());
      if (!room || room.status !== 'playing') return;

      const sortedPlayers = Object.values(room.players || {}).sort(
        (a, b) => a.seatIndex - b.seatIndex
      );
      if (sortedPlayers.length < 2) return;

      const loser =
        room.players[leavingId] ||
        sortedPlayers.find((p) => !p.connected) ||
        sortedPlayers[0];
      const loserSeat = loser?.seatIndex ?? 0;
      const loserName = (params?.leavingName || loser?.name || 'Player').trim() || 'Player';

      const winnerPlayer =
        typeof params?.winnerSeat === 'number'
          ? sortedPlayers.find((p) => p.seatIndex === params.winnerSeat)
          : sortedPlayers.find((p) => p.id !== loser?.id && p.connected) ||
            sortedPlayers.find((p) => p.seatIndex !== loserSeat);
      if (!winnerPlayer) return;

      const endReason = `forfeit:${loserSeat}:${encodeURIComponent(loserName)}`;
      const updates: Record<string, unknown> = {
        'meta/status': 'finished',
        'meta/winner': winnerPlayer.seatIndex,
        'meta/endReason': endReason,
        'meta/updatedAt': now,
        lastAction: `${loserName} انسحب من المباراة`,
      };
      if (loser && room.players[loser.id]) {
        updates[`players/${loser.id}/connected`] = false;
        updates[`players/${loser.id}/disconnectedAt`] = now;
      }
      await update(ref(firebaseDb, `rooms/${cleanCode}`), updates);
    } catch {
      // ignore transient disconnect forfeit failure
    }
    return;
  }

  if (isServerBackendConnected() || (await ensureServerBackendChecked())) {
    await serverApiJson(`/api/rooms/${cleanCode}/forfeit`, {
      method: 'POST',
      body: JSON.stringify({
        leavingPlayerId: leavingId,
        leavingName: params?.leavingName,
        winnerSeat: params?.winnerSeat,
      }),
    }).catch(() => {});
    return;
  }

  const rooms = readLocalRooms();
  const current = rooms[cleanCode];
  if (!current || current.status !== 'playing') return;
  const sortedPlayers = Object.values(current.players || {}).sort(
    (a, b) => a.seatIndex - b.seatIndex
  );
  if (sortedPlayers.length < 2) return;
  const loser = current.players[leavingId] || sortedPlayers[0];
  const winnerPlayer =
    typeof params?.winnerSeat === 'number'
      ? sortedPlayers.find((p) => p.seatIndex === params.winnerSeat)
      : sortedPlayers.find((p) => p.id !== loser.id);
  if (!winnerPlayer) return;
  const loserName = (params?.leavingName || loser.name || 'Player').trim() || 'Player';
  const endReason = `forfeit:${loser.seatIndex}:${encodeURIComponent(loserName)}`;
  const updated: RoomData = {
    ...current,
    status: 'finished',
    winner: winnerPlayer.seatIndex,
    endReason,
    lastAction: `${loserName} انسحب من المباراة`,
    updatedAt: now,
    meta: current.meta
      ? {
          ...current.meta,
          status: 'finished',
          winner: winnerPlayer.seatIndex,
          endReason,
          updatedAt: now,
        }
      : undefined,
  };
  rooms[cleanCode] = updated;
  writeLocalRooms(rooms);
  notifyLocalListeners(cleanCode, updated);
}

export function forfeitOnlineRoomBeacon(
  code: string,
  leavingPlayerId: string,
  leavingName: string
): void {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return;

  if (isFirebaseConnected()) {
    void forfeitOnlineRoom(cleanCode, { leavingPlayerId, leavingName });
    return;
  }

  const url = `/api/rooms/${cleanCode}/forfeit`;

  if (isServerBackendConnected() && typeof navigator !== 'undefined' && navigator.sendBeacon) {
    const body = JSON.stringify({ leavingPlayerId, leavingName });
    try {
      const sent = navigator.sendBeacon(
        url,
        new Blob([body], { type: 'application/json' })
      );
      if (sent) return;
    } catch {
      // fallback to keepalive fetch
    }
  }

  if (isServerBackendConnected()) {
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leavingPlayerId, leavingName }),
      keepalive: true,
    }).catch(() => {});
  }
}

export async function sendRoomReaction(
  code: string,
  senderName: string,
  emoji: string,
  text?: string
): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  const reaction: RoomReaction = {
    id: Math.random().toString(36).slice(2, 9),
    senderName,
    emoji,
    ...(text ? { text } : {}),
    timestamp: Date.now(),
  };

  if (isFirebaseConnected() && firebaseDb) {
    const snap = await get(ref(firebaseDb, `rooms/${cleanCode}/chatReactions`));
    const list = snap.exists()
      ? toReactionArray(snap.val() as RoomReaction[] | Record<string, RoomReaction>)
      : [];
    const next = [...list.slice(-14), reaction];
    await set(ref(firebaseDb, `rooms/${cleanCode}/chatReactions`), next);
    return;
  }

  if (isServerBackendConnected() || (await ensureServerBackendChecked())) {
    await serverApiJson(`/api/rooms/${cleanCode}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ senderName, emoji, ...(text ? { text } : {}) }),
    });
    return;
  }

  const rooms = readLocalRooms();
  const current = rooms[cleanCode];
  if (!current) return;
  const next = [...(current.reactions || []).slice(-14), reaction];
  const updated: RoomData = {
    ...current,
    reactions: next,
    chatReactions: next,
    updatedAt: Date.now(),
  };
  rooms[cleanCode] = updated;
  writeLocalRooms(rooms);
  notifyLocalListeners(cleanCode, updated);
}

export async function sendRoomSocialEvent(
  code: string,
  params: {
    senderName: string;
    type: 'chat' | 'emoji' | 'taunt';
    text?: string;
    emoji?: string;
    tauntId?: VoiceTauntId;
  }
): Promise<RoomSocialEvent> {
  const cleanCode = code.trim().toUpperCase();
  const senderId = getOrCreatePlayerId();
  const ev: RoomSocialEvent = {
    id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    senderId,
    senderName: params.senderName.trim() || 'Player',
    type: params.type,
    ...(params.text ? { text: params.text.trim().slice(0, 140) } : {}),
    ...(params.emoji ? { emoji: params.emoji } : {}),
    ...(params.tauntId ? { tauntId: params.tauntId } : {}),
    timestamp: Date.now(),
  };

  if (isFirebaseConnected() && firebaseDb) {
    const eventsRef = ref(firebaseDb, `rooms/${cleanCode}/socialEvents`);
    await push(eventsRef, ev);
    return ev;
  }

  if (isServerBackendConnected() || (await ensureServerBackendChecked())) {
    const { data } = await serverApiJson<{ event?: RoomSocialEvent }>(
      `/api/rooms/${cleanCode}/social`,
      {
        method: 'POST',
        body: JSON.stringify({
          senderId,
          senderName: ev.senderName,
          type: params.type,
          ...(ev.text ? { text: ev.text } : {}),
          ...(ev.emoji ? { emoji: ev.emoji } : {}),
          ...(ev.tauntId ? { tauntId: ev.tauntId } : {}),
        }),
      }
    );
    return data?.event || ev;
  }

  const rooms = readLocalRooms();
  const current = rooms[cleanCode];
  if (!current) return ev;
  const next = [...(current.socialEvents || []).slice(-39), ev];
  const updated: RoomData = {
    ...current,
    socialEvents: next,
    updatedAt: Date.now(),
  };
  rooms[cleanCode] = updated;
  writeLocalRooms(rooms);
  notifyLocalListeners(cleanCode, updated);
  return ev;
}

export function subscribeToSocialEvents(
  code: string,
  callback: (events: RoomSocialEvent[]) => void
): () => void {
  const cleanCode = code.trim().toUpperCase();

  if (isFirebaseConnected() && firebaseDb) {
    const q = query(ref(firebaseDb, `rooms/${cleanCode}/socialEvents`), limitToLast(40));
    const unsub: Unsubscribe = onValue(q, (snap) => {
      callback(
        snap.exists()
          ? toSocialArray(snap.val() as RoomSocialEvent[] | Record<string, RoomSocialEvent>)
          : []
      );
    });
    return () => unsub();
  }

  if (isServerBackendConnected()) {
    return subscribeServerSocial(cleanCode, callback);
  }

  const emitFromStore = () => {
    const rooms = readLocalRooms();
    callback(rooms[cleanCode]?.socialEvents || []);
  };
  emitFromStore();

  const onMessage = (e: MessageEvent) => {
    if (e.data?.type === 'ROOM_UPDATE' && e.data?.code === cleanCode) {
      callback(toSocialArray(e.data.room?.socialEvents));
    }
  };
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent).detail;
    if (detail?.code === cleanCode) {
      callback(toSocialArray(detail.room?.socialEvents));
    }
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === LOCAL_ROOMS_KEY) emitFromStore();
  };

  broadcastChannel?.addEventListener('message', onMessage);
  window.addEventListener('majlis-room-update', onCustom);
  window.addEventListener('storage', onStorage);

  return () => {
    broadcastChannel?.removeEventListener('message', onMessage);
    window.removeEventListener('majlis-room-update', onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export async function toggleRematchVote(code: string, wantsRematch: boolean): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  const playerId = getOrCreatePlayerId();
  const now = Date.now();

  if (isFirebaseConnected() && firebaseDb) {
    await update(ref(firebaseDb, `rooms/${cleanCode}/players/${playerId}`), {
      wantsRematch,
      connected: true,
      disconnectedAt: null,
      lastSeen: now,
    });
    return;
  }

  if (isServerBackendConnected() || (await ensureServerBackendChecked())) {
    await serverApiJson(`/api/rooms/${cleanCode}/rematch-vote`, {
      method: 'POST',
      body: JSON.stringify({ playerId, wantsRematch }),
    });
    return;
  }

  const rooms = readLocalRooms();
  const current = rooms[cleanCode];
  if (!current || !current.players[playerId]) return;
  current.players[playerId] = {
    ...current.players[playerId],
    wantsRematch,
    connected: true,
    disconnectedAt: null,
    lastSeen: now,
  };
  current.updatedAt = now;
  rooms[cleanCode] = current;
  writeLocalRooms(rooms);
  notifyLocalListeners(cleanCode, current);
}

export async function resetRoomForRematch(code: string): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  const now = Date.now();
  const nextMatchId = generateMatchId();

  if (isFirebaseConnected() && firebaseDb) {
    const snap = await get(ref(firebaseDb, `rooms/${cleanCode}`));
    if (!snap.exists()) return;
    const room = normalizeRoomData(snap.val() as RawRtdbRoom, cleanCode);
    if (!room) return;

    const resetPlayers: Record<string, RoomPlayer> = {};
    for (const [k, p] of Object.entries(room.players)) {
      resetPlayers[k] = { ...p, wantsRematch: false };
    }
    const nextRematchCount = (room.rematchCount || 0) + 1;

    await update(ref(firebaseDb, `rooms/${cleanCode}/meta`), {
      status: 'playing',
      matchId: nextMatchId,
      winner: null,
      endReason: null,
      rematchCount: nextRematchCount,
      updatedAt: now,
    });
    await set(ref(firebaseDb, `rooms/${cleanCode}/players`), resetPlayers);
    await update(ref(firebaseDb, `rooms/${cleanCode}`), {
      gameState: null,
      turnTimestamp: now,
      lastAction: `Rematch #${nextRematchCount} started`,
    });
    return;
  }

  if (isServerBackendConnected() || (await ensureServerBackendChecked())) {
    await serverApiJson(`/api/rooms/${cleanCode}/rematch-reset`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return;
  }

  const rooms = readLocalRooms();
  const current = rooms[cleanCode];
  if (!current) return;

  const resetPlayers: Record<string, RoomPlayer> = {};
  for (const [k, p] of Object.entries(current.players)) {
    resetPlayers[k] = { ...p, wantsRematch: false };
  }
  const nextRematchCount = (current.rematchCount || 0) + 1;
  const updated: RoomData = {
    ...current,
    status: 'playing',
    matchId: nextMatchId,
    winner: null,
    endReason: null,
    players: resetPlayers,
    gameState: null,
    turnStartedAt: now,
    turnTimestamp: now,
    lastAction: `Rematch #${nextRematchCount} started`,
    rematchCount: nextRematchCount,
    updatedAt: now,
    meta: {
      ...(current.meta || {
        code: current.code,
        gameId: current.gameId,
        hasPassword: current.hasPassword,
        ...(current.passwordHash ? { passwordHash: current.passwordHash } : {}),
        hostId: current.hostId,
        maxPlayers: current.maxPlayers,
        status: 'playing',
        gameConfig: current.gameConfig,
        createdAt: current.createdAt,
        updatedAt: now,
      }),
      status: 'playing',
      matchId: nextMatchId,
      winner: null,
      endReason: null,
      rematchCount: nextRematchCount,
      updatedAt: now,
    },
  };

  rooms[cleanCode] = updated;
  writeLocalRooms(rooms);
  notifyLocalListeners(cleanCode, updated);
}

export async function touchHeartbeat(code: string): Promise<number> {
  const cleanCode = code.trim().toUpperCase();
  const playerId = getOrCreatePlayerId();
  const t0 = performance.now();
  const now = Date.now();

  if (isFirebaseConnected() && firebaseDb) {
    await update(ref(firebaseDb, `rooms/${cleanCode}/players/${playerId}`), {
      connected: true,
      disconnectedAt: null,
      lastSeen: now,
    }).catch(() => {});
    return Math.max(12, Math.round(performance.now() - t0));
  }

  if (isServerBackendConnected()) {
    await serverApiJson(`/api/rooms/${cleanCode}/heartbeat`, {
      method: 'POST',
      body: JSON.stringify({ playerId }),
    }).catch(() => {});
    return Math.max(8, Math.round(performance.now() - t0));
  }

  const rooms = readLocalRooms();
  const current = rooms[cleanCode];
  if (current && current.players[playerId]) {
    current.players[playerId] = {
      ...current.players[playerId],
      connected: true,
      disconnectedAt: null,
      lastSeen: now,
    };
    writeLocalRooms(rooms);
    notifyLocalListeners(cleanCode, current);
  }
  return Math.max(2, Math.round(performance.now() - t0));
}

export function subscribeToRoom<TState = unknown>(
  code: string,
  callback: (room: RoomData<TState> | null) => void
): () => void {
  const cleanCode = code.trim().toUpperCase();
  const playerId = getOrCreatePlayerId();

  if (isFirebaseConnected() && firebaseDb) {
    const cleanupPresence = registerPresence(cleanCode, playerId);
    const roomRef = ref(firebaseDb, `rooms/${cleanCode}`);
    const unsub: Unsubscribe = onValue(roomRef, (snap) => {
      callback(
        snap.exists()
          ? normalizeRoomData<TState>(snap.val() as RawRtdbRoom<TState>, cleanCode)
          : null
      );
    });
    return () => {
      cleanupPresence();
      unsub();
    };
  }

  if (isServerBackendConnected()) {
    return subscribeServerRoom(cleanCode, playerId, (room) => {
      callback((room as RoomData<TState>) || null);
    });
  }

  let disposed = false;
  let unsubAsync: (() => void) | null = null;
  void ensureServerBackendChecked().then((ok) => {
    if (disposed || !ok) return;
    unsubAsync = subscribeServerRoom(cleanCode, playerId, (room) => {
      callback((room as RoomData<TState>) || null);
    });
  });
  return () => {
    disposed = true;
    unsubAsync?.();
  };
}

// ============================================================================
// SPECTATOR MODE ("مشاهدة المباراة")
// ============================================================================

export async function joinAsSpectator(params: {
  code: string;
  playerName: string;
  password?: string;
  expectedGameId?: GameId;
}): Promise<
  | { ok: true; room: RoomData; backend: 'firebase' | 'server' | 'local' }
  | { ok: false; error: 'Room Not Found' | 'Incorrect Password' | 'Game Mismatch' | 'Server Unavailable' }
> {
  const cleanCode = extractRoomCodeInput(params.code);
  if (!cleanCode || cleanCode.length !== 6) {
    return { ok: false, error: 'Room Not Found' };
  }

  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'none') {
    return { ok: false, error: 'Server Unavailable' };
  }

  const spectatorId = getOrCreatePlayerId();
  if (backend === 'server') {
    const { data } = await serverApiJson<
      | { ok: true; room: RoomData }
      | { ok: false; error: 'Room Not Found' | 'Incorrect Password' | 'Game Mismatch' }
    >(`/api/rooms/${cleanCode}/spectate`, {
      method: 'POST',
      body: JSON.stringify({
        playerId: spectatorId,
        playerName: params.playerName.trim() || 'Spectator',
        password: params.password || '',
        expectedGameId: params.expectedGameId,
      }),
    });
    if (data && data.ok) {
      return { ok: true, room: data.room, backend: 'server' };
    }
    return { ok: false, error: (data && 'error' in data && data.error) || 'Room Not Found' };
  }

  const room = await peekRoom(cleanCode);
  if (!room) return { ok: false, error: 'Room Not Found' };
  if (params.expectedGameId && room.gameId !== params.expectedGameId) {
    return { ok: false, error: 'Game Mismatch' };
  }
  if (room.hasPassword) {
    const enteredHash = hashPassword((params.password || '').trim());
    if (enteredHash !== room.passwordHash) {
      return { ok: false, error: 'Incorrect Password' };
    }
  }

  const entry = {
    id: spectatorId,
    name: params.playerName.trim() || 'Spectator',
    joinedAt: Date.now(),
  };

  if (isFirebaseConnected() && firebaseDb) {
    const specRef = ref(firebaseDb, `rooms/${cleanCode}/spectators/${spectatorId}`);
    await set(specRef, entry);
    onDisconnect(specRef).remove().catch(() => {});
    return { ok: true, room, backend: 'firebase' };
  }

  return { ok: false, error: 'Server Unavailable' };
}

// ============================================================================
// ONE-TAP QUICK MATCHMAKING ("لعب عشوائي سريع")
// ============================================================================

interface QuickMatchEntry {
  playerId: string;
  playerName: string;
  avatar?: string;
  titleLabel?: string;
  gameConfig?: Partial<GameLaunchConfig>;
  createdAt: number;
  matchedRoomCode?: string;
  guestId?: string;
}

const LOCAL_QUEUE_KEY = 'majlis_quick_match_queue_v1';

function readLocalQueue(): Record<string, Record<string, QuickMatchEntry>> {
  try {
    const raw = localStorage.getItem(LOCAL_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, Record<string, QuickMatchEntry>>) : {};
  } catch {
    return {};
  }
}

function writeLocalQueue(q: Record<string, Record<string, QuickMatchEntry>>): void {
  try {
    localStorage.setItem(LOCAL_QUEUE_KEY, JSON.stringify(q));
    broadcastChannel?.postMessage({ type: 'QUEUE_UPDATE', queue: q });
  } catch {
    // ignore storage errors
  }
}

export async function cancelQuickMatch(gameId: GameId): Promise<void> {
  const myId = getOrCreatePlayerId();
  if (isFirebaseConnected() && firebaseDb) {
    await set(ref(firebaseDb, `matchmaking/${gameId}/${myId}`), null).catch(() => {});
    return;
  }
  if (isServerBackendConnected()) {
    await serverApiJson(`/api/matchmaking/${gameId}/${myId}`, { method: 'DELETE' }).catch(() => {});
    return;
  }
  const q = readLocalQueue();
  if (q[gameId]?.[myId]) {
    delete q[gameId][myId];
    writeLocalQueue(q);
  }
}

export async function findOrWaitQuickMatch(params: {
  gameId: GameId;
  playerName: string;
  avatar?: string;
  titleLabel?: string;
  gameConfig: Partial<GameLaunchConfig>;
  onMatched: (info: { room: RoomData; seatIndex: number; isHost: boolean }) => void;
}): Promise<() => void> {
  const myId = getOrCreatePlayerId();
  const now = Date.now();
  const MAX_WAIT_TTL = 90_000;
  let settled = false;
  const cleanups: Array<() => void> = [];

  const cleanup = () => {
    settled = true;
    for (const fn of cleanups) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
    void cancelQuickMatch(params.gameId);
  };

  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'none') {
    throw new Error('تعذر الاتصال بسيرفر اللعب الأونلاين.');
  }

  if (backend === 'server') {
    const unsubMatch = subscribeServerQuickMatch(params.gameId, myId, (info) => {
      if (settled) return;
      settled = true;
      unsubMatch();
      params.onMatched(info);
    });
    cleanups.push(unsubMatch);

    const { data } = await serverApiJson<{
      matched?: boolean;
      room?: RoomData;
      seatIndex?: number;
      isHost?: boolean;
    }>(`/api/matchmaking/${params.gameId}/find`, {
      method: 'POST',
      body: JSON.stringify({
        playerId: myId,
        playerName: params.playerName.trim() || 'Player',
        avatar: params.avatar,
        titleLabel: params.titleLabel,
        gameConfig: params.gameConfig,
      }),
    });

    if (data?.matched && data.room && !settled) {
      settled = true;
      unsubMatch();
      params.onMatched({
        room: data.room,
        seatIndex: data.seatIndex ?? 1,
        isHost: Boolean(data.isHost),
      });
    }
    return cleanup;
  }

  if (isFirebaseConnected() && firebaseDb) {
    const db = firebaseDb;
    const queueRef = ref(db, `matchmaking/${params.gameId}`);
    const snap = await get(queueRef);
    const entries = (snap.exists() ? snap.val() : {}) as Record<string, QuickMatchEntry | null>;

    // Look for an unmatched waiting player
    let targetWaiter: QuickMatchEntry | null = null;
    for (const [key, entry] of Object.entries(entries)) {
      if (!entry || key === myId || entry.playerId === myId) continue;
      if (entry.matchedRoomCode) continue;
      if (now - (entry.createdAt || 0) > MAX_WAIT_TTL) continue;
      if (!targetWaiter || entry.createdAt < targetWaiter.createdAt) {
        targetWaiter = entry;
      }
    }

    if (targetWaiter) {
      const normalizedConfig: Partial<GameLaunchConfig> = {
        ...params.gameConfig,
        ...(params.gameId === 'ludo' ? { ludoVariant: '2p' } : {}),
      };
      const { room } = await createRoom({
        gameId: params.gameId,
        hostName: params.playerName,
        maxPlayers: 2,
        gameConfig: normalizedConfig,
        avatar: params.avatar,
        titleLabel: params.titleLabel,
      });

      await update(ref(db, `matchmaking/${params.gameId}/${targetWaiter.playerId}`), {
        matchedRoomCode: room.code,
        guestId: myId,
      });

      const unsubRoom = subscribeToRoom(room.code, (liveRoom) => {
        if (settled || !liveRoom) return;
        const count = Object.keys(liveRoom.players || {}).length;
        if (count >= 2 && liveRoom.status === 'waiting') {
          void updateRoomState(room.code, {
            status: 'playing',
            matchId: liveRoom.matchId || generateMatchId(),
            gameState: null,
            winner: null,
            endReason: null,
            turnStartedAt: Date.now(),
            lastAction: 'Quick Match started',
          });
        } else if (liveRoom.status === 'playing') {
          settled = true;
          unsubRoom();
          params.onMatched({ room: liveRoom, seatIndex: 0, isHost: true });
        }
      });
      cleanups.push(unsubRoom);
      return cleanup;
    }

    // No waiter found -> enter queue and wait
    const myRef = ref(db, `matchmaking/${params.gameId}/${myId}`);
    const entry: QuickMatchEntry = {
      playerId: myId,
      playerName: params.playerName.trim() || 'Player',
      ...(params.avatar ? { avatar: params.avatar } : {}),
      ...(params.titleLabel ? { titleLabel: params.titleLabel } : {}),
      gameConfig: params.gameConfig,
      createdAt: now,
    };
    await set(myRef, entry);
    onDisconnect(myRef).remove().catch(() => {});

    const unsubWait = onValue(myRef, async (s) => {
      if (settled || !s.exists()) return;
      const val = s.val() as QuickMatchEntry;
      if (val.matchedRoomCode) {
        settled = true;
        unsubWait();
        await set(myRef, null).catch(() => {});
        const joined = await joinRoom({
          code: val.matchedRoomCode,
          playerName: params.playerName,
          expectedGameId: params.gameId,
          avatar: params.avatar,
          titleLabel: params.titleLabel,
        });
        if (joined.ok) {
          params.onMatched({
            room: joined.room,
            seatIndex: joined.seatIndex,
            isHost: false,
          });
        }
      }
    });
    cleanups.push(unsubWait);
    return cleanup;
  }

  // Local BroadcastChannel + localStorage fallback
  const q = readLocalQueue();
  const gameQueue = q[params.gameId] || {};
  let localWaiter: QuickMatchEntry | null = null;
  for (const [key, entry] of Object.entries(gameQueue)) {
    if (!entry || key === myId || entry.matchedRoomCode) continue;
    if (now - entry.createdAt > MAX_WAIT_TTL) continue;
    localWaiter = entry;
    break;
  }

  if (localWaiter) {
    const normalizedConfig: Partial<GameLaunchConfig> = {
      ...params.gameConfig,
      ...(params.gameId === 'ludo' ? { ludoVariant: '2p' } : {}),
    };
    const { room } = await createRoom({
      gameId: params.gameId,
      hostName: params.playerName,
      maxPlayers: 2,
      gameConfig: normalizedConfig,
      avatar: params.avatar,
      titleLabel: params.titleLabel,
    });
    gameQueue[localWaiter.playerId] = {
      ...localWaiter,
      matchedRoomCode: room.code,
      guestId: myId,
    };
    q[params.gameId] = gameQueue;
    writeLocalQueue(q);

    const unsubRoom = subscribeToRoom(room.code, (liveRoom) => {
      if (settled || !liveRoom) return;
      const count = Object.keys(liveRoom.players || {}).length;
      if (count >= 2 && liveRoom.status === 'waiting') {
        void updateRoomState(room.code, {
          status: 'playing',
          matchId: liveRoom.matchId || generateMatchId(),
          gameState: null,
          winner: null,
          endReason: null,
          turnStartedAt: Date.now(),
          lastAction: 'Quick Match started',
        });
      } else if (liveRoom.status === 'playing') {
        settled = true;
        unsubRoom();
        params.onMatched({ room: liveRoom, seatIndex: 0, isHost: true });
      }
    });
    cleanups.push(unsubRoom);
    return cleanup;
  }

  gameQueue[myId] = {
    playerId: myId,
    playerName: params.playerName.trim() || 'Player',
    createdAt: now,
    gameConfig: params.gameConfig,
  };
  q[params.gameId] = gameQueue;
  writeLocalQueue(q);

  const checkLocalMatch = async () => {
    if (settled) return;
    const latest = readLocalQueue()[params.gameId]?.[myId];
    if (latest?.matchedRoomCode) {
      settled = true;
      await cancelQuickMatch(params.gameId);
      const joined = await joinRoom({
        code: latest.matchedRoomCode,
        playerName: params.playerName,
        expectedGameId: params.gameId,
        avatar: params.avatar,
        titleLabel: params.titleLabel,
      });
      if (joined.ok) {
        params.onMatched({ room: joined.room, seatIndex: joined.seatIndex, isHost: false });
      }
    }
  };

  const onStorage = (e: StorageEvent) => {
    if (e.key === LOCAL_QUEUE_KEY) void checkLocalMatch();
  };
  const onMsg = (e: MessageEvent) => {
    if (e.data?.type === 'QUEUE_UPDATE') void checkLocalMatch();
  };
  window.addEventListener('storage', onStorage);
  broadcastChannel?.addEventListener('message', onMsg);
  cleanups.push(() => {
    window.removeEventListener('storage', onStorage);
    broadcastChannel?.removeEventListener('message', onMsg);
  });

  return cleanup;
}

// ============================================================================
// WEBRTC VOICE SIGNALING (rooms/{roomCode}/voicePeers & voiceSignaling)
// ============================================================================

export interface VoicePeerState {
  id: string;
  name: string;
  micActive: boolean;
  speaking: boolean;
  updatedAt: number;
}

export interface VoiceSdpPayload {
  type: 'offer' | 'answer';
  sdp: string;
  fromId: string;
  sessionId: string;
  updatedAt: number;
}

export interface VoicePairSignalingData {
  offer?: VoiceSdpPayload;
  answer?: VoiceSdpPayload;
  [candidateBucket: `candidates_${string}`]: Record<string, RTCIceCandidateInit> | undefined;
}

export interface WebRtcSignalMessage {
  id: string;
  fromId: string;
  toId: string;
  type: 'offer' | 'answer' | 'ice';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  timestamp: number;
}

export function getVoicePairKey(idA: string, idB: string): string {
  return [idA, idB].sort().join('__');
}

export async function setVoicePeerState(
  roomCode: string,
  state: Omit<VoicePeerState, 'id'>
): Promise<void> {
  const cleanCode = roomCode.trim().toUpperCase();
  const myId = getOrCreatePlayerId();
  const payload: VoicePeerState = { id: myId, ...state };

  if (isFirebaseConnected() && firebaseDb) {
    const peerRef = ref(firebaseDb, `rooms/${cleanCode}/voicePeers/${myId}`);
    onDisconnect(peerRef).remove().catch(() => {});
    await set(peerRef, payload).catch(() => {});
    return;
  }

  if (isServerBackendConnected() || (await ensureServerBackendChecked())) {
    await serverApiJson(`/api/rooms/${cleanCode}/voice/peers/${myId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }).catch(() => {});
  }
}

export async function removeVoicePeerState(roomCode: string): Promise<void> {
  const cleanCode = roomCode.trim().toUpperCase();
  const myId = getOrCreatePlayerId();
  if (isFirebaseConnected() && firebaseDb) {
    await set(ref(firebaseDb, `rooms/${cleanCode}/voicePeers/${myId}`), null).catch(() => {});
    try {
      const sigRootRef = ref(firebaseDb, `rooms/${cleanCode}/voiceSignaling`);
      const snap = await get(sigRootRef);
      if (snap.exists()) {
        const allPairs = snap.val() as Record<string, unknown>;
        const removals: Promise<void>[] = [];
        for (const pairKey of Object.keys(allPairs)) {
          const parts = pairKey.split('__');
          if (parts.includes(myId) && firebaseDb) {
            removals.push(
              set(ref(firebaseDb, `rooms/${cleanCode}/voiceSignaling/${pairKey}`), null).catch(
                () => {}
              )
            );
          }
        }
        await Promise.all(removals);
      }
    } catch {
      // ignore cleanup failures
    }
    return;
  }

  if (isServerBackendConnected()) {
    await serverApiJson(`/api/rooms/${cleanCode}/voice/peers/${myId}`, {
      method: 'DELETE',
    }).catch(() => {});
  }
}

export function subscribeToVoicePeers(
  roomCode: string,
  cb: (peers: Record<string, VoicePeerState>) => void
): () => void {
  const cleanCode = roomCode.trim().toUpperCase();
  if (isFirebaseConnected() && firebaseDb) {
    const peersRef = ref(firebaseDb, `rooms/${cleanCode}/voicePeers`);
    const unsub = onValue(peersRef, (snap) => {
      cb((snap.exists() ? snap.val() : {}) as Record<string, VoicePeerState>);
    });
    return () => unsub();
  }
  if (isServerBackendConnected()) {
    return subscribeServerVoicePeers(cleanCode, '', (peers) => {
      const normalized: Record<string, VoicePeerState> = {};
      for (const [id, p] of Object.entries(peers)) {
        if (!p) continue;
        normalized[id] = {
          id: p.id || id,
          name: p.name || 'Player',
          micActive: Boolean(p.isMicOn ?? p.micActive),
          speaking: Boolean(p.speaking),
          updatedAt: Number(p.updatedAt) || Date.now(),
        };
      }
      cb(normalized);
    });
  }
  let disposed = false;
  let unsubAsync: (() => void) | null = null;
  void ensureServerBackendChecked().then((ok) => {
    if (disposed || !ok) return;
    unsubAsync = subscribeServerVoicePeers(cleanCode, '', (peers) => {
      const normalized: Record<string, VoicePeerState> = {};
      for (const [id, p] of Object.entries(peers)) {
        if (!p) continue;
        normalized[id] = {
          id: p.id || id,
          name: p.name || 'Player',
          micActive: Boolean(p.isMicOn ?? p.micActive),
          speaking: Boolean(p.speaking),
          updatedAt: Number(p.updatedAt) || Date.now(),
        };
      }
      cb(normalized);
    });
  });
  return () => {
    disposed = true;
    unsubAsync?.();
  };
}

export async function initVoicePairAsCallerOffer(
  roomCode: string,
  pairKey: string,
  offer: VoiceSdpPayload
): Promise<void> {
  const cleanCode = roomCode.trim().toUpperCase();
  if (isFirebaseConnected() && firebaseDb) {
    const pairRef = ref(firebaseDb, `rooms/${cleanCode}/voiceSignaling/${pairKey}`);
    onDisconnect(pairRef).remove().catch(() => {});
    await set(pairRef, { offer }).catch(() => {});
    return;
  }
  if (isServerBackendConnected()) {
    await serverApiJson(`/api/rooms/${cleanCode}/voice/signals/${pairKey}`, {
      method: 'PUT',
      body: JSON.stringify({
        offer: { sdp: offer.sdp, from: offer.fromId, ts: offer.updatedAt },
      }),
    }).catch(() => {});
  }
}

export async function setVoicePairAnswer(
  roomCode: string,
  pairKey: string,
  answer: VoiceSdpPayload
): Promise<void> {
  const cleanCode = roomCode.trim().toUpperCase();
  if (isFirebaseConnected() && firebaseDb) {
    const pairRef = ref(firebaseDb, `rooms/${cleanCode}/voiceSignaling/${pairKey}`);
    onDisconnect(pairRef).remove().catch(() => {});
    await set(ref(firebaseDb, `rooms/${cleanCode}/voiceSignaling/${pairKey}/answer`), answer).catch(
      () => {}
    );
    return;
  }
  if (isServerBackendConnected()) {
    await serverApiJson(`/api/rooms/${cleanCode}/voice/signals/${pairKey}/answer`, {
      method: 'PUT',
      body: JSON.stringify({ sdp: answer.sdp, from: answer.fromId, ts: answer.updatedAt }),
    }).catch(() => {});
  }
}

export async function addVoicePairCandidate(
  roomCode: string,
  pairKey: string,
  fromId: string,
  candidate: RTCIceCandidateInit
): Promise<void> {
  const cleanCode = roomCode.trim().toUpperCase();
  if (isFirebaseConnected() && firebaseDb) {
    const bucketRef = ref(
      firebaseDb,
      `rooms/${cleanCode}/voiceSignaling/${pairKey}/candidates_${fromId}`
    );
    await push(bucketRef, candidate).catch(() => {});
    return;
  }
  if (isServerBackendConnected()) {
    await serverApiJson(`/api/rooms/${cleanCode}/voice/signals/${pairKey}/candidates/${fromId}`, {
      method: 'POST',
      body: JSON.stringify(candidate),
    }).catch(() => {});
  }
}

export async function clearVoicePairSignaling(
  roomCode: string,
  pairKey: string
): Promise<void> {
  const cleanCode = roomCode.trim().toUpperCase();
  if (isFirebaseConnected() && firebaseDb) {
    await set(ref(firebaseDb, `rooms/${cleanCode}/voiceSignaling/${pairKey}`), null).catch(() => {});
    return;
  }
  if (isServerBackendConnected()) {
    await serverApiJson(`/api/rooms/${cleanCode}/voice/signals/${pairKey}`, {
      method: 'DELETE',
    }).catch(() => {});
  }
}

export function subscribeToVoicePairSignaling(
  roomCode: string,
  pairKey: string,
  cb: (data: VoicePairSignalingData | null) => void
): () => void {
  const cleanCode = roomCode.trim().toUpperCase();
  if (isFirebaseConnected() && firebaseDb) {
    const pairRef = ref(firebaseDb, `rooms/${cleanCode}/voiceSignaling/${pairKey}`);
    const unsub = onValue(pairRef, (snap) => {
      cb(snap.exists() ? (snap.val() as VoicePairSignalingData) : null);
    });
    return () => unsub();
  }
  if (isServerBackendConnected()) {
    return subscribeServerVoicePair(cleanCode, pairKey, (data) => {
      cb((data as unknown as VoicePairSignalingData) || null);
    });
  }
  cb(null);
  return () => {};
}

export async function sendWebRtcSignal(
  _roomCode: string,
  _msg: Omit<WebRtcSignalMessage, 'id' | 'timestamp'>
): Promise<void> {
  // Retained only for legacy compatibility
}

export function subscribeToWebRtcSignals(
  _roomCode: string,
  _onSignal: (msg: WebRtcSignalMessage) => void
): () => void {
  return () => {};
}
