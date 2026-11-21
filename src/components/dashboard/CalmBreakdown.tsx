import React, { useState } from 'react';
import type { PaymentBreakdown } from '../../types';

interface CalmBreakdownProps {
  data: PaymentBreakdown[];
}

export const CalmBreakdown: React.FC<CalmBreakdownProps> = ({ data }) => {
  const [quickCust, setQuickCust] = useState('');
  const [quickAmount, setQuickAmount] = useState('');
  const [quickMode, setQuickMode] = useState('cash');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4">
      {/* 1. Payment Methods Breakdown */}
      <div className="lg:col-span-7 bg-cm-surface border border-cm-border rounded-cm-card p-4 sm:p-5 shadow-cm-card flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-1">
            <h3 className="font-semibold text-xs sm:text-sm text-cm-text">
              Sales by Tender Mode
            </h3>
            <span className="text-[11px] font-medium text-cm-text-muted bg-cm-surface-subtle px-2 py-0.5 rounded-cm-pill border border-cm-border">
              Single-Mode Rule
            </span>
          </div>
          <p className="text-xs text-cm-text-muted mb-3">
            Today's distribution across tender modes
          </p>

          {/* Color Breakdown Bar */}
          <div className="h-2 w-full rounded-cm-pill overflow-hidden flex bg-cm-divider mb-3">
            {data.map((item) => (
              <div
                key={item.mode}
                style={{ width: `${item.percentage}%`, backgroundColor: item.color }}
                title={`${item.label}: ₹${item.amount.toLocaleString('en-IN')} (${item.percentage}%)`}
                className="h-full"
              />
            ))}
          </div>

          {/* Legend Items */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {data.map((item) => (
              <div key={item.mode} className="p-2 rounded-cm-input bg-cm-surface-subtle border border-cm-divider">
                <div className="flex items-center gap-1.5 mb-0.5">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.color }}></span>
                  <span className="text-[11px] text-cm-text-muted truncate">{item.label}</span>
                </div>
                <div className="font-mono text-xs font-bold text-cm-text">
                  ₹{item.amount.toLocaleString('en-IN')}
                  <span className="text-[10px] text-cm-text-disabled font-sans font-normal ml-1">
                    ({item.percentage}%)
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-2.5 mt-3 border-t border-cm-divider text-[11px] text-cm-text-muted flex justify-between">
          <span>Policy: Exactly 1 mode per transaction</span>
          <span className="text-cm-text font-medium">No split tender</span>
        </div>
      </div>

      {/* 2. Rapid Debt Collection Module */}
      <div className="lg:col-span-5 bg-cm-surface border border-cm-border rounded-cm-card p-4 sm:p-5 shadow-cm-card flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-1">
            <h3 className="font-semibold text-xs sm:text-sm text-cm-text flex items-center gap-1.5">
              <span className="material-symbols-outlined text-cm-badge-paid-text text-[17px]">payments</span>
              Collect Udhaar Payment
            </h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-cm-pill bg-cm-badge-neutral-bg text-cm-badge-neutral-text">
              Khata Entry
            </span>
          </div>
          <p className="text-xs text-cm-text-muted mb-3">
            Record customer debt settlement (Not sales revenue)
          </p>

          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-cm-text-muted uppercase tracking-wider mb-1">
                Customer Name / Phone
              </label>
              <input
                type="text"
                value={quickCust}
                onChange={(e) => setQuickCust(e.target.value)}
                placeholder="Search debtor customer..."
                className="w-full px-2.5 py-1.5 text-xs bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text placeholder:text-cm-text-disabled focus:outline-none transition"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-cm-text-muted uppercase tracking-wider mb-1">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  value={quickAmount}
                  onChange={(e) => setQuickAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text focus:outline-none transition"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-cm-text-muted uppercase tracking-wider mb-1">
                  Tender Mode
                </label>
                <select
                  value={quickMode}
                  onChange={(e) => setQuickMode(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text focus:outline-none transition cursor-pointer"
                >
                  <option value="cash">Cash Drawer</option>
                  <option value="upi">UPI / QR Code</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-2.5 mt-3 border-t border-cm-divider flex items-center justify-between">
          <span className="text-[11px] text-cm-text-muted">Updates ledger balance</span>
          <button
            type="button"
            className="h-8 px-3.5 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.98] text-white text-xs font-semibold rounded-cm-input transition"
          >
            Collect &amp; Print
          </button>
        </div>
      </div>
    </div>
  );
};
