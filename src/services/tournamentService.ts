import { get, onValue, ref, set, update } from 'firebase/database';
import {
  GameId,
  GameLaunchConfig,
  RoomData,
  RoomPlayer,
  TournamentData,
  TournamentMatch,
  TournamentParticipant,
  TournamentSize,
} from '../types/game';
import {
  ensureRealtimeBackendConnected,
  extractRoomCodeInput,
  generateMatchId,
  generateRoomCode,
  getFirebaseDb,
  getOrCreatePlayerId,
  hashRoomPassword,
  isFirebaseConnected,
} from './roomService';
import {
  isServerBackendConnected,
  serverApiJson,
  subscribeServerTournament,
} from './serverRealtimeClient';

const LOCAL_TOURNAMENTS_KEY = 'majlis_local_tournaments_v1';

const broadcastChannel =
  typeof window !== 'undefined' && 'BroadcastChannel' in window
    ? new BroadcastChannel('majlis_royale_tournaments')
    : null;

function readLocalTournaments(): Record<string, TournamentData> {
  try {
    const raw = localStorage.getItem(LOCAL_TOURNAMENTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, TournamentData>) : {};
  } catch {
    return {};
  }
}

function writeLocalTournaments(data: Record<string, TournamentData>): void {
  try {
    const cutoff = Date.now() - 12 * 60 * 60 * 1000;
    const pruned: Record<string, TournamentData> = {};
    for (const [k, v] of Object.entries(data)) {
      if ((v.updatedAt || v.createdAt || 0) > cutoff) {
        pruned[k] = v;
      }
    }
    localStorage.setItem(LOCAL_TOURNAMENTS_KEY, JSON.stringify(pruned));
  } catch {
    // ignore storage errors
  }
}

function notifyLocalTournament(code: string, tournament: TournamentData): void {
  broadcastChannel?.postMessage({ type: 'TOURNAMENT_UPDATE', code, tournament });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('majlis-tournament-update', { detail: { code, tournament } })
    );
  }
}

function readLocalRoomsDirect(): Record<string, RoomData> {
  try {
    const raw = localStorage.getItem('majlis_local_rooms_v1');
    return raw ? (JSON.parse(raw) as Record<string, RoomData>) : {};
  } catch {
    return {};
  }
}

function writeLocalRoomDirect(room: RoomData): void {
  try {
    const rooms = readLocalRoomsDirect();
    rooms[room.code] = room;
    localStorage.setItem('majlis_local_rooms_v1', JSON.stringify(rooms));
    if (typeof window !== 'undefined') {
      const bc =
        'BroadcastChannel' in window ? new BroadcastChannel('majlis_royale_rooms') : null;
      bc?.postMessage({ type: 'ROOM_UPDATE', code: room.code, room });
      bc?.close();
      window.dispatchEvent(
        new CustomEvent('majlis-room-update', { detail: { code: room.code, room } })
      );
    }
  } catch {
    // ignore storage errors
  }
}

async function provisionBracketMatchRoom(
  tournament: TournamentData,
  match: TournamentMatch
): Promise<string> {
  if (match.roomCode) return match.roomCode;
  if (!match.p0Id || !match.p1Id) return '';

  const p0 = tournament.participants[match.p0Id];
  const p1 = tournament.participants[match.p1Id];
  if (!p0 || !p1) return '';

  const roomCode = generateRoomCode();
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

  const matchId = generateMatchId();
  const meta = {
    code: roomCode,
    gameId: tournament.gameId,
    hasPassword: false,
    hostId: p0.id,
    maxPlayers: 2,
    status: 'playing' as const,
    matchId,
    winner: null,
    endReason: null,
    gameConfig,
    rematchCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  if (isFirebaseConnected()) {
    const db = getFirebaseDb();
    if (db) {
      await set(ref(db, `rooms/${roomCode}`), {
        meta,
        players,
        gameState: null,
        turnTimestamp: now,
        lastAction: `Tournament Match ${match.matchId}`,
        chatReactions: [],
      });
      return roomCode;
    }
  }

  writeLocalRoomDirect({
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
    rematchCount: 0,
    createdAt: now,
    updatedAt: now,
  });

  return roomCode;
}

export function buildEmptyBracket(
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

  // Fill Round 0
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
      // Auto-BYE advance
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

export async function createTournament(params: {
  gameId: GameId;
  hostName: string;
  avatar?: string;
  size: TournamentSize;
  password?: string;
  gameConfig: Partial<GameLaunchConfig>;
  desiredCode?: string;
}): Promise<TournamentData> {
  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'none') {
    throw new Error('تعذر الاتصال بسيرفر البطولات الأونلاين.');
  }

  const code = (params.desiredCode?.trim().toUpperCase() || generateRoomCode()).slice(0, 6);
  const hostId = getOrCreatePlayerId();
  const now = Date.now();
  const cleanPwd = params.password?.trim() || '';

  if (backend === 'server') {
    const { data } = await serverApiJson<{ tournament: TournamentData }>('/api/tournaments', {
      method: 'POST',
      body: JSON.stringify({
        gameId: params.gameId,
        hostId,
        hostName: params.hostName.trim() || 'Player 1',
        avatar: params.avatar,
        size: params.size,
        password: cleanPwd,
        gameConfig: params.gameConfig,
        desiredCode: code,
      }),
    });
    if (!data?.tournament) {
      throw new Error('فشل إنشاء البطولة على السيرفر.');
    }
    return data.tournament;
  }

  const hostParticipant: TournamentParticipant = {
    id: hostId,
    name: params.hostName.trim() || 'Player 1',
    avatar: params.avatar || '👑',
    seed: 0,
    connected: true,
    joinedAt: now,
  };

  const normalizedConfig: Partial<GameLaunchConfig> = {
    ...params.gameConfig,
    ...(params.gameId === 'ludo' ? { ludoVariant: '2p' } : {}),
  };

  const tournament: TournamentData = {
    code,
    gameId: params.gameId,
    size: params.size,
    hasPassword: cleanPwd.length > 0,
    ...(cleanPwd.length > 0 ? { passwordHash: hashRoomPassword(cleanPwd) } : {}),
    hostId,
    status: 'waiting',
    gameConfig: normalizedConfig,
    participants: { [hostId]: hostParticipant },
    matches: buildEmptyBracket(params.size, { [hostId]: hostParticipant }),
    championId: null,
    championRewardClaimed: false,
    createdAt: now,
    updatedAt: now,
  };

  if (isFirebaseConnected()) {
    const db = getFirebaseDb();
    if (db) {
      await set(ref(db, `tournaments/${code}`), tournament);
      return tournament;
    }
  }

  throw new Error('تعذر الاتصال بسيرفر البطولات.');
}

export async function peekTournament(code: string): Promise<TournamentData | null> {
  const cleanCode = extractRoomCodeInput(code);
  if (!cleanCode || cleanCode.length !== 6) return null;

  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'firebase') {
    const db = getFirebaseDb();
    if (db) {
      const snap = await get(ref(db, `tournaments/${cleanCode}`));
      return snap.exists() ? (snap.val() as TournamentData) : null;
    }
  }
  if (backend === 'server') {
    try {
      const { status, data } = await serverApiJson<{ tournament?: TournamentData }>(
        `/api/tournaments/${cleanCode}`
      );
      if (status === 200 && data.tournament) return data.tournament;
      return null;
    } catch {
      return null;
    }
  }

  return null;
}

export async function joinTournament(params: {
  code: string;
  playerName: string;
  avatar?: string;
  password?: string;
  expectedGameId?: GameId;
}): Promise<
  | { ok: true; tournament: TournamentData }
  | {
      ok: false;
      error:
        | 'Tournament Not Found'
        | 'Incorrect Password'
        | 'Tournament Full'
        | 'Tournament Already Started'
        | 'Game Mismatch'
        | 'Server Unavailable';
    }
> {
  const cleanCode = extractRoomCodeInput(params.code);
  if (!cleanCode || cleanCode.length !== 6) {
    return { ok: false, error: 'Tournament Not Found' };
  }

  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'none') {
    return { ok: false, error: 'Server Unavailable' };
  }

  const myId = getOrCreatePlayerId();
  if (backend === 'server') {
    const { data } = await serverApiJson<
      | { ok: true; tournament: TournamentData }
      | {
          ok: false;
          error:
            | 'Tournament Not Found'
            | 'Incorrect Password'
            | 'Tournament Full'
            | 'Tournament Already Started'
            | 'Game Mismatch';
        }
    >(`/api/tournaments/${cleanCode}/join`, {
      method: 'POST',
      body: JSON.stringify({
        playerId: myId,
        playerName: params.playerName.trim() || 'Guest',
        avatar: params.avatar,
        password: params.password || '',
        expectedGameId: params.expectedGameId,
      }),
    });
    if (data && data.ok) {
      return { ok: true, tournament: data.tournament };
    }
    return { ok: false, error: (data && 'error' in data && data.error) || 'Tournament Not Found' };
  }

  const tournament = await peekTournament(cleanCode);
  if (!tournament) return { ok: false, error: 'Tournament Not Found' };

  if (params.expectedGameId && tournament.gameId !== params.expectedGameId) {
    return { ok: false, error: 'Game Mismatch' };
  }
  if (tournament.hasPassword) {
    if (hashRoomPassword((params.password || '').trim()) !== tournament.passwordHash) {
      return { ok: false, error: 'Incorrect Password' };
    }
  }

  const existing = tournament.participants?.[myId];
  if (existing) {
    return { ok: true, tournament };
  }

  if (tournament.status !== 'waiting') {
    return { ok: false, error: 'Tournament Already Started' };
  }

  const count = Object.keys(tournament.participants || {}).length;
  if (count >= tournament.size) {
    return { ok: false, error: 'Tournament Full' };
  }

  const now = Date.now();
  const participant: TournamentParticipant = {
    id: myId,
    name: params.playerName.trim() || `Player ${count + 1}`,
    avatar: params.avatar || '🦁',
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
    updated = await activateTournamentBracket(updated);
  } else {
    await persistTournament(updated);
  }

  return { ok: true, tournament: updated };
}

async function persistTournament(t: TournamentData): Promise<void> {
  if (isFirebaseConnected()) {
    const db = getFirebaseDb();
    if (db) {
      await set(ref(db, `tournaments/${t.code}`), t);
      return;
    }
  }
  const all = readLocalTournaments();
  all[t.code] = t;
  writeLocalTournaments(all);
  notifyLocalTournament(t.code, t);
}

async function activateTournamentBracket(t: TournamentData): Promise<TournamentData> {
  const matches = buildEmptyBracket(t.size, t.participants || {});
  for (const m of Object.values(matches)) {
    if (m.status === 'ready' && m.p0Id && m.p1Id && !m.roomCode) {
      m.roomCode = await provisionBracketMatchRoom(t, m);
    }
  }
  const updated: TournamentData = {
    ...t,
    status: 'active',
    matches,
    updatedAt: Date.now(),
  };
  await persistTournament(updated);
  return updated;
}

export async function startTournament(code: string): Promise<TournamentData | null> {
  const cleanCode = extractRoomCodeInput(code);
  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'server') {
    const { data } = await serverApiJson<{ tournament?: TournamentData }>(
      `/api/tournaments/${cleanCode}/start`,
      { method: 'POST', body: JSON.stringify({}) }
    );
    return data?.tournament || null;
  }
  const t = await peekTournament(cleanCode);
  if (!t) return null;
  if (Object.keys(t.participants || {}).length < 2) return t;
  return activateTournamentBracket(t);
}

export async function reportTournamentMatchWinner(params: {
  tournamentCode: string;
  matchId: string;
  winnerId: string;
}): Promise<TournamentData | null> {
  const cleanCode = extractRoomCodeInput(params.tournamentCode);
  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'server') {
    const { data } = await serverApiJson<{ tournament?: TournamentData | null }>(
      `/api/tournaments/${cleanCode}/matches/${params.matchId}/winner`,
      { method: 'POST', body: JSON.stringify({ winnerId: params.winnerId }) }
    );
    return data?.tournament || null;
  }

  const t = await peekTournament(cleanCode);
  if (!t || !t.matches) return null;
  const match = t.matches[params.matchId];
  if (!match) return t;
  if (match.winnerId === params.winnerId && match.status === 'finished') {
    return t;
  }

  const now = Date.now();
  const nextMatches: Record<string, TournamentMatch> = { ...t.matches };
  nextMatches[params.matchId] = {
    ...match,
    winnerId: params.winnerId,
    status: 'finished',
  };

  const totalRounds = t.size === 8 ? 3 : 2;
  let championId = t.championId;
  let status = t.status;

  if (match.roundIndex >= totalRounds - 1) {
    championId = params.winnerId;
    status = 'finished';
  } else {
    const nextMatchId = `r${match.roundIndex + 1}_m${Math.floor(match.slotIndex / 2)}`;
    const nextMatch = nextMatches[nextMatchId];
    if (nextMatch) {
      const populated: TournamentMatch = {
        ...nextMatch,
        ...(match.slotIndex % 2 === 0
          ? { p0Id: params.winnerId }
          : { p1Id: params.winnerId }),
      };
      if (populated.p0Id && populated.p1Id) {
        populated.status = 'ready';
        if (!populated.roomCode) {
          populated.roomCode = await provisionBracketMatchRoom(t, populated);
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
  await persistTournament(updated);
  return updated;
}

export async function markTournamentMatchPlaying(
  tournamentCode: string,
  matchId: string
): Promise<void> {
  const cleanCode = extractRoomCodeInput(tournamentCode);
  const backend = await ensureRealtimeBackendConnected();
  if (backend === 'server') {
    await serverApiJson(`/api/tournaments/${cleanCode}/matches/${matchId}/playing`, {
      method: 'POST',
      body: JSON.stringify({}),
    }).catch(() => {});
    return;
  }

  const t = await peekTournament(cleanCode);
  if (!t || !t.matches?.[matchId]) return;
  if (t.matches[matchId].status === 'playing' || t.matches[matchId].status === 'finished') return;

  if (isFirebaseConnected()) {
    const db = getFirebaseDb();
    if (db) {
      await update(ref(db, `tournaments/${t.code}/matches/${matchId}`), {
        status: 'playing',
      });
      return;
    }
  }
}

export function subscribeToTournament(
  code: string,
  callback: (tournament: TournamentData | null) => void
): () => void {
  const cleanCode = code.trim().toUpperCase();

  if (isFirebaseConnected()) {
    const db = getFirebaseDb();
    if (db) {
      const tRef = ref(db, `tournaments/${cleanCode}`);
      const unsub = onValue(tRef, (snap) => {
        callback(snap.exists() ? (snap.val() as TournamentData) : null);
      });
      return () => unsub();
    }
  }

  if (isServerBackendConnected()) {
    return subscribeServerTournament(cleanCode, callback);
  }

  let disposed = false;
  let unsubAsync: (() => void) | null = null;
  void ensureRealtimeBackendConnected().then((backend) => {
    if (disposed || backend !== 'server') return;
    unsubAsync = subscribeServerTournament(cleanCode, callback);
  });

  return () => {
    disposed = true;
    unsubAsync?.();
  };
}
