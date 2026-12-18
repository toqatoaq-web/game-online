import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Dices,
  ImagePlus,
  Lock,
  MessageCircle,
  Mic,
  Palette,
  RotateCw,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Trash2,
  Trophy,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
import { GameLaunchConfig, LudoVariant, RoomData } from '../../types/game';
import { GameShell, useGameShellSocial } from '../../components/GameShell';
import { TableCustomizerPopover } from '../../components/TableCustomizerPopover';
import { useElementSize } from '../../hooks/useElementSize';
import { soundEngine } from '../../utils/soundEngine';
import { generateMatchId, getOrCreatePlayerId, subscribeToRoom, updateRoomState } from '../../services/roomService';
import { normalizeLudoState } from '../../services/gameStateNormalizer';
import { reportTournamentMatchWinner } from '../../services/tournamentService';
import {
  awardMatchXp,
  getItemPrice,
  isProfileItemUnlocked,
  loadPlayerProfile,
  PlayerProfile,
  purchaseCosmeticItem,
  subscribePlayerProfile,
  syncProfileUnlocks,
} from '../../services/playerProfileService';
import { Dice3D } from '../tawlaCommon/Dice3D';
import {
  BUILTIN_LUDO_BOARDS,
  CustomLudoBoard,
  deleteCustomLudoBoard,
  GridInsetBox,
  loadCustomLudoBoards,
  loadSelectedLudoBoardId,
  LudoBoardThemeId,
  processCustomLudoBoardFile,
  saveSelectedLudoBoardId,
  upsertCustomLudoBoard,
} from './boardThemes';
import {
  applyLudoRoll,
  chooseAILudoToken,
  createInitialLudoState,
  executeLudoTokenMove,
  getGlobalTrackIndex,
  getMovableTokenIndices,
  getTokenGridCoord,
  LudoState,
  OUTER_TRACK,
  SAFE_TRACK_INDICES,
  YARD_SLOTS,
} from './engine';

interface Props {
  config: GameLaunchConfig;
  onExit: () => void;
}

// Quadrant order aligned 1:1 with Classic & Luxury Ludo Boards:
// Seat 0 = Top-Left Red, Seat 1 = Top-Right Green, Seat 2 = Bottom-Right Blue, Seat 3 = Bottom-Left Yellow
const COLOR_STYLES: Record<
  number,
  { name: string; hex: string; darkHex: string; lightHex: string; rimHex: string }
> = {
  0: {
    name: 'Red',
    hex: '#E11D48',
    darkHex: '#7F1D1D',
    lightHex: '#FDA4AF',
    rimHex: '#FFE4E6',
  },
  1: {
    name: 'Green',
    hex: '#059669',
    darkHex: '#064E3B',
    lightHex: '#6EE7B7',
    rimHex: '#D1FAE5',
  },
  2: {
    name: 'Blue',
    hex: '#2563EB',
    darkHex: '#1E3A8A',
    lightHex: '#93C5FD',
    rimHex: '#DBEAFE',
  },
  3: {
    name: 'Yellow',
    hex: '#EAB308',
    darkHex: '#854D0E',
    lightHex: '#FEF08A',
    rimHex: '#FEF9C3',
  },
};

export const LudoGame: React.FC<Props> = ({ config, onExit }) => {
  const [variant, setVariant] = useState<LudoVariant>(config.ludoVariant || '4p');
  const [state, setState] = useState<LudoState>(() =>
    createInitialLudoState(config.ludoVariant || '4p', config.playerNames)
  );
  const [rolling, setRolling] = useState(false);
  const [animatingToken, setAnimatingToken] = useState<{
    seat: number;
    tokenIdx: number;
    progress: number;
  } | null>(null);
  const [safeStarBurst, setSafeStarBurst] = useState<{ row: number; col: number; key: number } | null>(
    null
  );

  // Board Theme ("تغيير الأرض") + IndexedDB Custom Uploads
  const [profile, setProfile] = useState<PlayerProfile>(() => loadPlayerProfile());
  const [boardThemeId, setBoardThemeId] = useState<LudoBoardThemeId>(() => {
    const saved = loadSelectedLudoBoardId();
    const prof = loadPlayerProfile();
    return isProfileItemUnlocked(prof, `ludo:${saved}`) ? saved : 'pharaoh';
  });
  const [customBoards, setCustomBoards] = useState<CustomLudoBoard[]>([]);
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [showDiceCustomizer, setShowDiceCustomizer] = useState(false);
  const [boardRotation, setBoardRotation] = useState<0 | 90 | 180 | 270>(0);
  const [zoomScale, setZoomScale] = useState<1 | 1.35 | 1.65>(1);
  const [themeMsg, setThemeMsg] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => subscribePlayerProfile(setProfile), []);

  const stateRef = useRef(state);
  stateRef.current = state;
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    let active = true;
    loadCustomLudoBoards().then((list) => {
      if (active) setCustomBoards(list);
    });
    return () => {
      active = false;
      for (const tid of timersRef.current) window.clearTimeout(tid);
      timersRef.current = [];
    };
  }, []);

  const { ref: boardWrapRef, width: wrapW, height: wrapH } = useElementSize<HTMLDivElement>();
  const boardSize = wrapW > 0 && wrapH > 0 ? Math.floor(Math.min(wrapW, wrapH)) : 0;

  const currentSeat = state.activeSeats[state.currentSeatIndex];

  const [isRoomSynced, setIsRoomSynced] = useState<boolean>(config.mode !== 'online');
  const isRoomSyncedRef = useRef<boolean>(config.mode !== 'online');
  isRoomSyncedRef.current = isRoomSynced;
  const activeMatchIdRef = useRef<string | null>(config.matchId || null);

  const hasWinnerText = typeof state.winnerText === 'string' && state.winnerText.trim().length > 0;
  const hasValidDice =
    typeof state.diceValue === 'number' && state.diceValue >= 1 && state.diceValue <= 6;

  const isHumanTurn =
    isRoomSynced &&
    !config.isSpectator &&
    !hasWinnerText &&
    !animatingToken &&
    (config.mode === 'local' ||
      (config.mode === 'ai' && state.currentSeatIndex === 0) ||
      (config.mode === 'online' &&
        state.currentSeatIndex === (config.localPlayerIndex ?? 0)));

  const syncOnline = useCallback(
    async (next: LudoState) => {
      if (config.isSpectator) return;
      if (config.mode === 'online' && config.roomCode) {
        const matchId = activeMatchIdRef.current || config.matchId || undefined;
        const payload: LudoState = matchId ? { ...next, matchId } : next;
        const finished = typeof payload.winnerText === 'string' && payload.winnerText.trim().length > 0;
        await updateRoomState(config.roomCode, {
          gameState: payload,
          status: finished ? 'finished' : 'playing',
          ...(matchId ? { matchId } : {}),
          ...(finished
            ? { winner: payload.winnerText, endReason: 'all_tokens_home' }
            : {}),
          turnStartedAt: Date.now(),
        });
      }
    },
    [config.mode, config.roomCode, config.isSpectator, config.matchId]
  );

  const spectatorHydratedRef = useRef(false);
  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    spectatorHydratedRef.current = false;
    isRoomSyncedRef.current = false;
    setIsRoomSynced(false);
    const unsub = subscribeToRoom<LudoState>(config.roomCode, (room: RoomData<LudoState> | null) => {
      if (!room) return;
      const targetMatchId = room.matchId || activeMatchIdRef.current || config.matchId || null;
      if (targetMatchId) activeMatchIdRef.current = targetMatchId;

      if (
        !isRoomSyncedRef.current &&
        room.status !== 'playing' &&
        !(config.isSpectator && room.status === 'finished' && room.gameState)
      ) {
        return;
      }

      const incoming = room.gameState
        ? normalizeLudoState(room.gameState, config.playerNames)
        : null;
      const incomingMatchId = incoming?.matchId;
      const hasStaleOrMissingState =
        !incoming || (Boolean(targetMatchId) && incomingMatchId !== targetMatchId);

      if (
        hasStaleOrMissingState &&
        room.status === 'playing' &&
        config.isHost &&
        !config.isSpectator
      ) {
        const seeded: LudoState = {
          ...createInitialLudoState(config.ludoVariant || '4p', config.playerNames),
          turnId: 1,
          ...(targetMatchId ? { matchId: targetMatchId } : {}),
        };
        isRoomSyncedRef.current = true;
        setIsRoomSynced(true);
        setState(seeded);
        updateRoomState(config.roomCode!, {
          gameState: seeded,
          status: 'playing',
          ...(targetMatchId ? { matchId: targetMatchId } : {}),
          winner: null,
          endReason: null,
          turnStartedAt: Date.now(),
        });
        return;
      }

      if (!incoming) return;
      if (targetMatchId && incomingMatchId !== targetMatchId) return;

      const needsInitialSync = !isRoomSyncedRef.current;
      const needsSpectatorInit = Boolean(config.isSpectator && !spectatorHydratedRef.current);
      if (needsInitialSync || needsSpectatorInit || incoming.turnId > stateRef.current.turnId) {
        spectatorHydratedRef.current = true;
        isRoomSyncedRef.current = true;
        setIsRoomSynced(true);
        setState(incoming);
      }
    });
    return () => unsub();
  }, [config.mode, config.roomCode, config.isHost, config.isSpectator, config.matchId, config.ludoVariant, config.playerNames]);

  const matchXpAwardedRef = useRef(false);
  useEffect(() => {
    if (!isRoomSynced || !hasWinnerText) {
      matchXpAwardedRef.current = false;
      return;
    }
    if (config.isSpectator || matchXpAwardedRef.current) return;
    matchXpAwardedRef.current = true;
    const matchId = activeMatchIdRef.current || config.matchId || 'local';
    console.info('[MatchEnd]', {
      game: 'ludo',
      roomCode: config.roomCode || 'offline',
      matchId,
      winner: state.winnerText,
      endReason: 'all_tokens_home',
    });
    let won = config.mode === 'local';
    if (!won) {
      const mySeatIdx = config.mode === 'ai' ? 0 : (config.localPlayerIndex ?? 0);
      const mySeat = state.activeSeats[mySeatIdx];
      if (mySeat !== undefined) {
        if (state.variant === '2v2') {
          const teamSeats = state.activeSeats.filter((s) => s % 2 === mySeat % 2);
          won = teamSeats.every((s) => state.tokens[s].every((p) => p === 56));
        } else {
          won = state.tokens[mySeat].every((p) => p === 56);
        }
      }
    }
    awardMatchXp({
      gameId: 'ludo',
      won,
      matchKey: `ludo-${config.roomCode || 'local'}-${matchId}-${state.turnId}-${state.winnerText}`,
    });
    if (won && config.mode === 'online' && config.tournamentCode && config.tournamentMatchId) {
      void reportTournamentMatchWinner({
        tournamentCode: config.tournamentCode,
        matchId: config.tournamentMatchId,
        winnerId: getOrCreatePlayerId(),
      });
    }
  }, [
    isRoomSynced,
    state.winnerText,
    state.turnId,
    state.activeSeats,
    state.variant,
    state.tokens,
    config.mode,
    config.roomCode,
    config.matchId,
    config.localPlayerIndex,
    config.isSpectator,
    config.tournamentCode,
    config.tournamentMatchId,
  ]);

  const movableTokens = useMemo(
    () => (isHumanTurn ? getMovableTokenIndices(state) : []),
    [isHumanTurn, state]
  );

  const handleRollDice = useCallback(() => {
    const cur = stateRef.current;
    if (cur.hasRolled || cur.winnerText || animatingToken) return;

    soundEngine.diceRattle();
    setRolling(true);
    const val = Math.floor(Math.random() * 6) + 1;

    const tid = window.setTimeout(() => {
      setRolling(false);
      const next = applyLudoRoll(stateRef.current, val);
      setState(next);
      syncOnline(next);
    }, 420);
    timersRef.current.push(tid);
  }, [animatingToken, syncOnline]);

  const runTokenMoveWithHop = useCallback(
    (tokenIdx: number) => {
      const cur = stateRef.current;
      const seat = cur.activeSeats[cur.currentSeatIndex];
      const startProg = cur.tokens[seat][tokenIdx];
      const dice = cur.diceValue ?? 1;
      const outcome = executeLudoTokenMove(cur, tokenIdx);

      const steps: number[] = [];
      if (startProg === -1) {
        steps.push(0);
      } else {
        for (let s = 1; s <= dice; s++) {
          steps.push(startProg + s);
        }
      }

      let i = 0;
      const stepNext = () => {
        if (i < steps.length) {
          soundEngine.ludoHop();
          setAnimatingToken({ seat, tokenIdx, progress: steps[i] });
          i++;
          const tid = window.setTimeout(stepNext, 95);
          timersRef.current.push(tid);
        } else {
          setAnimatingToken(null);
          const finalProg = steps[steps.length - 1];
          const landedGlobal = getGlobalTrackIndex(seat, finalProg);
          if (landedGlobal !== null && SAFE_TRACK_INDICES.has(landedGlobal)) {
            const [sr, sc] = OUTER_TRACK[landedGlobal];
            setSafeStarBurst({ row: sr, col: sc, key: Date.now() });
            const burstTid = window.setTimeout(() => setSafeStarBurst(null), 950);
            timersRef.current.push(burstTid);
          }
          if (outcome.capturedCount > 0) soundEngine.ludoCapture();
          if (outcome.nextState.winnerText) soundEngine.winFanfare();
          setState(outcome.nextState);
          syncOnline(outcome.nextState);
        }
      };
      stepNext();
    },
    [syncOnline]
  );

  // AI Turn automation
  useEffect(() => {
    if (config.mode !== 'ai') return;
    if (state.winnerText || state.currentSeatIndex === 0 || rolling || animatingToken) return;

    if (!state.hasRolled) {
      const t = setTimeout(() => handleRollDice(), 520);
      return () => clearTimeout(t);
    }

    const t = setTimeout(() => {
      const idx = chooseAILudoToken(stateRef.current, config.difficulty);
      if (idx !== null) {
        runTokenMoveWithHop(idx);
      }
    }, 480);

    return () => clearTimeout(t);
  }, [config.mode, config.difficulty, state, rolling, animatingToken, handleRollDice, runTokenMoveWithHop]);

  const handleRestart = (nextVar: LudoVariant = variant) => {
    const nextMatchId =
      config.mode === 'online' ? generateMatchId() : activeMatchIdRef.current || undefined;
    if (nextMatchId) activeMatchIdRef.current = nextMatchId;
    const fresh: LudoState = {
      ...createInitialLudoState(nextVar, config.playerNames),
      turnId: config.mode === 'online' ? Math.max(1, stateRef.current.turnId + 1) : 0,
      ...(nextMatchId ? { matchId: nextMatchId } : {}),
    };
    setAnimatingToken(null);
    setSafeStarBurst(null);
    setState(fresh);
    if (config.mode === 'online' && config.roomCode && !config.isSpectator) {
      void updateRoomState(config.roomCode, {
        gameState: fresh,
        status: 'playing',
        ...(nextMatchId ? { matchId: nextMatchId } : {}),
        winner: null,
        endReason: null,
        turnStartedAt: Date.now(),
      });
    }
  };

  // Resolve Active Board Theme + Calibrated 15x15 Grid Inset
  const activeCustomBoard = useMemo(
    () =>
      boardThemeId.startsWith('custom:')
        ? customBoards.find((b) => `custom:${b.id}` === boardThemeId) || null
        : null,
    [boardThemeId, customBoards]
  );

  const activeBuiltin = useMemo(
    () => BUILTIN_LUDO_BOARDS.find((b) => b.id === boardThemeId) || BUILTIN_LUDO_BOARDS[0],
    [boardThemeId]
  );

  const activePhotoUrl = activeCustomBoard ? activeCustomBoard.dataUrl : activeBuiltin.imageUrl;
  const isPhotoBoard = Boolean(activePhotoUrl && !failedImages[activePhotoUrl]);

  const gridInset: GridInsetBox = useMemo(() => {
    if (activeCustomBoard && isPhotoBoard) {
      const p = activeCustomBoard.insetPct;
      return { left: p, top: p, width: 100 - p * 2, height: 100 - p * 2 };
    }
    if (isPhotoBoard) {
      return activeBuiltin.inset;
    }
    return { left: 0, top: 0, width: 100, height: 100 };
  }, [activeCustomBoard, activeBuiltin, isPhotoBoard]);

  const handleSelectBoard = async (id: LudoBoardThemeId) => {
    const itemKey = `ludo:${id}`;
    if (isProfileItemUnlocked(profile, itemKey)) {
      soundEngine.uiClick();
      setBoardThemeId(id);
      saveSelectedLudoBoardId(id);
      syncProfileUnlocks();
      setThemeMsg(null);
      setShowThemeModal(false);
      return;
    }
    const res = await purchaseCosmeticItem(itemKey);
    if (res.ok) {
      soundEngine.winFanfare();
      setBoardThemeId(id);
      saveSelectedLudoBoardId(id);
      setThemeMsg(null);
      setShowThemeModal(false);
    } else {
      soundEngine.uiClick();
      setThemeMsg(res.error);
      window.setTimeout(() => setThemeMsg(null), 2400);
    }
  };

  const handleCustomUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('يرجى اختيار ملف صورة صالح (PNG, JPG, WebP).');
      return;
    }
    try {
      setUploadError(null);
      const board = await processCustomLudoBoardFile(file, 10.5);
      await upsertCustomLudoBoard(board);
      setCustomBoards((prev) => [board, ...prev.filter((b) => b.id !== board.id)]);
      const nextId: LudoBoardThemeId = `custom:${board.id}`;
      setBoardThemeId(nextId);
      saveSelectedLudoBoardId(nextId);
      syncProfileUnlocks();
      soundEngine.uiClick();
    } catch {
      setUploadError('تعذر تحميل الصورة، يرجى تجربة صورة مربعة أخرى.');
    }
  };

  const handleCustomInsetChange = async (custom: CustomLudoBoard, nextInset: number) => {
    const updated: CustomLudoBoard = { ...custom, insetPct: nextInset };
    setCustomBoards((prev) => prev.map((b) => (b.id === custom.id ? updated : b)));
    await upsertCustomLudoBoard(updated);
  };

  const handleDeleteCustom = async (id: string) => {
    soundEngine.uiClick();
    await deleteCustomLudoBoard(id);
    setCustomBoards((prev) => prev.filter((b) => b.id !== id));
    if (boardThemeId === `custom:${id}`) {
      setBoardThemeId('classic');
      saveSelectedLudoBoardId('classic');
      syncProfileUnlocks();
    }
  };

  // Classic Board Colors: Top-Left=Red, Top-Right=Green, Bottom-Right=Blue, Bottom-Left=Yellow
  const renderClassicCellBg = (r: number, c: number) => {
    if (r <= 5 && c <= 5) return 'bg-rose-700/90';
    if (r <= 5 && c >= 9) return 'bg-emerald-700/90';
    if (r >= 9 && c >= 9) return 'bg-blue-700/90';
    if (r >= 9 && c <= 5) return 'bg-amber-500/90';

    if (r >= 6 && r <= 8 && c >= 6 && c <= 8) return 'bg-slate-900';

    if (r === 7 && c >= 1 && c <= 5) return 'bg-rose-600';
    if (c === 7 && r >= 1 && r <= 5) return 'bg-emerald-600';
    if (r === 7 && c >= 9 && c <= 13) return 'bg-blue-600';
    if (c === 7 && r >= 9 && r <= 13) return 'bg-amber-500';

    if (r === 6 && c === 1) return 'bg-rose-600';
    if (r === 1 && c === 8) return 'bg-emerald-600';
    if (r === 8 && c === 13) return 'bg-blue-600';
    if (r === 13 && c === 6) return 'bg-amber-500';

    return 'bg-[#F8F4EA]';
  };

  const isStarCell = (r: number, c: number): boolean => {
    const idx = OUTER_TRACK.findIndex(([tr, tc]) => tr === r && tc === c);
    return idx !== -1 && SAFE_TRACK_INDICES.has(idx);
  };

  const renderedTokens: {
    seat: number;
    tokenIdx: number;
    row: number;
    col: number;
    isMovable: boolean;
    offsetX: number;
    offsetY: number;
    scale: number;
    isHopping: boolean;
  }[] = [];

  const cellBuckets = new Map<
    string,
    { seat: number; tokenIdx: number; row: number; col: number; isHopping: boolean }[]
  >();
  for (const seat of state.activeSeats) {
    const arr = state.tokens[seat] || [];
    arr.forEach((prog, tokenIdx) => {
      const isHopping = Boolean(
        animatingToken && animatingToken.seat === seat && animatingToken.tokenIdx === tokenIdx
      );
      const activeProg = isHopping && animatingToken ? animatingToken.progress : prog;
      const [row, col] = getTokenGridCoord(seat, tokenIdx, activeProg);
      const key = `${row.toFixed(1)},${col.toFixed(1)}`;
      if (!cellBuckets.has(key)) cellBuckets.set(key, []);
      cellBuckets.get(key)!.push({ seat, tokenIdx, row, col, isHopping });
    });
  }

  for (const bucket of cellBuckets.values()) {
    const count = bucket.length;
    bucket.forEach((item, idx) => {
      const isMovable = item.seat === currentSeat && movableTokens.includes(item.tokenIdx);
      const angle = (idx / count) * Math.PI * 2;
      const spread = count > 1 ? 0.17 : 0;
      renderedTokens.push({
        ...item,
        isMovable,
        offsetX: Math.cos(angle) * spread,
        offsetY: Math.sin(angle) * spread,
        scale: count > 1 ? 0.8 : 1,
      });
    });
  }

  // Team Totals for 2v2 Mode: Team A = Seats 0 (Red) + 2 (Blue); Team B = Seats 1 (Green) + 3 (Yellow)
  const team1Home =
    (state.tokens[0]?.filter((p) => p === 56).length || 0) +
    (state.tokens[2]?.filter((p) => p === 56).length || 0);
  const team2Home =
    (state.tokens[1]?.filter((p) => p === 56).length || 0) +
    (state.tokens[3]?.filter((p) => p === 56).length || 0);

  const LudoTopChatStrip: React.FC = () => {
    const { openSocialChat, hasUnreadSocial, micEnabled, latestSocialBanner } =
      useGameShellSocial();

    return (
      <div className="w-full max-w-2xl h-9 shrink-0 flex items-center gap-2">
        <button
          type="button"
          onClick={openSocialChat}
          aria-label="الشات"
          className="relative h-9 min-h-[36px] px-3 rounded-xl bg-slate-900/90 border border-amber-400/45 hover:bg-amber-500/15 text-xs font-bold text-amber-200 flex items-center gap-1.5 shrink-0 cursor-pointer shadow-sm"
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          <span>الشات</span>
          {hasUnreadSocial && (
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
          )}
          {micEnabled && (
            <Mic className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          )}
        </button>

        <div
          dir="auto"
          className="flex-1 min-w-0 h-9 rounded-xl bg-slate-950/75 border border-slate-800/90 px-2.5 flex items-center gap-2 overflow-hidden"
        >
          {latestSocialBanner ? (
            <>
              {latestSocialBanner.emoji && (
                <span className="text-base leading-none shrink-0">
                  {latestSocialBanner.emoji}
                </span>
              )}
              <span className="text-[11px] font-bold text-amber-300 shrink-0 truncate max-w-[90px]">
                {latestSocialBanner.senderName}:
              </span>
              <span className="text-xs font-semibold text-white truncate">
                {latestSocialBanner.text ||
                  latestSocialBanner.tauntLabel ||
                  latestSocialBanner.emoji}
              </span>
            </>
          ) : (
            <span className="text-[11px] text-slate-400 truncate">
              اضغط على الشات لإرسال رسالة أو صوت للاعبين...
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <GameShell
      title="Ludo Club"
      config={config}
      statusBanner={state.lastMessage}
      victoryActive={isRoomSynced && hasWinnerText}
      onExit={onExit}
      onRestart={() => handleRestart(variant)}
      headerRightExtra={
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setBoardRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270));
            }}
            aria-label="تدوير اللوحة"
            title="تدوير اللوحة"
            className="min-h-[40px] px-2 rounded-xl text-xs font-medium text-amber-200 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
          >
            <RotateCw className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="hidden sm:inline">تدوير</span>
            {boardRotation !== 0 && (
              <span className="text-[10px] font-mono-tabular text-amber-300">{boardRotation}°</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setZoomScale((z) => (z === 1 ? 1.35 : z === 1.35 ? 1.65 : 1));
            }}
            aria-label="تقريب اللوحة"
            title="تقريب اللوحة"
            className={`min-h-[40px] px-2 rounded-xl text-xs font-medium flex items-center gap-1 cursor-pointer ${
              zoomScale > 1 ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40' : 'text-amber-200 hover:bg-white/5'
            }`}
          >
            <ZoomIn className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="hidden sm:inline">تقريب</span>
            {zoomScale > 1 && (
              <span className="text-[10px] font-mono-tabular text-amber-300">{zoomScale}x</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowDiceCustomizer(true);
            }}
            aria-label="شكل الزهر"
            className="min-h-[40px] px-2.5 rounded-xl border border-amber-400/35 bg-slate-900/75 text-xs font-bold text-amber-100 hover:bg-amber-500/15 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Dices className="w-4 h-4 text-amber-300 shrink-0" />
            <span>شكل الزهر</span>
          </button>

          {/* "تغيير الأرض" Instant Board Theme Switcher Button */}
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              setShowThemeModal(true);
            }}
            aria-label="تغيير الأرض"
            className="min-h-[40px] px-2.5 sm:px-3 rounded-xl border border-amber-400/35 bg-slate-900/75 backdrop-blur-md text-xs font-semibold text-amber-200 hover:bg-amber-500/15 flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Palette className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="whitespace-nowrap">تغيير الأرض</span>
          </button>

          {config.mode !== 'online' && (
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                const nextVar: LudoVariant = variant === '2v2' ? '4p' : '2v2';
                setVariant(nextVar);
                handleRestart(nextVar);
              }}
              aria-label="Toggle 2v2 Team Mode"
              className="min-h-[40px] px-2 rounded-xl text-xs font-medium text-amber-200 hover:bg-white/5 flex items-center gap-1 cursor-pointer"
            >
              <Users className="w-4 h-4 text-amber-300" />
              <span>{variant === '2v2' ? '2v2' : variant === '2p' ? '2P' : '4P'}</span>
            </button>
          )}
        </div>
      }
    >
      <div className="flex-1 min-h-0 flex flex-col items-center justify-between p-1.5 sm:p-2.5 gap-1.5 overflow-hidden">
        {/* 2v2 Team Alliance Banner */}
        {state.variant === '2v2' && (
          <div className="w-full max-w-2xl shrink-0 grid grid-cols-2 gap-2">
            <div className="rounded-xl px-3 py-1 border border-amber-400/35 bg-gradient-to-r from-rose-950/60 to-blue-950/60 flex items-center justify-between">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 border border-white/60" />
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500 border border-white/60 -ml-2" />
                <span className="text-[11px] font-bold text-amber-100 truncate">
                  Team A (Red + Blue)
                </span>
              </div>
              <span className="font-mono-tabular text-xs font-bold text-amber-300 shrink-0">
                {team1Home}/8
              </span>
            </div>
            <div className="rounded-xl px-3 py-1 border border-cyan-400/35 bg-gradient-to-r from-emerald-950/60 to-amber-950/60 flex items-center justify-between">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 border border-white/60" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-white/60 -ml-2" />
                <span className="text-[11px] font-bold text-cyan-100 truncate">
                  Team B (Green + Gold)
                </span>
              </div>
              <span className="font-mono-tabular text-xs font-bold text-cyan-300 shrink-0">
                {team2Home}/8
              </span>
            </div>
          </div>
        )}

        {/* Top Row: Fixed-Height Seated Players Summary (Single Horizontal Row, Single-Line Names) */}
        <div className="w-full max-w-2xl h-11 shrink-0 flex flex-nowrap items-center justify-between gap-1 sm:gap-2 overflow-hidden">
          {state.activeSeats.map((seat) => {
            const active = seat === currentSeat && !state.winnerText;
            const c = COLOR_STYLES[seat];
            const homeCount = (state.tokens[seat] || []).filter((p) => p === 56).length;
            const teamTag = state.variant === '2v2' ? (seat % 2 === 0 ? 'T1' : 'T2') : null;
            return (
              <div
                key={seat}
                className={`flex-1 min-w-0 h-full rounded-xl px-1.5 sm:px-2.5 py-1 border flex items-center justify-between gap-1 transition ${
                  active
                    ? 'bg-slate-900/95 border-amber-400/75 shadow-[0_0_14px_rgba(212,175,55,0.28)]'
                    : 'bg-slate-900/60 border-slate-800 opacity-75'
                }`}
              >
                <div className="min-w-0 flex items-center gap-1 sm:gap-2">
                  <span
                    className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 rounded-full shrink-0 border border-white/75"
                    style={{
                      background: `radial-gradient(circle at 30% 25%, #FFFFFF 0%, ${c.hex} 50%, ${c.darkHex} 100%)`,
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-0.5 min-w-0">
                      <span className="whitespace-nowrap truncate max-w-[20vw] text-xs font-bold text-slate-100">
                        {state.seatNames[seat]}
                      </span>
                      {teamTag && (
                        <span className="text-[8px] sm:text-[9px] px-1 rounded bg-white/10 text-amber-200 font-mono-tabular shrink-0">
                          {teamTag}
                        </span>
                      )}
                    </div>
                    <div className="text-[9px] sm:text-[10px] font-mono-tabular text-slate-400 whitespace-nowrap">
                      {homeCount}/4
                    </div>
                  </div>
                </div>
                {active && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0 sm:hidden" />
                )}
                {active && (
                  <span className="hidden sm:inline text-[10px] font-bold text-amber-300 shrink-0">
                    TURN
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Dedicated Ludo Top Chat Bar + Incoming Message Display Directly Above Board Box */}
        <LudoTopChatStrip />

        {/* Center Square 15x15 Ludo Board (ResizeObserver + Rotation + Zoom + Inside Center-Hub Dice) */}
        <div
          ref={boardWrapRef}
          className="flex-1 min-h-0 w-full relative flex items-center justify-center overflow-hidden"
        >
          <div
            className={`w-full h-full flex ${
              zoomScale > 1
                ? 'overflow-auto items-start justify-start p-2 custom-scroll'
                : 'items-center justify-center overflow-hidden'
            }`}
          >
            <div
              className="relative flex items-center justify-center shrink-0 mx-auto my-auto"
              style={{
                width: boardSize ? `${Math.round(boardSize * zoomScale)}px` : 'min(100%, 420px)',
                height: boardSize ? `${Math.round(boardSize * zoomScale)}px` : 'min(100%, 420px)',
              }}
            >
              <div
                className="aspect-square rounded-2xl relative shadow-2xl overflow-hidden"
                style={{
                  width: boardSize ? `${boardSize}px` : 'min(100%, 420px)',
                  height: boardSize ? `${boardSize}px` : 'min(100%, 420px)',
                  transform: `rotate(${boardRotation}deg) scale(${zoomScale})`,
                  transformOrigin: 'center center',
                  transition: 'transform 220ms ease',
                  padding: isPhotoBoard ? '0px' : '6px',
                  background: isPhotoBoard
                    ? '#090D16'
                    : 'linear-gradient(135deg, #E5C158 0%, #9E781E 50%, #D4AF37 100%)',
                  boxShadow: '0 18px 45px rgba(0,0,0,0.7)',
                  border: `1.5px solid ${activeBuiltin.frameAccent}66`,
                }}
              >
            {/* Luxury Photo Board Artwork Layer */}
            {isPhotoBoard && activePhotoUrl && (
              <img
                src={activePhotoUrl}
                alt={activeCustomBoard ? activeCustomBoard.name : activeBuiltin.nameEn}
                draggable={false}
                onError={() =>
                  setFailedImages((prev) => ({ ...prev, [activePhotoUrl]: true }))
                }
                className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none"
              />
            )}

            {/* Pixel-Perfect Calibrated 15x15 Playable Grid Overlay */}
            <div
              className={`relative overflow-hidden grid grid-cols-15 grid-rows-15 ${
                isPhotoBoard
                  ? 'bg-transparent'
                  : 'w-full h-full rounded-xl bg-slate-900 border border-amber-900/60'
              }`}
              style={
                isPhotoBoard
                  ? {
                      position: 'absolute',
                      left: `${gridInset.left}%`,
                      top: `${gridInset.top}%`,
                      width: `${gridInset.width}%`,
                      height: `${gridInset.height}%`,
                    }
                  : undefined
              }
            >
              {/* Classic Tiles OR Subtle Interactive Overlay for Photo Boards */}
              {Array.from({ length: 15 }).map((_, r) =>
                Array.from({ length: 15 }).map((__, c) => {
                  const isYardInner =
                    (r >= 1 && r <= 4 && c >= 1 && c <= 4) ||
                    (r >= 1 && r <= 4 && c >= 10 && c <= 13) ||
                    (r >= 10 && r <= 13 && c >= 1 && c <= 4) ||
                    (r >= 10 && r <= 13 && c >= 10 && c <= 13);
                  const star = isStarCell(r, c);
                  const isBurst = safeStarBurst && safeStarBurst.row === r && safeStarBurst.col === c;

                  return (
                    <div
                      key={`${r}-${c}`}
                      className={`relative flex items-center justify-center ${
                        isPhotoBoard
                          ? 'bg-transparent'
                          : `border-[0.5px] border-slate-900/25 ${renderClassicCellBg(r, c)}`
                      }`}
                    >
                      {!isPhotoBoard && isYardInner && <div className="w-full h-full bg-white/90" />}
                      {!isPhotoBoard && star && (
                        <>
                          <span className="absolute inset-1 rounded-full bg-amber-400/20 animate-pulse pointer-events-none" />
                          <Star className="w-3/5 h-3/5 text-amber-500 fill-amber-300/60 drop-shadow-[0_0_4px_rgba(245,158,11,0.7)] animate-[spin_14s_linear_infinite]" />
                        </>
                      )}
                      {isBurst && (
                        <div className="absolute inset-0 flex items-center justify-center z-40 pointer-events-none">
                          <span className="w-full h-full rounded-full border-2 border-amber-300 bg-amber-300/35 animate-ping" />
                          <ShieldCheck className="w-4/5 h-4/5 text-amber-200 drop-shadow-[0_0_8px_#FBBF24]" />
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {/* Classic Corner Yard Token Rings (photo boards already feature sculpted sockets) */}
              {!isPhotoBoard &&
                [0, 1, 2, 3].map((seat) =>
                  YARD_SLOTS[seat].map(([yr, yc], idx) => (
                    <div
                      key={`ring-${seat}-${idx}`}
                      className="absolute pointer-events-none rounded-full border-2 border-slate-400/55 bg-slate-200/85 shadow-inner"
                      style={{
                        left: `${((yc + 0.5) / 15) * 100}%`,
                        top: `${((yr + 0.5) / 15) * 100}%`,
                        width: `${(1.12 / 15) * 100}%`,
                        height: `${(1.12 / 15) * 100}%`,
                        transform: 'translate(-50%, -50%)',
                      }}
                    />
                  ))
                )}

              {/* Classic Center 3x3 Home Goal Triangles (Top-Left=Red left, Top=Green, Right=Blue, Bottom=Yellow) */}
              {!isPhotoBoard && (
                <svg
                  viewBox="0 0 100 100"
                  className="absolute pointer-events-none"
                  style={{
                    left: '40%',
                    top: '40%',
                    width: '20%',
                    height: '20%',
                  }}
                >
                  <polygon points="0,0 50,50 0,100" fill="#DC2626" stroke="#D4AF37" strokeWidth="1.5" />
                  <polygon points="0,0 100,0 50,50" fill="#059669" stroke="#D4AF37" strokeWidth="1.5" />
                  <polygon points="100,0 100,100 50,50" fill="#2563EB" stroke="#D4AF37" strokeWidth="1.5" />
                  <polygon points="0,100 100,100 50,50" fill="#EAB308" stroke="#D4AF37" strokeWidth="1.5" />
                  <circle cx="50" cy="50" r="14" fill="#0B1120" stroke="#FDE68A" strokeWidth="2" />
                </svg>
              )}

              {/* High-Contrast Glossy 3D Sculpted Pawn Tokens */}
              {renderedTokens.map((t) => {
                const c = COLOR_STYLES[t.seat];
                return (
                  <button
                    key={`tok-${t.seat}-${t.tokenIdx}`}
                    type="button"
                    disabled={!t.isMovable}
                    onClick={() => t.isMovable && runTokenMoveWithHop(t.tokenIdx)}
                    aria-label={`${c.name} token ${t.tokenIdx + 1}`}
                    className={`absolute transition-all duration-100 flex items-center justify-center focus:outline-none ${
                      t.isMovable ? 'z-30 cursor-pointer' : 'z-20 cursor-default'
                    }`}
                    style={{
                      left: `${((t.col + 0.5 + t.offsetX) / 15) * 100}%`,
                      top: `${((t.row + 0.5 + t.offsetY) / 15) * 100}%`,
                      width: `${(0.98 / 15) * 100 * t.scale}%`,
                      height: `${(0.98 / 15) * 100 * t.scale}%`,
                      transform: `translate(-50%, -50%) scale(${t.isHopping ? 1.26 : 1})`,
                    }}
                  >
                    {t.isMovable && (
                      <span className="absolute -inset-1.5 rounded-full border-2 border-amber-300 shadow-[0_0_12px_#FBBF24] animate-ping opacity-80 pointer-events-none" />
                    )}
                    {/* 3D Glossy Pawn Pedestal with Crisp Metallic Rim & Drop Shadow */}
                    <span
                      className="w-full h-full rounded-full relative flex items-center justify-center"
                      style={{
                        background: `radial-gradient(circle at 28% 24%, #FFFFFF 0%, ${c.lightHex} 18%, ${c.hex} 54%, ${c.darkHex} 100%)`,
                        border: t.isMovable
                          ? '2px solid #FDE047'
                          : `2px solid ${c.rimHex}`,
                        boxShadow: t.isMovable
                          ? '0 0 16px #FBBF24, 0 6px 10px rgba(0,0,0,0.88), 0 0 0 1.5px rgba(2,6,23,0.75), inset 0 -3px 4px rgba(0,0,0,0.5)'
                          : '0 5px 10px rgba(0,0,0,0.85), 0 0 0 1.5px rgba(2,6,23,0.75), inset 0 -3px 4px rgba(0,0,0,0.48)',
                      }}
                    >
                      {/* Inner 3D Jewel Crown Cap */}
                      <span
                        className="w-[54%] h-[54%] rounded-full"
                        style={{
                          background: `radial-gradient(circle at 30% 25%, #FFFFFF 0%, ${c.lightHex} 32%, ${c.hex} 88%)`,
                          boxShadow:
                            '0 2px 4px rgba(0,0,0,0.6), inset 0 1px 1.5px rgba(255,255,255,0.9)',
                          border: '1px solid rgba(255,255,255,0.75)',
                        }}
                      />
                    </span>
                  </button>
                );
              })}

              {/* Inside Center 3x3 Home Hub: Live Dice3D & Tap-to-Roll (never shifts outer layout) */}
              {!state.winnerText && (
                <div
                  className="absolute z-40 flex items-center justify-center pointer-events-none"
                  style={{
                    left: '40%',
                    top: '40%',
                    width: '20%',
                    height: '20%',
                    transform: `rotate(${-boardRotation}deg)`,
                  }}
                >
                  {state.hasRolled && hasValidDice ? (
                    <div className="p-1 rounded-2xl bg-slate-950/75 backdrop-blur-sm border border-amber-400/50 shadow-[0_6px_18px_rgba(0,0,0,0.75)]">
                      <Dice3D dice={[state.diceValue as number]} rolling={rolling} size="sm" />
                    </div>
                  ) : isHumanTurn && !rolling ? (
                    <button
                      type="button"
                      onClick={handleRollDice}
                      aria-label="رمي الزهر"
                      className="pointer-events-auto min-h-[44px] min-w-[44px] rounded-2xl gold-button shadow-[0_8px_22px_rgba(0,0,0,0.8)] flex items-center justify-center cursor-pointer animate-pulse"
                      title="رمي الزهر"
                    >
                      <Dices className="w-5 h-5" />
                    </button>
                  ) : hasValidDice ? (
                    <div className="p-1 rounded-2xl bg-slate-950/65 backdrop-blur-sm border border-white/15">
                      <Dice3D dice={[state.diceValue as number]} rolling={rolling} size="sm" />
                    </div>
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-slate-950/70 border border-amber-400/35 flex items-center justify-center">
                      <Dices className="w-4 h-4 text-amber-300/70" />
                    </div>
                  )}
                </div>
              )}
            </div>
              </div>
            </div>
          </div>

          {/* Floating Roll Popup Button (زر منبثق inside board area without moving board) */}
          {isHumanTurn && !state.hasRolled && !rolling && !state.winnerText && (
            <button
              type="button"
              onClick={handleRollDice}
              className="absolute bottom-2 right-2 z-40 min-h-[44px] px-4 rounded-xl gold-button text-xs sm:text-sm shadow-[0_10px_28px_rgba(0,0,0,0.8)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Dices className="w-4 h-4" />
              <span>رمي الزهر</span>
            </button>
          )}
        </div>

        {/* Fixed-Height Bottom Status Bar (No Dice inside so Board never shifts) */}
        <div className="w-full max-w-2xl h-10 shrink-0 rounded-xl glass-card px-3.5 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-amber-200 truncate">
              {state.lastMessage}
            </span>
            <span className="text-[11px] text-slate-400 shrink-0 hidden sm:inline">
              {variant === '2v2' ? '2v2 Teams · Safe Stars' : 'Roll 6 to exit · Safe Stars'}
            </span>
          </div>
          {state.hasRolled && isHumanTurn && (
            <span className="text-[11px] font-bold text-emerald-300 shrink-0 whitespace-nowrap">
              اختر قطعة
            </span>
          )}
        </div>
      </div>

      {/* "تغيير الأرض" Interactive Board Theme Switcher Modal */}
      {showThemeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4">
          <div className="glass-panel rounded-2xl w-full max-w-xl max-h-[88dvh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-amber-400/15 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="font-display text-base sm:text-lg font-bold text-amber-100">
                  تغيير الأرض · Board Themes
                </h3>
                <p className="text-[11px] text-slate-400">
                  Switch Ludo boards anytime without interrupting your match
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-xs font-mono-tabular font-bold text-amber-200">
                  {profile.coins.toLocaleString()} 🪙
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setThemeMsg(null);
                    setShowThemeModal(false);
                  }}
                  aria-label="Close Board Selector"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/5 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {themeMsg && (
              <div className="mx-3.5 sm:mx-4 mt-2.5 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-200 text-center shrink-0">
                {themeMsg}
              </div>
            )}

            <div className="p-3.5 sm:p-4 space-y-3 overflow-y-auto custom-scroll">
              <div className="grid grid-cols-2 gap-2.5">
                {BUILTIN_LUDO_BOARDS.map((preset) => {
                  const selected = boardThemeId === preset.id;
                  const itemKey = `ludo:${preset.id}`;
                  const unlocked = isProfileItemUnlocked(profile, itemKey);
                  const price = getItemPrice(itemKey);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectBoard(preset.id)}
                      className={`rounded-xl p-2 border text-left transition flex flex-col gap-2 cursor-pointer ${
                        selected
                          ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_18px_rgba(251,191,36,0.22)]'
                          : !unlocked
                          ? 'bg-slate-950/75 border-slate-800/85 hover:border-amber-400/45'
                          : 'bg-slate-900/75 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div className="w-full aspect-square rounded-lg overflow-hidden relative border border-white/10 bg-slate-950">
                        {preset.imageUrl ? (
                          <img
                            src={preset.imageUrl}
                            alt={preset.nameEn}
                            className={`w-full h-full object-cover ${!unlocked ? 'opacity-75' : ''}`}
                          />
                        ) : (
                          /* Miniature Classic Ludo Club Preview */
                          <div className="w-full h-full p-1 bg-amber-500/80">
                            <div className="w-full h-full bg-[#F8F4EA] rounded grid grid-cols-3 grid-rows-3">
                              <div className="bg-rose-600 border border-slate-900/20" />
                              <div className="bg-[#F8F4EA] flex justify-center">
                                <div className="w-1/3 h-full bg-emerald-600" />
                              </div>
                              <div className="bg-emerald-600 border border-slate-900/20" />
                              <div className="bg-[#F8F4EA] flex items-center">
                                <div className="w-full h-1/3 bg-rose-600" />
                              </div>
                              <div className="bg-slate-900" />
                              <div className="bg-[#F8F4EA] flex items-center">
                                <div className="w-full h-1/3 bg-blue-600" />
                              </div>
                              <div className="bg-amber-400 border border-slate-900/20" />
                              <div className="bg-[#F8F4EA] flex justify-center">
                                <div className="w-1/3 h-full bg-amber-400" />
                              </div>
                              <div className="bg-blue-600 border border-slate-900/20" />
                            </div>
                          </div>
                        )}
                        {selected ? (
                          <span className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center shadow">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </span>
                        ) : !unlocked && price > 0 ? (
                          <span className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-lg bg-slate-950/90 border border-amber-400/50 text-[11px] font-bold text-amber-200 flex items-center gap-1 shadow font-mono-tabular">
                            <Lock className="w-3 h-3" />
                            <span>{price} 🪙</span>
                          </span>
                        ) : null}
                      </div>

                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-amber-100 truncate">
                          {preset.nameAr}
                        </div>
                        <div className="text-[10px] text-slate-300 truncate">{preset.nameEn}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Custom Uploaded Boards from IndexedDB */}
              {customBoards.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="text-xs font-semibold text-slate-300">
                    Custom Uploaded Boards · لوحاتك المخصصة
                  </div>
                  {customBoards.map((cb) => {
                    const cid: LudoBoardThemeId = `custom:${cb.id}`;
                    const selected = boardThemeId === cid;
                    return (
                      <div
                        key={cb.id}
                        className={`rounded-xl p-2.5 border space-y-2 ${
                          selected
                            ? 'bg-amber-500/15 border-amber-400'
                            : 'bg-slate-900/75 border-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleSelectBoard(cid)}
                            className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                          >
                            <div className="w-12 h-12 rounded-lg overflow-hidden relative shrink-0 border border-amber-400/40">
                              <img
                                src={cb.dataUrl}
                                alt={cb.name}
                                className="w-full h-full object-cover"
                              />
                              <div
                                className="absolute border border-amber-300/80 pointer-events-none"
                                style={{
                                  left: `${cb.insetPct}%`,
                                  top: `${cb.insetPct}%`,
                                  width: `${100 - cb.insetPct * 2}%`,
                                  height: `${100 - cb.insetPct * 2}%`,
                                }}
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                                {cb.name}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono-tabular">
                                Grid Inset: {cb.insetPct.toFixed(1)}%
                              </div>
                            </div>
                            {selected && <Check className="w-4 h-4 text-amber-300 shrink-0" />}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteCustom(cb.id)}
                            aria-label={`Delete ${cb.name}`}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Subtle Grid Inset Calibration Slider for Custom Uploads */}
                        <div className="flex items-center gap-2 pt-1 border-t border-white/5">
                          <SlidersHorizontal className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                          <span className="text-[10px] text-slate-300 shrink-0">Calibrate Grid:</span>
                          <input
                            type="range"
                            min={0}
                            max={18}
                            step={0.2}
                            value={cb.insetPct}
                            onChange={(e) => handleCustomInsetChange(cb, Number(e.target.value))}
                            className="flex-1 accent-amber-400 cursor-pointer"
                          />
                          <span className="text-[10px] font-mono-tabular text-amber-200 w-9 text-right">
                            {cb.insetPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {uploadError && <p className="text-xs text-rose-400 px-1">{uploadError}</p>}

              {/* + إضافة أرضية بصورة (Upload Custom Square Ludo Board) */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleCustomUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[48px] rounded-xl border border-dashed border-amber-400/50 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <ImagePlus className="w-4 h-4 shrink-0" />
                <span>+ إضافة أرضية بصورة · Upload Custom Board</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Winner Modal */}
      {isRoomSynced && hasWinnerText && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-2xl w-full max-w-sm p-6 text-center space-y-4">
            <Trophy className="w-12 h-12 text-amber-300 mx-auto" />
            <h3 className="font-display text-2xl font-bold text-amber-100">
              {state.winnerText}
            </h3>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={onExit}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-700 text-sm font-semibold text-slate-200 hover:bg-white/5 cursor-pointer"
              >
                Lobby
              </button>
              <button
                type="button"
                onClick={() => handleRestart(variant)}
                className="flex-1 min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
              >
                Play Again
              </button>
            </div>
          </div>
        </div>
      )}
      <TableCustomizerPopover
        isOpen={showDiceCustomizer}
        onClose={() => setShowDiceCustomizer(false)}
        showDiceSkin
        showVictoryFx
        titleAr="شكل الزهر وتأثير الفوز"
      />
    </GameShell>
  );
};
