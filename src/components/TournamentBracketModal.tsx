import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Lock,
  MessageCircle,
  Play,
  Swords,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  GameCatalogItem,
  GameLaunchConfig,
  TournamentData,
  TournamentMatch,
} from '../types/game';
import {
  markTournamentMatchPlaying,
  startTournament,
  subscribeToTournament,
} from '../services/tournamentService';
import { getOrCreatePlayerId } from '../services/roomService';
import { awardTournamentChampionBonus } from '../services/playerProfileService';
import { soundEngine } from '../utils/soundEngine';
import { PlayerAvatar } from './PlayerAvatar';

interface Props {
  isOpen: boolean;
  tournamentCode: string;
  gameTitle?: string;
  gameCatalog?: GameCatalogItem;
  onClose: () => void;
  onLaunchMatch?: (config: GameLaunchConfig) => void;
}

const ROUND_LABELS_8 = ['ربع النهائي · QF', 'نصف النهائي · SF', 'النهائي · Final'];
const ROUND_LABELS_4 = ['نصف النهائي · SF', 'النهائي · Final'];

export const TournamentBracketModal: React.FC<Props> = ({
  isOpen,
  tournamentCode,
  gameTitle,
  gameCatalog,
  onClose,
  onLaunchMatch,
}) => {
  const [tournament, setTournament] = useState<TournamentData | null>(null);
  const [copied, setCopied] = useState(false);
  const [championCelebrated, setChampionCelebrated] = useState(false);

  const myId = getOrCreatePlayerId();

  useEffect(() => {
    if (!isOpen || !tournamentCode) return;
    const unsub = subscribeToTournament(tournamentCode, (t) => {
      setTournament(t);
      if (t && t.championId === myId && !championCelebrated) {
        setChampionCelebrated(true);
        void awardTournamentChampionBonus({
          gameId: t.gameId,
          tournamentCode: t.code,
        });
      }
    });
    return () => unsub();
  }, [isOpen, tournamentCode, myId, championCelebrated]);

  if (!isOpen) return null;

  const participants = tournament
    ? Object.values(tournament.participants || {}).sort((a, b) => a.seed - b.seed)
    : [];
  const isHost = tournament?.hostId === myId;
  const totalRounds = tournament?.size === 8 ? 3 : 2;
  const roundLabels = tournament?.size === 8 ? ROUND_LABELS_8 : ROUND_LABELS_4;
  const matchesList = tournament ? Object.values(tournament.matches || {}) : [];

  const myActiveMatch = matchesList.find(
    (m) =>
      (m.status === 'ready' || m.status === 'playing') &&
      (m.p0Id === myId || m.p1Id === myId) &&
      m.p0Id &&
      m.p1Id &&
      m.roomCode
  );

  const champion =
    tournament?.championId && tournament.participants?.[tournament.championId]
      ? tournament.participants[tournament.championId]
      : null;

  const shareText = tournament
    ? `انضم إلى بطولة ${gameCatalog?.arabicSubtitle || gameTitle || tournament.gameId} (${tournament.size} لاعبين)!\nكود البطولة: ${tournament.code}\n${
        typeof window !== 'undefined'
          ? `${window.location.origin}${window.location.pathname}?tournament=${tournament.code}`
          : ''
      }`
    : '';

  const handleCopyCode = async () => {
    if (!tournament) return;
    soundEngine.uiClick();
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleEnterMatch = async (m: TournamentMatch) => {
    if (!tournament || !m.roomCode || !m.p0Id || !m.p1Id || !onLaunchMatch) return;
    const p0 = tournament.participants[m.p0Id];
    const p1 = tournament.participants[m.p1Id];
    if (!p0 || !p1) return;

    soundEngine.uiClick();
    await markTournamentMatchPlaying(tournament.code, m.matchId);
    const localPlayerIndex = m.p0Id === myId ? 0 : 1;

    onLaunchMatch({
      gameId: tournament.gameId,
      mode: 'online',
      difficulty: 'medium',
      playerCount: 2,
      playerNames: [p0.name, p1.name],
      ludoVariant: tournament.gameId === 'ludo' ? '2p' : tournament.gameConfig?.ludoVariant,
      dominoRuleset: tournament.gameConfig?.dominoRuleset,
      dominoTarget: tournament.gameConfig?.dominoTarget,
      chessTimeControl: tournament.gameConfig?.chessTimeControl,
      koutchinaMode: tournament.gameConfig?.koutchinaMode,
      roomCode: m.roomCode,
      localPlayerIndex,
      isHost: m.p0Id === myId,
      tournamentCode: tournament.code,
      tournamentMatchId: m.matchId,
    });
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4">
      <div className="glass-panel rounded-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden border border-amber-400/35">
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-amber-400/15 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Trophy className="w-5 h-5 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-amber-100 truncate">
                البطولة المصغرة · {tournament ? `${tournament.size} لاعبين` : tournamentCode}
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {gameCatalog?.arabicSubtitle || gameTitle || tournament?.gameId || ''} · مكافأة البطل 3x XP &amp; 🪙
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Tournament Bracket"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scroll">
          {!tournament ? (
            <div className="py-12 text-center text-sm text-slate-400">
              جاري تحميل شجرة البطولة...
            </div>
          ) : (
            <>
              {/* Code + Share Strip */}
              <div className="rounded-xl bg-slate-900/90 border border-amber-400/25 p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                    <span>كود البطولة</span>
                    {tournament.hasPassword && <Lock className="w-3 h-3 text-amber-300" />}
                  </div>
                  <div className="font-mono-tabular text-xl font-bold tracking-widest text-amber-200">
                    {tournament.code}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="min-h-[44px] px-3 rounded-xl border border-amber-400/40 bg-amber-500/15 text-amber-100 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                    <span>{copied ? 'تم النسخ' : 'نسخ الدعوة'}</span>
                  </button>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>واتساب</span>
                  </a>
                </div>
              </div>

              {/* Champion Celebration */}
              {champion && (
                <div className="rounded-2xl bg-gradient-to-br from-amber-500/25 via-amber-400/10 to-emerald-500/15 border border-amber-400/60 p-4 text-center space-y-1.5 shadow-[0_0_24px_rgba(251,191,36,0.2)]">
                  <Crown className="w-8 h-8 text-amber-300 mx-auto" />
                  <div className="text-xs font-bold text-amber-200">بطل البطولة المتوّج</div>
                  <div className="text-xl font-display font-bold text-white flex items-center justify-center gap-2">
                    <PlayerAvatar
                      avatar={champion.avatar}
                      fallbackText={champion.name}
                      size="md"
                      showGoldBorder
                    />
                    <span>{champion.name}</span>
                  </div>
                  <div className="text-xs text-emerald-300 font-semibold">
                    حصل على جائزة البطل الكبرى: 3x XP &amp; عملات ذهبية!
                  </div>
                </div>
              )}

              {/* Active Match Launch CTA */}
              {myActiveMatch && onLaunchMatch && (
                <button
                  type="button"
                  onClick={() => handleEnterMatch(myActiveMatch)}
                  className="w-full min-h-[48px] rounded-xl gold-button text-sm font-bold flex items-center justify-center gap-2 cursor-pointer shadow-lg"
                >
                  <Swords className="w-4 h-4" />
                  <span>
                    دخول مباراتك الآن (
                    {tournament.participants[myActiveMatch.p0Id!]?.name} ضد{' '}
                    {tournament.participants[myActiveMatch.p1Id!]?.name})
                  </span>
                </button>
              )}

              {/* Waiting Lobby Controls */}
              {tournament.status === 'waiting' && (
                <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-semibold flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-amber-300" />
                      <span>
                        المشتركون ({participants.length} / {tournament.size})
                      </span>
                    </span>
                    <span className="text-amber-300/90">تبدأ تلقائياً عند اكتمال العدد</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {Array.from({ length: tournament.size }).map((_, i) => {
                      const p = participants[i];
                      return (
                        <div
                          key={i}
                          className="rounded-lg bg-slate-950/75 border border-slate-800 px-2.5 py-2 text-xs flex items-center gap-1.5 truncate"
                        >
                          {p ? (
                            <PlayerAvatar
                              avatar={p.avatar}
                              fallbackText={p.name}
                              size="xs"
                              showGoldBorder
                            />
                          ) : (
                            <span className="shrink-0">⏳</span>
                          )}
                          <span className={p ? 'text-slate-100 font-semibold truncate' : 'text-slate-500 italic truncate'}>
                            {p ? p.name : `مقعد #${i + 1}`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {isHost && (
                    <button
                      type="button"
                      disabled={participants.length < 2}
                      onClick={() => {
                        soundEngine.uiClick();
                        void startTournament(tournament.code);
                      }}
                      className="w-full min-h-[44px] rounded-xl gold-button text-xs sm:text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>
                        {participants.length < 2
                          ? 'بانتظار انضمام لاعب آخر على الأقل...'
                          : 'بدء البطولة الآن'}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Interactive Live Bracket Tree */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-amber-200">شجرة المباريات المباشرة</div>
                <div
                  className="grid gap-3 overflow-x-auto custom-scroll pb-1"
                  style={{
                    gridTemplateColumns: `repeat(${totalRounds}, minmax(175px, 1fr))`,
                  }}
                >
                  {Array.from({ length: totalRounds }).map((_, rIdx) => {
                    const roundMatches = matchesList
                      .filter((m) => m.roundIndex === rIdx)
                      .sort((a, b) => a.slotIndex - b.slotIndex);

                    return (
                      <div key={rIdx} className="space-y-2">
                        <div className="text-[11px] font-bold text-center text-amber-300 bg-slate-900/90 border border-amber-400/20 rounded-lg py-1 px-2">
                          {roundLabels[rIdx] || `Round ${rIdx + 1}`}
                        </div>
                        <div className="flex flex-col justify-around gap-2.5 h-full">
                          {roundMatches.map((m) => {
                            const p0 = m.p0Id ? tournament.participants[m.p0Id] : null;
                            const p1 = m.p1Id ? tournament.participants[m.p1Id] : null;
                            const isMine =
                              (m.p0Id === myId || m.p1Id === myId) &&
                              m.status !== 'finished';

                            return (
                              <div
                                key={m.matchId}
                                className={`rounded-xl p-2 border space-y-1 text-xs ${
                                  isMine
                                    ? 'bg-amber-500/15 border-amber-400/60'
                                    : 'bg-slate-900/80 border-slate-800'
                                }`}
                              >
                                {[
                                  { p: p0, id: m.p0Id },
                                  { p: p1, id: m.p1Id },
                                ].map((slot, sIdx) => {
                                  const isWinner = slot.id && m.winnerId === slot.id;
                                  return (
                                    <div
                                      key={sIdx}
                                      className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg ${
                                        isWinner
                                          ? 'bg-emerald-500/20 text-emerald-200 font-bold'
                                          : 'bg-slate-950/70 text-slate-200'
                                      }`}
                                    >
                                      <span className="truncate flex items-center gap-1">
                                        {slot.p ? (
                                          <PlayerAvatar
                                            avatar={slot.p.avatar}
                                            fallbackText={slot.p.name}
                                            size="xs"
                                            showGoldBorder
                                          />
                                        ) : (
                                          <span>—</span>
                                        )}
                                        <span className={slot.p ? 'truncate' : 'text-slate-500 italic'}>
                                          {slot.p
                                            ? slot.p.name
                                            : m.status === 'finished' && sIdx === 1
                                            ? 'BYE'
                                            : 'TBD'}
                                        </span>
                                      </span>
                                      {isWinner && <Crown className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                                    </div>
                                  );
                                })}

                                {isMine && m.roomCode && onLaunchMatch && (
                                  <button
                                    type="button"
                                    onClick={() => handleEnterMatch(m)}
                                    className="w-full min-h-[34px] rounded-lg gold-button text-[11px] font-bold cursor-pointer mt-1"
                                  >
                                    العب الآن
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
