import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  Coins,
  Lock,
  MessageCircle,
  Sparkles,
  Target,
  Users,
  X,
} from 'lucide-react';
import {
  PlayerProfile,
  TITLE_BADGES,
  claimDailyQuest,
  equipTitleBadge,
  loadRecentOpponents,
} from '../services/playerProfileService';
import { GameId, RecentOpponent } from '../types/game';
import { soundEngine } from '../utils/soundEngine';
import { PlayerAvatar } from './PlayerAvatar';

interface Props {
  isOpen: boolean;
  profile: PlayerProfile;
  initialTab?: 'quests' | 'titles' | 'recent';
  onClose: () => void;
  onQuickChallenge?: (gameId: GameId, opponentName: string) => void;
}

const GAME_NAMES_AR: Record<GameId, string> = {
  pool: 'بلياردو 🎱',
  tawla31: 'طاولة ٣١ 🎲',
  koutchina: 'كوتشينة 🃏',
  ludo: 'ليدو 🎯',
  domino: 'دومينو 🁣',
  chess: 'شطرنج ♟️',
};

export const QuestsAndBadgesModal: React.FC<Props> = ({
  isOpen,
  profile,
  initialTab = 'quests',
  onClose,
  onQuickChallenge,
}) => {
  const [tab, setTab] = useState<'quests' | 'titles' | 'recent'>(initialTab);
  const [recentOpponents, setRecentOpponents] = useState<RecentOpponent[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setRecentOpponents(loadRecentOpponents());
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const claimableCount = profile.dailyQuests.filter(
    (q) => !q.claimed && q.progress >= q.target
  ).length;

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="glass-panel rounded-2xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden border border-amber-400/30">
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-amber-400/15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Target className="w-5 h-5 text-amber-300 shrink-0" />
            <h2 className="font-display text-base sm:text-lg font-bold text-amber-100 truncate">
              المهام اليومية · الأوسمة · الخصوم
            </h2>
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

        {/* Tabs */}
        <div className="shrink-0 px-4 pt-3">
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-950/85 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setTab('quests');
              }}
              className={`min-h-[44px] px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition relative ${
                tab === 'quests'
                  ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Target className="w-3.5 h-3.5 shrink-0" />
              <span>المهام ({claimableCount})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setTab('titles');
              }}
              className={`min-h-[44px] px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                tab === 'titles'
                  ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Award className="w-3.5 h-3.5 shrink-0" />
              <span>الأوسمة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setTab('recent');
              }}
              className={`min-h-[44px] px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                tab === 'recent'
                  ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>الخصوم</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto custom-scroll">
          {tab === 'quests' && (
            <div className="space-y-2.5">
              {profile.dailyQuests.map((q) => {
                const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
                const ready = !q.claimed && q.progress >= q.target;
                return (
                  <div
                    key={q.id}
                    className={`rounded-xl p-3 border space-y-2 ${
                      ready
                        ? 'bg-amber-500/15 border-amber-400/55'
                        : 'bg-slate-900/80 border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-slate-100">
                          {q.titleAr}
                        </div>
                        <div className="text-[11px] text-amber-300/90 flex items-center gap-2 mt-0.5 font-mono-tabular">
                          <span className="flex items-center gap-1">
                            <Coins className="w-3 h-3" />+{q.rewardCoins} 🪙
                          </span>
                          <span>+{q.rewardXp} XP</span>
                        </div>
                      </div>

                      {q.claimed ? (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-bold flex items-center gap-1 shrink-0">
                          <Check className="w-3.5 h-3.5" />
                          <span>تم الاستلام</span>
                        </span>
                      ) : ready ? (
                        <button
                          type="button"
                          disabled={busyId === q.id}
                          onClick={async () => {
                            soundEngine.uiClick();
                            setBusyId(q.id);
                            await claimDailyQuest(q.id);
                            setBusyId(null);
                          }}
                          className="min-h-[40px] px-3 rounded-xl gold-button text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>استلام</span>
                        </button>
                      ) : (
                        <span className="text-xs font-mono-tabular font-bold text-slate-400 shrink-0">
                          {q.progress}/{q.target}
                        </span>
                      )}
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-slate-950 overflow-hidden border border-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'titles' && (
            <div className="space-y-2">
              {TITLE_BADGES.map((badge) => {
                const unlocked = profile.unlockedTitles.includes(badge.id);
                const equipped = profile.equippedTitleId === badge.id;
                return (
                  <div
                    key={badge.id}
                    className={`rounded-xl p-3 border flex items-center justify-between gap-2.5 ${
                      equipped
                        ? 'bg-amber-500/20 border-amber-400/65'
                        : unlocked
                        ? 'bg-slate-900/85 border-slate-700'
                        : 'bg-slate-950/65 border-slate-800/80 opacity-70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-2xl shrink-0">{badge.icon}</span>
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-amber-100 truncate">
                          {badge.titleAr}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {badge.requirementAr}
                        </div>
                      </div>
                    </div>

                    {unlocked ? (
                      <button
                        type="button"
                        onClick={async () => {
                          soundEngine.uiClick();
                          await equipTitleBadge(equipped ? '' : badge.id);
                        }}
                        className={`min-h-[40px] px-3 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition ${
                          equipped
                            ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-200'
                            : 'gold-button'
                        }`}
                      >
                        {equipped ? 'مُفعّل ✓' : 'تفعيل اللقب'}
                      </button>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-500 text-xs flex items-center gap-1 shrink-0">
                        <Lock className="w-3 h-3" />
                        <span>مقفل</span>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'recent' && (
            <div className="space-y-2">
              {recentOpponents.length === 0 ? (
                <div className="py-10 text-center text-xs sm:text-sm text-slate-400">
                  لم تلعب مباريات أونلاين ضد لاعبين آخرين بعد. سيظهر آخر الخصوم هنا لإعادة دعوتهم بضغطة واحدة!
                </div>
              ) : (
                recentOpponents.map((op) => {
                  const inviteLink =
                    typeof window !== 'undefined'
                      ? `${window.location.origin}${window.location.pathname}`
                      : '';
                  const waHref = `https://wa.me/?text=${encodeURIComponent(
                    `مرحباً ${op.nickname}! تعالى نلعب جولة جديدة في ${GAME_NAMES_AR[op.gameId]} على Majlis Royale:\n${inviteLink}`
                  )}`;
                  return (
                    <div
                      key={op.playerId}
                      className="rounded-xl p-3 bg-slate-900/85 border border-slate-800 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlayerAvatar
                          avatar={op.avatar}
                          fallbackText={op.nickname}
                          size="md"
                          showGoldBorder
                        />
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                            {op.nickname}
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {GAME_NAMES_AR[op.gameId]} · {new Date(op.lastPlayedAt).toLocaleDateString()}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {onQuickChallenge && (
                          <button
                            type="button"
                            onClick={() => {
                              soundEngine.uiClick();
                              onQuickChallenge(op.gameId, op.nickname);
                              onClose();
                            }}
                            className="min-h-[40px] px-2.5 rounded-xl gold-button text-xs font-bold cursor-pointer"
                          >
                            دعوة غرفة
                          </button>
                        )}
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => soundEngine.uiClick()}
                          aria-label="WhatsApp Invite"
                          className="min-h-[40px] min-w-[40px] rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white flex items-center justify-center"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </a>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
