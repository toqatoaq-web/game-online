import React, { useState } from 'react';
import { CheckCircle2, Coins, Gift, Sparkles, X } from 'lucide-react';
import {
  DAILY_REWARD_SCHEDULE,
  PlayerProfile,
  claimDailyReward,
  getDailyRewardStatus,
} from '../services/playerProfileService';
import { soundEngine } from '../utils/soundEngine';

interface Props {
  isOpen: boolean;
  profile: PlayerProfile;
  onClose: () => void;
}

const BURST_PARTICLES = [
  { tx: '-72px', ty: '-68px', icon: '🪙' },
  { tx: '76px', ty: '-64px', icon: '✨' },
  { tx: '-88px', ty: '18px', icon: '✨' },
  { tx: '88px', ty: '22px', icon: '🪙' },
  { tx: '-44px', ty: '-92px', icon: '🌟' },
  { tx: '48px', ty: '-90px', icon: '🪙' },
  { tx: '0px', ty: '-102px', icon: '💎' },
  { tx: '-56px', ty: '62px', icon: '🪙' },
  { tx: '58px', ty: '60px', icon: '✨' },
];

export const DailyRewardModal: React.FC<Props> = ({ isOpen, profile, onClose }) => {
  const [claimedInfo, setClaimedInfo] = useState<{ coins: number; streak: number } | null>(null);
  const [bursting, setBursting] = useState(false);

  if (!isOpen) return null;

  const status = getDailyRewardStatus(profile);

  const handleClaim = async () => {
    const res = await claimDailyReward();
    if (res.claimed) {
      soundEngine.winFanfare();
      setClaimedInfo({ coins: res.coinsAwarded, streak: res.newStreak });
      setBursting(true);
      window.setTimeout(() => setBursting(false), 1200);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="glass-panel rounded-2xl w-full max-w-sm p-5 space-y-4 relative overflow-hidden">
        {bursting && (
          <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-[70]">
            {BURST_PARTICLES.map((p, idx) => (
              <span
                key={idx}
                className="absolute text-2xl transition-all duration-700 ease-out"
                style={{
                  transform: `translate(${p.tx}, ${p.ty}) scale(1.25)`,
                  opacity: 0.95,
                }}
              >
                {p.icon}
              </span>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Gift className="w-5 h-5 text-amber-300" />
            <h2 className="font-display text-lg font-bold text-amber-100">
              مكافأة يومية · Daily Streak
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setClaimedInfo(null);
              onClose();
            }}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-xl bg-slate-900/85 border border-amber-400/25 p-3 flex items-center justify-between text-xs">
          <span className="text-slate-300">رصيدك الحالي</span>
          <span className="font-mono-tabular text-base font-bold text-amber-300 flex items-center gap-1.5">
            <Coins className="w-4 h-4" />
            <span>{profile.coins.toLocaleString()} 🪙</span>
          </span>
        </div>

        {/* 4-Day Escalating Daily Streak Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {DAILY_REWARD_SCHEDULE.map((amount, idx) => {
            const dayNum = idx + 1;
            const activeDay = status.canClaim
              ? Math.min(4, status.nextStreak) === dayNum
              : Math.min(4, profile.dailyStreak) === dayNum;
            const completed = status.canClaim
              ? dayNum < Math.min(4, status.nextStreak)
              : dayNum <= Math.min(4, profile.dailyStreak);

            return (
              <div
                key={dayNum}
                className={`rounded-xl p-2 text-center border flex flex-col items-center gap-1 ${
                  activeDay
                    ? 'bg-amber-500/20 border-amber-400 text-amber-100 shadow-[0_0_14px_rgba(251,191,36,0.22)]'
                    : completed
                    ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
                    : 'bg-slate-900/75 border-slate-800 text-slate-400'
                }`}
              >
                <span className="text-[10px] font-bold">يوم {dayNum}{dayNum === 4 ? '+' : ''}</span>
                <span className="text-xs font-mono-tabular font-extrabold text-amber-300 whitespace-nowrap">
                  +{amount.toLocaleString()}
                </span>
                <span className="text-[10px]">🪙</span>
              </div>
            );
          })}
        </div>

        {claimedInfo ? (
          <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/50 p-3 text-center space-y-1">
            <div className="text-sm font-bold text-emerald-200 flex items-center justify-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              <span>تم استلام +{claimedInfo.coins.toLocaleString()} عملة بنجاح!</span>
            </div>
            <div className="text-xs text-slate-300">
              سلسلة الدخول اليومية: {claimedInfo.streak} يوم
            </div>
          </div>
        ) : status.canClaim ? (
          <button
            type="button"
            onClick={handleClaim}
            className="w-full min-h-[48px] rounded-xl gold-button text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Gift className="w-4 h-4" />
            <span>استلم +{status.rewardCoins.toLocaleString()} عملة الآن</span>
          </button>
        ) : (
          <div className="w-full min-h-[44px] rounded-xl bg-slate-900/80 border border-slate-800 text-xs font-semibold text-emerald-300 flex items-center justify-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>تم استلام مكافأة اليوم — ارجع غداً للمزيد!</span>
          </div>
        )}
      </div>
    </div>
  );
};
