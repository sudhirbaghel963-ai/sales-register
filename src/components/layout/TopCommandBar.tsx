import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { UserManagementModal } from '../auth/UserManagementModal';
import { DEFAULT_BUSINESS_NAME } from '../../types';

interface TopCommandBarProps {
  onNewBillClick: () => void;
}

export const TopCommandBar: React.FC<TopCommandBarProps> = ({ onNewBillClick }) => {
  const { profile, isAdmin, signOut } = useAuth();
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  return (
    <>
      <header className="h-14 bg-polaris-nav-bg text-white px-3 sm:px-4 flex items-center justify-between sticky top-0 z-40 border-b border-polaris-nav-border select-none">
        {/* Left: Shopify-Style Store Switcher */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-polaris-nav-hover transition cursor-pointer">
            <img
              src="/logo.png"
              alt={DEFAULT_BUSINESS_NAME}
              className="w-6 h-6 rounded object-contain bg-[#FEF6EB] shadow-sm border border-polaris-nav-border"
            />
            <div className="hidden sm:block text-left">
              <div className="text-xs font-semibold tracking-tight leading-tight flex items-center gap-1">
                {DEFAULT_BUSINESS_NAME}
                <span className="material-symbols-outlined text-[14px] text-zinc-400">unfold_more</span>
              </div>
              <div className="text-[10px] text-zinc-400 leading-none">Sales &amp; Ledger</div>
            </div>
          </div>
        </div>

        {/* Center: Global Omnibar Search (Shopify Ctrl+K) */}
        <div className="flex-1 max-w-lg mx-2 sm:mx-6">
          <div className="relative">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400 text-[16px]">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bills, customers, ledger... (Ctrl+K)"
              className="w-full bg-[#2B2B2B] hover:bg-[#323232] focus:bg-[#202020] text-xs text-zinc-100 placeholder:text-zinc-400 pl-8 pr-12 py-1.5 rounded-lg border border-[#3E3E3E] focus:border-zinc-400 focus:outline-none transition shadow-inner"
            />
            <div className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 items-center gap-0.5 text-[10px] font-mono text-zinc-400 px-1.5 py-0.5 bg-[#1F1F1F] rounded border border-[#3A3A3A]">
              Ctrl K
            </div>
          </div>
        </div>

        {/* Right: Quick Actions & Profile */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* New Bill Primary CTA */}
          <button
            onClick={onNewBillClick}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-polaris-emerald hover:bg-polaris-emerald-hover active:scale-[0.98] text-white text-xs font-semibold rounded-lg shadow-sm transition"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            <span className="hidden sm:inline">New Bill</span>
            <span className="text-[10px] text-emerald-200 font-mono hidden md:inline">(F2)</span>
          </button>

          {/* Admin User Management Shortcut */}
          {isAdmin && (
            <button
              onClick={() => setIsUserModalOpen(true)}
              title="Admin User Management"
              className="p-1.5 rounded-lg text-zinc-300 hover:text-white hover:bg-polaris-nav-hover transition"
            >
              <span className="material-symbols-outlined text-[18px]">manage_accounts</span>
            </button>
          )}

          {/* User Account Avatar & Logout */}
          <div className="flex items-center gap-1 pl-1 border-l border-polaris-nav-border">
            <div
              title={`Logged in as ${profile?.full_name || profile?.username}`}
              className="w-7 h-7 rounded-full bg-zinc-700 text-white flex items-center justify-center font-bold text-[11px] uppercase border border-zinc-600"
            >
              {profile?.username?.substring(0, 2) || 'SU'}
            </div>
            <button
              onClick={() => signOut()}
              title="Sign out of store"
              className="p-1 text-zinc-400 hover:text-red-400 hover:bg-polaris-nav-hover rounded transition"
            >
              <span className="material-symbols-outlined text-[18px]">logout</span>
            </button>
          </div>
        </div>
      </header>

      <UserManagementModal isOpen={isUserModalOpen} onClose={() => setIsUserModalOpen(false)} />
    </>
  );
};
