import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { UserManagementModal } from '../auth/UserManagementModal';
import { DEFAULT_BUSINESS_NAME } from '../../types';

interface HeaderProps {
  onNewBillClick: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onNewBillClick }) => {
  const { profile, isAdmin, signOut } = useAuth();
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);

  return (
    <>
      {/* Desktop Header */}
      <header className="hidden lg:flex h-16 px-8 bg-light-surface border-b border-border items-center justify-between sticky top-0 z-20 shadow-[0_1px_2px_0_rgba(15,23,42,0.03)]">
        {/* Search Bar */}
        <div className="flex items-center gap-3 w-96">
          <div className="relative w-full">
            <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-[18px]">
              search
            </span>
            <input
              type="text"
              placeholder="Search bills, customers, items... (Ctrl+K)"
              className="w-full pl-9 pr-4 py-1.5 text-xs bg-light-background border border-border rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition"
            />
          </div>
        </div>

        {/* Status, Date & Actions */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-xs font-medium text-text-muted border-r border-border pr-4">
            <span className="material-symbols-outlined text-sm">calendar_today</span>
            <span>Saturday, 21 Nov 2026</span>
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-success-subtle text-success-dark text-xs font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-success"></span>
            Online
          </div>

          <button
            onClick={onNewBillClick}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-primary hover:bg-primary-hover active:scale-[0.98] text-on-primary text-xs font-semibold rounded-lg shadow-sm transition"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            New Bill (F2)
          </button>
        </div>
      </header>

      {/* Mobile Header */}
      <header className="lg:hidden h-14 px-4 bg-light-surface border-b border-border flex items-center justify-between sticky top-0 z-30 shadow-[0_1px_2px_0_rgba(15,23,42,0.03)]">
        <div className="flex items-center gap-2">
          <img
            src="/logo.png"
            alt={DEFAULT_BUSINESS_NAME}
            className="w-7 h-7 rounded-lg object-contain bg-[#FEF6EB] shadow-sm border border-border"
          />
          <div>
            <span className="font-semibold text-text-primary text-xs leading-none block">
              {DEFAULT_BUSINESS_NAME}
            </span>
            <span className="text-[10px] text-text-muted flex items-center gap-1 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-success"></span>
              Online • Realtime
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isAdmin && (
            <button
              onClick={() => setIsUserModalOpen(true)}
              title="Admin User Management"
              className="p-1 text-text-muted hover:text-primary rounded"
            >
              <span className="material-symbols-outlined text-[18px]">manage_accounts</span>
            </button>
          )}

          <div
            title={`Logged in as ${profile?.username}`}
            className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-[10px] uppercase"
          >
            {profile?.username?.substring(0, 2) || 'US'}
          </div>

          <button
            onClick={() => signOut()}
            title="Logout"
            className="p-1 text-text-muted hover:text-danger rounded"
          >
            <span className="material-symbols-outlined text-[18px]">logout</span>
          </button>
        </div>
      </header>

      <UserManagementModal isOpen={isUserModalOpen} onClose={() => setIsUserModalOpen(false)} />
    </>
  );
};
