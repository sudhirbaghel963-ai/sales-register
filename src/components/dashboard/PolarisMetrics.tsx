import React from 'react';
import type { KPIStats } from '../../types';

interface PolarisMetricsProps {
  stats: KPIStats;
}

export const PolarisMetrics: React.FC<PolarisMetricsProps> = ({ stats }) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {/* 1. Total Sales */}
      <div className="bg-polaris-surface border border-polaris-border rounded-xl p-4 shadow-polaris-card hover:shadow-polaris-card-hover transition">
        <div className="flex items-center justify-between text-xs text-polaris-text-subdued font-medium mb-1">
          <span>Today's Total Sales</span>
          <span className="text-[11px] font-semibold text-polaris-emerald bg-polaris-emerald-subtle px-1.5 py-0.5 rounded">
            +14% vs y'day
          </span>
        </div>
        <div className="font-mono text-xl sm:text-2xl font-bold text-polaris-text tracking-tight">
          ₹{stats.today_gross_sales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
        </div>
        <div className="mt-2 text-xs text-polaris-text-subdued flex items-center justify-between border-t border-polaris-border-subtle pt-2">
          <span>Orders Billed:</span>
          <span className="font-semibold text-polaris-text font-mono">{stats.today_bills_count} orders</span>
        </div>
      </div>

      {/* 2. Realized Cash / Drawer */}
      <div className="bg-polaris-surface border border-polaris-border rounded-xl p-4 shadow-polaris-card hover:shadow-polaris-card-hover transition">
        <div className="flex items-center justify-between text-xs text-polaris-text-subdued font-medium mb-1">
          <span>Liquid Inflow (Drawer)</span>
          <span className="text-[11px] font-semibold text-polaris-emerald bg-polaris-emerald-subtle px-1.5 py-0.5 rounded">
            Drawer 100%
          </span>
        </div>
        <div className="font-mono text-xl sm:text-2xl font-bold text-polaris-emerald tracking-tight">
          ₹{stats.today_cash_inflow.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
        </div>
        <div className="mt-2 text-xs text-polaris-text-subdued flex items-center justify-between border-t border-polaris-border-subtle pt-2">
          <span>Cash + Bank + UPI:</span>
          <span className="font-medium text-polaris-text">Realized Today</span>
        </div>
      </div>

      {/* 3. Udhaar Recoveries */}
      <div className="bg-polaris-surface border border-polaris-border rounded-xl p-4 shadow-polaris-card hover:shadow-polaris-card-hover transition">
        <div className="flex items-center justify-between text-xs text-polaris-text-subdued font-medium mb-1">
          <span>Udhaar Collections</span>
          <span className="text-[11px] font-semibold text-polaris-info bg-polaris-info-subtle px-1.5 py-0.5 rounded">
            Debt Recovery
          </span>
        </div>
        <div className="font-mono text-xl sm:text-2xl font-bold text-polaris-info tracking-tight">
          ₹{stats.today_udhaar_collections.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
        </div>
        <div className="mt-2 text-xs text-polaris-text-subdued flex items-center justify-between border-t border-polaris-border-subtle pt-2">
          <span>Accounting:</span>
          <span className="font-medium text-polaris-text">Excluded from sales</span>
        </div>
      </div>

      {/* 4. Total Outstanding Credit */}
      <div className="bg-polaris-surface border border-polaris-border rounded-xl p-4 shadow-polaris-card hover:shadow-polaris-card-hover transition relative overflow-hidden">
        <div className="flex items-center justify-between text-xs text-polaris-text-subdued font-medium mb-1">
          <span className="text-polaris-critical font-semibold">Total Market Debt</span>
          <span className="text-[11px] font-semibold text-polaris-critical bg-polaris-critical-subtle px-1.5 py-0.5 rounded">
            Udhaar Due
          </span>
        </div>
        <div className="font-mono text-xl sm:text-2xl font-bold text-polaris-critical tracking-tight">
          ₹{stats.total_outstanding_udhaar.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
        </div>
        <div className="mt-2 text-xs text-polaris-text-subdued flex items-center justify-between border-t border-polaris-border-subtle pt-2">
          <span>Debtor Accounts:</span>
          <span className="font-semibold text-polaris-critical font-mono">{stats.debtor_customers_count} Customers</span>
        </div>
      </div>
    </div>
  );
};
