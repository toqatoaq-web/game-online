import React, { useEffect, useRef, useState } from 'react';
import { Bot, Users, Globe, Play, X, Zap, Loader2 } from 'lucide-react';
import {
  AIDifficulty,
  ChessTimeControl,
  DominoRuleset,
  GameCatalogItem,
  GameLaunchConfig,
  KoutchinaMode,
  LudoVariant,
  PlayMode,
} from '../types/game';
import { KOUTCHINA_MODES } from '../games/koutchina/types';
import { cancelQuickMatch, findOrWaitQuickMatch } from '../services/roomService';
import { getEquippedTitleLabel, loadPlayerProfile } from '../services/playerProfileService';
import { soundEngine } from '../utils/soundEngine';
import { MultiplayerModal } from './MultiplayerModal';

interface Props {
  game: GameCatalogItem | null;
  defaultPlayerName?: string;
  onClose: () => void;
  onLaunch: (config: GameLaunchConfig) => void;
  onOpenFirebaseModal: () => void;
}

export const ModeSelectorModal: React.FC<Props> = ({
  game,
  defaultPlayerName = 'Player 1',
  onClose,
  onLaunch,
  onOpenFirebaseModal,
}) => {
  const [mode, setMode] = useState<PlayMode>('ai');
  const [difficulty, setDifficulty] = useState<AIDifficulty>('medium');
  const [playerName, setPlayerName] = useState(defaultPlayerName);
  const [localNames, setLocalNames] = useState([
    defaultPlayerName,
    'Player 2',
    'Player 3',
    'Player 4',
  ]);

  useEffect(() => {
    if (defaultPlayerName) {
      setPlayerName(defaultPlayerName);
      setLocalNames((prev) => [defaultPlayerName, prev[1], prev[2], prev[3]]);
    }
  }, [defaultPlayerName, game]);

  // Game-specific variants for offline modes
  const [ludoVariant, setLudoVariant] = useState<LudoVariant>('4p');
  const [dominoRuleset, setDominoRuleset] = useState<DominoRuleset>('allFives');
  const [dominoTarget, setDominoTarget] = useState<number>(100);
  const [chessTimeControl, setChessTimeControl] = useState<ChessTimeControl>('rapid10');
  const [koutchinaMode, setKoutchinaMode] = useState<KoutchinaMode>('basra');
  const [searchingQuickMatch, setSearchingQuickMatch] = useState(false);
  const [quickMatchError, setQuickMatchError] = useState('');
  const quickMatchCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      quickMatchCleanupRef.current?.();
      quickMatchCleanupRef.current = null;
    };
  }, [game]);

  if (!game) return null;

  const playerCount =
    game.id === 'ludo'
      ? ludoVariant === '2p'
        ? 2
        : 4
      : game.id === 'koutchina' && koutchinaMode === 'estimation'
      ? 4
      : 2;

  const handleStartOffline = () => {
    soundEngine.uiClick();
    if (mode === 'ai') {
      const names =
        playerCount === 2
          ? [playerName.trim() || 'You', 'Grandmaster AI']
          : [playerName.trim() || 'You', 'AI Bot 2', 'AI Bot 3', 'AI Bot 4'];
      onLaunch({
        gameId: game.id,
        mode: 'ai',
        difficulty,
        playerCount,
        playerNames: names,
        ludoVariant,
        dominoRuleset,
        dominoTarget,
        chessTimeControl,
        koutchinaMode,
      });
    } else if (mode === 'local') {
      const names = localNames
        .slice(0, playerCount)
        .map((n, i) => n.trim() || `Player ${i + 1}`);
      onLaunch({
        gameId: game.id,
        mode: 'local',
        difficulty,
        playerCount,
        playerNames: names,
        ludoVariant,
        dominoRuleset,
        dominoTarget,
        chessTimeControl,
        koutchinaMode,
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="glass-panel rounded-2xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-amber-400/15 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold text-amber-100 truncate">
              {game.title}
            </h2>
            <p className="text-xs text-slate-400 truncate">
              {game.arabicSubtitle ? `${game.arabicSubtitle} · ` : ''}
              {game.playersLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scroll">
          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-950/80 border border-slate-800">
            {[
              { id: 'ai' as const, label: 'Vs Smart AI', icon: Bot },
              { id: 'local' as const, label: 'Pass & Play', icon: Users },
              { id: 'online' as const, label: 'Online Room', icon: Globe },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    soundEngine.uiClick();
                    setMode(tab.id);
                  }}
                  className={`min-h-[44px] px-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* One-Tap Quick Matchmaking ("لعب عشوائي سريع") */}
          {!searchingQuickMatch ? (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={async () => {
                  soundEngine.uiClick();
                  setQuickMatchError('');
                  setSearchingQuickMatch(true);
                  try {
                    const profile = loadPlayerProfile();
                    const titleLabel = getEquippedTitleLabel(profile);
                    const stop = await findOrWaitQuickMatch({
                      gameId: game.id,
                      playerName: playerName.trim() || profile.nickname || 'Player',
                      avatar: profile.avatar,
                      titleLabel,
                      gameConfig: {
                        ludoVariant: game.id === 'ludo' ? '2p' : ludoVariant,
                        dominoRuleset,
                        dominoTarget,
                        chessTimeControl,
                        koutchinaMode,
                      },
                      onMatched: ({ room, seatIndex, isHost }) => {
                        quickMatchCleanupRef.current = null;
                        setSearchingQuickMatch(false);
                        const playersArr = Object.values(room.players || {}).sort(
                          (a, b) => a.seatIndex - b.seatIndex
                        );
                        onLaunch({
                          gameId: game.id,
                          mode: 'online',
                          difficulty: 'medium',
                          playerCount: room.maxPlayers,
                          playerNames: playersArr.map((p) => p.name),
                          ludoVariant: room.gameConfig?.ludoVariant || '2p',
                          dominoRuleset: room.gameConfig?.dominoRuleset || dominoRuleset,
                          dominoTarget: room.gameConfig?.dominoTarget || dominoTarget,
                          chessTimeControl: room.gameConfig?.chessTimeControl || chessTimeControl,
                          koutchinaMode: room.gameConfig?.koutchinaMode || koutchinaMode,
                          roomCode: room.code,
                          matchId: room.matchId,
                          localPlayerIndex: seatIndex,
                          isHost,
                        });
                      },
                    });
                    quickMatchCleanupRef.current = stop;
                  } catch (err) {
                    setSearchingQuickMatch(false);
                    setQuickMatchError(
                      err instanceof Error ? err.message : 'تعذر الاتصال بسيرفر اللعب الأونلاين.'
                    );
                    soundEngine.foulBuzz();
                  }
                }}
                className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-emerald-600/30 via-emerald-500/20 to-amber-500/25 hover:from-emerald-600/40 hover:to-amber-500/35 border border-emerald-400/50 text-emerald-100 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition shadow-md"
              >
                <Zap className="w-4 h-4 text-amber-300 shrink-0" />
                <span>لعب عشوائي سريع (ضد منافس أونلاين)</span>
              </button>
              {quickMatchError && (
                <p
                  dir="rtl"
                  className="text-xs font-semibold text-rose-300 bg-rose-500/15 border border-rose-500/35 rounded-xl px-3 py-2"
                >
                  {quickMatchError}
                </p>
              )}
            </div>
          ) : (
            <div className="w-full rounded-xl bg-emerald-500/15 border border-emerald-400/50 px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-200">
                <Loader2 className="w-4 h-4 animate-spin text-amber-300 shrink-0" />
                <span>جاري البحث عن منافس متاح...</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundEngine.uiClick();
                  quickMatchCleanupRef.current?.();
                  quickMatchCleanupRef.current = null;
                  void cancelQuickMatch(game.id);
                  setSearchingQuickMatch(false);
                }}
                className="min-h-[36px] px-3 rounded-lg bg-rose-500/20 border border-rose-400/45 text-rose-200 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          )}

          {/* Offline game-specific settings */}
          {mode !== 'online' && game.id === 'ludo' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Table Format
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: '2p', label: '2 Players' },
                    { id: '4p', label: '4 Players' },
                    { id: '2v2', label: '2v2 Teams' },
                  ] as const
                ).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setLudoVariant(v.id)}
                    className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-medium border transition cursor-pointer ${
                      ludoVariant === v.id
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                        : 'bg-slate-900/70 border-slate-700/70 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode !== 'online' && game.id === 'domino' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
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
                      className={`min-h-[44px] rounded-xl text-xs font-medium border transition cursor-pointer ${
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
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Target Score
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[100, 150, 250].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setDominoTarget(t)}
                      className={`min-h-[44px] rounded-xl text-xs font-mono-tabular font-semibold border transition cursor-pointer ${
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

          {mode !== 'online' && game.id === 'chess' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Chess Clock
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
                    className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-medium border transition cursor-pointer ${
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

          {mode !== 'online' && game.id === 'koutchina' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                نوع لعبة الكوتشينة
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {KOUTCHINA_MODES.map((km) => (
                  <button
                    key={km.id}
                    type="button"
                    onClick={() => setKoutchinaMode(km.id)}
                    className={`min-h-[44px] px-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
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

          {/* Mode-Specific Content */}
          {mode === 'ai' && (
            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Your Name
                </label>
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  maxLength={18}
                  className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 focus:outline-none focus:border-amber-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  AI Difficulty
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['easy', 'medium', 'hard'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setDifficulty(lvl)}
                      className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold capitalize border transition cursor-pointer ${
                        difficulty === lvl
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                          : 'bg-slate-900/70 border-slate-700/70 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={handleStartOffline}
                className="w-full min-h-[48px] rounded-xl gold-button text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Match vs AI</span>
              </button>
            </div>
          )}

          {mode === 'local' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {Array.from({ length: playerCount }).map((_, idx) => (
                  <div key={idx}>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Player {idx + 1}
                    </label>
                    <input
                      type="text"
                      value={localNames[idx]}
                      onChange={(e) => {
                        const next = [...localNames];
                        next[idx] = e.target.value;
                        setLocalNames(next);
                      }}
                      maxLength={18}
                      className="w-full min-h-[44px] rounded-xl bg-slate-900/90 border border-slate-700/80 px-3.5 py-2 text-base text-slate-100 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={handleStartOffline}
                className="w-full min-h-[48px] rounded-xl gold-button text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Pass &amp; Play</span>
              </button>
            </div>
          )}

          {mode === 'online' && (
            <MultiplayerModal
              game={game}
              embedded
              initialNickname={playerName}
              initialLudoVariant={ludoVariant}
              initialDominoRuleset={dominoRuleset}
              initialDominoTarget={dominoTarget}
              initialChessTimeControl={chessTimeControl}
              initialKoutchinaMode={koutchinaMode}
              onClose={onClose}
              onLaunch={onLaunch}
              onOpenServerSettings={onOpenFirebaseModal}
            />
          )}
        </div>
      </div>
    </div>
  );
};
