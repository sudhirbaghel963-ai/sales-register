import React from 'react';

interface PolarisSidebarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
}

export const PolarisSidebar: React.FC<PolarisSidebarProps> = ({ currentTab, onTabChange }) => {
  const mainNav = [
    { id: 'dashboard', label: 'Home', icon: 'home' },
    { id: 'pos', label: 'POS Billing', icon: 'point_of_sale', badge: 'F2' },
    { id: 'register', label: 'Orders & Register', icon: 'receipt_long' },
    { id: 'customers', label: 'Customers', icon: 'group' },
    { id: 'khata', label: 'Credit Ledger', icon: 'menu_book', badge: 'Credit' },
    { id: 'collections', label: 'Debt Collections', icon: 'price_check' },
    { id: 'products', label: 'Products', icon: 'inventory_2' },
  ];

  const secondaryNav = [
    { id: 'reports', label: 'Analytics', icon: 'analytics' },
    { id: 'settings', label: 'Settings', icon: 'settings' },
  ];

  return (
    <aside className="hidden lg:flex w-[230px] min-h-[calc(100vh-56px)] bg-polaris-sidebar-bg border-r border-polaris-border flex-col shrink-0 sticky top-14 select-none">
      {/* Navigation Groups */}
      <div className="flex-1 px-2.5 py-3 space-y-4 overflow-y-auto">
        <div className="space-y-0.5">
          {mainNav.map((item) => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  isActive
                    ? 'bg-polaris-sidebar-active text-polaris-text font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.06)] border border-polaris-border/60'
                    : 'text-polaris-text-subdued hover:bg-polaris-sidebar-hover hover:text-polaris-text'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`material-symbols-outlined text-[18px] ${
                      isActive ? 'text-polaris-text' : 'text-polaris-text-subdued'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded font-semibold tracking-tight ${
                      item.badge === 'Credit'
                        ? 'bg-polaris-critical-subtle text-polaris-critical'
                        : 'bg-zinc-200 text-zinc-700'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="pt-2 border-t border-polaris-border/70 space-y-0.5">
          <div className="px-2.5 pb-1 text-[10px] font-bold text-polaris-text-disabled uppercase tracking-wider">
            Reports &amp; Store
          </div>
          {secondaryNav.map((item) => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                  isActive
                    ? 'bg-polaris-sidebar-active text-polaris-text font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.06)] border border-polaris-border/60'
                    : 'text-polaris-text-subdued hover:bg-polaris-sidebar-hover hover:text-polaris-text'
                }`}
              >
                <span
                  className={`material-symbols-outlined text-[18px] ${
                    isActive ? 'text-polaris-text' : 'text-polaris-text-subdued'
                  }`}
                >
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Online Status Footer */}
      <div className="p-3 border-t border-polaris-border bg-polaris-sidebar-bg">
        <div className="flex items-center justify-between text-[11px] text-polaris-text-subdued px-1">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-polaris-emerald animate-pulse"></span>
            <span className="font-medium text-polaris-text">Store Online</span>
          </div>
          <span className="text-[10px] font-mono text-zinc-500">v2.1</span>
        </div>
      </div>
    </aside>
  );
};
