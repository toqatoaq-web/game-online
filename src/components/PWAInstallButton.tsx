import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="min-h-[44px] px-3.5 py-2 rounded-xl gold-button text-xs sm:text-sm flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-4 h-4" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[44px] px-3.5 py-2 rounded-xl border border-amber-400/35 bg-amber-500/10 text-amber-200 text-xs sm:text-sm font-medium flex items-center gap-2 whitespace-nowrap shrink-0 hover:bg-amber-500/20 transition cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Install App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="glass-panel rounded-2xl w-full max-w-sm p-6 text-slate-100">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-display text-lg font-bold text-amber-200">
                  Install Majlis Royale
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-slate-300 leading-relaxed space-y-2">
                <span className="block">1. Tap the <strong>Share</strong> icon in the Safari toolbar.</span>
                <span className="block">2. Scroll down and select <strong>Add to Home Screen</strong>.</span>
                <span className="block">3. Launch anytime for full-screen offline AI play.</span>
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="fixed z-50 flex items-center gap-2 rounded-xl bg-amber-600/95 border border-amber-300/40 px-3 py-2 text-xs font-medium text-white shadow-xl backdrop-blur-md pointer-events-none"
      style={{
        bottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))',
        left: 'calc(0.75rem + env(safe-area-inset-left, 0px))',
      }}
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — AI &amp; Pass-and-Play Ready</span>
    </div>
  );
};
