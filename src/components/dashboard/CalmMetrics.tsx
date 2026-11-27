import React from 'react';
import type { KPIStats } from '../../types';

interface CalmMetricsProps {
  stats: KPIStats;
}

export const CalmMetrics: React.FC<CalmMetricsProps> = ({ stats }) => {
  const recoveredAccounts = stats.recovered_accounts_count ?? 0;
  const recoveredText = recoveredAccounts === 1 ? '1 Account' : `${recoveredAccounts} Accounts`;
  const inflowRateText =
    stats.today_gross_sales > 0
      ? `${Math.min(100, Math.round((stats.today_cash_inflow / stats.today_gross_sales) * 100))}% Realized`
      : '0% Realized';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {/* 1. Today's Gross Sales */}
      <div className="bg-cm-surface border border-cm-border rounded-cm-card p-4 sm:p-5 shadow-cm-card">
        <div className="flex items-center justify-between text-xs text-cm-text-muted mb-1.5 font-medium">
          <span>Total Sales</span>
          <span className="text-[11px] font-semibold text-cm-badge-paid-text bg-cm-badge-paid-bg px-2 py-0.5 rounded-cm-pill">
            Today
          </span>
        </div>
        <div className="text-2xl sm:text-[26px] font-extrabold text-cm-text tracking-tight font-sans tabular-numbers">
          ₹{stats.today_gross_sales.toLocaleString('en-IN', { minimumFractionDigits: 0 })}
        </div>
        <div className="mt-2.5 text-xs text-cm-text-muted flex items-center justify-between border-t border-cm-divider pt-2">
          <span>Orders:</span>
          <span className="font-bold text-cm-text text-sm tabular-numbers">{stats.today_bills_count}</span>
        </div>
      </div>

      {/* 2. Realized Cash / Drawer */}
      <div className="bg-cm-surface border border-cm-border rounded-cm-card p-4 sm:p-5 shadow-cm-card">
        <div className="flex items-center justify-between text-xs text-cm-text-muted mb-1.5 font-medium">
          <span>Drawer Cash</span>
          <span className="text-[11px] font-semibold text-cm-badge-paid-text bg-cm-badge-paid-bg px-2 py-0.5 rounded-cm-pill">
            Liquid
          </span>
        </div>
        <div className="text-2xl sm:text-[26px] font-extrabold text-cm-badge-paid-text tracking-tight font-sans tabular-numbers">
          ₹{stats.today_cash_inflow.toLocaleString('en-IN', { minimumFractionDigits: 0 })}
        </div>
        <div className="mt-2.5 text-xs text-cm-text-muted flex items-center justify-between border-t border-cm-divider pt-2">
          <span>Inflow Rate:</span>
          <span className="font-bold text-cm-badge-paid-text text-sm tabular-numbers">{inflowRateText}</span>
        </div>
      </div>

      {/* 3. Udhaar Collections */}
      <div className="bg-cm-surface border border-cm-border rounded-cm-card p-4 sm:p-5 shadow-cm-card">
        <div className="flex items-center justify-between text-xs text-cm-text-muted mb-1.5 font-medium">
          <span>Udhaar Recovered</span>
          <span className="text-[11px] font-semibold text-cm-badge-neutral-text bg-cm-badge-neutral-bg px-2 py-0.5 rounded-cm-pill">
            Collected
          </span>
        </div>
        <div className="text-2xl sm:text-[26px] font-extrabold text-cm-text tracking-tight font-sans tabular-numbers">
          ₹{stats.today_udhaar_collections.toLocaleString('en-IN', { minimumFractionDigits: 0 })}
        </div>
        <div className="mt-2.5 text-xs text-cm-text-muted flex items-center justify-between border-t border-cm-divider pt-2">
          <span>Recovered Today:</span>
          <span className="font-bold text-cm-text text-sm tabular-numbers">{recoveredText}</span>
        </div>
      </div>

      {/* 4. Total Outstanding Market Credit */}
      <div className="bg-cm-surface border border-cm-border rounded-cm-card p-4 sm:p-5 shadow-cm-card">
        <div className="flex items-center justify-between text-xs text-cm-text-muted mb-1.5 font-medium">
          <span className="text-cm-badge-critical-text font-semibold">Total Udhaar Due</span>
          <span className="text-[11px] font-semibold text-cm-badge-pending-text bg-cm-badge-pending-bg px-2 py-0.5 rounded-cm-pill">
            Market Debt
          </span>
        </div>
        <div className="text-2xl sm:text-[26px] font-extrabold text-cm-badge-critical-text tracking-tight font-sans tabular-numbers">
          ₹{stats.total_outstanding_udhaar.toLocaleString('en-IN', { minimumFractionDigits: 0 })}
        </div>
        <div className="mt-2.5 text-xs text-cm-text-muted flex items-center justify-between border-t border-cm-divider pt-2">
          <span>Debtor Customers:</span>
          <span className="font-bold text-cm-badge-critical-text text-sm tabular-numbers">{stats.debtor_customers_count}</span>
        </div>
      </div>
    </div>
  );
};
