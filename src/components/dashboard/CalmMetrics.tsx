import React from 'react';
import type { KPIStats } from '../../types';

interface CalmMetricsProps {
  stats: KPIStats;
  isLoading?: boolean;
}

export const CalmMetrics: React.FC<CalmMetricsProps> = React.memo(({ stats, isLoading = false }) => {
  const recoveredAccounts = stats.recovered_accounts_count ?? 0;
  const recoveredText = recoveredAccounts === 1 ? '1 Account' : `${recoveredAccounts} Accounts`;
  const inflowRateText =
    stats.today_gross_sales > 0
      ? `${Math.min(100, Math.round((stats.today_cash_inflow / stats.today_gross_sales) * 100))}% Realized`
      : '0% Realized';

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
      {/* 1. Today's Gross Sales */}
      <div className="vm-section-enter vm-stagger-1 vm-card-hover bg-cm-surface border border-cm-border rounded-cm-card p-3 sm:p-4 lg:p-5 shadow-cm-card flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between text-xs text-cm-text-muted mb-1 font-medium gap-1">
            <span className="truncate">Total Sales</span>
            <span className="text-[9px] sm:text-[11px] font-semibold text-cm-badge-paid-text bg-cm-badge-paid-bg px-1.5 sm:px-2 py-0.5 rounded-cm-pill shrink-0">
              Today
            </span>
          </div>
          <div className="text-lg sm:text-2xl lg:text-[26px] font-extrabold text-cm-text tracking-tight font-sans tabular-numbers truncate">
            {isLoading ? (
              <span className="inline-block h-7 w-24 bg-cm-divider/70 rounded animate-pulse align-middle" />
            ) : (
              `₹${stats.today_gross_sales.toLocaleString('en-IN', { minimumFractionDigits: 0 })}`
            )}
          </div>
        </div>
        <div className="mt-2 sm:mt-2.5 text-[11px] sm:text-xs text-cm-text-muted flex items-center justify-between border-t border-cm-divider pt-1.5 sm:pt-2">
          <span>Orders:</span>
          <span className="font-bold text-cm-text text-xs sm:text-sm tabular-numbers">{stats.today_bills_count}</span>
        </div>
      </div>

      {/* 2. Realized Cash / Drawer */}
      <div className="vm-section-enter vm-stagger-2 vm-card-hover bg-cm-surface border border-cm-border rounded-cm-card p-3 sm:p-4 lg:p-5 shadow-cm-card flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between text-xs text-cm-text-muted mb-1 font-medium gap-1">
            <span className="truncate">Drawer Cash</span>
            <span className="text-[9px] sm:text-[11px] font-semibold text-cm-badge-paid-text bg-cm-badge-paid-bg px-1.5 sm:px-2 py-0.5 rounded-cm-pill shrink-0">
              Liquid
            </span>
          </div>
          <div className="text-lg sm:text-2xl lg:text-[26px] font-extrabold text-cm-badge-paid-text tracking-tight font-sans tabular-numbers truncate">
            {isLoading ? (
              <span className="inline-block h-7 w-24 bg-cm-divider/70 rounded animate-pulse align-middle" />
            ) : (
              `₹${stats.today_cash_inflow.toLocaleString('en-IN', { minimumFractionDigits: 0 })}`
            )}
          </div>
        </div>
        <div className="mt-2 sm:mt-2.5 text-[11px] sm:text-xs text-cm-text-muted flex items-center justify-between border-t border-cm-divider pt-1.5 sm:pt-2">
          <span className="truncate">Inflow:</span>
          <span className="font-bold text-cm-badge-paid-text text-xs sm:text-sm tabular-numbers shrink-0">{inflowRateText}</span>
        </div>
      </div>

      {/* 3. Udhaar Collections */}
      <div className="vm-section-enter vm-stagger-3 vm-card-hover bg-cm-surface border border-cm-border rounded-cm-card p-3 sm:p-4 lg:p-5 shadow-cm-card flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between text-xs text-cm-text-muted mb-1 font-medium gap-1">
            <span className="truncate sm:hidden">Credit Coll.</span>
            <span className="hidden sm:inline truncate">Credit Collected</span>
            <span className="text-[9px] sm:text-[11px] font-semibold text-cm-badge-neutral-text bg-cm-badge-neutral-bg px-1.5 sm:px-2 py-0.5 rounded-cm-pill shrink-0">
              Collected
            </span>
          </div>
          <div className="text-lg sm:text-2xl lg:text-[26px] font-extrabold text-cm-text tracking-tight font-sans tabular-numbers truncate">
            {isLoading ? (
              <span className="inline-block h-7 w-24 bg-cm-divider/70 rounded animate-pulse align-middle" />
            ) : (
              `₹${stats.today_udhaar_collections.toLocaleString('en-IN', { minimumFractionDigits: 0 })}`
            )}
          </div>
        </div>
        <div className="mt-2 sm:mt-2.5 text-[11px] sm:text-xs text-cm-text-muted flex items-center justify-between border-t border-cm-divider pt-1.5 sm:pt-2">
          <span className="truncate sm:hidden">Recovered:</span>
          <span className="hidden sm:inline truncate">Recovered Today:</span>
          <span className="font-bold text-cm-text text-xs sm:text-sm tabular-numbers shrink-0">{recoveredText}</span>
        </div>
      </div>

      {/* 4. Total Outstanding Market Credit */}
      <div className="vm-section-enter vm-stagger-4 vm-card-hover bg-cm-surface border border-cm-border rounded-cm-card p-3 sm:p-4 lg:p-5 shadow-cm-card flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between text-xs text-cm-text-muted mb-1 font-medium gap-1">
            <span className="text-cm-badge-critical-text font-semibold truncate sm:hidden">Credit Due</span>
            <span className="text-cm-badge-critical-text font-semibold truncate hidden sm:inline">Outstanding Balance</span>
            <span className="text-[9px] sm:text-[11px] font-semibold text-cm-badge-pending-text bg-cm-badge-pending-bg px-1.5 sm:px-2 py-0.5 rounded-cm-pill shrink-0">
              Market Debt
            </span>
          </div>
          <div className="text-lg sm:text-2xl lg:text-[26px] font-extrabold text-cm-badge-critical-text tracking-tight font-sans tabular-numbers truncate">
            {isLoading ? (
              <span className="inline-block h-7 w-24 bg-cm-divider/70 rounded animate-pulse align-middle" />
            ) : (
              `₹${stats.total_outstanding_udhaar.toLocaleString('en-IN', { minimumFractionDigits: 0 })}`
            )}
          </div>
        </div>
        <div className="mt-2 sm:mt-2.5 text-[11px] sm:text-xs text-cm-text-muted flex items-center justify-between border-t border-cm-divider pt-1.5 sm:pt-2">
          <span className="truncate sm:hidden">Debtors:</span>
          <span className="hidden sm:inline truncate">Debtor Customers:</span>
          <span className="font-bold text-cm-badge-critical-text text-xs sm:text-sm tabular-numbers shrink-0">{stats.debtor_customers_count}</span>
        </div>
      </div>
    </div>
  );
});
