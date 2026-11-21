import React, { useState, useEffect } from 'react';

export const PWAInstallBanner: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstallable, setIsInstallable] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    // Check if already running in standalone mode (installed)
    const isStandaloneMode =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true;

    setIsStandalone(isStandaloneMode);

    // Check if previously dismissed in this session
    const dismissed = sessionStorage.getItem('pwa_install_dismissed');
    if (dismissed) {
      setIsDismissed(true);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setIsInstallable(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstallable(false);
    }
    setDeferredPrompt(null);
  };

  const handleDismiss = () => {
    setIsDismissed(true);
    sessionStorage.setItem('pwa_install_dismissed', 'true');
  };

  if (isStandalone || isDismissed || !isInstallable) {
    return null;
  }

  return (
    <div className="bg-primary text-white text-xs px-4 py-2.5 flex items-center justify-between shadow-md print:hidden">
      <div className="flex items-center gap-2">
        <span className="material-symbols-outlined text-[20px]">install_mobile</span>
        <span>
          <strong>Install Sales Register App</strong> for faster checkout and home screen access.
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={handleInstallClick}
          className="px-3 py-1 bg-white text-primary font-bold rounded-lg shadow-xs hover:bg-zinc-100 transition active:scale-95"
        >
          Install App
        </button>
        <button
          onClick={handleDismiss}
          className="p-1 hover:bg-primary-hover rounded text-white/80 hover:text-white"
        >
          <span className="material-symbols-outlined text-[16px]">close</span>
        </button>
      </div>
    </div>
  );
};
