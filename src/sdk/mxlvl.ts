import type { MxlvlContext, MxlvlRunEndProps } from '../sdk';

const RELOAD_GUARD_KEY = 'slider_fighter_reloaded_version';
const VERSION_POLL_INTERVAL_MS = 60_000;

export const GAME_SLUG = 'slider-fighter';

let updateCheckStarted = false;

export function getAppVersion(): string {
  return typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
}

export function sdkReady(meta?: Record<string, string | number | boolean>): void {
  window.MXLVL?.ready({
    load_ms: Math.round(performance.now()),
    version: getAppVersion(),
    ...meta,
  });
}

export function sdkRunStart(props?: Record<string, string | number | boolean>): void {
  window.MXLVL?.runStart({
    mode: 'standard',
    difficulty: 'normal',
    ...props,
  });
}

export function sdkScore(val: number, props?: Record<string, string | number | boolean>): void {
  window.MXLVL?.score(Math.floor(val), { unit: 'pts', ...props });
}

export function sdkMilestone(id: string, props?: Record<string, string | number | boolean>): void {
  window.MXLVL?.milestone(id, props);
}

export function sdkDeath(props?: Record<string, string | number | boolean>): void {
  window.MXLVL?.death(props);
}

export function sdkRunEnd(props?: MxlvlRunEndProps): void {
  window.MXLVL?.runEnd(props);
}

export function sdkOnMute(cb: (muted: boolean) => void): () => void {
  const unsub = window.MXLVL?.onMute(cb);
  return typeof unsub === 'function' ? unsub : () => {};
}

export function sdkOnPause(cb: (paused: boolean) => void): () => void {
  const unsub = window.MXLVL?.onPause(cb);
  return typeof unsub === 'function' ? unsub : () => {};
}

export function sdkGetContext(): MxlvlContext {
  return (
    window.MXLVL?.getContext() ?? {
      embedded: false,
      game: GAME_SLUG,
      muted: false,
      paused: false,
    }
  );
}

export function isEmbeddedInMxlvl(): boolean {
  return sdkGetContext().embedded;
}

/**
 * Checks `./version.json` on load, visibilitychange, iOS bfcache pageshow, and
 * periodically (when not mid-run, if `canReload` returns true). Reloads at most
 * once per remote version via sessionStorage guard.
 */
export function startAutoUpdateCheck(canReload: () => boolean = () => true): void {
  if (updateCheckStarted) return;
  updateCheckStarted = true;

  let checking = false;

  const checkForUpdate = async (): Promise<void> => {
    if (checking) return;
    if (!canReload()) return;
    checking = true;
    try {
      const response = await fetch(`./version.json?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!response.ok) return;

      const data = (await response.json()) as { version?: unknown };
      const latestVersion = typeof data.version === 'string' ? data.version : '';
      const currentVersion = getAppVersion();
      if (!latestVersion || latestVersion === currentVersion) return;

      try {
        if (sessionStorage.getItem(RELOAD_GUARD_KEY) === latestVersion) {
          return;
        }
        sessionStorage.setItem(RELOAD_GUARD_KEY, latestVersion);
      } catch {
        // Ignore restricted storage errors
      }

      try {
        if ('caches' in window && window.caches) {
          const cacheKeys = await window.caches.keys();
          await Promise.all(cacheKeys.map((key) => window.caches.delete(key)));
        }
      } catch {
        // Ignore Cache Storage errors
      }

      try {
        if ('serviceWorker' in navigator && navigator.serviceWorker) {
          const registrations = await navigator.serviceWorker.getRegistrations();
          await Promise.all(registrations.map((reg) => reg.unregister()));
        }
      } catch {
        // Ignore Service Worker errors
      }

      window.location.reload();
    } catch {
      // Ignore offline/network errors
    } finally {
      checking = false;
    }
  };

  void checkForUpdate();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForUpdate();
    }
  });

  window.addEventListener('pageshow', (event: PageTransitionEvent) => {
    if (event.persisted) {
      void checkForUpdate();
    }
  });

  window.setInterval(() => {
    void checkForUpdate();
  }, VERSION_POLL_INTERVAL_MS);
}
