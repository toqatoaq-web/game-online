import React, { useEffect, useRef, useState } from 'react';
import { Award, Check, Cloud, Coins, Flame, Hand, HardDrive, ImagePlus, Settings, Sparkles, Trophy, UserPlus, X } from 'lucide-react';
import {
  CHARACTER_AVATARS,
  DEFAULT_AVATAR_ID,
  PlayerProfile,
  createNewPlayerCharacter,
  getEquippedTitleLabel,
  getLevelProgress,
  updatePlayerIdentity,
} from '../services/playerProfileService';
import { HandFeatureGameId, VICTORY_FX_PRESETS, useCosmeticsPreferences } from '../services/cosmeticsService';
import { isFirebaseConnected } from '../services/roomService';
import { GameId } from '../types/game';
import { soundEngine } from '../utils/soundEngine';
import { PlayerAvatar } from './PlayerAvatar';

interface Props {
  isOpen: boolean;
  profile: PlayerProfile;
  onClose: () => void;
  onOpenQuestsAndBadges?: () => void;
  onOpenServerSettings?: () => void;
}

const HAND_GAME_TOGGLES: Array<{ id: HandFeatureGameId; labelAr: string }> = [
  { id: 'koutchina', labelAr: 'الكوتشينة' },
  { id: 'chess', labelAr: 'الشطرنج' },
  { id: 'domino', labelAr: 'الدومينو' },
];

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
  onOpenServerSettings,
}) => {
  const [nickname, setNickname] = useState(profile.nickname);
  const [avatar, setAvatar] = useState(profile.avatar || DEFAULT_AVATAR_ID);
  const [saving, setSaving] = useState(false);
  const customAvatarInputRef = useRef<HTMLInputElement | null>(null);

  // New Character flow
  const [creatingChar, setCreatingChar] = useState(false);
  const [newCharName, setNewCharName] = useState('');
  const [newCharAvatar, setNewCharAvatar] = useState<string>(CHARACTER_AVATARS[1].id);
  const [creatingBusy, setCreatingBusy] = useState(false);

  const { victoryFxId, setVictoryFxId, handPreferences, setHandEnabled } =
    useCosmeticsPreferences();

  useEffect(() => {
    if (isOpen) {
      setNickname(profile.nickname);
      setAvatar(profile.avatar || DEFAULT_AVATAR_ID);
      setCreatingChar(false);
      setNewCharName('');
      setNewCharAvatar(CHARACTER_AVATARS[1].id);
    }
  }, [isOpen, profile.nickname, profile.avatar]);

  if (!isOpen) return null;

  const handleCustomAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        soundEngine.uiClick();
        setAvatar(dataUrl);
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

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
            <PlayerAvatar avatar={avatar} fallbackText={nickname} size="lg" showGoldBorder />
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

          {/* Per-Game Realistic Hand Controls */}
          <div className="rounded-xl bg-slate-900/75 border border-amber-400/25 p-2.5 space-y-2" dir="rtl">
            <div className="text-[11px] font-bold text-amber-200 flex items-center gap-1.5">
              <Hand className="w-3.5 h-3.5 text-amber-300" />
              <span>حركة اليد الواقعية (لكل لعبة على حدة)</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {HAND_GAME_TOGGLES.map((item) => {
                const enabled = handPreferences[item.id];
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => {
                      soundEngine.uiClick();
                      setHandEnabled(item.id, !enabled);
                    }}
                    className={`min-h-[44px] rounded-xl px-2 py-1.5 border transition cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                      enabled
                        ? 'bg-emerald-500/20 border-emerald-400/65 text-emerald-100 shadow-[0_0_10px_rgba(52,211,153,0.18)]'
                        : 'bg-slate-950/80 border-slate-800 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <span className="text-[11px] font-bold">{item.labelAr}</span>
                    <span
                      className={`text-[10px] font-semibold ${
                        enabled ? 'text-emerald-300' : 'text-slate-500'
                      }`}
                    >
                      {enabled ? 'مفعّلة' : 'مغلقة'}
                    </span>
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

          {/* Character Avatar Picker (12 Portraits + Custom Upload) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2" dir="rtl">
              <label className="block text-xs font-bold text-amber-200">
                اختر شخصية اللاعب · Avatar
              </label>
              <input
                ref={customAvatarInputRef}
                type="file"
                accept="image/*"
                onChange={handleCustomAvatarFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => {
                  soundEngine.uiClick();
                  customAvatarInputRef.current?.click();
                }}
                className="min-h-[34px] px-2.5 rounded-lg border border-amber-400/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>+ إضافة صورة مخصصة</span>
              </button>
            </div>

            {avatar.startsWith('data:image/') && (
              <div
                className="flex items-center gap-2.5 rounded-xl bg-amber-500/10 border border-amber-400/50 px-3 py-2"
                dir="rtl"
              >
                <PlayerAvatar avatar={avatar} fallbackText={nickname} size="md" showGoldBorder />
                <span className="text-xs font-bold text-amber-200">
                  الصورة المخصصة الحالية مفعّلة
                </span>
              </div>
            )}

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2" dir="rtl">
              {CHARACTER_AVATARS.map((ch) => {
                const selected = avatar === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      soundEngine.uiClick();
                      setAvatar(ch.id);
                    }}
                    aria-pressed={selected}
                    className={`rounded-xl p-1.5 border transition cursor-pointer flex flex-col items-center gap-1.5 ${
                      selected
                        ? 'bg-amber-500/15 border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.28)]'
                        : 'bg-slate-900/75 border-slate-800 hover:border-amber-400/45'
                    }`}
                  >
                    <div className="relative">
                      <div
                        className={`w-14 h-14 sm:w-16 sm:h-16 rounded-full overflow-hidden border-2 transition ${
                          selected
                            ? 'border-amber-300 ring-2 ring-amber-400/60 shadow-[0_0_14px_rgba(251,191,36,0.5)]'
                            : 'border-amber-400/50'
                        }`}
                      >
                        <img
                          src={ch.imageUrl}
                          alt={ch.nameAr}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover object-center"
                        />
                      </div>
                      {selected && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-amber-400 text-slate-950 border-2 border-slate-950 flex items-center justify-center shadow">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-[10px] sm:text-[11px] font-bold leading-tight text-center line-clamp-2 ${
                        selected ? 'text-amber-200' : 'text-slate-300'
                      }`}
                    >
                      {ch.nameAr}
                    </span>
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

          {onOpenServerSettings && (
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                onClose();
                onOpenServerSettings();
              }}
              className="w-full min-h-[44px] rounded-xl border border-slate-700/85 bg-slate-900/80 hover:border-amber-400/45 text-slate-200 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Settings className="w-4 h-4 text-amber-300" />
              <span>Server Settings</span>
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
              <div className="grid grid-cols-4 gap-1.5" dir="rtl">
                {CHARACTER_AVATARS.map((ch) => {
                  const sel = newCharAvatar === ch.id;
                  return (
                    <button
                      key={`new-${ch.id}`}
                      type="button"
                      onClick={() => {
                        soundEngine.uiClick();
                        setNewCharAvatar(ch.id);
                      }}
                      className={`p-1 rounded-xl flex flex-col items-center gap-1 border cursor-pointer ${
                        sel
                          ? 'bg-emerald-500/20 border-emerald-300'
                          : 'bg-slate-900/75 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-full overflow-hidden border border-amber-400/50">
                        <img
                          src={ch.imageUrl}
                          alt={ch.nameAr}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover object-center"
                        />
                      </div>
                      <span className="text-[9px] font-bold text-slate-200 truncate max-w-full">
                        {ch.nameAr}
                      </span>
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
