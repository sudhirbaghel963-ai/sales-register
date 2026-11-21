import React, { useState } from 'react';
import { CalmMetrics } from './CalmMetrics';
import { CalmBreakdown } from './CalmBreakdown';
import { CalmOrdersTable } from './CalmOrdersTable';
import { mockKPIs, mockPaymentBreakdown, mockRecentBills } from '../../data/mockData';
import type { Bill } from '../../types';

interface DashboardProps {
  onNewBillClick: () => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ onNewBillClick }) => {
  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);

  const handlePrintThermal = (bill: Bill) => {
    alert(`Printing Calm Merchant thermal receipt for ${bill.bill_number}...`);
  };

  return (
    <div className="space-y-4">
      {/* Calm Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
        <div>
          <h1 className="text-lg sm:text-headline-lg font-bold text-cm-text tracking-tight">
            Sales &amp; Financial Overview
          </h1>
          <p className="text-xs text-cm-text-muted">
            Daily register, cash drawer reconciliation &amp; debtor Khata tracking
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-cm-input bg-cm-surface border border-cm-border text-xs text-cm-text-muted shadow-sm">
            <span className="material-symbols-outlined text-[15px]">calendar_today</span>
            <span>Saturday, 21 Nov 2026</span>
          </div>

          <button
            onClick={onNewBillClick}
            className="h-8 px-3.5 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.98] text-white text-xs font-semibold rounded-cm-input transition flex items-center gap-1.5 shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            <span>New Bill (F2)</span>
          </button>
        </div>
      </div>

      {/* 1. Calm KPI Metric Cards */}
      <CalmMetrics stats={mockKPIs} />

      {/* 2. Tender Mode Distribution & Fast Debt Recovery */}
      <CalmBreakdown data={mockPaymentBreakdown} />

      {/* 3. Orders Index Table */}
      <CalmOrdersTable
        bills={mockRecentBills}
        onViewBill={(bill) => setSelectedBill(bill)}
        onPrintThermal={handlePrintThermal}
      />

      {/* Clean Detail Modal */}
      {selectedBill && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-cm-surface border border-cm-border rounded-cm-card shadow-cm-modal max-w-md w-full p-5 space-y-3.5">
            <div className="flex items-center justify-between border-b border-cm-border pb-2.5">
              <div>
                <span className="text-[10px] uppercase font-bold text-cm-text-muted tracking-wider">
                  Order Details
                </span>
                <h3 className="font-bold text-base text-cm-text font-mono">
                  {selectedBill.bill_number}
                </h3>
              </div>
              <button
                onClick={() => setSelectedBill(null)}
                className="p-1 text-cm-text-muted hover:text-cm-text rounded-cm-sm hover:bg-cm-surface-subtle"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-cm-divider">
                <span className="text-cm-text-muted">Date &amp; Time:</span>
                <span className="font-mono text-cm-text">{selectedBill.bill_date} • {selectedBill.time}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-cm-divider">
                <span className="text-cm-text-muted">Customer:</span>
                <span className="font-semibold text-cm-text">{selectedBill.customer_name || 'Walk-in Customer'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-cm-divider">
                <span className="text-cm-text-muted">Tender Mode:</span>
                <span className="font-bold uppercase text-cm-text">{selectedBill.payment_mode}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-cm-divider">
                <span className="text-cm-text-muted">Billed By Partner:</span>
                <span className="text-cm-text">{selectedBill.created_by_name}</span>
              </div>
              <div className="py-1.5">
                <span className="text-cm-text-muted block mb-1">Purchased Line Items:</span>
                <div className="p-2.5 rounded-cm-input bg-cm-surface-subtle border border-cm-border text-cm-text font-mono text-[11px]">
                  {selectedBill.items_summary}
                </div>
              </div>
              <div className="flex justify-between pt-2 text-sm font-bold border-t border-cm-border">
                <span>Total Amount:</span>
                <span className="font-mono text-base text-cm-text">
                  ₹{selectedBill.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={() => handlePrintThermal(selectedBill)}
                className="flex-1 h-9 bg-cm-surface hover:bg-cm-surface-hover text-cm-text font-semibold text-xs rounded-cm-input border border-cm-border flex items-center justify-center gap-1.5 transition"
              >
                <span className="material-symbols-outlined text-[16px]">print</span>
                Thermal Print
              </button>
              <button
                onClick={() => setSelectedBill(null)}
                className="flex-1 h-9 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.98] text-white font-semibold text-xs rounded-cm-input shadow-sm transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
