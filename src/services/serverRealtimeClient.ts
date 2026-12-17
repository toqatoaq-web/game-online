import type {
  GameId,
  RoomData,
  RoomSocialEvent,
  TournamentData,
} from '../types/game';

export interface ServerVoicePeerRecord {
  id: string;
  name: string;
  joinedAt?: number;
  isMicOn?: boolean;
  micActive: boolean;
  speaking: boolean;
  updatedAt: number;
}

export interface ServerVoiceSignalNode {
  offer?: { sdp: string; from: string; ts: number };
  answer?: { sdp: string; from: string; ts: number };
  candidates?: Record<string, Record<string, RTCIceCandidateInit>>;
}

type WsMessage =
  | { type: 'PONG'; ts: number }
  | { type: 'ROOM_UPDATE'; code: string; room: RoomData | null }
  | { type: 'SOCIAL_UPDATE'; code: string; events: RoomSocialEvent[] }
  | { type: 'VOICE_PEERS_UPDATE'; code: string; peers: Record<string, ServerVoicePeerRecord> }
  | {
      type: 'VOICE_SIGNAL_UPDATE';
      code: string;
      pairKey: string;
      data: ServerVoiceSignalNode | null;
    }
  | { type: 'TOURNAMENT_UPDATE'; code: string; tournament: TournamentData | null }
  | {
      type: 'MATCH_FOUND';
      gameId: GameId;
      playerId: string;
      room: RoomData;
      seatIndex: number;
      isHost: boolean;
    };

let serverAvailable: boolean | null = null;
let healthCheckPromise: Promise<boolean> | null = null;
const availabilityListeners = new Set<(available: boolean) => void>();

export function isServerBackendConnected(): boolean {
  return serverAvailable === true;
}

export function subscribeServerBackendStatus(cb: (available: boolean) => void): () => void {
  availabilityListeners.add(cb);
  return () => availabilityListeners.delete(cb);
}

function setServerAvailable(val: boolean): void {
  if (serverAvailable === val) return;
  serverAvailable = val;
  for (const cb of availabilityListeners) {
    cb(val);
  }
}

export async function ensureServerBackendChecked(force = false): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!force && serverAvailable === true) return true;
  if (healthCheckPromise && !force) return healthCheckPromise;

  healthCheckPromise = (async () => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3000);
      const res = await fetch('/api/health', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!res.ok) {
        setServerAvailable(false);
        return false;
      }
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) {
        setServerAvailable(false);
        return false;
      }
      const data = (await res.json()) as { ok?: boolean; backend?: string };
      const ok = Boolean(data && data.ok === true && data.backend === 'server');
      setServerAvailable(ok);
      return ok;
    } catch {
      setServerAvailable(false);
      return false;
    } finally {
      healthCheckPromise = null;
    }
  })();

  return healthCheckPromise;
}

if (typeof window !== 'undefined') {
  void ensureServerBackendChecked();
}

export async function serverApiJson<T>(
  url: string,
  options?: RequestInit
): Promise<{ status: number; data: T }> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    cache: 'no-store',
  });
  const text = await res.text();
  let data = {} as T;
  if (text) {
    try {
      data = JSON.parse(text) as T;
    } catch {
      throw new Error(`Unexpected server response (${res.status})`);
    }
  }
  return { status: res.status, data };
}

// ============================================================================
// SHARED RESILIENT WEBSOCKET CLIENT
// ============================================================================

let ws: WebSocket | null = null;
let reconnectTimer: number | null = null;
let pingTimer: number | null = null;
let reconnectAttempts = 0;

const roomSubscribers = new Map<
  string,
  { playerIds: Map<string, number>; callbacks: Set<(room: RoomData | null) => void> }
>();
const socialSubscribers = new Map<string, Set<(events: RoomSocialEvent[]) => void>>();
const voicePeersSubscribers = new Map<
  string,
  { playerIds: Map<string, number>; callbacks: Set<(peers: Record<string, ServerVoicePeerRecord>) => void> }
>();
const voicePairSubscribers = new Map<
  string,
  Set<(data: ServerVoiceSignalNode | null) => void>
>();
const tournamentSubscribers = new Map<string, Set<(t: TournamentData | null) => void>>();
const matchmakingSubscribers = new Map<
  string, // `${gameId}::${playerId}`
  Set<(info: { room: RoomData; seatIndex: number; isHost: boolean }) => void>
>();

function sendRaw(payload: unknown): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // ignore send failure
    }
  }
}

function replayAllSubscriptions(): void {
  for (const [code, entry] of roomSubscribers.entries()) {
    const firstPid = entry.playerIds.keys().next().value as string | undefined;
    sendRaw({ type: 'SUB_ROOM', code, ...(firstPid ? { playerId: firstPid } : {}) });
  }
  for (const code of socialSubscribers.keys()) {
    if (!roomSubscribers.has(code)) {
      sendRaw({ type: 'SUB_ROOM', code });
    }
  }
  for (const [code, entry] of voicePeersSubscribers.entries()) {
    const firstPid = entry.playerIds.keys().next().value as string | undefined;
    sendRaw({ type: 'SUB_VOICE_PEERS', code, ...(firstPid ? { playerId: firstPid } : {}) });
  }
  for (const composite of voicePairSubscribers.keys()) {
    const sep = composite.indexOf('::');
    if (sep > 0) {
      const code = composite.slice(0, sep);
      const pairKey = composite.slice(sep + 2);
      sendRaw({ type: 'SUB_VOICE_PAIR', code, pairKey });
    }
  }
  for (const code of tournamentSubscribers.keys()) {
    sendRaw({ type: 'SUB_TOURNAMENT', code });
  }
  for (const composite of matchmakingSubscribers.keys()) {
    const sep = composite.indexOf('::');
    if (sep > 0) {
      const gameId = composite.slice(0, sep);
      const playerId = composite.slice(sep + 2);
      sendRaw({ type: 'SUB_MATCHMAKING', gameId, playerId });
    }
  }
}

function hasAnySubscribers(): boolean {
  return (
    roomSubscribers.size > 0 ||
    socialSubscribers.size > 0 ||
    voicePeersSubscribers.size > 0 ||
    voicePairSubscribers.size > 0 ||
    tournamentSubscribers.size > 0 ||
    matchmakingSubscribers.size > 0
  );
}

function ensureSocketConnected(): void {
  if (typeof window === 'undefined') return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${proto}//${window.location.host}/ws`;

  try {
    const socket = new WebSocket(url);
    ws = socket;

    socket.onopen = () => {
      reconnectAttempts = 0;
      setServerAvailable(true);
      replayAllSubscriptions();
      if (pingTimer !== null) window.clearInterval(pingTimer);
      pingTimer = window.setInterval(() => {
        sendRaw({ type: 'PING' });
      }, 20_000);
    };

    socket.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as WsMessage;
        switch (msg.type) {
          case 'ROOM_UPDATE': {
            const sub = roomSubscribers.get(msg.code);
            if (sub) {
              for (const cb of sub.callbacks) cb(msg.room);
            }
            break;
          }
          case 'SOCIAL_UPDATE': {
            const cbs = socialSubscribers.get(msg.code);
            if (cbs) {
              for (const cb of cbs) cb(msg.events || []);
            }
            break;
          }
          case 'VOICE_PEERS_UPDATE': {
            const sub = voicePeersSubscribers.get(msg.code);
            if (sub) {
              for (const cb of sub.callbacks) cb(msg.peers || {});
            }
            break;
          }
          case 'VOICE_SIGNAL_UPDATE': {
            const cbs = voicePairSubscribers.get(`${msg.code}::${msg.pairKey}`);
            if (cbs) {
              for (const cb of cbs) cb(msg.data || null);
            }
            break;
          }
          case 'TOURNAMENT_UPDATE': {
            const cbs = tournamentSubscribers.get(msg.code);
            if (cbs) {
              for (const cb of cbs) cb(msg.tournament || null);
            }
            break;
          }
          case 'MATCH_FOUND': {
            const cbs = matchmakingSubscribers.get(`${msg.gameId}::${msg.playerId}`);
            if (cbs) {
              for (const cb of cbs) {
                cb({ room: msg.room, seatIndex: msg.seatIndex, isHost: msg.isHost });
              }
            }
            break;
          }
        }
      } catch {
        // ignore malformed frames
      }
    };

    socket.onclose = () => {
      if (ws === socket) ws = null;
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (hasAnySubscribers() && reconnectTimer === null) {
        const delay = Math.min(3000, 400 * Math.pow(1.5, reconnectAttempts++));
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          ensureSocketConnected();
        }, delay);
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect
    };
  } catch {
    // ignore WS constructor errors
  }
}

export function subscribeServerRoom(
  code: string,
  playerId: string,
  cb: (room: RoomData | null) => void
): () => void {
  const cleanCode = code.trim().toUpperCase();
  let entry = roomSubscribers.get(cleanCode);
  if (!entry) {
    entry = { playerIds: new Map(), callbacks: new Set() };
    roomSubscribers.set(cleanCode, entry);
  }
  entry.callbacks.add(cb);
  if (playerId) {
    entry.playerIds.set(playerId, (entry.playerIds.get(playerId) || 0) + 1);
  }

  ensureSocketConnected();
  sendRaw({ type: 'SUB_ROOM', code: cleanCode, ...(playerId ? { playerId } : {}) });

  // Also fetch immediate HTTP snapshot in case WS is still handshaking
  void serverApiJson<{ room?: RoomData }>(`/api/rooms/${cleanCode}`)
    .then(({ status, data }) => {
      if (status === 200 && data.room) cb(data.room);
      else if (status === 404) cb(null);
    })
    .catch(() => {});

  return () => {
    const cur = roomSubscribers.get(cleanCode);
    if (!cur) return;
    cur.callbacks.delete(cb);
    if (playerId) {
      const cnt = (cur.playerIds.get(playerId) || 1) - 1;
      if (cnt <= 0) cur.playerIds.delete(playerId);
      else cur.playerIds.set(playerId, cnt);
    }
    if (cur.callbacks.size === 0) {
      roomSubscribers.delete(cleanCode);
      if (!socialSubscribers.has(cleanCode)) {
        sendRaw({ type: 'UNSUB_ROOM', code: cleanCode });
      }
    }
  };
}

export function subscribeServerSocial(
  code: string,
  cb: (events: RoomSocialEvent[]) => void
): () => void {
  const cleanCode = code.trim().toUpperCase();
  let set = socialSubscribers.get(cleanCode);
  if (!set) {
    set = new Set();
    socialSubscribers.set(cleanCode, set);
  }
  set.add(cb);
  ensureSocketConnected();
  sendRaw({ type: 'SUB_ROOM', code: cleanCode });

  void serverApiJson<{ room?: RoomData }>(`/api/rooms/${cleanCode}`)
    .then(({ status, data }) => {
      if (status === 200 && data.room) cb(data.room.socialEvents || []);
    })
    .catch(() => {});

  return () => {
    const cur = socialSubscribers.get(cleanCode);
    if (!cur) return;
    cur.delete(cb);
    if (cur.size === 0) {
      socialSubscribers.delete(cleanCode);
      if (!roomSubscribers.has(cleanCode)) {
        sendRaw({ type: 'UNSUB_ROOM', code: cleanCode });
      }
    }
  };
}

export function subscribeServerVoicePeers(
  code: string,
  playerId: string,
  cb: (peers: Record<string, ServerVoicePeerRecord>) => void
): () => void {
  const cleanCode = code.trim().toUpperCase();
  let entry = voicePeersSubscribers.get(cleanCode);
  if (!entry) {
    entry = { playerIds: new Map(), callbacks: new Set() };
    voicePeersSubscribers.set(cleanCode, entry);
  }
  entry.callbacks.add(cb);
  if (playerId) {
    entry.playerIds.set(playerId, (entry.playerIds.get(playerId) || 0) + 1);
  }
  ensureSocketConnected();
  sendRaw({ type: 'SUB_VOICE_PEERS', code: cleanCode, ...(playerId ? { playerId } : {}) });

  return () => {
    const cur = voicePeersSubscribers.get(cleanCode);
    if (!cur) return;
    cur.callbacks.delete(cb);
    if (playerId) {
      const cnt = (cur.playerIds.get(playerId) || 1) - 1;
      if (cnt <= 0) cur.playerIds.delete(playerId);
      else cur.playerIds.set(playerId, cnt);
    }
    if (cur.callbacks.size === 0) {
      voicePeersSubscribers.delete(cleanCode);
      sendRaw({ type: 'UNSUB_VOICE_PEERS', code: cleanCode });
    }
  };
}

export function subscribeServerVoicePair(
  code: string,
  pairKey: string,
  cb: (data: ServerVoiceSignalNode | null) => void
): () => void {
  const cleanCode = code.trim().toUpperCase();
  const composite = `${cleanCode}::${pairKey}`;
  let set = voicePairSubscribers.get(composite);
  if (!set) {
    set = new Set();
    voicePairSubscribers.set(composite, set);
  }
  set.add(cb);
  ensureSocketConnected();
  sendRaw({ type: 'SUB_VOICE_PAIR', code: cleanCode, pairKey });

  return () => {
    const cur = voicePairSubscribers.get(composite);
    if (!cur) return;
    cur.delete(cb);
    if (cur.size === 0) {
      voicePairSubscribers.delete(composite);
      sendRaw({ type: 'UNSUB_VOICE_PAIR', code: cleanCode, pairKey });
    }
  };
}

export function subscribeServerTournament(
  code: string,
  cb: (tournament: TournamentData | null) => void
): () => void {
  const cleanCode = code.trim().toUpperCase();
  let set = tournamentSubscribers.get(cleanCode);
  if (!set) {
    set = new Set();
    tournamentSubscribers.set(cleanCode, set);
  }
  set.add(cb);
  ensureSocketConnected();
  sendRaw({ type: 'SUB_TOURNAMENT', code: cleanCode });

  void serverApiJson<{ tournament?: TournamentData }>(`/api/tournaments/${cleanCode}`)
    .then(({ status, data }) => {
      if (status === 200 && data.tournament) cb(data.tournament);
      else if (status === 404) cb(null);
    })
    .catch(() => {});

  return () => {
    const cur = tournamentSubscribers.get(cleanCode);
    if (!cur) return;
    cur.delete(cb);
    if (cur.size === 0) {
      tournamentSubscribers.delete(cleanCode);
      sendRaw({ type: 'UNSUB_TOURNAMENT', code: cleanCode });
    }
  };
}

export function subscribeServerQuickMatch(
  gameId: GameId,
  playerId: string,
  cb: (info: { room: RoomData; seatIndex: number; isHost: boolean }) => void
): () => void {
  const composite = `${gameId}::${playerId}`;
  let set = matchmakingSubscribers.get(composite);
  if (!set) {
    set = new Set();
    matchmakingSubscribers.set(composite, set);
  }
  set.add(cb);
  ensureSocketConnected();
  sendRaw({ type: 'SUB_MATCHMAKING', gameId, playerId });

  return () => {
    const cur = matchmakingSubscribers.get(composite);
    if (!cur) return;
    cur.delete(cb);
    if (cur.size === 0) {
      matchmakingSubscribers.delete(composite);
      sendRaw({ type: 'UNSUB_MATCHMAKING', gameId, playerId });
    }
  };
}
