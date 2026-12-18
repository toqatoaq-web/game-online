import React from 'react';
import { RefreshCw } from 'lucide-react';
import { soundEngine } from '../utils/soundEngine';

interface Props {
  isOpen: boolean;
  isUpdating: boolean;
  onUpdateNow: () => void;
}

export const AppUpdateModal: React.FC<Props> = ({
  isOpen,
  isUpdating,
  onUpdateNow,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-title"
    >
      <div className="glass-panel rounded-2xl w-full max-w-xs p-6 text-center border border-amber-400/40 shadow-2xl flex flex-col items-center gap-4">
        <div className="w-12 h-12 rounded-full bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.25)]">
          <RefreshCw className={`w-6 h-6 ${isUpdating ? 'animate-spin' : ''}`} />
        </div>

        <h2
          id="app-update-title"
          className="font-display text-xl font-bold text-amber-100"
        >
          يوجد تحديث
        </h2>

        <button
          type="button"
          disabled={isUpdating}
          onClick={() => {
            soundEngine.uiClick();
            onUpdateNow();
          }}
          className="w-full min-h-[46px] px-5 py-2.5 rounded-xl gold-button text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-wait"
        >
          <span>{isUpdating ? 'جاري التحديث...' : 'حدث الآن'}</span>
        </button>
      </div>
    </div>
  );
};
