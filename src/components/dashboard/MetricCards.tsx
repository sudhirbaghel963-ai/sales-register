import React from 'react';
import type { KPIStats } from '../../types';

interface MetricCardsProps {
  stats: KPIStats;
}

export const MetricCards: React.FC<MetricCardsProps> = ({ stats }) => {
  return (
    <>
      {/* Desktop Metric Cards (4 Columns) */}
      <section className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Card 1: Gross Sales */}
        <article className="bg-light-surface border border-border hover:border-border-strong rounded-xl p-5 shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] transition">
          <header className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Today's Gross Sales
            </span>
            <span className="p-1.5 rounded-md bg-primary-subtle text-primary">
              <span className="material-symbols-outlined text-[18px]">payments</span>
            </span>
          </header>
          <div className="font-mono text-2xl font-bold text-text-primary tracking-tight">
            ₹{stats.today_gross_sales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-text-secondary border-t border-border-subtle pt-2.5">
            <span>Bills Billed Today:</span>
            <span className="font-semibold text-text-primary font-mono">{stats.today_bills_count} bills</span>
          </div>
        </article>

        {/* Card 2: Cash & Liquid Inflow */}
        <article className="bg-light-surface border border-border hover:border-border-strong rounded-xl p-5 shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] transition">
          <header className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Liquid Inflow (Drawer)
            </span>
            <span className="p-1.5 rounded-md bg-success-subtle text-success-dark">
              <span className="material-symbols-outlined text-[18px]">point_of_sale</span>
            </span>
          </header>
          <div className="font-mono text-2xl font-bold text-success-dark tracking-tight">
            ₹{stats.today_cash_inflow.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-text-secondary border-t border-border-subtle pt-2.5">
            <span>Cash + UPI + Card + Bank:</span>
            <span className="font-semibold text-success font-mono">100% Realized</span>
          </div>
        </article>

        {/* Card 3: Udhaar Collections */}
        <article className="bg-light-surface border border-border hover:border-border-strong rounded-xl p-5 shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] transition">
          <header className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Credit Collected
            </span>
            <span className="p-1.5 rounded-md bg-info-subtle text-info-dark">
              <span className="material-symbols-outlined text-[18px]">price_check</span>
            </span>
          </header>
          <div className="font-mono text-2xl font-bold text-info-dark tracking-tight">
            ₹{stats.today_udhaar_collections.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-text-secondary border-t border-border-subtle pt-2.5">
            <span>Old Debts Settled:</span>
            <span className="font-semibold text-info font-mono">Not counted in sales</span>
          </div>
        </article>

        {/* Card 4: Total Outstanding Market Credit */}
        <article className="bg-light-surface border border-border hover:border-danger/40 rounded-xl p-5 shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] transition relative overflow-hidden bg-gradient-to-br from-light-surface to-danger-subtle/20">
          <header className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-danger-dark">
              Market Credit (Receivable)
            </span>
            <span className="p-1.5 rounded-md bg-danger-subtle text-danger-dark">
              <span className="material-symbols-outlined text-[18px]">pending_actions</span>
            </span>
          </header>
          <div className="font-mono text-2xl font-bold text-danger-dark tracking-tight">
            ₹{stats.total_outstanding_udhaar.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-text-secondary border-t border-border-subtle pt-2.5">
            <span>Pending Receivables:</span>
            <span className="font-semibold text-danger font-mono">{stats.debtor_customers_count} Customers</span>
          </div>
        </article>
      </section>

      {/* Mobile Metric Cards (2x2 Grid) */}
      <section className="grid sm:hidden grid-cols-2 gap-3">
        <article className="bg-light-surface border border-border rounded-xl p-3.5 shadow-[0_1px_3px_0_rgba(15,23,42,0.04)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block mb-1">
            Today Sales
          </span>
          <div className="font-mono text-base font-bold text-text-primary tracking-tight">
            ₹{stats.today_gross_sales.toLocaleString('en-IN', { minimumFractionDigits: 0 })}
          </div>
          <span className="text-[10px] text-text-muted font-mono mt-1 block">
            {stats.today_bills_count} bills
          </span>
        </article>

        <article className="bg-light-surface border border-border rounded-xl p-3.5 shadow-[0_1px_3px_0_rgba(15,23,42,0.04)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block mb-1">
            Cash Drawer
          </span>
          <div className="font-mono text-base font-bold text-success-dark tracking-tight">
            ₹{stats.today_cash_inflow.toLocaleString('en-IN', { minimumFractionDigits: 0 })}
          </div>
          <span className="text-[10px] text-success font-semibold mt-1 block">
            Liquid Inflow
          </span>
        </article>

        <article className="bg-light-surface border border-border rounded-xl p-3.5 shadow-[0_1px_3px_0_rgba(15,23,42,0.04)]">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block mb-1">
            Recovered
          </span>
          <div className="font-mono text-base font-bold text-info-dark tracking-tight">
            ₹{stats.today_udhaar_collections.toLocaleString('en-IN', { minimumFractionDigits: 0 })}
          </div>
          <span className="text-[10px] text-info font-mono mt-1 block">
            Credit paid
          </span>
        </article>

        <article className="bg-light-surface border border-border rounded-xl p-3.5 shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] bg-gradient-to-br from-light-surface to-danger-subtle/30">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-danger-dark block mb-1">
            Credit Due
          </span>
          <div className="font-mono text-base font-bold text-danger-dark tracking-tight">
            ₹{stats.total_outstanding_udhaar.toLocaleString('en-IN', { minimumFractionDigits: 0 })}
          </div>
          <span className="text-[10px] text-danger-dark font-mono mt-1 block">
            {stats.debtor_customers_count} debtors
          </span>
        </article>
      </section>
    </>
  );
};
