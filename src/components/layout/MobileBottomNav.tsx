import React from 'react';

interface MobileBottomNavProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  onNewBillClick: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentTab,
  onTabChange,
  onNewBillClick,
}) => {
  return (
    <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-polaris-surface border-t border-polaris-border z-40 px-3 py-1 shadow-[0_-2px_6px_rgba(0,0,0,0.05)] select-none">
      <div className="flex items-center justify-around max-w-md mx-auto">
        <button
          onClick={() => onTabChange('dashboard')}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-medium transition ${
            currentTab === 'dashboard' ? 'text-polaris-text font-bold' : 'text-polaris-text-subdued'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]">home</span>
          <span>Home</span>
        </button>

        <button
          onClick={() => onTabChange('register')}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-medium transition ${
            currentTab === 'register' ? 'text-polaris-text font-bold' : 'text-polaris-text-subdued'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]">receipt_long</span>
          <span>Orders</span>
        </button>

        {/* Center Prominent New Bill Action */}
        <button
          onClick={onNewBillClick}
          className="flex flex-col items-center justify-center -mt-4 w-12 h-12 rounded-full bg-polaris-emerald hover:bg-polaris-emerald-hover text-white shadow-lg active:scale-95 transition"
        >
          <span className="material-symbols-outlined text-[24px]">add</span>
        </button>

        <button
          onClick={() => onTabChange('khata')}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-medium transition ${
            currentTab === 'khata' ? 'text-polaris-critical font-bold' : 'text-polaris-text-subdued'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]">group</span>
          <span>Credit</span>
        </button>

        <button
          onClick={() => onTabChange('settings')}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-medium transition ${
            currentTab === 'settings' ? 'text-polaris-text font-bold' : 'text-polaris-text-subdued'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]">more_horiz</span>
          <span>More</span>
        </button>
      </div>
    </nav>
  );
};
