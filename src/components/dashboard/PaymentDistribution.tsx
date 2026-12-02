import React, { useState } from 'react';
import type { PaymentBreakdown } from '../../types';

interface PaymentDistributionProps {
  data: PaymentBreakdown[];
}

export const PaymentDistribution: React.FC<PaymentDistributionProps> = ({ data }) => {
  const [quickAmount, setQuickAmount] = useState('');
  const [quickMode, setQuickMode] = useState('cash');

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      {/* Visual Payment Breakdown (7 cols on desktop) */}
      <div className="lg:col-span-7 bg-light-surface border border-border rounded-xl p-5 shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-text-primary text-sm">
                Sales by Payment Mode
              </h3>
              <p className="text-xs text-text-muted">Today's transaction volume split</p>
            </div>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-light-background border border-border text-text-secondary">
              Single-Mode Rule
            </span>
          </div>

          {/* Segmented Progress Bar */}
          <div className="h-4 w-full rounded-full overflow-hidden flex bg-border-subtle my-3">
            {data.map((item) => (
              <div
                key={item.mode}
                style={{ width: `${item.percentage}%`, backgroundColor: item.color }}
                title={`${item.label}: ₹${item.amount.toLocaleString('en-IN')} (${item.percentage}%)`}
                className="h-full transition-all duration-300"
              />
            ))}
          </div>

          {/* Breakdown Legend Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4">
            {data.map((item) => (
              <div key={item.mode} className="flex items-center gap-2 p-2 rounded-lg bg-light-background/60 border border-border-subtle">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                <div className="overflow-hidden">
                  <div className="text-[11px] text-text-muted truncate">{item.label}</div>
                  <div className="font-mono text-xs font-bold text-text-primary">
                    ₹{item.amount.toLocaleString('en-IN')}
                    <span className="text-[10px] text-text-muted ml-1 font-normal font-sans">
                      ({item.percentage}%)
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-border-subtle flex items-center justify-between text-xs text-text-muted">
          <span>Mode strictly enforced per bill</span>
          <span className="font-medium text-text-primary">No split billing</span>
        </div>
      </div>

      {/* Quick Udhaar Collection Desk (5 cols on desktop) */}
      <div className="lg:col-span-5 bg-light-surface border border-border rounded-xl p-5 shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-semibold text-text-primary text-sm flex items-center gap-1.5">
                <span className="material-symbols-outlined text-info text-[18px]">payments</span>
                Quick Debt Collection
              </h3>
              <p className="text-xs text-text-muted">Record payment towards customer balance</p>
            </div>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-info-subtle text-info-dark uppercase">
              Separate Flow
            </span>
          </div>

          <div className="space-y-3 mt-2">
            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1">
                Select Debtor Customer
              </label>
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-[16px]">
                  person_search
                </span>
                <input
                  type="text"
                  placeholder="Search by customer name or phone..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-light-background border border-border rounded-lg text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={quickAmount}
                  onChange={(e) => setQuickAmount(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-light-background border border-border rounded-lg text-text-primary focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1">
                  Paid Via
                </label>
                <select
                  value={quickMode}
                  onChange={(e) => setQuickMode(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs bg-light-background border border-border rounded-lg text-text-primary focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI / QR</option>
                  <option value="card">Card</option>
                  <option value="cheque">Cheque</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-border-subtle flex items-center justify-between">
          <span className="text-[11px] text-text-muted">Updates customer ledger automatically</span>
          <button
            type="button"
            className="px-3.5 py-1.5 bg-info hover:bg-info-dark active:scale-[0.98] text-white text-xs font-semibold rounded-lg shadow-sm transition"
          >
            Collect &amp; Issue Receipt
          </button>
        </div>
      </div>
    </section>
  );
};
