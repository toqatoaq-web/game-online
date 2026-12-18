import React, { useEffect, useState } from 'react';
import { RefreshCw, Trophy, X } from 'lucide-react';
import {
  LeaderboardEntry,
  fetchTopPlayersLeaderboard,
} from '../services/playerProfileService';
import { soundEngine } from '../utils/soundEngine';
import { PlayerAvatar } from './PlayerAvatar';

interface Props {
  isOpen: boolean;
  currentPlayerId: string;
  onClose: () => void;
}

export const LeaderboardModal: React.FC<Props> = ({
  isOpen,
  currentPlayerId,
  onClose,
}) => {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const loadBoard = async () => {
    setLoading(true);
    const list = await fetchTopPlayersLeaderboard(20);
    setEntries(list);
    setLoading(false);
  };

  useEffect(() => {
    if (isOpen) {
      void loadBoard();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const getRankBadge = (idx: number) => {
    if (idx === 0) return '🥇';
    if (idx === 1) return '🥈';
    if (idx === 2) return '🥉';
    return `#${idx + 1}`;
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="glass-panel rounded-2xl w-full max-w-md max-h-[88dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-amber-400/15 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
              <Trophy className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-amber-100 truncate">
                لوحة المتصدرين · Top 20
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                أفضل ٢٠ لاعباً حسب نقاط الخبرة (XP)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                soundEngine.uiClick();
                void loadBoard();
              }}
              aria-label="Refresh Leaderboard"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-amber-200 hover:bg-white/5 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-amber-300' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-3 sm:p-4 space-y-2 overflow-y-auto custom-scroll flex-1">
          {loading && entries.length === 0 ? (
            <div className="text-center text-xs text-slate-400 py-10">
              جاري تحميل قائمة المتصدرين...
            </div>
          ) : entries.length === 0 ? (
            <div className="text-center text-xs text-slate-400 py-10">
              لا توجد بيانات متصدرين بعد — ابدأ أول مباراة لك!
            </div>
          ) : (
            entries.map((entry, idx) => {
              const isMe = entry.playerId === currentPlayerId;
              return (
                <div
                  key={entry.playerId}
                  className={`rounded-xl px-3 py-2.5 border flex items-center justify-between gap-2.5 transition ${
                    isMe
                      ? 'bg-amber-500/20 border-amber-400/75 shadow-[0_0_16px_rgba(251,191,36,0.2)]'
                      : 'bg-slate-900/75 border-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-8 text-center font-mono-tabular font-bold shrink-0 ${
                        idx < 3 ? 'text-lg leading-none' : 'text-xs text-slate-400'
                      }`}
                    >
                      {getRankBadge(idx)}
                    </span>
                    <PlayerAvatar
                      avatar={entry.avatar}
                      fallbackText={entry.nickname}
                      size="md"
                      showGoldBorder
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                          {entry.nickname}
                        </span>
                        {isMe && (
                          <span className="text-[10px] font-bold text-amber-300 shrink-0">
                            (أنت)
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] sm:text-[11px] font-mono-tabular text-slate-400">
                        Lv.{entry.level} · {entry.xp} XP
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-mono-tabular text-xs sm:text-sm font-bold text-emerald-300">
                      {entry.totalWins} فوز
                    </div>
                    <div className="font-mono-tabular text-[10px] text-amber-300">
                      {entry.coins} 🪙
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
