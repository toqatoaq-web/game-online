import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  Globe,
  Lock,
  MessageCircle,
  Play,
  RefreshCw,
  Settings,
  Share2,
  Trophy,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ChessTimeControl,
  DominoRuleset,
  GameCatalogItem,
  GameLaunchConfig,
  KoutchinaMode,
  LudoVariant,
  RoomData,
  TournamentSize,
} from '../types/game';
import { KOUTCHINA_MODES } from '../games/koutchina/types';
import {
  cleanupExpiredRooms,
  createRoom,
  extractRoomCodeInput,
  generateMatchId,
  generateRoomCode,
  getOrCreatePlayerId,
  isFirebaseConfigured,
  isFirebaseConnected,
  joinAsSpectator,
  joinRoom,
  subscribeToRoom,
  updateRoomState,
} from '../services/roomService';
import {
  ensureServerBackendChecked,
  isServerBackendConnected,
  subscribeServerBackendStatus,
} from '../services/serverRealtimeClient';
import {
  createTournament,
  joinTournament,
  peekTournament,
} from '../services/tournamentService';
import {
  getEquippedTitleLabel,
  loadPlayerProfile,
} from '../services/playerProfileService';
import { FloatingVoiceControls } from './FloatingVoiceControls';
import { PlayerAvatar } from './PlayerAvatar';
import { TournamentBracketModal } from './TournamentBracketModal';
import { soundEngine } from '../utils/soundEngine';

export interface MultiplayerModalProps {
  game: GameCatalogItem;
  initialAction?: 'create' | 'join';
  initialRoomCode?: string;
  initialTournamentCode?: string;
  initialNickname?: string;
  initialLudoVariant?: LudoVariant;
  initialDominoRuleset?: DominoRuleset;
  initialDominoTarget?: number;
  initialChessTimeControl?: ChessTimeControl;
  initialKoutchinaMode?: KoutchinaMode;
  embedded?: boolean;
  onClose: () => void;
  onLaunch: (config: GameLaunchConfig) => void;
  onOpenServerSettings: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  game,
  initialAction = 'create',
  initialRoomCode = '',
  initialTournamentCode = '',
  initialNickname = 'Player 1',
  initialLudoVariant = '4p',
  initialDominoRuleset = 'allFives',
  initialDominoTarget = 100,
  initialChessTimeControl = 'rapid10',
  initialKoutchinaMode = 'basra',
  embedded = false,
  onClose,
  onLaunch,
  onOpenServerSettings,
}) => {
  const [roomAction, setRoomAction] = useState<'create' | 'join'>(
    initialRoomCode || initialTournamentCode ? 'join' : initialAction
  );
  const [nickname, setNickname] = useState(initialNickname);
  const [draftRoomCode, setDraftRoomCode] = useState(() => generateRoomCode());
  const [usePassword, setUsePassword] = useState(false);
  const [roomPassword, setRoomPassword] = useState('');
  const [joinCode, setJoinCode] = useState(
    (initialRoomCode || initialTournamentCode).toUpperCase()
  );
  const [joinPassword, setJoinPassword] = useState('');
  const [isTournamentMode, setIsTournamentMode] = useState(false);
  const [tournamentSize, setTournamentSize] = useState<TournamentSize>(4);
  const [activeTournamentCode, setActiveTournamentCode] = useState<string>(
    initialTournamentCode ? initialTournamentCode.toUpperCase() : ''
  );

  // Match settings
  const [ludoVariant, setLudoVariant] = useState<LudoVariant>(initialLudoVariant);
  const [dominoRuleset, setDominoRuleset] = useState<DominoRuleset>(initialDominoRuleset);
  const [dominoTarget, setDominoTarget] = useState<number>(initialDominoTarget);
  const [chessTimeControl, setChessTimeControl] =
    useState<ChessTimeControl>(initialChessTimeControl);
  const [koutchinaMode, setKoutchinaMode] = useState<KoutchinaMode>(initialKoutchinaMode);

  const [activeRoom, setActiveRoom] = useState<RoomData | null>(null);
  const [localSeatIndex, setLocalSeatIndex] = useState(0);
  const [roomError, setRoomError] = useState('');
  const [canSpectate, setCanSpectate] = useState(false);
  const [roomBusy, setRoomBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [serverActive, setServerActive] = useState(() => isServerBackendConnected());

  const onLaunchRef = useRef(onLaunch);
  onLaunchRef.current = onLaunch;
  const launchedRoomCodeRef = useRef<string | null>(null);
  const latestMatchCfgRef = useRef({
    ludoVariant,
    dominoRuleset,
    dominoTarget,
    chessTimeControl,
    koutchinaMode,
    localSeatIndex,
  });
  latestMatchCfgRef.current = {
    ludoVariant,
    dominoRuleset,
    dominoTarget,
    chessTimeControl,
    koutchinaMode,
    localSeatIndex,
  };

  const maxPlayers =
    game.id === 'ludo' ? (ludoVariant === '2p' ? 2 : 4) : 2;

  useEffect(() => {
    const sync = () => setServerActive(isServerBackendConnected());
    const unsub = subscribeServerBackendStatus(sync);
    void ensureServerBackendChecked().then(() => sync());
    return () => unsub();
  }, []);

  useEffect(() => {
    void cleanupExpiredRooms();
  }, []);

  useEffect(() => {
    if (initialRoomCode) {
      setJoinCode(extractRoomCodeInput(initialRoomCode));
      setRoomAction('join');
    } else if (initialTournamentCode) {
      const cleanT = extractRoomCodeInput(initialTournamentCode);
      setJoinCode(cleanT);
      setActiveTournamentCode(cleanT);
      setRoomAction('join');
    }
  }, [initialRoomCode, initialTournamentCode]);

  useEffect(() => {
    if (!activeRoom?.code) {
      launchedRoomCodeRef.current = null;
      return;
    }
    const targetCode = activeRoom.code;
    const unsub = subscribeToRoom(targetCode, (updated) => {
      if (!updated) return;
      setActiveRoom(updated);
      if (updated.status === 'playing' && launchedRoomCodeRef.current !== updated.code) {
        launchedRoomCodeRef.current = updated.code;
        const playersArr = Object.values(updated.players || {}).sort(
          (a, b) => a.seatIndex - b.seatIndex
        );
        const names = playersArr.map((p) => p.name);
        const myId = getOrCreatePlayerId();
        const me = updated.players?.[myId];
        const cfg = latestMatchCfgRef.current;
        onLaunchRef.current({
          gameId: game.id,
          mode: 'online',
          difficulty: 'medium',
          playerCount: updated.maxPlayers,
          playerNames: names,
          ludoVariant: updated.gameConfig?.ludoVariant || cfg.ludoVariant,
          dominoRuleset: updated.gameConfig?.dominoRuleset || cfg.dominoRuleset,
          dominoTarget: updated.gameConfig?.dominoTarget || cfg.dominoTarget,
          chessTimeControl: updated.gameConfig?.chessTimeControl || cfg.chessTimeControl,
          koutchinaMode: updated.gameConfig?.koutchinaMode || cfg.koutchinaMode,
          roomCode: updated.code,
          matchId: updated.matchId,
          localPlayerIndex: me ? me.seatIndex : cfg.localSeatIndex,
          isHost: updated.hostId === myId,
        });
      }
    });
    return () => unsub();
  }, [activeRoom?.code, game.id]);

  const formatRoomError = (err: string): string => {
    if (err === 'Server Unavailable') {
      return 'تعذر الاتصال بسيرفر اللعب الأونلاين. تأكد من الاتصال بالإنترنت أو إعدادات Firebase.';
    }
    return err;
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoomError('');
    setCanSpectate(false);
    setRoomBusy(true);
    soundEngine.uiClick();
    try {
      const profile = loadPlayerProfile();
      const titleLabel = getEquippedTitleLabel(profile);

      if (isTournamentMode) {
        const t = await createTournament({
          gameId: game.id,
          hostName: nickname.trim() || profile.nickname || 'Host',
          avatar: profile.avatar,
          size: tournamentSize,
          password: usePassword ? roomPassword : '',
          desiredCode: draftRoomCode,
          gameConfig: {
            ludoVariant,
            dominoRuleset,
            dominoTarget,
            chessTimeControl,
            koutchinaMode,
          },
        });
        setActiveTournamentCode(t.code);
        return;
      }

      const res = await createRoom({
        gameId: game.id,
        hostName: nickname.trim() || profile.nickname || 'Host',
        password: usePassword ? roomPassword : '',
        maxPlayers,
        desiredCode: draftRoomCode,
        avatar: profile.avatar,
        titleLabel,
        gameConfig: {
          ludoVariant,
          dominoRuleset,
          dominoTarget,
          chessTimeControl,
          koutchinaMode,
        },
      });
      setActiveRoom(res.room);
      setLocalSeatIndex(0);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'تعذر إنشاء الغرفة الأونلاين.');
      soundEngine.foulBuzz();
    } finally {
      setRoomBusy(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoomError('');
    setCanSpectate(false);
    setRoomBusy(true);
    soundEngine.uiClick();
    try {
      const profile = loadPlayerProfile();
      const titleLabel = getEquippedTitleLabel(profile);
      const cleanCode = extractRoomCodeInput(joinCode);
      if (cleanCode && cleanCode !== joinCode) {
        setJoinCode(cleanCode);
      }

      // Check if code belongs to a Tournament first
      const maybeTournament = await peekTournament(cleanCode);
      if (maybeTournament) {
        const tRes = await joinTournament({
          code: cleanCode,
          playerName: nickname.trim() || profile.nickname || 'Guest',
          avatar: profile.avatar,
          password: joinPassword,
          expectedGameId: game.id,
        });
        if (tRes.ok === false) {
          setRoomError(formatRoomError(tRes.error));
          soundEngine.foulBuzz();
          return;
        }
        setActiveTournamentCode(tRes.tournament.code);
        return;
      }

      const res = await joinRoom({
        code: cleanCode,
        playerName: nickname.trim() || profile.nickname || 'Guest',
        password: joinPassword,
        expectedGameId: game.id,
        avatar: profile.avatar,
        titleLabel,
      });
      if (res.ok === false) {
        setRoomError(formatRoomError(res.error));
        if (res.error === 'Room Already Full' || res.error === 'Match Already Started') {
          setCanSpectate(true);
        }
        soundEngine.foulBuzz();
        return;
      }
      setActiveRoom(res.room);
      setLocalSeatIndex(res.seatIndex);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'تعذر الانضمام إلى الغرفة.');
      soundEngine.foulBuzz();
    } finally {
      setRoomBusy(false);
    }
  };

  const handleSpectateRoom = async () => {
    setRoomBusy(true);
    setRoomError('');
    soundEngine.uiClick();
    try {
      const profile = loadPlayerProfile();
      const res = await joinAsSpectator({
        code: extractRoomCodeInput(joinCode),
        playerName: nickname.trim() || profile.nickname || 'Spectator',
        password: joinPassword,
        expectedGameId: game.id,
      });
      if (res.ok === false) {
        setRoomError(formatRoomError(res.error));
        soundEngine.foulBuzz();
        return;
      }
      const playersArr = Object.values(res.room.players || {}).sort(
        (a, b) => a.seatIndex - b.seatIndex
      );
      const names = playersArr.map((p) => p.name);
      onLaunchRef.current({
        gameId: res.room.gameId,
        mode: 'online',
        difficulty: 'medium',
        playerCount: res.room.maxPlayers,
        playerNames: names.length > 0 ? names : ['Player 1', 'Player 2'],
        ludoVariant: res.room.gameConfig?.ludoVariant || ludoVariant,
        dominoRuleset: res.room.gameConfig?.dominoRuleset || dominoRuleset,
        dominoTarget: res.room.gameConfig?.dominoTarget || dominoTarget,
        chessTimeControl: res.room.gameConfig?.chessTimeControl || chessTimeControl,
        koutchinaMode: res.room.gameConfig?.koutchinaMode || koutchinaMode,
        roomCode: res.room.code,
        matchId: res.room.matchId,
        localPlayerIndex: 0,
        isHost: false,
        isSpectator: true,
      });
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'تعذر الدخول كمتفرج.');
      soundEngine.foulBuzz();
    } finally {
      setRoomBusy(false);
    }
  };

  const getInviteDetails = (code: string) => {
    const baseUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : '';
    const inviteUrl = `${baseUrl}?room=${code}`;
    const activePwd =
      activeRoom?.hasPassword && roomPassword.trim()
        ? roomPassword.trim()
        : usePassword && roomPassword.trim()
        ? roomPassword.trim()
        : '';
    const pwdNote = activePwd ? `\nكلمة السر: ${activePwd}` : '';
    const text = `تعالى العب معايا ${game.arabicSubtitle || game.title}!\nكود الغرفة: ${code}${pwdNote}\nادخل مباشرة من هنا:\n${inviteUrl}`;
    const whatsappHref = `https://wa.me/?text=${encodeURIComponent(text)}`;
    return { inviteUrl, text, whatsappHref };
  };

  const handleShareInvite = async (code: string) => {
    const { inviteUrl, text } = getInviteDetails(code);
    soundEngine.uiClick();

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Majlis Royale · ${game.title}`,
          text: `Join my ${game.title} match (Room ${code})`,
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to clipboard if user cancels or share unsupported
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleHostStartMatch = async () => {
    if (!activeRoom) return;
    soundEngine.uiClick();
    setRoomError('');
    try {
      const matchId = generateMatchId();
      await updateRoomState(activeRoom.code, {
        status: 'playing',
        matchId,
        gameState: null,
        winner: null,
        endReason: null,
        turnStartedAt: Date.now(),
        lastAction: 'Match started',
      });
    } catch {
      setRoomError('تعذر بدء المباراة، تحقق من الاتصال وحاول مجدداً.');
    }
  };

  const firebaseActive = isFirebaseConnected();
  const firebaseConfigured = isFirebaseConfigured();
  const realtimeOnline = firebaseActive || serverActive;
  const roomPlayers = activeRoom
    ? Object.values(activeRoom.players || {}).sort((a, b) => a.seatIndex - b.seatIndex)
    : [];
  const isHost = activeRoom ? activeRoom.hostId === getOrCreatePlayerId() : false;

  const content = (
    <div className="space-y-3.5">
      {/* Sync Mode & Server Settings Gear Bar */}
      <div className="flex items-center justify-between rounded-xl bg-slate-900/75 border border-slate-800 px-3 py-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              realtimeOnline
                ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]'
                : 'bg-rose-400 shadow-[0_0_8px_#FB7185]'
            }`}
          />
          <span className="text-slate-200 truncate">
            {firebaseActive
              ? 'Firebase Cloud RTDB · أونلاين حقيقي'
              : serverActive
              ? 'Live Multiplayer Server · أونلاين حقيقي'
              : 'غير متصل بسيرفر الأونلاين'}
          </span>
        </div>
        {!firebaseConfigured && (
          <button
            type="button"
            onClick={() => {
              soundEngine.uiClick();
              onOpenServerSettings();
            }}
            aria-label="Server Settings"
            className="min-h-[38px] px-2.5 rounded-lg text-amber-300 hover:bg-white/5 font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Settings className="w-4 h-4" />
            <span>Server Settings</span>
          </button>
        )}
      </div>

      {!activeRoom && (
        <>
          {/* Create vs Join Tabs */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setRoomAction('create');
                setRoomError('');
              }}
              className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold border cursor-pointer transition ${
                roomAction === 'create'
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-slate-900/70 border-slate-700/70 text-slate-300'
              }`}
            >
              Create Room
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setRoomAction('join');
                setRoomError('');
              }}
              className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold border cursor-pointer transition ${
                roomAction === 'join'
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-slate-900/70 border-slate-700/70 text-slate-300'
              }`}
            >
              Join Room
            </button>
          </div>

          {roomAction === 'create' ? (
            <form onSubmit={handleCreateRoom} className="space-y-3">
              {/* Nickname (16px minimum font size) */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Your Nickname
                </label>
                <input
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={18}
                  placeholder="Enter nickname"
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 focus:outline-none focus:border-amber-400"
                />
              </div>

              {/* Pre-generated 6-char Code + Regenerate + Share Invite */}
              <div className="rounded-xl bg-slate-900/85 border border-amber-400/25 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-slate-400">Room Code</div>
                  <div className="font-mono-tabular text-xl font-bold tracking-widest text-amber-200">
                    {draftRoomCode}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.uiClick();
                      setDraftRoomCode(generateRoomCode());
                    }}
                    aria-label="Regenerate Room Code"
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-700 bg-slate-950/60 text-slate-200 hover:border-amber-400/50 flex items-center justify-center cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShareInvite(draftRoomCode)}
                    aria-label="Copy Invite Link"
                    className="min-h-[44px] px-3 rounded-xl border border-amber-400/40 bg-amber-500/15 text-amber-100 text-xs font-semibold flex items-center gap-1.5 hover:bg-amber-500/25 cursor-pointer"
                  >
                    {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Share2 className="w-4 h-4" />}
                    <span>{copied ? 'Copied' : 'Invite'}</span>
                  </button>
                </div>
              </div>

              {/* Knockout Tournament Toggle ("بطولة 4 / 8 لاعبين") */}
              <div className="rounded-xl bg-slate-900/75 border border-amber-400/25 px-3.5 py-2.5 space-y-2.5">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                    <Trophy className="w-4 h-4 text-amber-300" />
                    <span>بطولة (4 / 8 لاعبين)</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isTournamentMode}
                    onClick={() => {
                      soundEngine.uiClick();
                      setIsTournamentMode((v) => !v);
                    }}
                    className={`w-11 h-6 rounded-full transition relative cursor-pointer ${
                      isTournamentMode ? 'bg-amber-500' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                        isTournamentMode ? 'left-5.5' : 'left-0.5'
                      }`}
                    />
                  </button>
                </label>

                {isTournamentMode && (
                  <div className="grid grid-cols-2 gap-2">
                    {([4, 8] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => {
                          soundEngine.uiClick();
                          setTournamentSize(sz);
                        }}
                        className={`min-h-[44px] rounded-xl text-xs font-bold border cursor-pointer transition ${
                          tournamentSize === sz
                            ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                            : 'bg-slate-950/70 border-slate-700 text-slate-300'
                        }`}
                      >
                        بطولة {sz} لاعبين
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Optional Room Password / PIN Toggle */}
              <div className="rounded-xl bg-slate-900/70 border border-slate-800 px-3.5 py-2.5 space-y-2.5">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-300" />
                    <span>Require Room Password / PIN</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={usePassword}
                    onClick={() => {
                      soundEngine.uiClick();
                      setUsePassword((v) => !v);
                    }}
                    className={`w-11 h-6 rounded-full transition relative cursor-pointer ${
                      usePassword ? 'bg-emerald-500' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                        usePassword ? 'left-5.5' : 'left-0.5'
                      }`}
                    />
                  </button>
                </label>

                {usePassword && (
                  <input
                    type="text"
                    value={roomPassword}
                    onChange={(e) => setRoomPassword(e.target.value)}
                    maxLength={20}
                    placeholder="Enter PIN or password"
                    className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 focus:outline-none focus:border-amber-400"
                  />
                )}
              </div>

              {/* Game Mode & Match Settings */}
              {game.id === 'ludo' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Ludo Format
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: '2p', label: '2P' },
                        { id: '4p', label: '4P' },
                        { id: '2v2', label: '2v2 Teams' },
                      ] as const
                    ).map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setLudoVariant(v.id)}
                        className={`min-h-[44px] rounded-xl text-xs font-semibold border cursor-pointer ${
                          ludoVariant === v.id
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                            : 'bg-slate-900/70 border-slate-700/70 text-slate-300'
                        }`}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {game.id === 'domino' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Ruleset
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'allFives', label: 'All 5s' },
                          { id: 'draw', label: 'Draw' },
                          { id: 'block', label: 'Block' },
                        ] as const
                      ).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setDominoRuleset(r.id)}
                          className={`min-h-[44px] rounded-xl text-xs font-semibold border cursor-pointer ${
                            dominoRuleset === r.id
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                              : 'bg-slate-900/70 border-slate-700/70 text-slate-300'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Target Score
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[100, 150, 250].map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setDominoTarget(t)}
                          className={`min-h-[44px] rounded-xl text-xs font-mono-tabular font-semibold border cursor-pointer ${
                            dominoTarget === t
                              ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                              : 'bg-slate-900/70 border-slate-700/70 text-slate-300'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {game.id === 'chess' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Time Control
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'blitz3', label: 'Blitz 3m' },
                        { id: 'rapid10', label: 'Rapid 10m' },
                        { id: 'unlimited', label: 'Unlimited' },
                      ] as const
                    ).map((tc) => (
                      <button
                        key={tc.id}
                        type="button"
                        onClick={() => setChessTimeControl(tc.id)}
                        className={`min-h-[44px] rounded-xl text-xs font-semibold border cursor-pointer ${
                          chessTimeControl === tc.id
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                            : 'bg-slate-900/70 border-slate-700/70 text-slate-300'
                        }`}
                      >
                        {tc.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {game.id === 'koutchina' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    نوع لعبة الكوتشينة
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {KOUTCHINA_MODES.map((km) => (
                      <button
                        key={km.id}
                        type="button"
                        onClick={() => setKoutchinaMode(km.id)}
                        className={`min-h-[44px] px-2 rounded-xl text-xs font-bold border cursor-pointer ${
                          koutchinaMode === km.id
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                            : 'bg-slate-900/70 border-slate-700/70 text-slate-300'
                        }`}
                      >
                        {km.titleAr}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {roomError && (
                <p
                  dir="rtl"
                  className="text-xs font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/35 rounded-xl px-3 py-2"
                >
                  {roomError}
                </p>
              )}

              <button
                type="submit"
                disabled={roomBusy}
                className="w-full min-h-[48px] rounded-xl gold-button text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>
                  {roomBusy
                    ? 'Creating...'
                    : isTournamentMode
                    ? `إنشاء بطولة ${tournamentSize} لاعبين (${draftRoomCode})`
                    : `Create Room (${draftRoomCode})`}
                </span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleJoinRoom} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Your Nickname
                </label>
                <input
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={18}
                  placeholder="Enter nickname"
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  6-Character Room / Tournament Code
                </label>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val.includes('://') || val.includes('room=') || val.includes('tournament=')) {
                      setJoinCode(extractRoomCodeInput(val));
                    } else {
                      setJoinCode(val.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6));
                    }
                  }}
                  maxLength={240}
                  placeholder="TR84K9"
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 font-mono-tabular uppercase tracking-widest focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Room Password / PIN (If Protected)
                </label>
                <input
                  type="password"
                  value={joinPassword}
                  onChange={(e) => setJoinPassword(e.target.value)}
                  maxLength={20}
                  placeholder="Leave blank if open room"
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 focus:outline-none focus:border-amber-400"
                />
              </div>

              {roomError && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/35 rounded-xl px-3 py-2">
                    {roomError}
                  </p>
                  {canSpectate && (
                    <button
                      type="button"
                      disabled={roomBusy}
                      onClick={() => void handleSpectateRoom()}
                      className="w-full min-h-[44px] rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-100 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition"
                    >
                      <Eye className="w-4 h-4 text-sky-300" />
                      <span>دخول كمتفرج</span>
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={roomBusy}
                className="w-full min-h-[48px] rounded-xl gold-button text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>{roomBusy ? 'Joining...' : 'Join Room / Tournament'}</span>
              </button>
            </form>
          )}
        </>
      )}

      {/* Active Waiting Room Lobby */}
      {activeRoom && (
        <div className="space-y-4">
          <div className="rounded-xl bg-slate-900/90 border border-amber-400/30 p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-slate-400 flex items-center gap-1.5">
                  <span>Room Code</span>
                  {activeRoom.hasPassword && <Lock className="w-3.5 h-3.5 text-amber-300" />}
                </div>
                <div className="font-mono-tabular text-2xl font-bold tracking-widest text-amber-200 mt-0.5">
                  {activeRoom.code}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleShareInvite(activeRoom.code)}
                className="min-h-[44px] px-3.5 rounded-xl border border-amber-400/40 bg-amber-500/15 text-amber-100 text-xs font-semibold flex items-center gap-1.5 hover:bg-amber-500/25 cursor-pointer"
              >
                {copied ? (
                  <Check className="w-4 h-4 text-emerald-300" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>{copied ? 'Copied!' : 'Copy Code'}</span>
              </button>
            </div>

            <a
              href={getInviteDetails(activeRoom.code).whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => soundEngine.uiClick()}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-md transition"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>دعوة عبر واتساب</span>
            </a>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-300 mb-2">
              Seated Players ({roomPlayers.length}/{activeRoom.maxPlayers})
            </div>
            <div className="space-y-2">
              {Array.from({ length: activeRoom.maxPlayers }).map((_, seatIdx) => {
                const p = roomPlayers.find((pl) => pl.seatIndex === seatIdx);
                return (
                  <div
                    key={seatIdx}
                    className="flex items-center justify-between rounded-xl bg-slate-900/70 border border-slate-800 px-3.5 py-2.5 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono-tabular text-xs text-slate-400 shrink-0">
                        #{seatIdx + 1}
                      </span>
                      {p && (
                        <PlayerAvatar
                          avatar={p.avatar}
                          fallbackText={p.name}
                          size="sm"
                          showGoldBorder
                        />
                      )}
                      <span className={p ? 'text-slate-100 font-medium truncate' : 'text-slate-500 italic'}>
                        {p ? p.name : 'Waiting for player...'}
                      </span>
                    </div>
                    {p && (
                      <span
                        className={`text-xs font-medium flex items-center gap-1 ${
                          p.connected ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {p.connected ? (
                          <Wifi className="w-3.5 h-3.5" />
                        ) : (
                          <WifiOff className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {!p.connected
                            ? 'Reconnecting...'
                            : p.id === activeRoom.hostId
                            ? 'Host · Ready'
                            : 'Joined'}
                        </span>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {roomError && (
            <p
              dir="rtl"
              className="text-xs font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/35 rounded-xl px-3 py-2"
            >
              {roomError}
            </p>
          )}

          {isHost ? (
            <button
              type="button"
              onClick={handleHostStartMatch}
              disabled={roomPlayers.length < 2}
              className="w-full min-h-[48px] rounded-xl gold-button text-sm flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                {roomPlayers.length < 2
                  ? 'Waiting for opponent to join...'
                  : 'Start Live Match'}
              </span>
            </button>
          ) : (
            <div className="text-center text-xs text-amber-200/80 py-2">
              Waiting for host to start the match...
            </div>
          )}

          <FloatingVoiceControls
            roomCode={activeRoom.code}
            playerName={nickname.trim() || 'Player'}
            zClassName="z-[60]"
          />
        </div>
      )}
      {activeTournamentCode && (
        <TournamentBracketModal
          isOpen
          tournamentCode={activeTournamentCode}
          gameTitle={game.title}
          gameCatalog={game}
          onClose={() => setActiveTournamentCode('')}
          onLaunchMatch={(cfg) => {
            setActiveTournamentCode('');
            onLaunch(cfg);
          }}
        />
      )}
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="glass-panel rounded-2xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-amber-400/15 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Globe className="w-5 h-5 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-amber-100 truncate">
                {game.title} · Online Room
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Real-Time Room Code &amp; Password Lobby
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveRoom(null);
              onClose();
            }}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto custom-scroll">{content}</div>
      </div>
    </div>
  );
};
