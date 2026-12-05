import React from 'react';
import { useAuth } from '../../context/AuthContext';

interface CalmBottomNavProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  onNewBillClick: () => void;
}

export const CalmBottomNav: React.FC<CalmBottomNavProps> = React.memo(({
  currentTab,
  onTabChange,
  onNewBillClick,
}) => {
  const { isSalesOperator } = useAuth();

  if (isSalesOperator) {
    return (
      <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-cm-surface/95 backdrop-blur-md border-t border-cm-border z-40 px-4 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] shadow-cm-sheet select-none">
        <div className="grid grid-cols-2 gap-3 items-center max-w-md mx-auto">
          <button
            type="button"
            onClick={onNewBillClick}
            className={`vm-pressable flex items-center justify-center gap-1.5 py-2 rounded-cm-input text-xs transition ${
              currentTab === 'pos'
                ? 'bg-cm-primary text-white font-bold shadow-xs'
                : 'text-cm-text-muted hover:text-cm-text border border-cm-border bg-cm-surface-subtle'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">point_of_sale</span>
            <span>New Sale</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange('operator_sales')}
            className={`vm-pressable flex items-center justify-center gap-1.5 py-2 rounded-cm-input text-xs transition ${
              currentTab === 'operator_sales'
                ? 'bg-cm-primary text-white font-bold shadow-xs'
                : 'text-cm-text-muted hover:text-cm-text border border-cm-border bg-cm-surface-subtle'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">today</span>
            <span>Today&apos;s Sales</span>
          </button>
        </div>
      </nav>
    );
  }

  return (
    <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-cm-surface/95 backdrop-blur-md border-t border-cm-border z-40 px-1 sm:px-2 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] shadow-cm-sheet select-none">
      <div className="grid grid-cols-7 items-center max-w-lg mx-auto">
        {/* Left 3 Items */}
        <button
          type="button"
          onClick={() => onTabChange('dashboard')}
          className={`vm-pressable min-w-0 flex flex-col items-center justify-center gap-0.5 py-1 transition ${
            currentTab === 'dashboard' ? 'text-cm-text font-bold' : 'text-cm-text-muted hover:text-cm-text'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">dashboard</span>
          <span className="text-[9px] sm:text-[10px] w-full text-center truncate px-0.5">Overview</span>
        </button>

        <button
          type="button"
          onClick={() => onTabChange('register')}
          className={`vm-pressable min-w-0 flex flex-col items-center justify-center gap-0.5 py-1 transition ${
            currentTab === 'register' ? 'text-cm-text font-bold' : 'text-cm-text-muted hover:text-cm-text'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">receipt_long</span>
          <span className="text-[9px] sm:text-[10px] w-full text-center truncate px-0.5">Register</span>
        </button>

        <button
          type="button"
          onClick={() => onTabChange('customers')}
          className={`vm-pressable min-w-0 flex flex-col items-center justify-center gap-0.5 py-1 transition ${
            currentTab === 'customers' ? 'text-cm-text font-bold' : 'text-cm-text-muted hover:text-cm-text'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">group</span>
          <span className="text-[9px] sm:text-[10px] w-full text-center truncate px-0.5">Customers</span>
        </button>

        {/* Exact Center Prominent New Bill (+) Action */}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onNewBillClick}
            className="-mt-5 w-11 h-11 rounded-full bg-cm-primary hover:bg-cm-primary-hover active:scale-95 text-white shadow-lg ring-4 ring-cm-surface flex items-center justify-center transition shrink-0"
            title="Create New Bill (F2)"
            aria-label="Create New Bill"
          >
            <span className="material-symbols-outlined text-[22px]">add</span>
          </button>
        </div>

        {/* Right 3 Items */}
        <button
          type="button"
          onClick={() => onTabChange('khata')}
          className={`vm-pressable min-w-0 flex flex-col items-center justify-center gap-0.5 py-1 transition ${
            currentTab === 'khata' ? 'text-cm-badge-critical-text font-bold' : 'text-cm-text-muted hover:text-cm-text'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">menu_book</span>
          <span className="text-[9px] sm:text-[10px] w-full text-center truncate px-0.5">Credit</span>
        </button>

        <button
          type="button"
          onClick={() => onTabChange('products')}
          className={`vm-pressable min-w-0 flex flex-col items-center justify-center gap-0.5 py-1 transition ${
            currentTab === 'products' ? 'text-cm-text font-bold' : 'text-cm-text-muted hover:text-cm-text'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">inventory_2</span>
          <span className="text-[9px] sm:text-[10px] w-full text-center truncate px-0.5">Products</span>
        </button>

        <button
          type="button"
          onClick={() => onTabChange('settings')}
          className={`vm-pressable min-w-0 flex flex-col items-center justify-center gap-0.5 py-1 transition ${
            currentTab === 'settings' || currentTab === 'users' ? 'text-cm-text font-bold' : 'text-cm-text-muted hover:text-cm-text'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">settings</span>
          <span className="text-[9px] sm:text-[10px] w-full text-center truncate px-0.5">Settings</span>
        </button>
      </div>
    </nav>
  );
});
