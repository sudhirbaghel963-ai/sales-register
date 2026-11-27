import React from 'react';
import { useAuth } from '../../context/AuthContext';

interface CalmBottomNavProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  onNewBillClick: () => void;
}

export const CalmBottomNav: React.FC<CalmBottomNavProps> = ({
  currentTab,
  onTabChange,
  onNewBillClick,
}) => {
  const { isAdmin } = useAuth();

  return (
    <nav className="lg:hidden fixed bottom-0 inset-x-0 bg-cm-surface border-t border-cm-border z-40 px-2 py-1 shadow-cm-sheet select-none">
      <div className="flex items-center justify-around max-w-lg mx-auto">
        <button
          onClick={() => onTabChange('dashboard')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] transition ${
            currentTab === 'dashboard' ? 'text-cm-text font-bold' : 'text-cm-text-muted'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">dashboard</span>
          <span>Overview</span>
        </button>

        <button
          onClick={() => onTabChange('register')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] transition ${
            currentTab === 'register' ? 'text-cm-text font-bold' : 'text-cm-text-muted'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">receipt_long</span>
          <span>Register</span>
        </button>

        {/* Center Prominent New Bill Action */}
        <button
          onClick={onNewBillClick}
          className="flex flex-col items-center justify-center -mt-4 w-11 h-11 rounded-full bg-cm-primary hover:bg-cm-primary-hover active:scale-95 text-white shadow-md transition"
        >
          <span className="material-symbols-outlined text-[22px]">add</span>
        </button>

        <button
          onClick={() => onTabChange('customers')}
          className={`flex flex-col items-center gap-0.5 px-1.5 py-1 text-[10px] transition ${
            currentTab === 'customers' ? 'text-cm-text font-bold' : 'text-cm-text-muted'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">group</span>
          <span>Customers</span>
        </button>

        <button
          onClick={() => onTabChange('khata')}
          className={`flex flex-col items-center gap-0.5 px-1.5 py-1 text-[10px] transition ${
            currentTab === 'khata' ? 'text-cm-badge-critical-text font-bold' : 'text-cm-text-muted'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">menu_book</span>
          <span>Udhaar</span>
        </button>

        <button
          onClick={() => onTabChange('products')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] transition ${
            currentTab === 'products' ? 'text-cm-text font-bold' : 'text-cm-text-muted'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">inventory_2</span>
          <span>Products</span>
        </button>

        <button
          onClick={() => onTabChange(isAdmin ? 'settings' : 'settings')}
          className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] transition ${
            currentTab === 'settings' || currentTab === 'users' ? 'text-cm-text font-bold' : 'text-cm-text-muted'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">settings</span>
          <span>Settings</span>
        </button>
      </div>
    </nav>
  );
};
