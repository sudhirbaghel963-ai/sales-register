import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { UserManagementModal } from '../auth/UserManagementModal';

interface CalmTopBarProps {
  onNewBillClick: () => void;
}

export const CalmTopBar: React.FC<CalmTopBarProps> = ({ onNewBillClick }) => {
  const { profile, isAdmin, signOut } = useAuth();
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [searchVal, setSearchVal] = useState('');

  return (
    <>
      <header className="h-[52px] bg-cm-surface border-b border-cm-border px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30 select-none">
        {/* Brand & Store Status */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-cm-input bg-cm-primary text-white flex items-center justify-center font-bold text-xs">
              <span className="material-symbols-outlined text-[16px]">storefront</span>
            </div>
            <div>
              <div className="text-xs font-semibold text-cm-text leading-tight flex items-center gap-1.5">
                Apex Trading Co.
                <span className="w-1.5 h-1.5 rounded-full bg-cm-badge-paid-text inline-block"></span>
              </div>
              <div className="text-[10px] text-cm-text-muted leading-none">Sales Register &amp; Khata</div>
            </div>
          </div>
        </div>

        {/* Minimal Calm Search Input */}
        <div className="flex-1 max-w-md mx-3 sm:mx-8">
          <div className="relative">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-cm-text-disabled text-[16px]">
              search
            </span>
            <input
              type="text"
              value={searchVal}
              onChange={(e) => setSearchVal(e.target.value)}
              placeholder="Search bills, customers, items..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text placeholder:text-cm-text-disabled focus:outline-none transition"
            />
          </div>
        </div>

        {/* Actions & Profile */}
        <div className="flex items-center gap-2">
          <button
            onClick={onNewBillClick}
            type="button"
            className="h-8 px-3.5 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.98] text-white text-xs font-semibold rounded-cm-input transition flex items-center gap-1.5 shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            <span className="hidden sm:inline">New Bill</span>
            <span className="text-[10px] text-zinc-400 font-mono hidden md:inline">F2</span>
          </button>

          {isAdmin && (
            <button
              onClick={() => setIsUserModalOpen(true)}
              title="Admin User Management"
              className="h-8 px-2 rounded-cm-input text-cm-text-muted hover:text-cm-text hover:bg-cm-surface-hover transition border border-transparent hover:border-cm-border flex items-center gap-1 text-xs"
            >
              <span className="material-symbols-outlined text-[17px]">manage_accounts</span>
              <span className="hidden lg:inline text-[11px]">Users</span>
            </button>
          )}

          <div className="flex items-center gap-1.5 pl-2 border-l border-cm-border">
            <div
              title={`Logged in as ${profile?.full_name || profile?.username}`}
              className="w-7 h-7 rounded-cm-input bg-cm-surface-subtle text-cm-text border border-cm-border flex items-center justify-center font-bold text-[10px] uppercase"
            >
              {profile?.username?.substring(0, 2) || 'SU'}
            </div>
            <button
              onClick={() => signOut()}
              title="Logout"
              className="p-1 text-cm-text-muted hover:text-cm-critical-btn hover:bg-cm-badge-critical-bg rounded-cm-input transition"
            >
              <span className="material-symbols-outlined text-[17px]">logout</span>
            </button>
          </div>
        </div>
      </header>

      <UserManagementModal isOpen={isUserModalOpen} onClose={() => setIsUserModalOpen(false)} />
    </>
  );
};
