import React, { useState } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';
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
        aria-label="تثبيت التطبيق"
        className="min-h-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl gold-button text-xs sm:text-sm flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span dir="rtl">تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="تثبيت التطبيق"
          className="min-h-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl border border-amber-400/35 bg-amber-500/10 text-amber-200 text-xs sm:text-sm font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-amber-500/20 transition cursor-pointer"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span dir="rtl">تثبيت التطبيق</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="glass-panel rounded-2xl w-full max-w-sm p-5 text-slate-100" dir="rtl">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-display text-lg font-bold text-amber-200 flex items-center gap-2">
                  <Share className="w-4 h-4 text-amber-300" />
                  <span>تثبيت التطبيق على iPhone / iPad</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-slate-200 leading-relaxed bg-slate-900/80 border border-amber-400/25 rounded-xl p-3.5">
                اضغط على زر المشاركة (Share) ثم اختر إضافة إلى الشاشة الرئيسية (Add to Home Screen)
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full min-h-[44px] rounded-xl gold-button text-sm cursor-pointer"
              >
                حسناً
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
