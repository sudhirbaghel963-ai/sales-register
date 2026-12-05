import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { UserManagementModal } from '../auth/UserManagementModal';
import { DEFAULT_BUSINESS_NAME } from '../../types';

interface SidebarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, onTabChange }) => {
  const { profile, isAdmin, signOut } = useAuth();
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
    { id: 'pos', label: 'New Bill (F2)', icon: 'point_of_sale', badge: 'POS' },
    { id: 'register', label: 'Sales Register', icon: 'receipt_long' },
    { id: 'customers', label: 'Customers', icon: 'group' },
    { id: 'khata', label: 'Credit Ledger', icon: 'menu_book', badge: 'Credit' },
    { id: 'collections', label: 'Collections', icon: 'payments' },
    { id: 'products', label: 'Products', icon: 'inventory_2' },
    { id: 'reports', label: 'Reports & Analytics', icon: 'analytics' },
    { id: 'settings', label: 'Shop Settings', icon: 'settings' },
  ];

  return (
    <>
      <aside className="hidden lg:flex w-60 min-h-screen bg-light-surface border-r border-border flex-col shrink-0 sticky top-0 z-30">
        {/* Branding Header */}
        <div className="h-16 px-5 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt={DEFAULT_BUSINESS_NAME}
              className="w-8 h-8 rounded-lg object-contain bg-[#FEF6EB] shadow-sm border border-border"
            />
            <div>
              <span className="font-headline font-semibold text-text-primary text-sm leading-tight block">
                {DEFAULT_BUSINESS_NAME}
              </span>
              <span className="text-xs text-text-muted flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-success"></span>
                Live Sync: Active
              </span>
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          <div className="px-3 pb-2 text-[11px] font-semibold tracking-wider text-text-muted uppercase">
            Main Menu
          </div>
          {navItems.map((item) => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition duration-hover ${
                  isActive
                    ? 'bg-primary-subtle text-primary font-semibold'
                    : 'text-text-secondary hover:bg-light-background hover:text-text-primary'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`material-symbols-outlined text-[20px] ${
                      isActive ? 'text-primary' : 'text-text-muted'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded font-semibold uppercase ${
                      item.badge === 'Credit'
                        ? 'bg-danger-subtle text-danger-dark'
                        : 'bg-primary/10 text-primary'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}

          {/* Admin User Management Button */}
          {isAdmin && (
            <div className="pt-4 border-t border-border mt-3">
              <button
                onClick={() => setIsUserModalOpen(true)}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg text-primary hover:bg-primary-subtle transition"
              >
                <span className="material-symbols-outlined text-[18px]">manage_accounts</span>
                <span>Manage Users (Admin)</span>
              </button>
            </div>
          )}
        </nav>

        {/* User Profile Footer */}
        <div className="p-3 border-t border-border bg-light-background/60">
          <div className="flex items-center justify-between p-2 rounded-lg bg-light-surface border border-border">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs shrink-0 uppercase">
                {profile?.username?.substring(0, 2) || 'US'}
              </div>
              <div className="truncate">
                <div className="text-xs font-semibold text-text-primary truncate">
                  {profile?.full_name || 'Partner'}
                </div>
                <div className="text-[10px] text-text-muted flex items-center gap-1 capitalize">
                  <span className="w-1.5 h-1.5 rounded-full bg-success"></span>
                  {profile?.role || 'Partner'} User
                </div>
              </div>
            </div>
            <button
              onClick={() => signOut()}
              title="Sign out of workspace"
              className="p-1.5 text-text-muted hover:text-danger hover:bg-danger-subtle rounded-lg transition"
            >
              <span className="material-symbols-outlined text-lg">logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Admin User Management Modal */}
      <UserManagementModal isOpen={isUserModalOpen} onClose={() => setIsUserModalOpen(false)} />
    </>
  );
};
