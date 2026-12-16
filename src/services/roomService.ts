import { initializeApp, getApps, deleteApp, FirebaseApp } from 'firebase/app';
import {
  getDatabase,
  ref,
  set,
  get,
  update,
  onValue,
  onDisconnect,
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
} from '../types/game';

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

const FIREBASE_CFG_KEY = 'majlis_firebase_config_v1';
const LOCAL_ROOMS_KEY = 'majlis_local_rooms_v1';
const PLAYER_ID_KEY = 'majlis_player_id_v1';
const PERSISTENT_PLAYER_ID_KEY = 'majlis_persistent_player_id_v1';

const DEFAULT_FIREBASE_CONFIG: FirebaseUserConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || '',
};

let firebaseApp: FirebaseApp | null = null;
let firebaseDb: Database | null = null;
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

function hasRequiredFirebaseKeys(cfg: Partial<FirebaseUserConfig> | null | undefined): cfg is FirebaseUserConfig {
  return Boolean(cfg && cfg.apiKey && cfg.apiKey.trim() && cfg.databaseURL && cfg.databaseURL.trim());
}

export function getSavedFirebaseConfig(): FirebaseUserConfig | null {
  try {
    const raw = localStorage.getItem(FIREBASE_CFG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FirebaseUserConfig;
    if (hasRequiredFirebaseKeys(parsed)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function getActiveFirebaseConfig(): FirebaseUserConfig | null {
  const saved = getSavedFirebaseConfig();
  if (saved) return saved;
  if (hasRequiredFirebaseKeys(DEFAULT_FIREBASE_CONFIG)) {
    const clean: FirebaseUserConfig = {
      apiKey: DEFAULT_FIREBASE_CONFIG.apiKey.trim(),
      databaseURL: DEFAULT_FIREBASE_CONFIG.databaseURL.trim(),
      ...(DEFAULT_FIREBASE_CONFIG.authDomain ? { authDomain: DEFAULT_FIREBASE_CONFIG.authDomain.trim() } : {}),
      ...(DEFAULT_FIREBASE_CONFIG.projectId ? { projectId: DEFAULT_FIREBASE_CONFIG.projectId.trim() } : {}),
      ...(DEFAULT_FIREBASE_CONFIG.storageBucket ? { storageBucket: DEFAULT_FIREBASE_CONFIG.storageBucket.trim() } : {}),
      ...(DEFAULT_FIREBASE_CONFIG.messagingSenderId
        ? { messagingSenderId: DEFAULT_FIREBASE_CONFIG.messagingSenderId.trim() }
        : {}),
      ...(DEFAULT_FIREBASE_CONFIG.appId ? { appId: DEFAULT_FIREBASE_CONFIG.appId.trim() } : {}),
      ...(DEFAULT_FIREBASE_CONFIG.measurementId
        ? { measurementId: DEFAULT_FIREBASE_CONFIG.measurementId.trim() }
        : {}),
    };
    return clean;
  }
  return null;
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
    if (parsed.apiKey && parsed.databaseURL) {
      return {
        apiKey: String(parsed.apiKey).trim(),
        databaseURL: String(parsed.databaseURL).trim(),
        ...(parsed.projectId ? { projectId: String(parsed.projectId).trim() } : {}),
        ...(parsed.authDomain ? { authDomain: String(parsed.authDomain).trim() } : {}),
        ...(parsed.storageBucket ? { storageBucket: String(parsed.storageBucket).trim() } : {}),
        ...(parsed.messagingSenderId
          ? { messagingSenderId: String(parsed.messagingSenderId).trim() }
          : {}),
        ...(parsed.appId ? { appId: String(parsed.appId).trim() } : {}),
        ...(parsed.measurementId ? { measurementId: String(parsed.measurementId).trim() } : {}),
      };
    }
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
      const apiKey = extract('apiKey');
      const databaseURL = extract('databaseURL');
      const projectId = extract('projectId');
      const authDomain = extract('authDomain');
      const storageBucket = extract('storageBucket');
      const messagingSenderId = extract('messagingSenderId');
      const appId = extract('appId');
      const measurementId = extract('measurementId');
      if (apiKey && databaseURL) {
        return {
          apiKey,
          databaseURL,
          ...(projectId ? { projectId } : {}),
          ...(authDomain ? { authDomain } : {}),
          ...(storageBucket ? { storageBucket } : {}),
          ...(messagingSenderId ? { messagingSenderId } : {}),
          ...(appId ? { appId } : {}),
          ...(measurementId ? { measurementId } : {}),
        };
      }
    }
  }
  return null;
}

export async function saveFirebaseConfig(config: FirebaseUserConfig | null): Promise<boolean> {
  try {
    if (firebaseApp) {
      await deleteApp(firebaseApp).catch(() => {});
      firebaseApp = null;
      firebaseDb = null;
    }
    if (!config) {
      localStorage.removeItem(FIREBASE_CFG_KEY);
      return initFirebaseFromSaved();
    }
    localStorage.setItem(FIREBASE_CFG_KEY, JSON.stringify(config));
    return initFirebaseFromSaved();
  } catch {
    return false;
  }
}

export function initFirebaseFromSaved(): boolean {
  const cfg = getActiveFirebaseConfig();
  if (!cfg) return false;
  try {
    const existing = getApps().find((a) => a.name === 'majlis-rtdb');
    if (existing) {
      firebaseApp = existing;
    } else {
      firebaseApp = initializeApp(cfg, 'majlis-rtdb');
    }
    firebaseDb = getDatabase(firebaseApp);
    return true;
  } catch {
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

if (typeof window !== 'undefined') {
  initFirebaseFromSaved();
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function hashPassword(pwd: string): string {
  let hash = 5381;
  for (let i = 0; i < pwd.length; i++) {
    hash = (hash * 33) ^ pwd.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}

interface RawRtdbRoom<TState = unknown> {
  meta?: RoomMeta;
  players?: Record<string, RoomPlayer>;
  gameState?: TState | null;
  turnTimestamp?: number;
  lastAction?: string;
  chatReactions?: RoomReaction[] | Record<string, RoomReaction>;
  // Legacy flat fields fallback
  code?: string;
  gameId?: GameId;
  passwordHash?: string;
  hasPassword?: boolean;
  hostId?: string;
  maxPlayers?: number;
  status?: 'waiting' | 'playing' | 'finished';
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
    gameConfig: raw.gameConfig || {},
    rematchCount: raw.rematchCount || 0,
    createdAt: raw.createdAt || Date.now(),
    updatedAt: raw.updatedAt || Date.now(),
  };

  const reactions = toReactionArray(raw.chatReactions ?? raw.reactions);
  const turnTs = raw.turnTimestamp ?? raw.turnStartedAt ?? meta.updatedAt;

  return {
    code: meta.code,
    gameId: meta.gameId,
    hasPassword: meta.hasPassword,
    ...(meta.passwordHash ? { passwordHash: meta.passwordHash } : {}),
    hostId: meta.hostId,
    maxPlayers: meta.maxPlayers,
    status: meta.status,
    meta,
    players: raw.players || {},
    gameConfig: meta.gameConfig || {},
    gameState: raw.gameState ?? null,
    turnStartedAt: turnTs,
    turnTimestamp: turnTs,
    lastAction: raw.lastAction || '',
    reactions,
    chatReactions: reactions,
    rematchCount: meta.rematchCount || 0,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
  };
}

function toRtdbPayload<TState>(room: RoomData<TState>): RawRtdbRoom<TState> {
  const meta: RoomMeta = room.meta ?? {
    code: room.code,
    gameId: room.gameId,
    hasPassword: room.hasPassword,
    ...(room.passwordHash ? { passwordHash: room.passwordHash } : {}),
    hostId: room.hostId,
    maxPlayers: room.maxPlayers,
    status: room.status,
    gameConfig: room.gameConfig,
    rematchCount: room.rematchCount || 0,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };

  return {
    meta,
    players: room.players,
    gameState: room.gameState,
    turnTimestamp: room.turnTimestamp ?? room.turnStartedAt,
    lastAction: room.lastAction || '',
    chatReactions: room.chatReactions ?? room.reactions ?? [],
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
    const cutoff = Date.now() - 12 * 60 * 60 * 1000;
    const pruned: Record<string, RawRtdbRoom> = {};
    for (const [k, v] of Object.entries(rooms)) {
      if ((v.updatedAt || v.createdAt) > cutoff) {
        pruned[k] = toRtdbPayload(v);
      }
    }
    localStorage.setItem(LOCAL_ROOMS_KEY, JSON.stringify(pruned));
  } catch {
    // ignore storage quota errors
  }
}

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
}

export async function createRoom(
  params: CreateRoomParams
): Promise<{ room: RoomData; backend: 'firebase' | 'local' }> {
  const code = (params.desiredCode?.trim().toUpperCase() || generateRoomCode()).slice(0, 6);
  const hostId = getOrCreatePlayerId();
  const now = Date.now();
  const cleanPwd = params.password?.trim() || '';

  const hostPlayer: RoomPlayer = {
    id: hostId,
    name: params.hostName.trim() || 'Player 1',
    seatIndex: 0,
    connected: true,
    lastSeen: now,
    disconnectedAt: null,
    wantsRematch: false,
  };

  const meta: RoomMeta = {
    code,
    gameId: params.gameId,
    hasPassword: cleanPwd.length > 0,
    ...(cleanPwd.length > 0 ? { passwordHash: hashPassword(cleanPwd) } : {}),
    hostId,
    maxPlayers: params.maxPlayers,
    status: 'waiting',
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
    registerPresence(code, hostId);
    return { room, backend: 'firebase' };
  }

  const rooms = readLocalRooms();
  rooms[code] = room;
  writeLocalRooms(rooms);
  notifyLocalListeners(code, room);
  return { room, backend: 'local' };
}

export type JoinRoomError =
  | 'Room Not Found'
  | 'Incorrect Password'
  | 'Room Already Full'
  | 'Match Already Started'
  | 'Game Mismatch';

export async function peekRoom(code: string): Promise<RoomData | null> {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode || cleanCode.length !== 6) return null;

  if (isFirebaseConnected() && firebaseDb) {
    const snap = await get(ref(firebaseDb, `rooms/${cleanCode}`));
    if (!snap.exists()) return null;
    return normalizeRoomData(snap.val() as RawRtdbRoom, cleanCode);
  }

  const rooms = readLocalRooms();
  return rooms[cleanCode] || null;
}

export async function joinRoom(params: {
  code: string;
  playerName: string;
  password?: string;
  expectedGameId?: GameId;
}): Promise<
  | { ok: true; room: RoomData; seatIndex: number; backend: 'firebase' | 'local' }
  | { ok: false; error: JoinRoomError }
> {
  const cleanCode = params.code.trim().toUpperCase();
  if (!cleanCode || cleanCode.length !== 6) {
    return { ok: false, error: 'Room Not Found' };
  }

  const playerId = getOrCreatePlayerId();
  const now = Date.now();
  const useFirebase = isFirebaseConnected() && firebaseDb;

  let room: RoomData | null = null;
  if (useFirebase && firebaseDb) {
    const snap = await get(ref(firebaseDb, `rooms/${cleanCode}`));
    if (snap.exists()) {
      room = normalizeRoomData(snap.val() as RawRtdbRoom, cleanCode);
    }
  } else {
    const rooms = readLocalRooms();
    room = rooms[cleanCode] || null;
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
      registerPresence(cleanCode, playerId);
    } else {
      const rooms = readLocalRooms();
      rooms[cleanCode] = room;
      writeLocalRooms(rooms);
      notifyLocalListeners(cleanCode, room);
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
    await set(ref(firebaseDb, `rooms/${cleanCode}/players`), nextPlayers);
    await update(ref(firebaseDb, `rooms/${cleanCode}/meta`), { updatedAt: now });
    await update(ref(firebaseDb, `rooms/${cleanCode}`), { lastAction: room.lastAction });
    registerPresence(cleanCode, playerId);
  } else {
    const rooms = readLocalRooms();
    rooms[cleanCode] = room;
    writeLocalRooms(rooms);
    notifyLocalListeners(cleanCode, room);
  }

  return {
    ok: true,
    room,
    seatIndex: nextSeat,
    backend: useFirebase ? 'firebase' : 'local',
  };
}

export async function updateRoomState<TState>(
  code: string,
  patch: Partial<
    Pick<RoomData<TState>, 'status' | 'gameState' | 'turnStartedAt' | 'gameConfig' | 'lastAction'>
  >
): Promise<void> {
  const cleanCode = code.trim().toUpperCase();
  const now = Date.now();

  if (isFirebaseConnected() && firebaseDb) {
    const rootUpdates: Record<string, unknown> = {};
    const metaUpdates: Record<string, unknown> = { updatedAt: now };

    if (patch.status !== undefined) metaUpdates.status = patch.status;
    if (patch.gameConfig !== undefined) metaUpdates.gameConfig = patch.gameConfig;
    if (patch.gameState !== undefined) rootUpdates.gameState = patch.gameState;
    if (patch.turnStartedAt !== undefined) rootUpdates.turnTimestamp = patch.turnStartedAt;
    if (patch.lastAction !== undefined) rootUpdates.lastAction = patch.lastAction;

    await update(ref(firebaseDb, `rooms/${cleanCode}/meta`), metaUpdates);
    if (Object.keys(rootUpdates).length > 0) {
      await update(ref(firebaseDb, `rooms/${cleanCode}`), rootUpdates);
    }
    return;
  }

  const rooms = readLocalRooms();
  const current = rooms[cleanCode];
  if (!current) return;
  const nextStatus = patch.status ?? current.status;
  const nextGameConfig = patch.gameConfig ?? current.gameConfig;
  const nextTurnTs = patch.turnStartedAt ?? current.turnTimestamp ?? current.turnStartedAt;

  const updated: RoomData = {
    ...current,
    ...patch,
    status: nextStatus,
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
      gameConfig: nextGameConfig,
      updatedAt: now,
    },
  };
  rooms[cleanCode] = updated;
  writeLocalRooms(rooms);
  notifyLocalListeners(cleanCode, updated);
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
  const cleanupPresence = registerPresence(cleanCode, playerId);

  if (isFirebaseConnected() && firebaseDb) {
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

  const rooms = readLocalRooms();
  callback((rooms[cleanCode] as RoomData<TState>) || null);

  const onMessage = (e: MessageEvent) => {
    if (e.data?.type === 'ROOM_UPDATE' && e.data?.code === cleanCode) {
      callback(normalizeRoomData<TState>(e.data.room, cleanCode));
    }
  };
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent).detail;
    if (detail?.code === cleanCode) {
      callback(normalizeRoomData<TState>(detail.room, cleanCode));
    }
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === LOCAL_ROOMS_KEY) {
      const updated = readLocalRooms();
      callback((updated[cleanCode] as RoomData<TState>) || null);
    }
  };

  broadcastChannel?.addEventListener('message', onMessage);
  window.addEventListener('majlis-room-update', onCustom);
  window.addEventListener('storage', onStorage);

  return () => {
    cleanupPresence();
    broadcastChannel?.removeEventListener('message', onMessage);
    window.removeEventListener('majlis-room-update', onCustom);
    window.removeEventListener('storage', onStorage);
  };
}
