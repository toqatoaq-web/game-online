import React, { useEffect, useState } from 'react';
import { Award, Check, Cloud, HardDrive, Sparkles, Trophy, X } from 'lucide-react';
import {
  PLAYER_AVATARS,
  PlayerProfile,
  getLevelProgress,
  updatePlayerIdentity,
} from '../services/playerProfileService';
import { isFirebaseConnected } from '../services/roomService';
import { soundEngine } from '../utils/soundEngine';

interface Props {
  isOpen: boolean;
  profile: PlayerProfile;
  onClose: () => void;
}

export const PlayerProfileModal: React.FC<Props> = ({ isOpen, profile, onClose }) => {
  const [nickname, setNickname] = useState(profile.nickname);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setNickname(profile.nickname);
      setAvatar(profile.avatar);
    }
  }, [isOpen, profile.nickname, profile.avatar]);

  if (!isOpen) return null;

  const progress = getLevelProgress(profile.xp);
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

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="glass-panel rounded-2xl w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-amber-400/15 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-2xl leading-none">{avatar}</span>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-amber-100 truncate">
                Player Profile
              </h2>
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

        <form onSubmit={handleSave} className="p-4 sm:p-5 space-y-4 overflow-y-auto custom-scroll">
          {/* Level & XP Progress Banner */}
          <div className="rounded-xl bg-slate-900/90 border border-amber-400/25 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-500/25 to-amber-300/15 border border-amber-400/40 text-amber-200 font-display font-bold text-sm">
                  Level {progress.level}
                </span>
                <span className="text-xs font-mono-tabular text-slate-300">
                  {profile.xp} XP Total
                </span>
              </div>
              <span className="text-[11px] font-mono-tabular text-amber-300/90">
                {progress.currentLevelXp} / {progress.xpForNextLevel} XP
              </span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-slate-950 overflow-hidden border border-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 via-yellow-300 to-emerald-400 transition-all duration-300"
                style={{ width: `${Math.max(4, progress.progressPct)}%` }}
              />
            </div>
            <div className="text-[11px] text-slate-400">
              Earn +100 XP per win and +35 XP for every completed match.
            </div>
          </div>

          {/* Stats Grid */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-2.5 text-center">
              <Trophy className="w-4 h-4 text-amber-300 mx-auto mb-1" />
              <div className="font-mono-tabular text-base font-bold text-slate-100">
                {profile.totalWins}
              </div>
              <div className="text-[10px] text-slate-400">Wins ({winRate}%)</div>
            </div>
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-2.5 text-center">
              <Award className="w-4 h-4 text-emerald-400 mx-auto mb-1" />
              <div className="font-mono-tabular text-base font-bold text-slate-100">
                {profile.totalMatches}
              </div>
              <div className="text-[10px] text-slate-400">Matches</div>
            </div>
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-2.5 text-center">
              <Sparkles className="w-4 h-4 text-sky-400 mx-auto mb-1" />
              <div className="font-mono-tabular text-base font-bold text-slate-100">
                {profile.unlockedCues.length + profile.unlockedBoards.length}
              </div>
              <div className="text-[10px] text-slate-400">
                {profile.unlockedCues.length} Cues · {profile.unlockedBoards.length} Boards
              </div>
            </div>
          </div>

          {/* Nickname */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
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
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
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
