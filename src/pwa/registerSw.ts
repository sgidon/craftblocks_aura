export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export interface PwaInstallController {
  canInstall: () => boolean;
  promptInstall: () => Promise<boolean>;
  onAvailabilityChange: (listener: (available: boolean) => void) => () => void;
}

/**
 * Registers the PWA Service Worker and manages the browser's beforeinstallprompt event
 * so the UI can show an explicit "Install App" button when installation is available.
 */
export function initPwa(): PwaInstallController {
  let deferredPrompt: BeforeInstallPromptEvent | null = null;
  const listeners = new Set<(available: boolean) => void>();

  const notify = (available: boolean): void => {
    for (const listener of listeners) {
      listener(available);
    }
  };

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true);

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      if (isStandalone) return;
      deferredPrompt = event as BeforeInstallPromptEvent;
      notify(true);
    });

    window.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      notify(false);
    });
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
    });
  }

  return {
    canInstall: () => deferredPrompt !== null,
    promptInstall: async () => {
      if (!deferredPrompt) return false;
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      notify(false);

      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      return choice.outcome === 'accepted';
    },
    onAvailabilityChange: (listener) => {
      listeners.add(listener);
      listener(deferredPrompt !== null);
      return () => listeners.delete(listener);
    },
  };
}
