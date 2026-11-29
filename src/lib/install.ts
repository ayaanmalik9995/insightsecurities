import { useSyncExternalStore } from 'react';
import { track } from './analytics';

/**
 * "Add to home screen" support.
 * - Android / desktop Chrome and Edge fire `beforeinstallprompt`; we keep that event and
 *   show our own "Add to home screen" button, which opens the browser's install dialog.
 * - iPhone Safari has no install event; there we show a short how-to instead.
 * Nothing is offered once the app is already running from the home screen.
 */
interface BIPEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BIPEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BIPEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    track('insights_app_installed');
    emit();
  });
}

const standalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

const isIosSafari = () =>
  typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);

export const IOS_INSTALL_EVENT = 'insights:ios-install';

function snapshot() {
  if (standalone()) return 'none';
  if (deferred) return 'native';
  if (isIosSafari()) return 'ios';
  return 'none';
}

export function useInstall() {
  const mode = useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    snapshot,
    () => 'none',
  ) as 'native' | 'ios' | 'none';
  return {
    canInstall: mode !== 'none',
    mode,
    prompt: async () => {
      track('insights_install_prompt', { mode });
      if (mode === 'native' && deferred) {
        await deferred.prompt();
        await deferred.userChoice.catch(() => undefined);
        deferred = null;
        emit();
      } else if (mode === 'ios') {
        window.dispatchEvent(new Event(IOS_INSTALL_EVENT));
      }
    },
  };
}
