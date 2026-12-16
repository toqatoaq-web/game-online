import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Globe,
  Lock,
  Play,
  RefreshCw,
  Settings,
  Share2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ChessTimeControl,
  DominoRuleset,
  GameCatalogItem,
  GameLaunchConfig,
  LudoVariant,
  RoomData,
} from '../types/game';
import {
  createRoom,
  generateRoomCode,
  getOrCreatePlayerId,
  isFirebaseConfigured,
  isFirebaseConnected,
  joinRoom,
  subscribeToRoom,
  updateRoomState,
} from '../services/roomService';
import { soundEngine } from '../utils/soundEngine';

export interface MultiplayerModalProps {
  game: GameCatalogItem;
  initialAction?: 'create' | 'join';
  initialRoomCode?: string;
  initialNickname?: string;
  initialLudoVariant?: LudoVariant;
  initialDominoRuleset?: DominoRuleset;
  initialDominoTarget?: number;
  initialChessTimeControl?: ChessTimeControl;
  embedded?: boolean;
  onClose: () => void;
  onLaunch: (config: GameLaunchConfig) => void;
  onOpenServerSettings: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  game,
  initialAction = 'create',
  initialRoomCode = '',
  initialNickname = 'Player 1',
  initialLudoVariant = '4p',
  initialDominoRuleset = 'allFives',
  initialDominoTarget = 100,
  initialChessTimeControl = 'rapid10',
  embedded = false,
  onClose,
  onLaunch,
  onOpenServerSettings,
}) => {
  const [roomAction, setRoomAction] = useState<'create' | 'join'>(
    initialRoomCode ? 'join' : initialAction
  );
  const [nickname, setNickname] = useState(initialNickname);
  const [draftRoomCode, setDraftRoomCode] = useState(() => generateRoomCode());
  const [usePassword, setUsePassword] = useState(false);
  const [roomPassword, setRoomPassword] = useState('');
  const [joinCode, setJoinCode] = useState(initialRoomCode.toUpperCase());
  const [joinPassword, setJoinPassword] = useState('');

  // Match settings
  const [ludoVariant, setLudoVariant] = useState<LudoVariant>(initialLudoVariant);
  const [dominoRuleset, setDominoRuleset] = useState<DominoRuleset>(initialDominoRuleset);
  const [dominoTarget, setDominoTarget] = useState<number>(initialDominoTarget);
  const [chessTimeControl, setChessTimeControl] =
    useState<ChessTimeControl>(initialChessTimeControl);

  const [activeRoom, setActiveRoom] = useState<RoomData | null>(null);
  const [localSeatIndex, setLocalSeatIndex] = useState(0);
  const [roomError, setRoomError] = useState('');
  const [roomBusy, setRoomBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const maxPlayers =
    game.id === 'ludo' ? (ludoVariant === '2p' ? 2 : 4) : 2;

  useEffect(() => {
    if (initialRoomCode) {
      setJoinCode(initialRoomCode.toUpperCase());
      setRoomAction('join');
    }
  }, [initialRoomCode]);

  useEffect(() => {
    if (!activeRoom?.code) return;
    const unsub = subscribeToRoom(activeRoom.code, (updated) => {
      if (!updated) return;
      setActiveRoom(updated);
      if (updated.status === 'playing') {
        const playersArr = Object.values(updated.players || {}).sort(
          (a, b) => a.seatIndex - b.seatIndex
        );
        const names = playersArr.map((p) => p.name);
        const myId = getOrCreatePlayerId();
        const me = updated.players?.[myId];
        onLaunch({
          gameId: game.id,
          mode: 'online',
          difficulty: 'medium',
          playerCount: updated.maxPlayers,
          playerNames: names,
          ludoVariant: updated.gameConfig?.ludoVariant || ludoVariant,
          dominoRuleset: updated.gameConfig?.dominoRuleset || dominoRuleset,
          dominoTarget: updated.gameConfig?.dominoTarget || dominoTarget,
          chessTimeControl: updated.gameConfig?.chessTimeControl || chessTimeControl,
          roomCode: updated.code,
          localPlayerIndex: me ? me.seatIndex : localSeatIndex,
          isHost: updated.hostId === myId,
        });
      }
    });
    return () => unsub();
  }, [
    activeRoom?.code,
    game.id,
    ludoVariant,
    dominoRuleset,
    dominoTarget,
    chessTimeControl,
    localSeatIndex,
    onLaunch,
  ]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoomError('');
    setRoomBusy(true);
    soundEngine.uiClick();
    const res = await createRoom({
      gameId: game.id,
      hostName: nickname.trim() || 'Host',
      password: usePassword ? roomPassword : '',
      maxPlayers,
      desiredCode: draftRoomCode,
      gameConfig: {
        ludoVariant,
        dominoRuleset,
        dominoTarget,
        chessTimeControl,
      },
    });
    setActiveRoom(res.room);
    setLocalSeatIndex(0);
    setRoomBusy(false);
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoomError('');
    setRoomBusy(true);
    soundEngine.uiClick();
    const res = await joinRoom({
      code: joinCode,
      playerName: nickname.trim() || 'Guest',
      password: joinPassword,
      expectedGameId: game.id,
    });
    setRoomBusy(false);
    if (res.ok === false) {
      setRoomError(res.error);
      soundEngine.foulBuzz();
      return;
    }
    setActiveRoom(res.room);
    setLocalSeatIndex(res.seatIndex);
  };

  const getInviteDetails = (code: string) => {
    const baseUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : '';
    const inviteUrl = `${baseUrl}?room=${code}`;
    const pwdNote =
      usePassword && roomPassword.trim()
        ? `\nPassword: ${roomPassword.trim()}`
        : '';
    const text = `Join my ${game.title} room on Majlis Royale!\nRoom Code: ${code}${pwdNote}\n${inviteUrl}`;
    return { inviteUrl, text };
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
    await updateRoomState(activeRoom.code, {
      status: 'playing',
      turnStartedAt: Date.now(),
      lastAction: 'Match started',
    });
  };

  const firebaseActive = isFirebaseConnected();
  const firebaseConfigured = isFirebaseConfigured();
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
              firebaseActive
                ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]'
                : 'bg-amber-400 shadow-[0_0_8px_#FBBF24]'
            }`}
          />
          <span className="text-slate-300 truncate">
            {firebaseActive ? 'Firebase Cloud RTDB' : 'Local BroadcastChannel'}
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

              <button
                type="submit"
                disabled={roomBusy}
                className="w-full min-h-[48px] rounded-xl gold-button text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>{roomBusy ? 'Creating Room...' : `Create Room (${draftRoomCode})`}</span>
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
                  6-Character Room Code
                </label>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  maxLength={6}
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
                <p className="text-xs font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/35 rounded-xl px-3 py-2">
                  {roomError}
                </p>
              )}

              <button
                type="submit"
                disabled={roomBusy}
                className="w-full min-h-[48px] rounded-xl gold-button text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" />
                <span>{roomBusy ? 'Joining...' : 'Join Room'}</span>
              </button>
            </form>
          )}
        </>
      )}

      {/* Active Waiting Room Lobby */}
      {activeRoom && (
        <div className="space-y-4">
          <div className="rounded-xl bg-slate-900/90 border border-amber-400/30 p-4 flex items-center justify-between gap-3">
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
              <span>{copied ? 'Copied Invite!' : 'Share Invite'}</span>
            </button>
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
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono-tabular text-xs text-slate-400">
                        #{seatIdx + 1}
                      </span>
                      <span className={p ? 'text-slate-100 font-medium' : 'text-slate-500 italic'}>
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
        </div>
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
