import { useCallback, useEffect, useRef, useState } from 'react';

interface VersionManifest {
  buildId?: string | null;
  serverBootId?: string | null;
}

const CURRENT_BUILD_ID =
  typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : '';

export function useAppUpdate(accountKey: string) {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const checkingRef = useRef(false);
  const baselineBootIdRef = useRef<string | null>(null);

  const checkForUpdates = useCallback(async () => {
    if (typeof window === 'undefined' || checkingRef.current || updateAvailable) {
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }

    checkingRef.current = true;
    try {
      // 1. Check Service Worker waiting / updatefound in production
      if (import.meta.env.PROD && 'serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration('/');
          if (reg) {
            if (reg.waiting && navigator.serviceWorker.controller) {
              setUpdateAvailable(true);
              return;
            }
            await reg.update().catch(() => {});
            if (reg.waiting && navigator.serviceWorker.controller) {
              setUpdateAvailable(true);
              return;
            }
          }
        } catch {
          // ignore SW check errors
        }
      }

      // 2. Check static build manifest (/version.json) in production builds
      if (import.meta.env.PROD && CURRENT_BUILD_ID) {
        try {
          const res = await fetch(`/version.json?t=${Date.now()}`, {
            method: 'GET',
            cache: 'no-store',
          });
          if (res.ok) {
            const ct = res.headers.get('content-type') || '';
            if (ct.includes('application/json')) {
              const data = (await res.json()) as VersionManifest;
              if (
                typeof data?.buildId === 'string' &&
                data.buildId.length > 0 &&
                data.buildId !== CURRENT_BUILD_ID
              ) {
                setUpdateAvailable(true);
                return;
              }
            }
          }
        } catch {
          // ignore offline/network errors
        }
      }

      // 3. Check Express backend version endpoint (/api/app-version) when available
      try {
        const res = await fetch(`/api/app-version?t=${Date.now()}`, {
          method: 'GET',
          cache: 'no-store',
        });
        if (res.ok) {
          const ct = res.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            const data = (await res.json()) as VersionManifest;
            if (
              import.meta.env.PROD &&
              CURRENT_BUILD_ID &&
              typeof data?.buildId === 'string' &&
              data.buildId.length > 0 &&
              data.buildId !== CURRENT_BUILD_ID
            ) {
              setUpdateAvailable(true);
              return;
            }
            if (typeof data?.serverBootId === 'string' && data.serverBootId.length > 0) {
              if (baselineBootIdRef.current === null) {
                baselineBootIdRef.current = data.serverBootId;
              } else if (data.serverBootId !== baselineBootIdRef.current) {
                setUpdateAvailable(true);
                return;
              }
            }
          }
        }
      } catch {
        // ignore if static-only deployment without /api/app-version
      }
    } finally {
      checkingRef.current = false;
    }
  }, [updateAvailable]);

  // Listen to live Service Worker updatefound transitions
  useEffect(() => {
    if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    let cancelled = false;
    let cleanupRegListener: (() => void) | null = null;

    navigator.serviceWorker
      .getRegistration('/')
      .then((reg) => {
        if (cancelled || !reg) return;

        if (reg.waiting && navigator.serviceWorker.controller) {
          setUpdateAvailable(true);
        }

        const watchInstalling = (worker: ServiceWorker | null) => {
          if (!worker) return;
          const onStateChange = () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              setUpdateAvailable(true);
            }
          };
          worker.addEventListener('statechange', onStateChange);
        };

        watchInstalling(reg.installing);

        const onUpdateFound = () => {
          watchInstalling(reg.installing);
        };
        reg.addEventListener('updatefound', onUpdateFound);
        cleanupRegListener = () => {
          reg.removeEventListener('updatefound', onUpdateFound);
        };
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      cleanupRegListener?.();
    };
  }, []);

  // Re-check when entering/switching any account, returning to the tab, or periodically
  useEffect(() => {
    void checkForUpdates();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdates();
      }
    };
    const onFocus = () => {
      void checkForUpdates();
    };
    const onOnline = () => {
      void checkForUpdates();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    const interval = window.setInterval(() => {
      void checkForUpdates();
    }, 45_000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      window.clearInterval(interval);
    };
  }, [accountKey, checkForUpdates]);

  const applyUpdate = useCallback(async () => {
    if (isUpdating) return;
    setIsUpdating(true);

    try {
      // Clear ONLY static Cache Storage entries so fresh assets load immediately.
      // Never touch localStorage, sessionStorage, or IndexedDB user/account data.
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }

      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/').catch(() => undefined);
        if (reg?.waiting) {
          await new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              navigator.serviceWorker.removeEventListener('controllerchange', finish);
              resolve();
            };
            navigator.serviceWorker.addEventListener('controllerchange', finish);
            window.setTimeout(finish, 1200);
            reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
          });
        } else if (reg) {
          await reg.update().catch(() => {});
        }
      }

      // Refresh browser HTTP cache for the entry document before reloading
      await fetch(window.location.pathname + window.location.search, {
        cache: 'reload',
      }).catch(() => {});
    } catch {
      // proceed to reload cleanly
    }

    window.location.reload();
  }, [isUpdating]);

  return {
    updateAvailable,
    isUpdating,
    applyUpdate,
  };
}
