import React, { useEffect, useState } from 'react';
import { Award, Check, Cloud, Coins, Flame, HardDrive, Sparkles, Trophy, UserPlus, X } from 'lucide-react';
import {
  PLAYER_AVATARS,
  PlayerProfile,
  createNewPlayerCharacter,
  getEquippedTitleLabel,
  getLevelProgress,
  updatePlayerIdentity,
} from '../services/playerProfileService';
import { VICTORY_FX_PRESETS, useCosmeticsPreferences } from '../services/cosmeticsService';
import { isFirebaseConnected } from '../services/roomService';
import { GameId } from '../types/game';
import { soundEngine } from '../utils/soundEngine';

interface Props {
  isOpen: boolean;
  profile: PlayerProfile;
  onClose: () => void;
  onOpenQuestsAndBadges?: () => void;
}

const GAME_LABELS: Array<{ id: GameId; label: string }> = [
  { id: 'pool', label: '8-Ball Pool' },
  { id: 'tawla31', label: 'طاولة ٣١' },
  { id: 'koutchina', label: 'كوتشينة' },
  { id: 'ludo', label: 'Ludo Club' },
  { id: 'domino', label: 'Dominoes' },
  { id: 'chess', label: '3D Chess' },
];

export const PlayerProfileModal: React.FC<Props> = ({
  isOpen,
  profile,
  onClose,
  onOpenQuestsAndBadges,
}) => {
  const [nickname, setNickname] = useState(profile.nickname);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [saving, setSaving] = useState(false);

  // New Character flow
  const [creatingChar, setCreatingChar] = useState(false);
  const [newCharName, setNewCharName] = useState('');
  const [newCharAvatar, setNewCharAvatar] = useState<string>(PLAYER_AVATARS[1]);
  const [creatingBusy, setCreatingBusy] = useState(false);

  const { victoryFxId, setVictoryFxId } = useCosmeticsPreferences();

  useEffect(() => {
    if (isOpen) {
      setNickname(profile.nickname);
      setAvatar(profile.avatar);
      setCreatingChar(false);
      setNewCharName('');
      setNewCharAvatar(PLAYER_AVATARS[1]);
    }
  }, [isOpen, profile.nickname, profile.avatar]);

  if (!isOpen) return null;

  const progress = getLevelProgress(profile.xp);
  const equippedTitleLabel = getEquippedTitleLabel(profile);
  const cloudActive = isFirebaseConnected();
  const winRate =
    profile.totalMatches > 0
      ? Math.round((profile.totalWins / profile.totalMatches) * 100)
      : 0;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    soundEngine.uiClick();
    await updatePlayerIdentity(nickname, avatar);
    setSaving(false);
    onClose();
  };

  const handleCreateCharacter = async () => {
    const cleanName = newCharName.trim();
    if (!cleanName || creatingBusy) return;
    setCreatingBusy(true);
    soundEngine.winFanfare();
    await createNewPlayerCharacter(cleanName, newCharAvatar);
    setCreatingBusy(false);
    setCreatingChar(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="glass-panel rounded-2xl w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-amber-400/15 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-2xl leading-none">{avatar}</span>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-amber-100 truncate">
                Player Stats Card
              </h2>
              {equippedTitleLabel && (
                <div className="text-[11px] font-bold text-amber-300 truncate">
                  {equippedTitleLabel}
                </div>
              )}
              <p className="text-[11px] text-slate-400 flex items-center gap-1 truncate">
                {cloudActive ? (
                  <>
                    <Cloud className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>Synced to Cloud RTDB</span>
                  </>
                ) : (
                  <>
                    <HardDrive className="w-3 h-3 text-amber-300 shrink-0" />
                    <span>Saved Locally</span>
                  </>
                )}
              </p>
            </div>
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

        <form onSubmit={handleSave} className="p-4 sm:p-5 space-y-3.5 overflow-y-auto custom-scroll">
          {/* Level, XP Progress & Coins Banner */}
          <div className="rounded-xl bg-slate-900/90 border border-amber-400/25 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-amber-500/25 to-amber-300/15 border border-amber-400/40 text-amber-200 font-display font-bold text-sm">
                  Level {progress.level}
                </span>
                <span className="text-xs font-mono-tabular text-slate-300">
                  {progress.currentLevelXp}/{progress.xpForNextLevel} XP
                </span>
              </div>
              <span className="font-mono-tabular text-xs sm:text-sm font-bold text-amber-300 flex items-center gap-1">
                <Coins className="w-3.5 h-3.5" />
                <span>{profile.coins.toLocaleString()} 🪙</span>
              </span>
            </div>

            <div className="w-full h-2 rounded-full bg-slate-950 overflow-hidden border border-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 via-yellow-300 to-emerald-400 transition-all duration-300"
                style={{ width: `${Math.max(4, progress.progressPct)}%` }}
              />
            </div>
            <div className="text-[11px] text-slate-400">
              +100 XP &amp; +75 🪙 on win · +35 XP &amp; +20 🪙 on match complete
            </div>
          </div>

          {/* Core Stats Grid (Matches, Win Rate %, Current Win Streak) */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-2 text-center">
              <Award className="w-4 h-4 text-emerald-400 mx-auto mb-0.5" />
              <div className="font-mono-tabular text-sm sm:text-base font-bold text-slate-100">
                {profile.totalMatches}
              </div>
              <div className="text-[10px] text-slate-400">Matches</div>
            </div>
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-2 text-center">
              <Trophy className="w-4 h-4 text-amber-300 mx-auto mb-0.5" />
              <div className="font-mono-tabular text-sm sm:text-base font-bold text-slate-100">
                {winRate}%
              </div>
              <div className="text-[10px] text-slate-400">
                Win Rate ({profile.totalWins}W)
              </div>
            </div>
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-2 text-center">
              <Flame className="w-4 h-4 text-orange-400 mx-auto mb-0.5" />
              <div className="font-mono-tabular text-sm sm:text-base font-bold text-slate-100">
                {profile.winStreak}
              </div>
              <div className="text-[10px] text-slate-400">
                Win Streak
              </div>
            </div>
          </div>

          {/* Per-Game Win Breakdown Across All 6 Games */}
          <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-2.5 space-y-1.5">
            <div className="text-[11px] font-bold text-amber-200">
              انتصاراتك في الألعاب الستة · Wins Breakdown
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {GAME_LABELS.map((g) => (
                <div
                  key={g.id}
                  className="rounded-lg bg-slate-950/75 border border-slate-800/80 px-2 py-1 flex items-center justify-between gap-1 text-[11px]"
                >
                  <span className="text-slate-300 truncate">{g.label}</span>
                  <span className="font-mono-tabular font-bold text-amber-300 shrink-0">
                    {profile.gameWins?.[g.id] ?? 0}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Victory FX Customizer */}
          <div className="rounded-xl bg-slate-900/75 border border-amber-400/25 p-2.5 space-y-1.5">
            <div className="text-[11px] font-bold text-amber-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>تأثير الفوز · Victory FX</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {VICTORY_FX_PRESETS.map((fx) => {
                const selected = victoryFxId === fx.id;
                return (
                  <button
                    key={fx.id}
                    type="button"
                    onClick={() => {
                      soundEngine.uiClick();
                      setVictoryFxId(fx.id);
                    }}
                    className={`min-h-[42px] rounded-xl px-1.5 py-1.5 text-center border transition cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                      selected
                        ? 'bg-amber-500/20 border-amber-400 text-amber-100 shadow-[0_0_10px_rgba(251,191,36,0.2)]'
                        : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span className="text-base leading-none">{fx.icon}</span>
                    <span className="text-[10px] font-bold truncate max-w-full">{fx.nameAr}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Nickname (16px min font size) */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Nickname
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

          {/* Avatar Picker */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Avatar Crest
            </label>
            <div className="grid grid-cols-4 gap-2">
              {PLAYER_AVATARS.map((emo) => {
                const selected = avatar === emo;
                return (
                  <button
                    key={emo}
                    type="button"
                    onClick={() => {
                      soundEngine.uiClick();
                      setAvatar(emo);
                    }}
                    className={`min-h-[44px] rounded-xl text-xl flex items-center justify-center border transition cursor-pointer ${
                      selected
                        ? 'bg-amber-400/20 border-amber-400/70 scale-[1.03]'
                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    {emo}
                  </button>
                );
              })}
            </div>
          </div>

          {onOpenQuestsAndBadges && (
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                onClose();
                onOpenQuestsAndBadges();
              }}
              className="w-full min-h-[44px] rounded-xl border border-amber-400/45 bg-amber-500/15 hover:bg-amber-500/25 text-amber-100 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Award className="w-4 h-4 text-amber-300" />
              <span>الأوسمة والمهام اليومية والخصوم</span>
            </button>
          )}

          {/* Create New Character Section */}
          {!creatingChar ? (
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                setCreatingChar(true);
              }}
              className="w-full min-h-[44px] rounded-xl border border-emerald-400/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <UserPlus className="w-4 h-4 text-emerald-300" />
              <span>إنشاء شخصية جديدة</span>
            </button>
          ) : (
            <div className="rounded-xl bg-emerald-950/35 border border-emerald-400/40 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>شخصية جديدة (تبدأ من المستوى ١)</span>
                </span>
                <button
                  type="button"
                  onClick={() => setCreatingChar(false)}
                  className="min-h-[32px] min-w-[32px] rounded-lg text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input
                type="text"
                value={newCharName}
                onChange={(e) => setNewCharName(e.target.value)}
                maxLength={18}
                placeholder="اسم الشخصية الجديدة..."
                className="w-full min-h-[44px] rounded-xl bg-slate-900/95 border border-emerald-400/40 px-3 py-2 text-base text-slate-100 focus:outline-none focus:border-emerald-300"
              />
              <div className="grid grid-cols-4 gap-1.5">
                {PLAYER_AVATARS.map((emo) => {
                  const sel = newCharAvatar === emo;
                  return (
                    <button
                      key={`new-${emo}`}
                      type="button"
                      onClick={() => {
                        soundEngine.uiClick();
                        setNewCharAvatar(emo);
                      }}
                      className={`min-h-[40px] rounded-lg text-lg flex items-center justify-center border cursor-pointer ${
                        sel
                          ? 'bg-emerald-500/25 border-emerald-300'
                          : 'bg-slate-900/75 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      {emo}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={!newCharName.trim() || creatingBusy}
                onClick={handleCreateCharacter}
                className="w-full min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-slate-950 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{creatingBusy ? 'جاري الإنشاء...' : 'تأكيد إنشاء الشخصية الجديدة'}</span>
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[48px] rounded-xl gold-button text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>{saving ? 'Saving Profile...' : 'Save Profile'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
