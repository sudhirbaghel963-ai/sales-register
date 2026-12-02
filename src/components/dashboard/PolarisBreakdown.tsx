import React, { useState } from 'react';
import type { PaymentBreakdown } from '../../types';

interface PolarisBreakdownProps {
  data: PaymentBreakdown[];
}

export const PolarisBreakdown: React.FC<PolarisBreakdownProps> = ({ data }) => {
  const [quickCust, setQuickCust] = useState('');
  const [quickAmount, setQuickAmount] = useState('');
  const [quickMode, setQuickMode] = useState('cash');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* 1. Payment Methods Breakdown (Polaris Analytics Card) */}
      <div className="lg:col-span-7 bg-polaris-surface border border-polaris-border rounded-xl p-4 sm:p-5 shadow-polaris-card flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold text-xs sm:text-sm text-polaris-text">
              Sales by Payment Mode
            </h3>
            <span className="text-[11px] font-medium text-polaris-text-subdued bg-polaris-canvas px-2 py-0.5 rounded border border-polaris-border">
              Single-Mode Enforcement
            </span>
          </div>
          <p className="text-xs text-polaris-text-subdued mb-4">
            Today's distribution across tender modes
          </p>

          {/* Segmented Color Bar */}
          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-polaris-border-subtle mb-4">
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
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {data.map((item) => (
              <div key={item.mode} className="p-2 rounded-lg bg-polaris-canvas/70 border border-polaris-border-subtle">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }}></span>
                  <span className="text-[11px] text-polaris-text-subdued font-medium truncate">{item.label}</span>
                </div>
                <div className="font-mono text-xs font-bold text-polaris-text">
                  ₹{item.amount.toLocaleString('en-IN')}
                  <span className="text-[10px] text-polaris-text-disabled font-sans font-normal ml-1">
                    ({item.percentage}%)
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="pt-3 mt-3 border-t border-polaris-border-subtle text-[11px] text-polaris-text-subdued flex justify-between">
          <span>Tender Policy: Exactly 1 mode per transaction</span>
          <span className="text-polaris-text font-medium">No split tender</span>
        </div>
      </div>

      {/* 2. Rapid Debt Collection Drawer (Shopify Polaris Action Card) */}
      <div className="lg:col-span-5 bg-polaris-surface border border-polaris-border rounded-xl p-4 sm:p-5 shadow-polaris-card flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold text-xs sm:text-sm text-polaris-text flex items-center gap-1.5">
              <span className="material-symbols-outlined text-polaris-emerald text-[18px]">payments</span>
              Collect Credit Payment
            </h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-polaris-info-subtle text-polaris-info uppercase tracking-tight">
              Ledger Entry
            </span>
          </div>
          <p className="text-xs text-polaris-text-subdued mb-3">
            Record customer debt settlement (Not sales revenue)
          </p>

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-polaris-text-subdued uppercase tracking-wider mb-1">
                Customer Name / Phone
              </label>
              <input
                type="text"
                value={quickCust}
                onChange={(e) => setQuickCust(e.target.value)}
                placeholder="Search debtor customer..."
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-polaris-border rounded-lg text-polaris-text placeholder:text-polaris-text-disabled focus:outline-none focus:border-zinc-700"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-polaris-text-subdued uppercase tracking-wider mb-1">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  value={quickAmount}
                  onChange={(e) => setQuickAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-polaris-border rounded-lg text-polaris-text focus:outline-none focus:border-zinc-700"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-polaris-text-subdued uppercase tracking-wider mb-1">
                  Payment Mode
                </label>
                <select
                  value={quickMode}
                  onChange={(e) => setQuickMode(e.target.value)}
                  className="w-full px-2 py-1.5 text-xs bg-white border border-polaris-border rounded-lg text-polaris-text focus:outline-none focus:border-zinc-700 cursor-pointer"
                >
                  <option value="cash">Cash Drawer</option>
                  <option value="upi">UPI / QR Code</option>
                  <option value="card">Debit / Credit Card</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-3 mt-3 border-t border-polaris-border-subtle flex items-center justify-between">
          <span className="text-[11px] text-polaris-text-subdued">Updates balance instantly</span>
          <button
            type="button"
            className="px-3 py-1.5 bg-polaris-primary hover:bg-polaris-primary-hover text-white text-xs font-semibold rounded-lg shadow-polaris-btn transition active:scale-[0.98]"
          >
            Collect &amp; Print
          </button>
        </div>
      </div>
    </div>
  );
};
