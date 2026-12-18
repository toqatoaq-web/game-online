import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  GameId,
  GameLaunchConfig,
  RoomData,
  RoomMeta,
  RoomPlayer,
  RoomReaction,
  RoomSocialEvent,
  TournamentData,
  TournamentMatch,
  TournamentParticipant,
  TournamentSize,
} from './src/types/game.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SERVER_BOOT_ID = `srv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const RECONNECT_GRACE_MS = 45_000;
const STALE_ROOM_TTL_MS = 3 * 60 * 60 * 1000;
const QUICK_MATCH_TTL_MS = 90_000;
const SNAPSHOT_FILE = '/tmp/majlis-royale-server-state.json';

interface VoicePeerRecord {
  id: string;
  name: string;
  joinedAt?: number;
  isMicOn?: boolean;
  micActive: boolean;
  speaking: boolean;
  updatedAt: number;
}

interface VoiceSdpPayload {
  sdp: string;
  from: string;
  ts: number;
}

interface VoiceSignalNode {
  offer?: VoiceSdpPayload;
  answer?: VoiceSdpPayload;
  candidates?: Record<string, Record<string, unknown>>;
}

interface QuickMatchEntry {
  playerId: string;
  playerName: string;
  avatar?: string;
  titleLabel?: string;
  gameConfig?: Partial<GameLaunchConfig>;
  createdAt: number;
}

interface PlayerProfileRecord {
  playerId: string;
  nickname: string;
  avatar: string;
  xp: number;
  level: number;
  coins: number;
  totalWins: number;
  totalMatches: number;
  updatedAt: number;
  [key: string]: unknown;
}

interface ClientSubscriptionState {
  rooms: Set<string>;
  presenceRooms: Map<string, string>; // code -> playerId
  voicePeersRooms: Map<string, string>; // code -> playerId
  voicePairs: Set<string>; // `${code}::${pairKey}`
  tournaments: Set<string>;
  matchmaking: Map<string, string>; // gameId -> playerId
}

const rooms = new Map<string, RoomData>();
const voicePeersByRoom = new Map<string, Record<string, VoicePeerRecord>>();
const voiceSignalsByRoom = new Map<string, Record<string, VoiceSignalNode>>();
const tournaments = new Map<string, TournamentData>();
const matchmakingQueue = new Map<string, Map<string, QuickMatchEntry>>();
const playersStore = new Map<string, PlayerProfileRecord>();
const clientStates = new Map<WebSocket, ClientSubscriptionState>();
const pendingDisconnectTimers = new Map<string, NodeJS.Timeout>();
const pendingForfeitTimers = new Map<string, NodeJS.Timeout>();

function clearPendingForfeit(code: string, playerId: string): void {
  const key = `${code}::${playerId}`;
  const t = pendingForfeitTimers.get(key);
  if (t) {
    clearTimeout(t);
    pendingForfeitTimers.delete(key);
  }
}

function applyServerForfeit(
  code: string,
  leavingPlayerId: string,
  leavingName?: string,
  explicitWinnerSeat?: number
): boolean {
  const room = rooms.get(code);
  if (!room || room.status !== 'playing') return false;
  const sorted = Object.values(room.players || {}).sort((a, b) => a.seatIndex - b.seatIndex);
  if (sorted.length < 2) return false;

  const loser =
    room.players[leavingPlayerId] ||
    sorted.find((p) => !p.connected) ||
    sorted[0];
  const loserSeat = loser?.seatIndex ?? 0;
  const cleanName = (leavingName || loser?.name || 'Player').trim() || 'Player';
  const winnerPlayer =
    typeof explicitWinnerSeat === 'number'
      ? sorted.find((p) => p.seatIndex === explicitWinnerSeat)
      : sorted.find((p) => p.id !== loser?.id && p.connected) ||
        sorted.find((p) => p.seatIndex !== loserSeat);
  if (!winnerPlayer) return false;

  const now = Date.now();
  const endReason = `forfeit:${loserSeat}:${encodeURIComponent(cleanName)}`;
  if (loser && room.players[loser.id]) {
    room.players[loser.id] = {
      ...room.players[loser.id],
      connected: false,
      disconnectedAt: room.players[loser.id].disconnectedAt || now,
    };
  }
  room.status = 'finished';
  room.winner = winnerPlayer.seatIndex;
  room.endReason = endReason;
  room.lastAction = `${cleanName} انسحب من المباراة`;
  room.updatedAt = now;
  if (room.meta) {
    room.meta.status = 'finished';
    room.meta.winner = winnerPlayer.seatIndex;
    room.meta.endReason = endReason;
    room.meta.updatedAt = now;
  }
  schedulePersist();
  broadcastRoom(code);
  return true;
}

function scheduleServerForfeitIfActive(code: string, playerId: string): void {
  const room = rooms.get(code);
  if (!room || room.status !== 'playing' || room.gameState === null) return;
  if (Object.keys(room.players || {}).length < 2) return;
  const key = `${code}::${playerId}`;
  if (pendingForfeitTimers.has(key)) return;
  const timer = setTimeout(() => {
    pendingForfeitTimers.delete(key);
    if (hasOtherRoomSocket(code, playerId)) return;
    const latest = rooms.get(code);
    if (!latest || latest.status !== 'playing' || latest.gameState === null) return;
    const player = latest.players[playerId];
    if (!player || player.connected) return;
    applyServerForfeit(code, playerId, player.name);
  }, 6000);
  pendingForfeitTimers.set(key, timer);
}

function generateCode(): string {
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

let persistTimer: NodeJS.Timeout | null = null;
function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const payload = {
        rooms: Array.from(rooms.entries()),
        tournaments: Array.from(tournaments.entries()),
        players: Array.from(playersStore.entries()),
      };
      fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify(payload), 'utf-8');
    } catch {
      // ignore snapshot persistence failure
    }
  }, 500);
}

function loadPersistedState(): void {
  try {
    if (!fs.existsSync(SNAPSHOT_FILE)) return;
    const raw = fs.readFileSync(SNAPSHOT_FILE, 'utf-8');
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      rooms?: Array<[string, RoomData]>;
      tournaments?: Array<[string, TournamentData]>;
      players?: Array<[string, PlayerProfileRecord]>;
    };
    const cutoff = Date.now() - STALE_ROOM_TTL_MS;
    if (Array.isArray(parsed.rooms)) {
      for (const [k, v] of parsed.rooms) {
        if (v && (v.updatedAt || v.createdAt || 0) > cutoff) {
          rooms.set(k, v);
        }
      }
    }
    if (Array.isArray(parsed.tournaments)) {
      const tCutoff = Date.now() - 12 * 60 * 60 * 1000;
      for (const [k, v] of parsed.tournaments) {
        if (v && (v.updatedAt || v.createdAt || 0) > tCutoff) {
          tournaments.set(k, v);
        }
      }
    }
    if (Array.isArray(parsed.players)) {
      for (const [k, v] of parsed.players) {
        if (v) playersStore.set(k, v);
      }
    }
  } catch {
    // ignore corrupt snapshot
  }
}

loadPersistedState();

function pruneExpiredRooms(): void {
  const cutoff = Date.now() - STALE_ROOM_TTL_MS;
  let changed = false;
  for (const [code, room] of rooms.entries()) {
    const ts = room.updatedAt || room.turnTimestamp || room.createdAt || 0;
    if (ts < cutoff) {
      rooms.delete(code);
      voicePeersByRoom.delete(code);
      voiceSignalsByRoom.delete(code);
      changed = true;
    }
  }
  if (changed) schedulePersist();
}

function sendWs(ws: WebSocket, msg: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // ignore closed socket error
    }
  }
}

function broadcastRoom(code: string): void {
  const cleanCode = code.trim().toUpperCase();
  const room = rooms.get(cleanCode) || null;
  for (const [ws, state] of clientStates.entries()) {
    if (state.rooms.has(cleanCode)) {
      sendWs(ws, { type: 'ROOM_UPDATE', code: cleanCode, room });
    }
  }
}

function broadcastSocial(code: string): void {
  const cleanCode = code.trim().toUpperCase();
  const room = rooms.get(cleanCode);
  const events = room?.socialEvents || [];
  for (const [ws, state] of clientStates.entries()) {
    if (state.rooms.has(cleanCode)) {
      sendWs(ws, { type: 'SOCIAL_UPDATE', code: cleanCode, events });
    }
  }
}

function broadcastVoicePeers(code: string): void {
  const cleanCode = code.trim().toUpperCase();
  const peers = voicePeersByRoom.get(cleanCode) || {};
  for (const [ws, state] of clientStates.entries()) {
    if (state.voicePeersRooms.has(cleanCode) || state.rooms.has(cleanCode)) {
      sendWs(ws, { type: 'VOICE_PEERS_UPDATE', code: cleanCode, peers });
    }
  }
}

function broadcastVoiceSignal(code: string, pairKey: string): void {
  const cleanCode = code.trim().toUpperCase();
  const composite = `${cleanCode}::${pairKey}`;
  const data = voiceSignalsByRoom.get(cleanCode)?.[pairKey] || null;
  for (const [ws, state] of clientStates.entries()) {
    if (state.voicePairs.has(composite)) {
      sendWs(ws, { type: 'VOICE_SIGNAL_UPDATE', code: cleanCode, pairKey, data });
    }
  }
}

function broadcastTournament(code: string): void {
  const cleanCode = code.trim().toUpperCase();
  const tournament = tournaments.get(cleanCode) || null;
  for (const [ws, state] of clientStates.entries()) {
    if (state.tournaments.has(cleanCode)) {
      sendWs(ws, { type: 'TOURNAMENT_UPDATE', code: cleanCode, tournament });
    }
  }
}

function notifyQuickMatchFound(
  gameId: GameId,
  playerId: string,
  room: RoomData,
  seatIndex: number,
  isHost: boolean
): void {
  for (const [ws, state] of clientStates.entries()) {
    if (state.matchmaking.get(gameId) === playerId) {
      state.matchmaking.delete(gameId);
      sendWs(ws, {
        type: 'MATCH_FOUND',
        gameId,
        playerId,
        room,
        seatIndex,
        isHost,
      });
    }
  }
}

function hasOtherRoomSocket(code: string, playerId: string, excludingWs?: WebSocket): boolean {
  for (const [ws, st] of clientStates.entries()) {
    if (ws !== excludingWs && st.presenceRooms.get(code) === playerId) {
      return true;
    }
  }
  return false;
}

function hasOtherVoiceSocket(code: string, playerId: string, excludingWs: WebSocket): boolean {
  for (const [ws, st] of clientStates.entries()) {
    if (ws !== excludingWs && st.voicePeersRooms.get(code) === playerId) {
      return true;
    }
  }
  return false;
}

function removeVoicePeer(code: string, playerId: string): void {
  const cleanCode = code.trim().toUpperCase();
  const peers = voicePeersByRoom.get(cleanCode);
  if (peers && peers[playerId]) {
    delete peers[playerId];
    broadcastVoicePeers(cleanCode);
  }
  const sigMap = voiceSignalsByRoom.get(cleanCode);
  if (sigMap) {
    for (const pairKey of Object.keys(sigMap)) {
      if (pairKey.split('__').includes(playerId)) {
        delete sigMap[pairKey];
        broadcastVoiceSignal(cleanCode, pairKey);
      }
    }
  }
}

function buildEmptyBracket(
  size: TournamentSize,
  participants: Record<string, TournamentParticipant>
): Record<string, TournamentMatch> {
  const ordered = Object.values(participants).sort((a, b) => a.seed - b.seed);
  const totalRounds = size === 8 ? 3 : 2;
  const matches: Record<string, TournamentMatch> = {};

  for (let r = 0; r < totalRounds; r++) {
    const count = size / Math.pow(2, r + 1);
    for (let s = 0; s < count; s++) {
      const matchId = `r${r}_m${s}`;
      matches[matchId] = {
        matchId,
        roundIndex: r,
        slotIndex: s,
        p0Id: null,
        p1Id: null,
        roomCode: null,
        winnerId: null,
        status: 'pending',
      };
    }
  }

  const round0Count = size / 2;
  for (let s = 0; s < round0Count; s++) {
    const p0 = ordered[s * 2] || null;
    const p1 = ordered[s * 2 + 1] || null;
    const matchId = `r0_m${s}`;
    const m = matches[matchId];
    m.p0Id = p0 ? p0.id : null;
    m.p1Id = p1 ? p1.id : null;

    if (m.p0Id && m.p1Id) {
      m.status = 'ready';
    } else if (m.p0Id && !m.p1Id) {
      m.winnerId = m.p0Id;
      m.status = 'finished';
      const nextMatch = matches[`r1_m${Math.floor(s / 2)}`];
      if (nextMatch) {
        if (s % 2 === 0) nextMatch.p0Id = m.p0Id;
        else nextMatch.p1Id = m.p0Id;
        if (nextMatch.p0Id && nextMatch.p1Id) nextMatch.status = 'ready';
      }
    }
  }

  return matches;
}

function provisionBracketMatchRoomOnServer(
  tournament: TournamentData,
  match: TournamentMatch
): string {
  if (match.roomCode) return match.roomCode;
  if (!match.p0Id || !match.p1Id) return '';

  const p0 = tournament.participants[match.p0Id];
  const p1 = tournament.participants[match.p1Id];
  if (!p0 || !p1) return '';

  let roomCode = generateCode();
  while (rooms.has(roomCode)) {
    roomCode = generateCode();
  }
  const now = Date.now();
  const gameConfig: Partial<GameLaunchConfig> = {
    ...(tournament.gameConfig || {}),
    ...(tournament.gameId === 'ludo' ? { ludoVariant: '2p' } : {}),
    tournamentCode: tournament.code,
    tournamentMatchId: match.matchId,
  };

  const players: Record<string, RoomPlayer> = {
    [p0.id]: {
      id: p0.id,
      name: p0.name,
      seatIndex: 0,
      connected: true,
      lastSeen: now,
      disconnectedAt: null,
      wantsRematch: false,
      avatar: p0.avatar,
    },
    [p1.id]: {
      id: p1.id,
      name: p1.name,
      seatIndex: 1,
      connected: true,
      lastSeen: now,
      disconnectedAt: null,
      wantsRematch: false,
      avatar: p1.avatar,
    },
  };

  const matchId = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  const meta: RoomMeta = {
    code: roomCode,
    gameId: tournament.gameId,
    hasPassword: false,
    hostId: p0.id,
    maxPlayers: 2,
    status: 'playing',
    matchId,
    winner: null,
    endReason: null,
    gameConfig,
    rematchCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  const room: RoomData = {
    code: roomCode,
    gameId: tournament.gameId,
    hasPassword: false,
    hostId: p0.id,
    maxPlayers: 2,
    status: 'playing',
    matchId,
    winner: null,
    endReason: null,
    meta,
    players,
    gameConfig,
    gameState: null,
    turnStartedAt: now,
    turnTimestamp: now,
    lastAction: `Tournament Match ${match.matchId}`,
    reactions: [],
    chatReactions: [],
    socialEvents: [],
    rematchCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  rooms.set(roomCode, room);
  schedulePersist();
  return roomCode;
}

function activateTournamentOnServer(t: TournamentData): TournamentData {
  const matches = buildEmptyBracket(t.size, t.participants || {});
  for (const m of Object.values(matches)) {
    if (m.status === 'ready' && m.p0Id && m.p1Id && !m.roomCode) {
      m.roomCode = provisionBracketMatchRoomOnServer(t, m);
    }
  }
  const updated: TournamentData = {
    ...t,
    status: 'active',
    matches,
    updatedAt: Date.now(),
  };
  tournaments.set(t.code, updated);
  schedulePersist();
  broadcastTournament(t.code);
  return updated;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, backend: 'server', ts: Date.now() });
  });

  app.get('/api/app-version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    let buildId: string | null = null;
    if (IS_PROD) {
      try {
        const versionPath = path.resolve(import.meta.dirname, 'dist', 'version.json');
        if (fs.existsSync(versionPath)) {
          const parsed = JSON.parse(fs.readFileSync(versionPath, 'utf-8')) as { buildId?: string };
          if (typeof parsed?.buildId === 'string') {
            buildId = parsed.buildId;
          }
        }
      } catch {
        // ignore read error
      }
    }
    res.json({ buildId, serverBootId: SERVER_BOOT_ID });
  });

  // --------------------------------------------------------------------------
  // ROOMS API
  // --------------------------------------------------------------------------
  app.post('/api/rooms', (req, res) => {
    pruneExpiredRooms();
    const body = (req.body || {}) as {
      gameId?: GameId;
      hostId?: string;
      hostName?: string;
      password?: string;
      maxPlayers?: number;
      gameConfig?: Partial<GameLaunchConfig>;
      desiredCode?: string;
      avatar?: string;
      titleLabel?: string;
    };

    const hostId = (body.hostId || '').trim() || `p_${Math.random().toString(36).slice(2, 10)}`;
    let code = (body.desiredCode || '').trim().toUpperCase().slice(0, 6);
    if (!code || code.length !== 6 || rooms.has(code) || tournaments.has(code)) {
      code = generateCode();
      while (rooms.has(code) || tournaments.has(code)) {
        code = generateCode();
      }
    }

    const now = Date.now();
    const cleanPwd = (body.password || '').trim();
    const maxPlayers = Math.max(2, Math.min(4, Number(body.maxPlayers) || 2));

    const hostPlayer: RoomPlayer = {
      id: hostId,
      name: (body.hostName || '').trim() || 'Player 1',
      seatIndex: 0,
      connected: true,
      lastSeen: now,
      disconnectedAt: null,
      wantsRematch: false,
      ...(body.avatar ? { avatar: body.avatar } : {}),
      ...(body.titleLabel ? { titleLabel: body.titleLabel } : {}),
    };

    const matchId = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    const meta: RoomMeta = {
      code,
      gameId: body.gameId || 'pool',
      hasPassword: cleanPwd.length > 0,
      ...(cleanPwd.length > 0 ? { passwordHash: hashPassword(cleanPwd) } : {}),
      hostId,
      maxPlayers,
      status: 'waiting',
      matchId,
      winner: null,
      endReason: null,
      gameConfig: body.gameConfig || {},
      rematchCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const room: RoomData = {
      code,
      gameId: meta.gameId,
      hasPassword: meta.hasPassword,
      ...(meta.passwordHash ? { passwordHash: meta.passwordHash } : {}),
      hostId,
      maxPlayers,
      status: 'waiting',
      matchId,
      winner: null,
      endReason: null,
      meta,
      players: { [hostId]: hostPlayer },
      gameConfig: body.gameConfig || {},
      gameState: null,
      turnStartedAt: now,
      turnTimestamp: now,
      lastAction: `${hostPlayer.name} created the room`,
      reactions: [],
      chatReactions: [],
      socialEvents: [],
      rematchCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    rooms.set(code, room);
    schedulePersist();
    broadcastRoom(code);
    res.json({ room });
  });

  app.get('/api/rooms/:code', (req, res) => {
    pruneExpiredRooms();
    const code = req.params.code.trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room Not Found' });
      return;
    }
    res.json({ room });
  });

  app.post('/api/rooms/:code/join', (req, res) => {
    pruneExpiredRooms();
    const code = req.params.code.trim().toUpperCase();
    const body = (req.body || {}) as {
      playerId?: string;
      playerName?: string;
      password?: string;
      expectedGameId?: GameId;
      avatar?: string;
      titleLabel?: string;
    };

    if (!code || code.length !== 6) {
      res.json({ ok: false, error: 'Room Not Found' });
      return;
    }

    const room = rooms.get(code);
    if (!room) {
      res.json({ ok: false, error: 'Room Not Found' });
      return;
    }

    if (body.expectedGameId && room.gameId !== body.expectedGameId) {
      res.json({ ok: false, error: 'Game Mismatch' });
      return;
    }

    if (room.hasPassword) {
      const enteredHash = hashPassword((body.password || '').trim());
      if (enteredHash !== room.passwordHash) {
        res.json({ ok: false, error: 'Incorrect Password' });
        return;
      }
    }

    const playerId = (body.playerId || '').trim() || `p_${Math.random().toString(36).slice(2, 10)}`;
    const now = Date.now();
    const existingPlayers = { ...(room.players || {}) };
    const existingMe = existingPlayers[playerId];

    if (existingMe) {
      if (
        room.status === 'playing' &&
        existingMe.disconnectedAt &&
        now - existingMe.disconnectedAt > RECONNECT_GRACE_MS
      ) {
        res.json({ ok: false, error: 'Match Already Started' });
        return;
      }
      const updatedPlayer: RoomPlayer = {
        ...existingMe,
        name: (body.playerName || '').trim() || existingMe.name,
        connected: true,
        disconnectedAt: null,
        lastSeen: now,
        ...(body.avatar ? { avatar: body.avatar } : {}),
        ...(body.titleLabel ? { titleLabel: body.titleLabel } : {}),
      };
      room.players = { ...existingPlayers, [playerId]: updatedPlayer };
      room.updatedAt = now;
      if (room.meta) room.meta.updatedAt = now;
      room.lastAction = `${updatedPlayer.name} reconnected`;
      schedulePersist();
      broadcastRoom(code);
      res.json({ ok: true, room, seatIndex: updatedPlayer.seatIndex });
      return;
    }

    if (room.status === 'playing' || room.status === 'finished') {
      res.json({ ok: false, error: 'Match Already Started' });
      return;
    }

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
      res.json({ ok: false, error: 'Room Already Full' });
      return;
    }

    const newPlayer: RoomPlayer = {
      id: playerId,
      name: (body.playerName || '').trim() || `Player ${nextSeat + 1}`,
      seatIndex: nextSeat,
      connected: true,
      lastSeen: now,
      disconnectedAt: null,
      wantsRematch: false,
      ...(body.avatar ? { avatar: body.avatar } : {}),
      ...(body.titleLabel ? { titleLabel: body.titleLabel } : {}),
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
    schedulePersist();
    broadcastRoom(code);

    res.json({ ok: true, room, seatIndex: nextSeat });
  });

  app.post('/api/rooms/:code/spectate', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const body = (req.body || {}) as {
      playerId?: string;
      playerName?: string;
      password?: string;
      expectedGameId?: GameId;
    };
    const room = rooms.get(code);
    if (!room) {
      res.json({ ok: false, error: 'Room Not Found' });
      return;
    }
    if (body.expectedGameId && room.gameId !== body.expectedGameId) {
      res.json({ ok: false, error: 'Game Mismatch' });
      return;
    }
    if (room.hasPassword) {
      if (hashPassword((body.password || '').trim()) !== room.passwordHash) {
        res.json({ ok: false, error: 'Incorrect Password' });
        return;
      }
    }
    const spectatorId = (body.playerId || '').trim() || `spec_${Date.now().toString(36)}`;
    room.spectators = {
      ...(room.spectators || {}),
      [spectatorId]: {
        id: spectatorId,
        name: (body.playerName || '').trim() || 'Spectator',
        joinedAt: Date.now(),
      },
    };
    room.updatedAt = Date.now();
    schedulePersist();
    broadcastRoom(code);
    res.json({ ok: true, room });
  });

  app.patch('/api/rooms/:code/state', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room Not Found' });
      return;
    }
    const patch = (req.body || {}) as Partial<
      Pick<RoomData, 'status' | 'gameState' | 'turnStartedAt' | 'gameConfig' | 'lastAction' | 'matchId' | 'winner' | 'endReason'>
    >;
    const now = Date.now();
    if (patch.status !== undefined) {
      room.status = patch.status;
      if (room.meta) room.meta.status = patch.status;
    }
    if (patch.matchId !== undefined) {
      room.matchId = patch.matchId;
      if (room.meta) room.meta.matchId = patch.matchId;
    }
    if (patch.winner !== undefined) {
      room.winner = patch.winner;
      if (room.meta) room.meta.winner = patch.winner;
    }
    if (patch.endReason !== undefined) {
      room.endReason = patch.endReason;
      if (room.meta) room.meta.endReason = patch.endReason;
    }
    if (patch.gameConfig !== undefined) {
      room.gameConfig = patch.gameConfig;
      if (room.meta) room.meta.gameConfig = patch.gameConfig;
    }
    if (patch.gameState !== undefined) room.gameState = patch.gameState;
    if (patch.turnStartedAt !== undefined) {
      room.turnStartedAt = patch.turnStartedAt;
      room.turnTimestamp = patch.turnStartedAt;
    }
    if (patch.lastAction !== undefined) room.lastAction = patch.lastAction;
    room.updatedAt = now;
    if (room.meta) room.meta.updatedAt = now;

    schedulePersist();
    broadcastRoom(code);
    res.json({ ok: true, room });
  });

  app.post('/api/rooms/:code/reactions', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room Not Found' });
      return;
    }
    const body = (req.body || {}) as { senderName?: string; emoji?: string; text?: string };
    const reaction: RoomReaction = {
      id: Math.random().toString(36).slice(2, 9),
      senderName: (body.senderName || 'Player').trim(),
      emoji: body.emoji || '👏',
      ...(body.text ? { text: body.text } : {}),
      timestamp: Date.now(),
    };
    const next = [...(room.reactions || []).slice(-14), reaction];
    room.reactions = next;
    room.chatReactions = next;
    room.updatedAt = Date.now();
    schedulePersist();
    broadcastRoom(code);
    res.json({ ok: true, reaction });
  });

  app.post('/api/rooms/:code/social', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const room = rooms.get(code);
    const body = (req.body || {}) as Partial<RoomSocialEvent>;
    const ev: RoomSocialEvent = {
      id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      senderId: body.senderId || 'unknown',
      senderName: (body.senderName || 'Player').trim() || 'Player',
      type: body.type || 'chat',
      ...(body.text ? { text: String(body.text).trim().slice(0, 140) } : {}),
      ...(body.emoji ? { emoji: body.emoji } : {}),
      ...(body.tauntId ? { tauntId: body.tauntId } : {}),
      timestamp: Date.now(),
    };
    if (room) {
      room.socialEvents = [...(room.socialEvents || []).slice(-39), ev];
      room.updatedAt = Date.now();
      schedulePersist();
      broadcastSocial(code);
      broadcastRoom(code);
    }
    res.json({ ok: true, event: ev });
  });

  app.post('/api/rooms/:code/rematch-vote', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room Not Found' });
      return;
    }
    const body = (req.body || {}) as { playerId?: string; wantsRematch?: boolean };
    const pid = body.playerId || '';
    if (pid && room.players[pid]) {
      room.players[pid] = {
        ...room.players[pid],
        wantsRematch: Boolean(body.wantsRematch),
        connected: true,
        disconnectedAt: null,
        lastSeen: Date.now(),
      };
      room.updatedAt = Date.now();
      schedulePersist();
      broadcastRoom(code);
    }
    res.json({ ok: true });
  });

  app.post('/api/rooms/:code/rematch-reset', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room Not Found' });
      return;
    }
    const now = Date.now();
    const resetPlayers: Record<string, RoomPlayer> = {};
    for (const [k, p] of Object.entries(room.players || {})) {
      resetPlayers[k] = { ...p, wantsRematch: false };
    }
    const nextCount = (room.rematchCount || 0) + 1;
    const nextMatchId = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    room.status = 'playing';
    room.matchId = nextMatchId;
    room.winner = null;
    room.endReason = null;
    room.players = resetPlayers;
    room.gameState = null;
    room.turnStartedAt = now;
    room.turnTimestamp = now;
    room.rematchCount = nextCount;
    room.lastAction = `Rematch #${nextCount} started`;
    room.updatedAt = now;
    if (room.meta) {
      room.meta.status = 'playing';
      room.meta.matchId = nextMatchId;
      room.meta.winner = null;
      room.meta.endReason = null;
      room.meta.rematchCount = nextCount;
      room.meta.updatedAt = now;
    }
    schedulePersist();
    broadcastRoom(code);
    res.json({ ok: true, room });
  });

  app.post('/api/rooms/:code/heartbeat', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const room = rooms.get(code);
    const body = (req.body || {}) as { playerId?: string };
    const pid = body.playerId || '';
    if (room && pid && room.players[pid]) {
      clearPendingForfeit(code, pid);
      const wasDisconnected = !room.players[pid].connected;
      room.players[pid] = {
        ...room.players[pid],
        connected: true,
        disconnectedAt: null,
        lastSeen: Date.now(),
      };
      if (wasDisconnected) {
        broadcastRoom(code);
      }
    }
    res.json({ ok: true, ts: Date.now() });
  });

  app.post('/api/rooms/:code/forfeit', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const body = (req.body || {}) as {
      leavingPlayerId?: string;
      leavingName?: string;
      winnerSeat?: number;
    };
    const pid = body.leavingPlayerId || '';
    if (!pid) {
      res.status(400).json({ ok: false, error: 'Missing leavingPlayerId' });
      return;
    }
    const ok = applyServerForfeit(code, pid, body.leavingName, body.winnerSeat);
    res.json({ ok, room: rooms.get(code) || null });
  });

  // --------------------------------------------------------------------------
  // WEBRTC VOICE SIGNALING API
  // --------------------------------------------------------------------------
  app.put('/api/rooms/:code/voice/peers/:playerId', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const playerId = req.params.playerId;
    const payload = (req.body || {}) as VoicePeerRecord;
    const map = voicePeersByRoom.get(code) || {};
    map[playerId] = {
      ...payload,
      id: playerId,
      updatedAt: Date.now(),
    };
    voicePeersByRoom.set(code, map);
    broadcastVoicePeers(code);
    res.json({ ok: true });
  });

  app.delete('/api/rooms/:code/voice/peers/:playerId', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const playerId = req.params.playerId;
    removeVoicePeer(code, playerId);
    res.json({ ok: true });
  });

  app.put('/api/rooms/:code/voice/signals/:pairKey', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const pairKey = req.params.pairKey;
    const body = (req.body || {}) as VoiceSignalNode;
    const sigMap = voiceSignalsByRoom.get(code) || {};
    sigMap[pairKey] = body;
    voiceSignalsByRoom.set(code, sigMap);
    broadcastVoiceSignal(code, pairKey);
    res.json({ ok: true });
  });

  app.put('/api/rooms/:code/voice/signals/:pairKey/answer', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const pairKey = req.params.pairKey;
    const answer = req.body as VoiceSdpPayload;
    const sigMap = voiceSignalsByRoom.get(code) || {};
    const node = sigMap[pairKey] || {};
    node.answer = answer;
    sigMap[pairKey] = node;
    voiceSignalsByRoom.set(code, sigMap);
    broadcastVoiceSignal(code, pairKey);
    res.json({ ok: true });
  });

  app.post('/api/rooms/:code/voice/signals/:pairKey/candidates/:fromId', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const { pairKey, fromId } = req.params;
    const candId = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const sigMap = voiceSignalsByRoom.get(code) || {};
    const node = sigMap[pairKey] || {};
    node.candidates = node.candidates || {};
    node.candidates[fromId] = node.candidates[fromId] || {};
    node.candidates[fromId][candId] = req.body;
    sigMap[pairKey] = node;
    voiceSignalsByRoom.set(code, sigMap);
    broadcastVoiceSignal(code, pairKey);
    res.json({ ok: true, id: candId });
  });

  app.delete('/api/rooms/:code/voice/signals/:pairKey', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const pairKey = req.params.pairKey;
    const sigMap = voiceSignalsByRoom.get(code);
    if (sigMap && sigMap[pairKey]) {
      delete sigMap[pairKey];
      broadcastVoiceSignal(code, pairKey);
    }
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // QUICK MATCHMAKING API
  // --------------------------------------------------------------------------
  app.post('/api/matchmaking/:gameId/find', (req, res) => {
    const gameId = req.params.gameId as GameId;
    const body = (req.body || {}) as {
      playerId?: string;
      playerName?: string;
      avatar?: string;
      titleLabel?: string;
      gameConfig?: Partial<GameLaunchConfig>;
    };
    const myId = (body.playerId || '').trim() || `p_${Math.random().toString(36).slice(2, 10)}`;
    const now = Date.now();

    let queue = matchmakingQueue.get(gameId);
    if (!queue) {
      queue = new Map();
      matchmakingQueue.set(gameId, queue);
    }

    // Prune stale queue entries
    let waiter: QuickMatchEntry | null = null;
    for (const [key, entry] of queue.entries()) {
      if (now - entry.createdAt > QUICK_MATCH_TTL_MS) {
        queue.delete(key);
        continue;
      }
      if (key !== myId && (!waiter || entry.createdAt < waiter.createdAt)) {
        waiter = entry;
      }
    }

    if (waiter) {
      queue.delete(waiter.playerId);
      queue.delete(myId);

      let roomCode = generateCode();
      while (rooms.has(roomCode) || tournaments.has(roomCode)) {
        roomCode = generateCode();
      }
      const gameConfig: Partial<GameLaunchConfig> = {
        ...(waiter.gameConfig || body.gameConfig || {}),
        ...(gameId === 'ludo' ? { ludoVariant: '2p' } : {}),
      };

      const p0: RoomPlayer = {
        id: waiter.playerId,
        name: waiter.playerName || 'Player 1',
        seatIndex: 0,
        connected: true,
        lastSeen: now,
        disconnectedAt: null,
        wantsRematch: false,
        ...(waiter.avatar ? { avatar: waiter.avatar } : {}),
        ...(waiter.titleLabel ? { titleLabel: waiter.titleLabel } : {}),
      };
      const p1: RoomPlayer = {
        id: myId,
        name: (body.playerName || '').trim() || 'Player 2',
        seatIndex: 1,
        connected: true,
        lastSeen: now,
        disconnectedAt: null,
        wantsRematch: false,
        ...(body.avatar ? { avatar: body.avatar } : {}),
        ...(body.titleLabel ? { titleLabel: body.titleLabel } : {}),
      };

      const matchId = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

      const meta: RoomMeta = {
        code: roomCode,
        gameId,
        hasPassword: false,
        hostId: waiter.playerId,
        maxPlayers: 2,
        status: 'playing',
        matchId,
        winner: null,
        endReason: null,
        gameConfig,
        rematchCount: 0,
        createdAt: now,
        updatedAt: now,
      };

      const room: RoomData = {
        code: roomCode,
        gameId,
        hasPassword: false,
        hostId: waiter.playerId,
        maxPlayers: 2,
        status: 'playing',
        matchId,
        winner: null,
        endReason: null,
        meta,
        players: {
          [waiter.playerId]: p0,
          [myId]: p1,
        },
        gameConfig,
        gameState: null,
        turnStartedAt: now,
        turnTimestamp: now,
        lastAction: 'Quick Match started',
        reactions: [],
        chatReactions: [],
        socialEvents: [],
        rematchCount: 0,
        createdAt: now,
        updatedAt: now,
      };

      rooms.set(roomCode, room);
      schedulePersist();
      notifyQuickMatchFound(gameId, waiter.playerId, room, 0, true);
      res.json({ matched: true, room, seatIndex: 1, isHost: false });
      return;
    }

    queue.set(myId, {
      playerId: myId,
      playerName: (body.playerName || '').trim() || 'Player',
      avatar: body.avatar,
      titleLabel: body.titleLabel,
      gameConfig: body.gameConfig,
      createdAt: now,
    });
    res.json({ matched: false });
  });

  app.delete('/api/matchmaking/:gameId/:playerId', (req, res) => {
    const gameId = req.params.gameId;
    const playerId = req.params.playerId;
    matchmakingQueue.get(gameId)?.delete(playerId);
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // TOURNAMENTS API
  // --------------------------------------------------------------------------
  app.post('/api/tournaments', (req, res) => {
    const body = (req.body || {}) as {
      gameId?: GameId;
      hostId?: string;
      hostName?: string;
      avatar?: string;
      size?: TournamentSize;
      password?: string;
      gameConfig?: Partial<GameLaunchConfig>;
      desiredCode?: string;
    };
    const hostId = (body.hostId || '').trim() || `p_${Math.random().toString(36).slice(2, 10)}`;
    let code = (body.desiredCode || '').trim().toUpperCase().slice(0, 6);
    if (!code || code.length !== 6 || rooms.has(code) || tournaments.has(code)) {
      code = generateCode();
      while (rooms.has(code) || tournaments.has(code)) {
        code = generateCode();
      }
    }

    const now = Date.now();
    const cleanPwd = (body.password || '').trim();
    const size: TournamentSize = body.size === 8 ? 8 : 4;
    const hostParticipant: TournamentParticipant = {
      id: hostId,
      name: (body.hostName || '').trim() || 'Player 1',
      avatar: body.avatar || '👑',
      seed: 0,
      connected: true,
      joinedAt: now,
    };
    const gameId = body.gameId || 'pool';
    const normalizedConfig: Partial<GameLaunchConfig> = {
      ...(body.gameConfig || {}),
      ...(gameId === 'ludo' ? { ludoVariant: '2p' } : {}),
    };

    const tournament: TournamentData = {
      code,
      gameId,
      size,
      hasPassword: cleanPwd.length > 0,
      ...(cleanPwd.length > 0 ? { passwordHash: hashPassword(cleanPwd) } : {}),
      hostId,
      status: 'waiting',
      gameConfig: normalizedConfig,
      participants: { [hostId]: hostParticipant },
      matches: buildEmptyBracket(size, { [hostId]: hostParticipant }),
      championId: null,
      championRewardClaimed: false,
      createdAt: now,
      updatedAt: now,
    };

    tournaments.set(code, tournament);
    schedulePersist();
    broadcastTournament(code);
    res.json({ tournament });
  });

  app.get('/api/tournaments/:code', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const tournament = tournaments.get(code);
    if (!tournament) {
      res.status(404).json({ error: 'Tournament Not Found' });
      return;
    }
    res.json({ tournament });
  });

  app.post('/api/tournaments/:code/join', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const body = (req.body || {}) as {
      playerId?: string;
      playerName?: string;
      avatar?: string;
      password?: string;
      expectedGameId?: GameId;
    };
    const tournament = tournaments.get(code);
    if (!tournament) {
      res.json({ ok: false, error: 'Tournament Not Found' });
      return;
    }
    if (body.expectedGameId && tournament.gameId !== body.expectedGameId) {
      res.json({ ok: false, error: 'Game Mismatch' });
      return;
    }
    if (tournament.hasPassword) {
      if (hashPassword((body.password || '').trim()) !== tournament.passwordHash) {
        res.json({ ok: false, error: 'Incorrect Password' });
        return;
      }
    }
    const myId = (body.playerId || '').trim() || `p_${Math.random().toString(36).slice(2, 10)}`;
    if (tournament.participants?.[myId]) {
      res.json({ ok: true, tournament });
      return;
    }
    if (tournament.status !== 'waiting') {
      res.json({ ok: false, error: 'Tournament Already Started' });
      return;
    }
    const count = Object.keys(tournament.participants || {}).length;
    if (count >= tournament.size) {
      res.json({ ok: false, error: 'Tournament Full' });
      return;
    }

    const now = Date.now();
    const participant: TournamentParticipant = {
      id: myId,
      name: (body.playerName || '').trim() || `Player ${count + 1}`,
      avatar: body.avatar || '🦁',
      seed: count,
      connected: true,
      joinedAt: now,
    };

    const nextParticipants = { ...(tournament.participants || {}), [myId]: participant };
    const nextMatches = buildEmptyBracket(tournament.size, nextParticipants);
    let updated: TournamentData = {
      ...tournament,
      participants: nextParticipants,
      matches: nextMatches,
      updatedAt: now,
    };

    if (Object.keys(nextParticipants).length >= tournament.size) {
      updated = activateTournamentOnServer(updated);
    } else {
      tournaments.set(code, updated);
      schedulePersist();
      broadcastTournament(code);
    }

    res.json({ ok: true, tournament: updated });
  });

  app.post('/api/tournaments/:code/start', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const t = tournaments.get(code);
    if (!t) {
      res.status(404).json({ error: 'Tournament Not Found' });
      return;
    }
    if (Object.keys(t.participants || {}).length < 2) {
      res.json({ tournament: t });
      return;
    }
    const updated = activateTournamentOnServer(t);
    res.json({ tournament: updated });
  });

  app.post('/api/tournaments/:code/matches/:matchId/playing', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const matchId = req.params.matchId;
    const t = tournaments.get(code);
    if (t && t.matches?.[matchId]) {
      const cur = t.matches[matchId];
      if (cur.status !== 'playing' && cur.status !== 'finished') {
        cur.status = 'playing';
        t.updatedAt = Date.now();
        schedulePersist();
        broadcastTournament(code);
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/tournaments/:code/matches/:matchId/winner', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const matchId = req.params.matchId;
    const { winnerId } = (req.body || {}) as { winnerId?: string };
    const t = tournaments.get(code);
    if (!t || !t.matches?.[matchId] || !winnerId) {
      res.json({ tournament: t || null });
      return;
    }
    const match = t.matches[matchId];
    if (match.winnerId === winnerId && match.status === 'finished') {
      res.json({ tournament: t });
      return;
    }

    const now = Date.now();
    const nextMatches: Record<string, TournamentMatch> = { ...t.matches };
    nextMatches[matchId] = { ...match, winnerId, status: 'finished' };

    const totalRounds = t.size === 8 ? 3 : 2;
    let championId = t.championId;
    let status = t.status;

    if (match.roundIndex >= totalRounds - 1) {
      championId = winnerId;
      status = 'finished';
    } else {
      const nextMatchId = `r${match.roundIndex + 1}_m${Math.floor(match.slotIndex / 2)}`;
      const nextMatch = nextMatches[nextMatchId];
      if (nextMatch) {
        const populated: TournamentMatch = {
          ...nextMatch,
          ...(match.slotIndex % 2 === 0 ? { p0Id: winnerId } : { p1Id: winnerId }),
        };
        if (populated.p0Id && populated.p1Id) {
          populated.status = 'ready';
          if (!populated.roomCode) {
            populated.roomCode = provisionBracketMatchRoomOnServer(t, populated);
          }
        }
        nextMatches[nextMatchId] = populated;
      }
    }

    const updated: TournamentData = {
      ...t,
      matches: nextMatches,
      championId,
      status,
      updatedAt: now,
    };
    tournaments.set(code, updated);
    schedulePersist();
    broadcastTournament(code);
    res.json({ tournament: updated });
  });

  // --------------------------------------------------------------------------
  // PLAYERS & LEADERBOARD API
  // --------------------------------------------------------------------------
  app.get('/api/players/leaderboard/top', (req, res) => {
    const maxCount = Math.max(1, Math.min(50, Number(req.query.limit) || 20));
    const list = Array.from(playersStore.values())
      .sort((a, b) => (b.xp !== a.xp ? b.xp - a.xp : (b.totalWins || 0) - (a.totalWins || 0)))
      .slice(0, maxCount);
    res.json({ players: list });
  });

  app.get('/api/players/:playerId', (req, res) => {
    const p = playersStore.get(req.params.playerId);
    if (!p) {
      res.status(404).json({ error: 'Not Found' });
      return;
    }
    res.json({ profile: p });
  });

  app.put('/api/players/:playerId', (req, res) => {
    const pid = req.params.playerId;
    const body = req.body as PlayerProfileRecord;
    if (body && typeof body === 'object') {
      playersStore.set(pid, { ...body, playerId: pid });
      schedulePersist();
    }
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // VITE DEV / PRODUCTION STATIC FRONTEND
  // --------------------------------------------------------------------------
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'index.html' || base === 'sw.js' || base === 'version.json') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/ws') {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const state: ClientSubscriptionState = {
      rooms: new Set(),
      presenceRooms: new Map(),
      voicePeersRooms: new Map(),
      voicePairs: new Set(),
      tournaments: new Set(),
      matchmaking: new Map(),
    };
    clientStates.set(ws, state);

    ws.on('message', (rawData) => {
      try {
        const msg = JSON.parse(String(rawData)) as {
          type?: string;
          code?: string;
          playerId?: string;
          pairKey?: string;
          gameId?: string;
        };
        const code = (msg.code || '').trim().toUpperCase();

        switch (msg.type) {
          case 'PING': {
            sendWs(ws, { type: 'PONG', ts: Date.now() });
            break;
          }
          case 'SUB_ROOM': {
            if (!code) break;
            state.rooms.add(code);
            if (msg.playerId) {
              const pendingKey = `${code}::${msg.playerId}`;
              clearPendingForfeit(code, msg.playerId);
              const pendingTimer = pendingDisconnectTimers.get(pendingKey);
              if (pendingTimer) {
                clearTimeout(pendingTimer);
                pendingDisconnectTimers.delete(pendingKey);
              }
              state.presenceRooms.set(code, msg.playerId);
              const room = rooms.get(code);
              if (room && room.players[msg.playerId]) {
                const wasOff = !room.players[msg.playerId].connected;
                room.players[msg.playerId] = {
                  ...room.players[msg.playerId],
                  connected: true,
                  disconnectedAt: null,
                  lastSeen: Date.now(),
                };
                if (wasOff) broadcastRoom(code);
              }
            }
            sendWs(ws, { type: 'ROOM_UPDATE', code, room: rooms.get(code) || null });
            sendWs(ws, {
              type: 'SOCIAL_UPDATE',
              code,
              events: rooms.get(code)?.socialEvents || [],
            });
            sendWs(ws, {
              type: 'VOICE_PEERS_UPDATE',
              code,
              peers: voicePeersByRoom.get(code) || {},
            });
            break;
          }
          case 'UNSUB_ROOM': {
            if (!code) break;
            state.rooms.delete(code);
            const pid = state.presenceRooms.get(code);
            state.presenceRooms.delete(code);
            if (pid && !hasOtherRoomSocket(code, pid, ws)) {
              const pendingKey = `${code}::${pid}`;
              if (!pendingDisconnectTimers.has(pendingKey)) {
                const timer = setTimeout(() => {
                  pendingDisconnectTimers.delete(pendingKey);
                  let stillSubscribed = false;
                  for (const st of clientStates.values()) {
                    if (st.presenceRooms.get(code) === pid) {
                      stillSubscribed = true;
                      break;
                    }
                  }
                  if (stillSubscribed) return;
                  const room = rooms.get(code);
                  if (room && room.players[pid]) {
                    room.players[pid] = {
                      ...room.players[pid],
                      connected: false,
                      disconnectedAt: Date.now(),
                    };
                    broadcastRoom(code);
                    scheduleServerForfeitIfActive(code, pid);
                  }
                }, 1500);
                pendingDisconnectTimers.set(pendingKey, timer);
              }
            }
            break;
          }
          case 'SUB_VOICE_PEERS': {
            if (!code) break;
            if (msg.playerId) {
              state.voicePeersRooms.set(code, msg.playerId);
            }
            sendWs(ws, {
              type: 'VOICE_PEERS_UPDATE',
              code,
              peers: voicePeersByRoom.get(code) || {},
            });
            break;
          }
          case 'UNSUB_VOICE_PEERS': {
            if (!code) break;
            const pid = state.voicePeersRooms.get(code);
            state.voicePeersRooms.delete(code);
            if (pid && !hasOtherVoiceSocket(code, pid, ws)) {
              removeVoicePeer(code, pid);
            }
            break;
          }
          case 'SUB_VOICE_PAIR': {
            if (!code || !msg.pairKey) break;
            const composite = `${code}::${msg.pairKey}`;
            state.voicePairs.add(composite);
            sendWs(ws, {
              type: 'VOICE_SIGNAL_UPDATE',
              code,
              pairKey: msg.pairKey,
              data: voiceSignalsByRoom.get(code)?.[msg.pairKey] || null,
            });
            break;
          }
          case 'UNSUB_VOICE_PAIR': {
            if (!code || !msg.pairKey) break;
            state.voicePairs.delete(`${code}::${msg.pairKey}`);
            break;
          }
          case 'SUB_TOURNAMENT': {
            if (!code) break;
            state.tournaments.add(code);
            sendWs(ws, {
              type: 'TOURNAMENT_UPDATE',
              code,
              tournament: tournaments.get(code) || null,
            });
            break;
          }
          case 'UNSUB_TOURNAMENT': {
            if (!code) break;
            state.tournaments.delete(code);
            break;
          }
          case 'SUB_MATCHMAKING': {
            if (!msg.gameId || !msg.playerId) break;
            state.matchmaking.set(msg.gameId, msg.playerId);
            break;
          }
          case 'UNSUB_MATCHMAKING': {
            if (!msg.gameId) break;
            state.matchmaking.delete(msg.gameId);
            break;
          }
        }
      } catch {
        // ignore malformed WS frames
      }
    });

    ws.on('close', () => {
      clientStates.delete(ws);
      for (const [code, pid] of state.presenceRooms.entries()) {
        if (!hasOtherRoomSocket(code, pid, ws)) {
          const room = rooms.get(code);
          if (room && room.players[pid]) {
            room.players[pid] = {
              ...room.players[pid],
              connected: false,
              disconnectedAt: Date.now(),
            };
            broadcastRoom(code);
            scheduleServerForfeitIfActive(code, pid);
          }
        }
      }
      for (const [code, pid] of state.voicePeersRooms.entries()) {
        if (!hasOtherVoiceSocket(code, pid, ws)) {
          removeVoicePeer(code, pid);
        }
      }
      for (const [gameId, pid] of state.matchmaking.entries()) {
        matchmakingQueue.get(gameId)?.delete(pid);
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Majlis Royale] Live server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Majlis Royale] Fatal server startup error:', err);
  process.exit(1);
});
