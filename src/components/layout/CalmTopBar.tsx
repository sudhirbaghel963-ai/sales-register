import React, { useState, useEffect, lazy, Suspense } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getShopSettings, subscribeCacheInvalidation } from '../../lib/appCache';
import { DEFAULT_BUSINESS_NAME } from '../../types';

const UserManagementModal = lazy(() =>
  import('../auth/UserManagementModal').then((m) => ({ default: m.UserManagementModal }))
);

interface CalmTopBarProps {
  onNewBillClick: () => void;
}

export const CalmTopBar: React.FC<CalmTopBarProps> = React.memo(({ onNewBillClick }) => {
  const { profile, isAdmin, isSalesOperator, signOut } = useAuth();
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [searchVal, setSearchVal] = useState('');
  const [businessName, setBusinessName] = useState<string>(DEFAULT_BUSINESS_NAME);

  useEffect(() => {
    let active = true;
    const loadBrand = (force = false) => {
      getShopSettings(force)
        .then((settings) => {
          if (!active) return;
          const resolved = settings?.shop_name?.trim() || DEFAULT_BUSINESS_NAME;
          setBusinessName(resolved);
          document.title = `${resolved} — Sales Register & Digital Ledger`;
        })
        .catch(() => {});
    };

    loadBrand(false);
    const unsub = subscribeCacheInvalidation((scopes) => {
      if (scopes.has('settings') || scopes.has('all')) {
        loadBrand(true);
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  return (
    <>
      <header className="h-12 sm:h-[52px] bg-cm-surface border-b border-cm-border px-3 sm:px-6 flex items-center justify-between sticky top-0 z-30 select-none overflow-x-hidden">
        {/* Brand & Store Status */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink">
          <img
            src="/logo.png"
            alt={businessName}
            width={28}
            height={28}
            decoding="async"
            className="w-7 h-7 rounded-cm-input object-contain bg-[#FEF6EB] shadow-cm-subtle shrink-0 border border-cm-border"
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-cm-text leading-tight flex items-center gap-1.5 truncate">
              <span className="truncate">{businessName}</span>
              <span className="w-1.5 h-1.5 rounded-full bg-cm-badge-paid-text shrink-0" title="Online Live Sync Active"></span>
              {isSalesOperator && (
                <span className="hidden xs:inline-block text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 border border-amber-200 uppercase tracking-wider shrink-0">
                  Sales Operator
                </span>
              )}
            </div>
            <div className="text-[9px] sm:text-[10px] text-cm-text-muted leading-none hidden xs:block truncate">
              {isSalesOperator ? 'POS Counter Terminal' : 'Sales Register & Ledger'}
            </div>
          </div>
        </div>

        {/* Minimal Calm Search Input - Hidden for Sales Operator & narrow mobile */}
        {!isSalesOperator && (
          <div className="hidden md:block flex-1 max-w-md mx-4 lg:mx-8">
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
        )}

        {/* Actions & Profile */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={onNewBillClick}
            type="button"
            className="hidden sm:flex h-8 px-3.5 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.98] text-white text-xs font-semibold rounded-cm-input transition items-center gap-1.5 shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            <span>New Bill</span>
            <span className="text-[10px] text-zinc-400 font-mono hidden md:inline">F2</span>
          </button>

          {isAdmin && (
            <button
              onClick={() => setIsUserModalOpen(true)}
              title="Admin User Management"
              className="h-7 w-7 sm:h-8 sm:w-auto sm:px-2 rounded-cm-input text-cm-text-muted hover:text-cm-text hover:bg-cm-surface-hover transition border border-transparent hover:border-cm-border flex items-center justify-center gap-1 text-xs"
            >
              <span className="material-symbols-outlined text-[17px]">manage_accounts</span>
              <span className="hidden lg:inline text-[11px]">Users</span>
            </button>
          )}

          <div className="flex items-center gap-1 sm:gap-1.5 pl-1.5 sm:pl-2 border-l border-cm-border">
            <div
              title={`Logged in as ${profile?.full_name || profile?.username}`}
              className="w-6 h-6 sm:w-7 sm:h-7 rounded-cm-input bg-cm-surface-subtle text-cm-text border border-cm-border flex items-center justify-center font-bold text-[9px] sm:text-[10px] uppercase shrink-0"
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

      {isUserModalOpen && (
        <Suspense fallback={null}>
          <UserManagementModal isOpen={isUserModalOpen} onClose={() => setIsUserModalOpen(false)} />
        </Suspense>
      )}
    </>
  );
});
