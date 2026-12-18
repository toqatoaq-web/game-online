import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Layers,
  Lock,
  Palette,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { GameLaunchConfig, KoutchinaMode, RoomData } from '../../types/game';
import { GameShell } from '../../components/GameShell';
import { CardHandCue, RealisticCardHandOverlay } from '../../components/RealisticCardHandOverlay';
import { TableCustomizerPopover } from '../../components/TableCustomizerPopover';
import { useCosmeticsPreferences, WOVEN_BAIZE_GRAIN_CSS } from '../../services/cosmeticsService';
import { soundEngine } from '../../utils/soundEngine';
import { generateMatchId, getOrCreatePlayerId, subscribeToRoom, updateRoomState } from '../../services/roomService';
import { normalizeKoutchinaState } from '../../services/gameStateNormalizer';
import { reportTournamentMatchWinner } from '../../services/tournamentService';
import {
  awardMatchXp,
  getItemPrice,
  isProfileItemUnlocked,
  loadPlayerProfile,
  PlayerProfile,
  purchaseCosmeticItem,
  recordBasraEvent,
  subscribePlayerProfile,
  syncProfileUnlocks,
} from '../../services/playerProfileService';
import {
  KOUTCHINA_DECK_THEMES,
  getDeckTheme,
  loadSelectedKoutchinaDeck,
  saveSelectedKoutchinaDeck,
} from './deckThemes';
import {
  createKoutchinaGame,
  discard31Card,
  discardKomyCard,
  draw31Card,
  drawKomyCard,
  evaluateHand31,
  findBasraCaptureIds,
  getLegalEstimationCardIds,
  getShayebTargetSeat,
  knock31,
  layoffKomyCard,
  meldKomyCards,
  pickShayebCard,
  playBasraCard,
  playEstimationCard,
  stepKoutchinaAI,
  submitEstimationBid,
  validateKomyMeld,
} from './engine';
import { PlayingCardView, SUIT_GLYPH } from './PlayingCardView';
import { KOUTCHINA_MODES, KoutchinaDeckId, KoutchinaState, PlayingCard, Suit } from './types';

interface Props {
  config: GameLaunchConfig;
  onExit: () => void;
}

const SAMPLE_BACK_CARD = { id: 'sample_back', suit: 'spades' as const, rank: 'A' as const };
const SAMPLE_ACE_CARD = { id: 'sample_ace', suit: 'spades' as const, rank: 'A' as const };
const SAMPLE_KING_CARD = { id: 'sample_king', suit: 'hearts' as const, rank: 'K' as const };

export const KoutchinaGame: React.FC<Props> = ({ config, onExit }) => {
  const initialMode: KoutchinaMode = config.koutchinaMode || 'basra';
  const [profile, setProfile] = useState<PlayerProfile>(() => loadPlayerProfile());
  const [deckId, setDeckId] = useState<KoutchinaDeckId>(() => {
    const saved = loadSelectedKoutchinaDeck();
    const prof = loadPlayerProfile();
    return isProfileItemUnlocked(prof, `koutchina:${saved}`) ? saved : 'sovereignNavy';
  });
  const [showDeckModal, setShowDeckModal] = useState(false);
  const [deckMsg, setDeckMsg] = useState<string | null>(null);
  const [showModeModal, setShowModeModal] = useState(false);
  const [showTableCustomizer, setShowTableCustomizer] = useState(false);
  const { tableFelt, handPreferences } = useCosmeticsPreferences();

  useEffect(() => subscribePlayerProfile(setProfile), []);
  const [passShieldOpen, setPassShieldOpen] = useState(false);
  const [selectedKomyIds, setSelectedKomyIds] = useState<string[]>([]);
  const [estBidDraft, setEstBidDraft] = useState<number>(3);
  const [estTrumpDraft, setEstTrumpDraft] = useState<Suit>('spades');
  const [basraPopupToast, setBasraPopupToast] = useState<string | null>(null);
  const [handCue, setHandCue] = useState<CardHandCue | null>(null);
  const handCueIdRef = useRef<number>(0);

  const triggerHandCue = (
    action: 'place' | 'draw',
    actor: 'self' | 'opponent',
    card?: PlayingCard,
    faceDown?: boolean
  ) => {
    if (!handPreferences.koutchina) return;
    handCueIdRef.current += 1;
    setHandCue({ id: handCueIdRef.current, game: 'koutchina', action, actor, card, faceDown });
  };

  const [state, setState] = useState<KoutchinaState>(() =>
    createKoutchinaGame(initialMode, config.playerNames, config.playerCount)
  );

  const stateRef = useRef<KoutchinaState>(state);
  stateRef.current = state;
  const turnIdRef = useRef<number>(state.turnId);
  turnIdRef.current = state.turnId;
  const lastPopupIdRef = useRef<number>(0);

  const [isRoomSynced, setIsRoomSynced] = useState<boolean>(config.mode !== 'online');
  const isRoomSyncedRef = useRef<boolean>(config.mode !== 'online');
  isRoomSyncedRef.current = isRoomSynced;
  const activeMatchIdRef = useRef<string | null>(config.matchId || null);

  // In online mode with 2 players playing Estimation, seats 2 & 3 are AI controlled by host
  const humanSeatsCount = config.mode === 'online' ? config.playerCount : config.mode === 'local' ? config.playerCount : 1;
  const isSeatHuman = (seat: number): boolean => {
    if (config.mode === 'ai') return seat === 0;
    if (config.mode === 'local') {
      if (state.mode === 'estimation') return seat < Math.min(4, config.playerCount);
      return seat < state.playerCount;
    }
    // Online
    return seat < humanSeatsCount;
  };

  const canActLocally =
    isRoomSynced &&
    !config.isSpectator &&
    state.phase !== 'gameover' &&
    (config.mode === 'online'
      ? state.currentSeat === (config.localPlayerIndex ?? 0) ||
        (!isSeatHuman(state.currentSeat) && Boolean(config.isHost))
      : isSeatHuman(state.currentSeat));

  const syncOnline = (nextState: KoutchinaState) => {
    if (config.isSpectator) return;
    if (config.mode !== 'online' || !config.roomCode) return;
    const matchId = activeMatchIdRef.current || config.matchId || undefined;
    const payload: KoutchinaState = matchId ? { ...nextState, matchId } : nextState;
    updateRoomState(config.roomCode, {
      gameState: payload,
      turnStartedAt: Date.now(),
      status: payload.phase === 'gameover' ? 'finished' : 'playing',
      ...(matchId ? { matchId } : {}),
      ...(payload.phase === 'gameover'
        ? {
            winner: payload.winnerSeats?.[0] ?? null,
            endReason: payload.winnerText || 'gameover',
          }
        : {}),
      lastAction: payload.lastAction,
    });
  };

  const commitState = (nextState: KoutchinaState) => {
    setState(nextState);
    setSelectedKomyIds([]);
    if (
      !config.isSpectator &&
      nextState.mode === 'basra' &&
      nextState.basra &&
      state.basra
    ) {
      const mySeatIdx = config.mode === 'online' ? config.localPlayerIndex ?? 0 : 0;
      if ((nextState.basra.basras[mySeatIdx] || 0) > (state.basra.basras[mySeatIdx] || 0)) {
        void recordBasraEvent();
      }
    }
    if (
      config.mode === 'local' &&
      nextState.phase !== 'gameover' &&
      nextState.currentSeat !== state.currentSeat &&
      isSeatHuman(nextState.currentSeat) &&
      (nextState.mode === 'shayeb' ||
        nextState.mode === 'trenteEtUn' ||
        nextState.mode === 'komy' ||
        nextState.mode === 'estimation')
    ) {
      setPassShieldOpen(true);
    }
    syncOnline(nextState);
  };

  // Host initializes online state & subscribes to RTDB updates
  const spectatorHydratedRef = useRef(false);
  useEffect(() => {
    if (config.mode !== 'online' || !config.roomCode) return;
    spectatorHydratedRef.current = false;
    isRoomSyncedRef.current = false;
    setIsRoomSynced(false);

    const unsub = subscribeToRoom<KoutchinaState>(
      config.roomCode,
      (room: RoomData<KoutchinaState> | null) => {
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
          ? normalizeKoutchinaState(room.gameState, config.playerNames)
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
          const fresh: KoutchinaState = {
            ...createKoutchinaGame(
              config.koutchinaMode || 'basra',
              config.playerNames,
              config.playerCount
            ),
            turnId: 1,
            ...(targetMatchId ? { matchId: targetMatchId } : {}),
          };
          isRoomSyncedRef.current = true;
          setIsRoomSynced(true);
          setState(fresh);
          setSelectedKomyIds([]);
          updateRoomState(config.roomCode!, {
            gameState: fresh,
            turnStartedAt: Date.now(),
            status: 'playing',
            ...(targetMatchId ? { matchId: targetMatchId } : {}),
            winner: null,
            endReason: null,
            lastAction: fresh.lastAction,
          });
          return;
        }

        if (!incoming) return;
        if (targetMatchId && incomingMatchId !== targetMatchId) return;

        const needsInitialSync = !isRoomSyncedRef.current;
        const needsSpectatorInit = Boolean(config.isSpectator && !spectatorHydratedRef.current);
        if (
          needsInitialSync ||
          needsSpectatorInit ||
          incoming.turnId > turnIdRef.current ||
          incoming.mode !== stateRef.current.mode
        ) {
          const isRemoteTurnUpdate =
            !needsInitialSync &&
            !needsSpectatorInit &&
            incoming.turnId > turnIdRef.current &&
            incoming.mode === stateRef.current.mode;
          const prev = stateRef.current;
          spectatorHydratedRef.current = true;
          isRoomSyncedRef.current = true;
          setIsRoomSynced(true);
          soundEngine.cardFlick();
          setState(incoming);
          setSelectedKomyIds([]);

          if (isRemoteTurnUpdate) {
            const mySeat = config.mode === 'online' ? config.localPlayerIndex ?? 0 : 0;
            if (prev.currentSeat !== mySeat) {
              const wasDraw =
                (incoming.mode === 'trenteEtUn' &&
                  Boolean(incoming.trenteEtUn?.hasDrawn) &&
                  !prev.trenteEtUn?.hasDrawn) ||
                (incoming.mode === 'komy' &&
                  Boolean(incoming.komy?.hasDrawn) &&
                  !prev.komy?.hasDrawn) ||
                incoming.mode === 'shayeb';
              const shownCard =
                incoming.mode === 'basra'
                  ? incoming.basra?.tableCards[incoming.basra.tableCards.length - 1]
                  : incoming.mode === 'trenteEtUn' && !wasDraw
                  ? incoming.trenteEtUn?.discardPile[incoming.trenteEtUn.discardPile.length - 1]
                  : incoming.mode === 'komy' && !wasDraw
                  ? incoming.komy?.discardPile[incoming.komy.discardPile.length - 1]
                  : incoming.mode === 'estimation'
                  ? incoming.estimation?.currentTrick[incoming.estimation.currentTrick.length - 1]?.card
                  : undefined;
              triggerHandCue(wasDraw ? 'draw' : 'place', 'opponent', shownCard, wasDraw);
            }
          }
        }
      }
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.mode, config.roomCode, config.isHost, config.isSpectator, config.matchId]);

  // Basra celebratory popup toast
  useEffect(() => {
    const p = state.basra?.lastPopup;
    if (!p || p.id === lastPopupIdRef.current) return;
    lastPopupIdRef.current = p.id;
    setBasraPopupToast(p.text);
    soundEngine.winFanfare();
    const t = window.setTimeout(() => setBasraPopupToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [state.basra?.lastPopup]);

  // AI Turn Loop (handles AI opponents in Solo AI mode and extra AI seats in Estimation)
  useEffect(() => {
    if (!isRoomSynced || config.isSpectator || state.phase === 'gameover') return;
    if (isSeatHuman(state.currentSeat)) return;
    if (config.mode === 'online' && !config.isHost) return;

    const timer = window.setTimeout(() => {
      const next = stepKoutchinaAI(state, config.difficulty);
      if (next !== state) {
        soundEngine.cardFlick();
        const wasDraw =
          (next.mode === 'trenteEtUn' &&
            Boolean(next.trenteEtUn?.hasDrawn) &&
            !state.trenteEtUn?.hasDrawn) ||
          (next.mode === 'komy' &&
            Boolean(next.komy?.hasDrawn) &&
            !state.komy?.hasDrawn) ||
          next.mode === 'shayeb';
        const shownCard =
          next.mode === 'basra'
            ? next.basra?.tableCards[next.basra.tableCards.length - 1]
            : next.mode === 'trenteEtUn' && !wasDraw
            ? next.trenteEtUn?.discardPile[next.trenteEtUn.discardPile.length - 1]
            : next.mode === 'komy' && !wasDraw
            ? next.komy?.discardPile[next.komy.discardPile.length - 1]
            : next.mode === 'estimation'
            ? next.estimation?.currentTrick[next.estimation.currentTrick.length - 1]?.card
            : undefined;
        triggerHandCue(wasDraw ? 'draw' : 'place', 'opponent', shownCard, wasDraw);
        setState(next);
        syncOnline(next);
      }
    }, 560);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRoomSynced, state, config.mode, config.difficulty, config.isHost, config.isSpectator]);

  // Award XP on match completion
  const matchXpRef = useRef(false);
  useEffect(() => {
    if (!isRoomSynced || state.phase !== 'gameover') {
      matchXpRef.current = false;
      return;
    }
    if (config.isSpectator || matchXpRef.current) return;
    matchXpRef.current = true;
    const matchId = activeMatchIdRef.current || config.matchId || 'local';
    console.info('[MatchEnd]', {
      game: 'koutchina',
      roomCode: config.roomCode || 'offline',
      matchId,
      winner: state.winnerSeats,
      endReason: state.winnerText || 'gameover',
    });
    soundEngine.winFanfare();
    const localIdx = config.mode === 'online' ? config.localPlayerIndex ?? 0 : 0;
    const safeWinnerSeats = Array.isArray(state.winnerSeats) ? state.winnerSeats : [];
    const won =
      config.mode === 'local' || safeWinnerSeats.includes(localIdx);
    awardMatchXp({
      gameId: 'koutchina',
      won,
      matchKey: `koutchina-${config.roomCode || 'local'}-${matchId}-${state.mode}-${state.turnId}`,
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
    state.phase,
    state.winnerSeats,
    state.winnerText,
    state.mode,
    state.turnId,
    config.mode,
    config.localPlayerIndex,
    config.roomCode,
    config.matchId,
    config.isSpectator,
    config.tournamentCode,
    config.tournamentMatchId,
  ]);

  const handleRestart = (targetMode: KoutchinaMode = state.mode) => {
    soundEngine.cardFlick();
    const nextMatchId =
      config.mode === 'online' ? generateMatchId() : activeMatchIdRef.current || undefined;
    if (nextMatchId) activeMatchIdRef.current = nextMatchId;
    const fresh: KoutchinaState = {
      ...createKoutchinaGame(targetMode, config.playerNames, config.playerCount),
      turnId: config.mode === 'online' ? Math.max(1, stateRef.current.turnId + 1) : 0,
      ...(nextMatchId ? { matchId: nextMatchId } : {}),
    };
    setPassShieldOpen(false);
    setSelectedKomyIds([]);
    setShowModeModal(false);
    setState(fresh);
    if (config.mode === 'online' && config.roomCode && !config.isSpectator) {
      updateRoomState(config.roomCode, {
        gameState: fresh,
        turnStartedAt: Date.now(),
        status: 'playing',
        ...(nextMatchId ? { matchId: nextMatchId } : {}),
        winner: null,
        endReason: null,
        lastAction: fresh.lastAction,
      });
    }
  };

  const activeTheme = useMemo(() => getDeckTheme(deckId), [deckId]);
  const modeMeta = KOUTCHINA_MODES.find((m) => m.id === state.mode) || KOUTCHINA_MODES[0];

  // Which seat's hand is displayed face-up at the bottom
  const viewSeat =
    config.mode === 'online'
      ? config.localPlayerIndex ?? 0
      : config.mode === 'local'
      ? state.currentSeat
      : 0;

  const opponentSeat = (viewSeat + 1) % state.playerCount;

  const basraPreviewCaptures = useMemo(() => {
    if (state.mode !== 'basra' || !state.basra) return new Set<string>();
    return new Set<string>();
  }, [state.mode, state.basra]);
  void basraPreviewCaptures;

  const headerExtra = (
    <div className="flex items-center gap-1">
      {(config.mode !== 'online' || config.isHost) && (
        <button
          type="button"
          onClick={() => {
            soundEngine.uiClick();
            setShowModeModal(true);
          }}
          className="min-h-[44px] px-2 sm:px-2.5 rounded-xl text-xs font-bold text-emerald-200 bg-emerald-500/15 border border-emerald-400/35 hover:bg-emerald-500/25 flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>{modeMeta.titleAr}</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          soundEngine.uiClick();
          setShowTableCustomizer(true);
        }}
        className="min-h-[40px] px-2 sm:px-2.5 rounded-xl text-xs font-bold text-amber-100 bg-slate-900/75 border border-amber-400/35 hover:bg-amber-500/15 flex items-center gap-1 cursor-pointer whitespace-nowrap"
      >
        <Palette className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
        <span>لون الطاولة</span>
      </button>
      <button
        type="button"
        onClick={() => {
          soundEngine.uiClick();
          setShowDeckModal(true);
        }}
        className="min-h-[40px] px-2 sm:px-2.5 rounded-xl text-xs font-bold text-amber-200 bg-amber-500/15 border border-amber-400/35 hover:bg-amber-500/25 flex items-center gap-1 cursor-pointer whitespace-nowrap"
      >
        <Palette className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">شكل الكوتشينة</span>
        <span className="sm:hidden">الكروت</span>
      </button>
    </div>
  );

  // Determine Estimation legal card IDs for current human seat
  const estimationLegalIds = useMemo(() => {
    if (state.mode !== 'estimation' || !state.estimation || state.phase !== 'playing') {
      return new Set<string>();
    }
    return getLegalEstimationCardIds(
      state.estimation.hands[viewSeat] || [],
      state.estimation.leadSuit
    );
  }, [state.mode, state.estimation, state.phase, viewSeat]);

  // Pre-compute Komy meld validity for current selection
  const selectedKomyValid = useMemo(() => {
    if (state.mode !== 'komy' || !state.komy || selectedKomyIds.length < 3) return null;
    const hand = state.komy.hands[viewSeat] || [];
    const chosen = hand.filter((c) => selectedKomyIds.includes(c.id));
    return validateKomyMeld(chosen);
  }, [state.mode, state.komy, selectedKomyIds, viewSeat]);

  const currentEstimationForbiddenBid = useMemo(() => {
    if (state.mode !== 'estimation' || !state.estimation || state.estimation.bidTurn !== 3) {
      return -1;
    }
    const sum = state.estimation.bids.reduce<number>((a, b) => a + (b ?? 0), 0);
    const diff = 13 - sum;
    return diff >= 0 && diff <= 13 ? diff : -1;
  }, [state.mode, state.estimation]);

  return (
    <GameShell
      title={`كوتشينة · ${modeMeta.titleAr}`}
      config={config}
      statusBanner={state.lastAction}
      victoryActive={isRoomSynced && state.phase === 'gameover'}
      onExit={onExit}
      onRestart={() => handleRestart(state.mode)}
      headerRightExtra={headerExtra}
    >
      <div
        className="flex-1 min-h-0 flex flex-col p-2 sm:p-3 gap-2 overflow-hidden relative"
        style={{
          backgroundImage: `${WOVEN_BAIZE_GRAIN_CSS}, ${tableFelt.tableCss}`,
          boxShadow:
            tableFelt.id === 'obsidian'
              ? 'inset 0 0 0 2px rgba(212, 175, 55, 0.55), inset 0 0 36px rgba(0,0,0,0.65)'
              : 'inset 0 0 36px rgba(0,0,0,0.45)',
        }}
      >
        {/* Top Score & Turn Strip */}
        <div className="shrink-0 glass-panel rounded-xl px-2.5 sm:px-4 py-1.5 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-amber-200 whitespace-nowrap">
              {modeMeta.titleAr}
            </span>
            <span className="text-slate-300 truncate text-[11px]">{state.lastAction}</span>
          </div>
          {state.mode === 'basra' && state.basra && (
            <div className="flex items-center gap-2 font-mono-tabular text-[11px] shrink-0">
              <span className="text-emerald-300">
                {state.seatNames[0]}: {state.basra.capturedCount[0]} ({state.basra.basras[0]}ب)
              </span>
              <span className="text-slate-500">·</span>
              <span className="text-amber-300">
                {state.seatNames[1]}: {state.basra.capturedCount[1]} ({state.basra.basras[1]}ب)
              </span>
            </div>
          )}
          {state.mode === 'trenteEtUn' && state.trenteEtUn && (
            <div className="font-mono-tabular text-[11px] font-bold text-amber-200 shrink-0">
              مجموعك: {evaluateHand31(state.trenteEtUn.hands[viewSeat] || [])}/31
            </div>
          )}
          {state.mode === 'estimation' && state.estimation && (
            <div className="font-mono-tabular text-[11px] text-amber-200 shrink-0">
              لطة {state.estimation.trickNumber}/13{' '}
              {state.estimation.trumpSuit
                ? `· أتو ${SUIT_GLYPH[state.estimation.trumpSuit]}`
                : ''}
            </div>
          )}
        </div>

        {/* Basra Sweep Floating Toast */}
        {basraPopupToast && (
          <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-2xl bg-amber-400 text-slate-950 font-display text-base font-extrabold shadow-[0_0_25px_rgba(251,191,36,0.75)] animate-bounce flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" />
            <span>{basraPopupToast}</span>
          </div>
        )}

        {/* ================== TOP: OPPONENT ZONE ================== */}
        <div className="shrink-0 flex flex-col items-center justify-center gap-1">
          {state.mode === 'estimation' && state.estimation ? (
            <div className="w-full max-w-2xl grid grid-cols-3 gap-1.5">
              {[1, 2, 3].map((offset) => {
                const seat = (viewSeat + offset) % 4;
                const active = state.currentSeat === seat && state.phase !== 'gameover';
                const est = state.estimation!;
                return (
                  <div
                    key={seat}
                    className={`rounded-xl px-2 py-1 border text-center text-[11px] transition ${
                      active
                        ? 'bg-slate-900/90 border-amber-400/75 text-amber-100'
                        : 'bg-slate-950/60 border-white/10 text-slate-300'
                    }`}
                  >
                    <div className="font-bold truncate">{state.seatNames[seat]}</div>
                    <div className="font-mono-tabular text-[10px] text-slate-400">
                      طلب {est.bids[seat] ?? '-'} · كسب {est.tricksWon[seat]} · ({est.hands[seat].length})
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1">
              <div className="text-[11px] font-semibold text-slate-200 flex items-center gap-2">
                <span>{state.seatNames[opponentSeat]}</span>
                {state.currentSeat === opponentSeat && state.phase !== 'gameover' && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 font-bold">
                    دوره
                  </span>
                )}
              </div>
              <div className="flex items-center justify-center -space-x-3 sm:-space-x-2 py-0.5 max-w-full overflow-x-auto">
                {(state.mode === 'basra'
                  ? state.basra?.hands[opponentSeat]
                  : state.mode === 'shayeb'
                  ? state.shayeb?.hands[getShayebTargetSeat(state, viewSeat)]
                  : state.mode === 'trenteEtUn'
                  ? state.trenteEtUn?.hands[opponentSeat]
                  : state.komy?.hands[opponentSeat] || []
                )?.map((c, idx) => {
                  const canPickShayeb =
                    state.mode === 'shayeb' &&
                    canActLocally &&
                    state.currentSeat === viewSeat;
                  return (
                    <PlayingCardView
                      key={c.id}
                      deckId={deckId}
                      faceDown
                      size="xs"
                      highlight={canPickShayeb}
                      onClick={
                        canPickShayeb
                          ? () => {
                              soundEngine.cardFlick();
                              triggerHandCue('draw', 'self', undefined, true);
                              commitState(pickShayebCard(state, viewSeat, idx));
                            }
                          : undefined
                      }
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* ================== CENTER: FELT TABLE ARENA ================== */}
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 overflow-y-auto custom-scroll px-1">
          {/* 1. BASRA TABLE */}
          {state.mode === 'basra' && state.basra && (
            <div className="w-full max-w-xl flex flex-col items-center gap-2">
              <div className="text-[11px] font-mono-tabular text-amber-200/80">
                الكومة المتبقية: {state.basra.stock.length} ورقة
              </div>
              {state.basra.tableCards.length === 0 ? (
                <div className="px-5 py-6 rounded-2xl border border-dashed border-amber-400/30 text-xs text-amber-100/70">
                  الأرض فاضية! أي ورقة تنزل هنا
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2.5 p-2">
                  {state.basra.tableCards.map((c) => (
                    <PlayingCardView key={c.id} card={c} deckId={deckId} size="md" />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 2. EL-SHAYEB TABLE */}
          {state.mode === 'shayeb' && state.shayeb && (
            <div className="glass-panel rounded-2xl px-4 py-4 max-w-md w-full text-center space-y-2">
              <div className="text-sm font-bold text-amber-200">
                {canActLocally
                  ? `اسحب ورقة مقلوبة من ${state.seatNames[getShayebTargetSeat(state, viewSeat)]} فوق 👆`
                  : `في انتظار ${state.seatNames[state.currentSeat]}...`}
              </div>
              <div className="flex items-center justify-center gap-4 text-xs text-slate-300 font-mono-tabular">
                {state.seatNames.map((name, i) => (
                  <span key={i}>
                    {name}: {state.shayeb!.hands[i].length} ورق ({state.shayeb!.discardedPairs[i]} جوز)
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* 3. 31 (TRENTE ET UN) TABLE */}
          {state.mode === 'trenteEtUn' && state.trenteEtUn && (
            <div className="flex flex-col items-center gap-3">
              <div className="flex items-center justify-center gap-4 sm:gap-6">
                <div className="flex flex-col items-center gap-1">
                  <PlayingCardView
                    deckId={deckId}
                    faceDown
                    size="md"
                    highlight={canActLocally && !state.trenteEtUn.hasDrawn}
                    onClick={
                      canActLocally && !state.trenteEtUn.hasDrawn
                        ? () => {
                            soundEngine.cardFlick();
                            triggerHandCue('draw', 'self', undefined, true);
                            commitState(draw31Card(state, viewSeat, 'stock'));
                          }
                        : undefined
                    }
                  />
                  <span className="text-[11px] text-slate-300 font-mono-tabular">
                    سحب ({state.trenteEtUn.stock.length})
                  </span>
                </div>

                <div className="flex flex-col items-center gap-1">
                  <PlayingCardView
                    card={state.trenteEtUn.discardPile[state.trenteEtUn.discardPile.length - 1]}
                    deckId={deckId}
                    size="md"
                    highlight={canActLocally && !state.trenteEtUn.hasDrawn}
                    onClick={
                      canActLocally && !state.trenteEtUn.hasDrawn
                        ? () => {
                            const topDiscard =
                              state.trenteEtUn!.discardPile[state.trenteEtUn!.discardPile.length - 1];
                            soundEngine.cardFlick();
                            triggerHandCue('draw', 'self', topDiscard);
                            commitState(draw31Card(state, viewSeat, 'discard'));
                          }
                        : undefined
                    }
                  />
                  <span className="text-[11px] text-amber-200">الأرض</span>
                </div>
              </div>

              {canActLocally && !state.trenteEtUn.hasDrawn && typeof state.trenteEtUn.knockerSeat !== 'number' && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.cardSlap();
                    commitState(knock31(state, viewSeat));
                  }}
                  className="min-h-[44px] px-5 rounded-xl gold-button text-xs sm:text-sm font-bold cursor-pointer"
                >
                  قفل الترابيزة (Knock · مجموعك {evaluateHand31(state.trenteEtUn.hands[viewSeat])})
                </button>
              )}
              {canActLocally && state.trenteEtUn.hasDrawn && (
                <div className="text-xs font-bold text-emerald-300 animate-pulse">
                  اختر ورقة من يدك لرميها على الأرض
                </div>
              )}
            </div>
          )}

          {/* 4. EL-KOMY (RUMMY) TABLE */}
          {state.mode === 'komy' && state.komy && (
            <div className="w-full max-w-2xl flex flex-col items-center gap-2.5">
              <div className="flex items-center justify-center gap-5">
                <div className="flex flex-col items-center gap-1">
                  <PlayingCardView
                    deckId={deckId}
                    faceDown
                    size="sm"
                    highlight={canActLocally && !state.komy.hasDrawn}
                    onClick={
                      canActLocally && !state.komy.hasDrawn
                        ? () => {
                            soundEngine.cardFlick();
                            triggerHandCue('draw', 'self', undefined, true);
                            commitState(drawKomyCard(state, viewSeat, 'stock'));
                          }
                        : undefined
                    }
                  />
                  <span className="text-[10px] text-slate-300 font-mono-tabular">
                    سحب ({state.komy.stock.length})
                  </span>
                </div>

                <div className="flex flex-col items-center gap-1">
                  <PlayingCardView
                    card={state.komy.discardPile[state.komy.discardPile.length - 1]}
                    deckId={deckId}
                    size="sm"
                    highlight={canActLocally && !state.komy.hasDrawn}
                    onClick={
                      canActLocally && !state.komy.hasDrawn
                        ? () => {
                            const topDiscard =
                              state.komy!.discardPile[state.komy!.discardPile.length - 1];
                            soundEngine.cardFlick();
                            triggerHandCue('draw', 'self', topDiscard);
                            commitState(drawKomyCard(state, viewSeat, 'discard'));
                          }
                        : undefined
                    }
                  />
                  <span className="text-[10px] text-amber-200">الأرض</span>
                </div>
              </div>

              {/* Melds on Table */}
              {state.komy.melds.length > 0 && (
                <div className="w-full flex flex-wrap items-center justify-center gap-2">
                  {state.komy.melds.map((m) => {
                    const canLayoff =
                      canActLocally &&
                      state.komy!.hasDrawn &&
                      selectedKomyIds.length === 1 &&
                      validateKomyMeld([
                        ...m.cards,
                        ...(state.komy!.hands[viewSeat] || []).filter(
                          (c) => c.id === selectedKomyIds[0]
                        ),
                      ]) !== null;
                    return (
                      <div
                        key={m.id}
                        onClick={
                          canLayoff
                            ? () => {
                                const layCard = (state.komy!.hands[viewSeat] || []).find(
                                  (c) => c.id === selectedKomyIds[0]
                                );
                                soundEngine.cardSlap();
                                triggerHandCue('place', 'self', layCard);
                                commitState(
                                  layoffKomyCard(state, viewSeat, selectedKomyIds[0], m.id)
                                );
                              }
                            : undefined
                        }
                        className={`flex items-center -space-x-3 p-1.5 rounded-xl border ${
                          canLayoff
                            ? 'border-emerald-400 bg-emerald-500/20 cursor-pointer ring-2 ring-emerald-400/50'
                            : 'border-white/10 bg-black/25'
                        }`}
                      >
                        {m.cards.map((mc) => (
                          <PlayingCardView key={mc.id} card={mc} deckId={deckId} size="xs" />
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Komy Action Controls when hasDrawn */}
              {canActLocally && state.komy.hasDrawn && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {selectedKomyValid && (
                    <button
                      type="button"
                      onClick={() => {
                        const firstCard = (state.komy!.hands[viewSeat] || []).find((c) =>
                          selectedKomyIds.includes(c.id)
                        );
                        soundEngine.cardSlap();
                        triggerHandCue('place', 'self', firstCard);
                        commitState(meldKomyCards(state, viewSeat, selectedKomyIds));
                      }}
                      className="min-h-[44px] px-4 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      نزّل {selectedKomyValid === 'set' ? 'مجموعة' : 'سيريا'} ({selectedKomyIds.length})
                    </button>
                  )}
                  {selectedKomyIds.length === 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const discCard = (state.komy!.hands[viewSeat] || []).find(
                          (c) => c.id === selectedKomyIds[0]
                        );
                        soundEngine.cardFlick();
                        triggerHandCue('place', 'self', discCard);
                        commitState(discardKomyCard(state, viewSeat, selectedKomyIds[0]));
                      }}
                      className="min-h-[44px] px-4 rounded-xl gold-button text-xs font-bold cursor-pointer"
                    >
                      ارمي الورقة المحددة
                    </button>
                  )}
                  {selectedKomyIds.length === 0 && (
                    <span className="text-[11px] text-emerald-200">
                      اضغط على 3+ ورقات للتنزيل أو ورقة واحدة للرمي/الرشق
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 5. ESTIMATION TABLE (BIDDING OR CURRENT TRICK) */}
          {state.mode === 'estimation' && state.estimation && (
            <div className="w-full max-w-lg flex flex-col items-center gap-2">
              {state.phase === 'bidding' ? (
                canActLocally ? (
                  <div className="glass-panel rounded-2xl p-3 w-full space-y-2.5">
                    <div className="text-xs font-bold text-amber-200 text-center">
                      دورك في التقدير · اختر عدد اللطات والأتو
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((b) => {
                        const forbidden = b === currentEstimationForbiddenBid;
                        return (
                          <button
                            key={b}
                            type="button"
                            disabled={forbidden}
                            onClick={() => setEstBidDraft(b)}
                            className={`min-h-[38px] rounded-lg text-xs font-mono-tabular font-bold border ${
                              forbidden
                                ? 'opacity-30 border-rose-500/40 text-rose-300 cursor-not-allowed'
                                : estBidDraft === b
                                ? 'bg-amber-400 text-slate-950 border-amber-300 cursor-pointer'
                                : 'bg-slate-900/80 text-slate-200 border-slate-700 cursor-pointer'
                            }`}
                          >
                            {b}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(['spades', 'hearts', 'diamonds', 'clubs'] as Suit[]).map((su) => (
                        <button
                          key={su}
                          type="button"
                          onClick={() => setEstTrumpDraft(su)}
                          className={`min-h-[40px] rounded-lg text-base font-bold border cursor-pointer ${
                            estTrumpDraft === su
                              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                              : 'bg-slate-900/75 border-slate-700 text-slate-300'
                          }`}
                        >
                          {SUIT_GLYPH[su]}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const safeBid =
                          estBidDraft === currentEstimationForbiddenBid
                            ? estBidDraft === 0
                              ? 1
                              : estBidDraft - 1
                            : estBidDraft;
                        soundEngine.uiClick();
                        commitState(
                          submitEstimationBid(state, viewSeat, safeBid, estTrumpDraft)
                        );
                      }}
                      className="w-full min-h-[44px] rounded-xl gold-button text-xs sm:text-sm font-bold cursor-pointer"
                    >
                      تأكيد التقدير ({estBidDraft === currentEstimationForbiddenBid ? (estBidDraft === 0 ? 1 : estBidDraft - 1) : estBidDraft})
                    </button>
                  </div>
                ) : (
                  <div className="glass-panel rounded-xl px-4 py-3 text-xs text-amber-100">
                    في انتظار تقدير {state.seatNames[state.currentSeat]}...
                  </div>
                )
              ) : (
                <div className="flex items-center justify-center gap-2 sm:gap-4 min-h-[96px]">
                  {state.estimation.currentTrick.length === 0 ? (
                    <span className="text-xs text-amber-100/75">
                      {canActLocally ? 'العب أي ورقة لبدء اللطة' : `دور ${state.seatNames[state.currentSeat]}`}
                    </span>
                  ) : (
                    state.estimation.currentTrick.map((entry) => (
                      <div key={entry.card.id} className="flex flex-col items-center gap-1">
                        <PlayingCardView card={entry.card} deckId={deckId} size="md" />
                        <span className="text-[10px] text-slate-200 font-semibold truncate max-w-[68px]">
                          {state.seatNames[entry.seat]}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ================== BOTTOM: HUMAN HAND ================== */}
        <div className="shrink-0 glass-panel rounded-2xl px-2 sm:px-3 py-2 flex flex-col items-center gap-1.5">
          <div className="w-full flex items-center justify-between text-[11px] px-1">
            <span className="font-bold text-slate-100">
              {state.seatNames[viewSeat]}
              {canActLocally && (
                <span className="ml-2 text-emerald-300 font-bold">· دورك</span>
              )}
            </span>
            {state.mode === 'basra' && canActLocally && (
              <span className="text-slate-300 text-[10px]">
                اضغط على ورقة للعبها
              </span>
            )}
          </div>

          <div className="w-full flex items-center justify-center gap-1 sm:gap-2 overflow-x-auto custom-scroll py-1 px-1">
            {((state.mode === 'basra'
              ? state.basra?.hands[viewSeat]
              : state.mode === 'shayeb'
              ? state.shayeb?.hands[viewSeat]
              : state.mode === 'trenteEtUn'
              ? state.trenteEtUn?.hands[viewSeat]
              : state.mode === 'komy'
              ? state.komy?.hands[viewSeat]
              : state.estimation?.hands[viewSeat]) || []
            ).map((card) => {
              let onCardClick: (() => void) | undefined;
              let highlightCard = false;
              let selectedCard = false;
              let disabledCard = false;

              if (state.mode === 'basra' && canActLocally && state.basra) {
                const cap = findBasraCaptureIds(card, state.basra.tableCards);
                highlightCard = cap.length > 0;
                onCardClick = () => {
                  soundEngine.cardSlap();
                  triggerHandCue('place', 'self', card);
                  commitState(playBasraCard(state, viewSeat, card.id));
                };
              } else if (
                state.mode === 'trenteEtUn' &&
                canActLocally &&
                state.trenteEtUn?.hasDrawn
              ) {
                highlightCard = true;
                onCardClick = () => {
                  soundEngine.cardFlick();
                  triggerHandCue('place', 'self', card);
                  commitState(discard31Card(state, viewSeat, card.id));
                };
              } else if (state.mode === 'komy' && canActLocally && state.komy?.hasDrawn) {
                selectedCard = selectedKomyIds.includes(card.id);
                onCardClick = () => {
                  soundEngine.uiClick();
                  setSelectedKomyIds((prev) =>
                    prev.includes(card.id)
                      ? prev.filter((id) => id !== card.id)
                      : [...prev, card.id]
                  );
                };
              } else if (
                state.mode === 'estimation' &&
                canActLocally &&
                state.phase === 'playing'
              ) {
                const legal = estimationLegalIds.has(card.id);
                disabledCard = !legal;
                highlightCard = legal;
                if (legal) {
                  onCardClick = () => {
                    soundEngine.cardSlap();
                    triggerHandCue('place', 'self', card);
                    commitState(playEstimationCard(state, viewSeat, card.id));
                  };
                }
              }

              return (
                <PlayingCardView
                  key={card.id}
                  card={card}
                  deckId={deckId}
                  size={state.mode === 'estimation' ? 'sm' : 'md'}
                  selected={selectedCard}
                  highlight={highlightCard}
                  disabled={disabledCard}
                  onClick={onCardClick}
                />
              );
            })}
          </div>
        </div>

        {/* Pass & Play Hand Privacy Shield */}
        {passShieldOpen && config.mode === 'local' && state.phase !== 'gameover' && (
          <div className="absolute inset-0 z-30 bg-slate-950/92 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center gap-4">
            <div className="text-lg font-display font-bold text-amber-200">
              سلّم الجهاز للاعب: {state.seatNames[state.currentSeat]}
            </div>
            <p className="text-xs text-slate-300 max-w-xs">
              تم إخفاء الورق مؤقتاً لحين استلام اللاعب دوره.
            </p>
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setPassShieldOpen(false);
              }}
              className="min-h-[48px] px-6 rounded-xl gold-button text-sm font-bold cursor-pointer"
            >
              جاهز · اكشف ورقي
            </button>
          </div>
        )}

        {/* Modal 1: Switch Card Game Mode (5 Games) */}
        {showModeModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3">
            <div className="glass-panel rounded-2xl w-full max-w-md max-h-[86dvh] flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-amber-400/15 flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-amber-100">
                  اختر لعبة الكوتشينة (5 ألعاب)
                </h3>
                <button
                  type="button"
                  onClick={() => setShowModeModal(false)}
                  aria-label="Close"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 space-y-2 overflow-y-auto custom-scroll">
                {KOUTCHINA_MODES.map((m) => {
                  const active = m.id === state.mode;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleRestart(m.id)}
                      className={`w-full min-h-[56px] rounded-xl px-3.5 py-2.5 border text-left flex items-center justify-between gap-2 cursor-pointer transition ${
                        active
                          ? 'bg-amber-500/20 border-amber-400/75 text-amber-100'
                          : 'bg-slate-900/80 border-slate-800 hover:border-slate-600 text-slate-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold">{m.titleAr} · {m.titleEn}</div>
                        <div className="text-[11px] text-slate-400 truncate">{m.subtitleAr}</div>
                      </div>
                      {active && <Check className="w-4 h-4 text-amber-300 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Modal 2: Luxury Card Deck Theme Selector ("شكل الكوتشينة" - 6 Styles) */}
        {showDeckModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3">
            <div className="glass-panel rounded-2xl w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-amber-400/15 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold text-amber-100">
                    شكل الكوتشينة (6 تصميمات فاخرة)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    تغيير فوري أثناء اللعب وحفظ تلقائي
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-xs font-mono-tabular font-bold text-amber-200">
                    {profile.coins.toLocaleString()} 🪙
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDeckMsg(null);
                      setShowDeckModal(false);
                    }}
                    aria-label="Close"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {deckMsg && (
                <div className="mx-3 mt-2.5 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-200 text-center shrink-0">
                  {deckMsg}
                </div>
              )}
              <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 overflow-y-auto custom-scroll">
                {KOUTCHINA_DECK_THEMES.map((theme) => {
                  const active = theme.id === deckId;
                  const itemKey = `koutchina:${theme.id}`;
                  const unlocked = isProfileItemUnlocked(profile, itemKey);
                  const price = getItemPrice(itemKey);
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={async () => {
                        if (unlocked) {
                          soundEngine.uiClick();
                          setDeckId(theme.id);
                          saveSelectedKoutchinaDeck(theme.id);
                          syncProfileUnlocks();
                          setDeckMsg(null);
                          setShowDeckModal(false);
                          return;
                        }
                        const res = await purchaseCosmeticItem(itemKey);
                        if (res.ok) {
                          soundEngine.winFanfare();
                          setDeckId(theme.id);
                          saveSelectedKoutchinaDeck(theme.id);
                          setDeckMsg(null);
                          setShowDeckModal(false);
                        } else {
                          soundEngine.uiClick();
                          setDeckMsg(res.error);
                          window.setTimeout(() => setDeckMsg(null), 2400);
                        }
                      }}
                      className={`rounded-xl p-2.5 border text-left flex flex-col gap-2 cursor-pointer transition ${
                        active
                          ? 'bg-amber-500/20 border-amber-400/75 shadow-[0_0_16px_rgba(251,191,36,0.2)]'
                          : !unlocked
                          ? 'bg-slate-950/75 border-slate-800/85 hover:border-amber-400/45'
                          : 'bg-slate-900/80 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-amber-100 truncate">
                            {theme.nameAr}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {theme.subtitle}
                          </div>
                        </div>
                        {active ? (
                          <Check className="w-4 h-4 text-amber-300 shrink-0" />
                        ) : !unlocked && price > 0 ? (
                          <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[11px] font-bold text-amber-200 flex items-center gap-1 shrink-0 font-mono-tabular">
                            <Lock className="w-3 h-3" />
                            <span>{price} 🪙</span>
                          </span>
                        ) : null}
                      </div>
                      <div
                        className={`rounded-lg p-2 flex items-center justify-center gap-2 ${
                          !unlocked ? 'opacity-80' : ''
                        }`}
                        style={{ background: theme.feltGradient }}
                      >
                        <PlayingCardView card={SAMPLE_BACK_CARD} deckId={theme.id} faceDown size="xs" />
                        <PlayingCardView card={SAMPLE_ACE_CARD} deckId={theme.id} size="xs" />
                        <PlayingCardView card={SAMPLE_KING_CARD} deckId={theme.id} size="xs" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Match Complete Overlay (for offline AI / Pass & Play) */}
        {state.phase === 'gameover' && config.mode !== 'online' && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="glass-panel rounded-2xl w-full max-w-sm p-6 text-center space-y-4">
              <Trophy className="w-12 h-12 text-amber-300 mx-auto" />
              <h3 className="font-display text-xl font-bold text-amber-100">
                {state.winnerText || 'انتهت الجولة'}
              </h3>
              <p className="text-xs text-slate-300">{state.lastAction}</p>
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onExit}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-700 text-sm font-semibold text-slate-200 hover:bg-white/5 cursor-pointer"
                >
                  Lobby
                </button>
                <button
                  type="button"
                  onClick={() => handleRestart(state.mode)}
                  className="flex-1 min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
                >
                  العب تاني
                </button>
              </div>
            </div>
          </div>
        )}
        <RealisticCardHandOverlay
          cue={handCue}
          deckId={deckId}
          enabled={handPreferences.koutchina}
        />
        <TableCustomizerPopover
          isOpen={showTableCustomizer}
          onClose={() => setShowTableCustomizer(false)}
          showTableFelt
          showVictoryFx
          titleAr="لون الطاولة وتأثير الفوز"
        />
      </div>
    </GameShell>
  );
};
