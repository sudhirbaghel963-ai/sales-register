import React from 'react';
import { useAuth } from '../../context/AuthContext';

interface CalmSidebarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
}

export const CalmSidebar: React.FC<CalmSidebarProps> = React.memo(({ currentTab, onTabChange }) => {
  const { isAdmin, isSalesOperator } = useAuth();

  if (isSalesOperator) {
    const operatorNav = [
      { id: 'pos', label: 'New Sale', icon: 'point_of_sale', badge: 'F2' },
      { id: 'operator_sales', label: "Today's Sales", icon: 'today' },
    ];

    return (
      <aside className="hidden lg:flex w-[210px] min-h-[calc(100vh-52px)] bg-cm-surface border-r border-cm-border flex-col shrink-0 sticky top-[52px] select-none">
        <div className="flex-1 px-3 py-3 space-y-2 overflow-y-auto">
          <div className="px-2.5 pb-1 text-[10px] font-bold text-cm-text-disabled uppercase tracking-wider">
            Sales Operator
          </div>
          <div className="space-y-1">
            {operatorNav.map((item) => {
              const isActive = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onTabChange(item.id)}
                  className={`vm-pressable w-full flex items-center justify-between px-2.5 py-2 rounded-cm-input text-xs transition ${
                    isActive
                      ? 'bg-cm-surface-subtle text-cm-text font-semibold border border-cm-border'
                      : 'text-cm-text-muted hover:bg-cm-surface-hover hover:text-cm-text'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`material-symbols-outlined text-[18px] ${
                        isActive ? 'text-cm-text' : 'text-cm-text-muted'
                      }`}
                    >
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </div>
                  {item.badge && (
                    <span className="text-[9px] px-1.5 py-0.2 rounded-cm-pill font-semibold bg-cm-divider text-cm-text-muted">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-3 border-t border-cm-border text-[11px] text-cm-text-muted flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-cm-badge-paid-text"></span>
            POS Mode
          </span>
          <span className="font-mono text-[10px] text-cm-text-disabled">v2.1 PWA</span>
        </div>
      </aside>
    );
  }

  const mainNav = [
    { id: 'dashboard', label: 'Overview', icon: 'dashboard' },
    { id: 'pos', label: 'POS Billing', icon: 'point_of_sale', badge: 'F2' },
    { id: 'register', label: 'Sales Register', icon: 'receipt_long' },
    { id: 'customers', label: 'Customers', icon: 'group' },
    { id: 'khata', label: 'Credit Ledger', icon: 'menu_book', badge: 'Credit' },
    { id: 'collections', label: 'Debt Collections', icon: 'price_check' },
    { id: 'products', label: 'Products', icon: 'inventory_2' },
  ];

  const secondaryNav = [
    { id: 'analytics', label: 'Analytics', icon: 'analytics' },
    { id: 'reports', label: 'Reports & Export', icon: 'assessment' },
    { id: 'settings', label: 'Store Settings', icon: 'settings' },
    ...(isAdmin ? [{ id: 'users', label: 'User Directory', icon: 'manage_accounts', badge: 'Admin' }] : []),
  ];

  return (
    <aside className="hidden lg:flex w-[210px] min-h-[calc(100vh-52px)] bg-cm-surface border-r border-cm-border flex-col shrink-0 sticky top-[52px] select-none">
      <div className="flex-1 px-3 py-3 space-y-4 overflow-y-auto">
        <div className="space-y-1">
          {mainNav.map((item) => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`vm-pressable w-full flex items-center justify-between px-2.5 py-1.5 rounded-cm-input text-xs transition ${
                  isActive
                    ? 'bg-cm-surface-subtle text-cm-text font-semibold border border-cm-border'
                    : 'text-cm-text-muted hover:bg-cm-surface-hover hover:text-cm-text'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`material-symbols-outlined text-[18px] ${
                      isActive ? 'text-cm-text' : 'text-cm-text-muted'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span
                    className={`text-[9px] px-1.5 py-0.2 rounded-cm-pill font-semibold ${
                      item.badge === 'Credit'
                        ? 'bg-cm-badge-pending-bg text-cm-badge-pending-text'
                        : 'bg-cm-divider text-cm-text-muted'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="pt-2 border-t border-cm-divider space-y-1">
          <div className="px-2.5 pb-1 text-[10px] font-bold text-cm-text-disabled uppercase tracking-wider">
            Reports &amp; Config
          </div>
          {secondaryNav.map((item) => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`vm-pressable w-full flex items-center justify-between px-2.5 py-1.5 rounded-cm-input text-xs transition ${
                  isActive
                    ? 'bg-cm-surface-subtle text-cm-text font-semibold border border-cm-border'
                    : 'text-cm-text-muted hover:bg-cm-surface-hover hover:text-cm-text'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`material-symbols-outlined text-[18px] ${
                      isActive ? 'text-cm-text' : 'text-cm-text-muted'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span className="text-[9px] px-1.5 py-0.2 rounded-cm-pill font-semibold bg-purple-100 text-purple-800">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-3 border-t border-cm-border text-[11px] text-cm-text-muted flex items-center justify-between">
        <span className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-cm-badge-paid-text"></span>
          Connected
        </span>
        <span className="font-mono text-[10px] text-cm-text-disabled">v2.1 PWA</span>
      </div>
    </aside>
  );
});
