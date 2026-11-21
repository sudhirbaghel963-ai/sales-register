import React, { useState, useEffect } from 'react';

export const OfflineWarningBanner: React.FC = () => {
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) {
    return null;
  }

  return (
    <div className="bg-red-600 text-white text-xs px-4 py-2.5 flex items-center justify-center gap-2 shadow-md print:hidden font-medium z-50">
      <span className="material-symbols-outlined text-[18px]">wifi_off</span>
      <span>
        <strong>You are offline:</strong> Internet connection is required to record bills, collect payments, and sync financial records.
      </span>
    </div>
  );
};
