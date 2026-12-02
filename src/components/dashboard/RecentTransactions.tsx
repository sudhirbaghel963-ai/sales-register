import React from 'react';
import type { Bill } from '../../types';

interface RecentTransactionsProps {
  bills: Bill[];
  onViewBill: (bill: Bill) => void;
  onPrintThermal: (bill: Bill) => void;
}

export const RecentTransactions: React.FC<RecentTransactionsProps> = ({
  bills,
  onViewBill,
  onPrintThermal,
}) => {
  const getPaymentBadge = (mode: string) => {
    switch (mode) {
      case 'upi':
        return <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-primary-subtle text-primary uppercase">UPI</span>;
      case 'cash':
        return <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-success-subtle text-success-dark uppercase">Cash</span>;
      case 'udhaar':
        return <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-danger-subtle text-danger-dark uppercase">Credit</span>;
      case 'card':
        return <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 uppercase">Card</span>;
      case 'bank_transfer':
        return <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 uppercase">Bank</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 uppercase">{mode}</span>;
    }
  };

  return (
    <section className="bg-light-surface border border-border rounded-xl shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] overflow-hidden">
      {/* Table Header Bar */}
      <div className="p-4 sm:p-5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-text-primary text-sm sm:text-base">
              Recent Sales Register
            </h3>
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-light-background border border-border text-text-muted">
              Live Stream
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Real-time feed of all completed and cancelled transactions
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button className="px-3 py-1.5 text-xs font-medium text-text-secondary bg-light-background hover:bg-light-surface border border-border rounded-lg transition flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">file_download</span>
            <span>Excel Export</span>
          </button>
          <button className="px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary-subtle border border-primary/20 rounded-lg transition">
            View Full Register →
          </button>
        </div>
      </div>

      {/* Desktop Table View */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-light-background/80 border-b border-border text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              <th className="py-3 px-4">Invoice #</th>
              <th className="py-3 px-4">Time &amp; Partner</th>
              <th className="py-3 px-4">Customer</th>
              <th className="py-3 px-4">Items Preview</th>
              <th className="py-3 px-4">Payment</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Amount</th>
              <th className="py-3 px-4 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-xs">
            {bills.map((bill) => {
              const isCancelled = bill.status === 'cancelled';
              return (
                <tr
                  key={bill.id}
                  className={`hover:bg-light-background/50 transition ${
                    isCancelled ? 'bg-danger-subtle/10 opacity-75' : ''
                  }`}
                >
                  <td className="py-3 px-4 font-mono font-medium text-text-primary whitespace-nowrap">
                    {bill.bill_number}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="font-mono text-text-secondary">{bill.time}</div>
                    <div className="text-[10px] text-text-muted">{bill.created_by_name}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-text-primary">{bill.customer_name || 'Walk-in Customer'}</div>
                    {bill.customer_phone && (
                      <div className="text-[10px] text-text-muted font-mono">{bill.customer_phone}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 max-w-xs truncate text-text-secondary" title={bill.items_summary}>
                    {bill.items_summary}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {getPaymentBadge(bill.payment_mode)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {isCancelled ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-danger-subtle text-danger-dark">
                        Cancelled
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-success-subtle text-success-dark">
                        Completed
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-text-primary whitespace-nowrap">
                    <span className={isCancelled ? 'line-through text-text-muted' : ''}>
                      ₹{bill.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-center whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => onViewBill(bill)}
                        title="View details"
                        className="p-1 text-text-muted hover:text-primary hover:bg-primary-subtle rounded transition"
                      >
                        <span className="material-symbols-outlined text-[16px]">visibility</span>
                      </button>
                      <button
                        onClick={() => onPrintThermal(bill)}
                        title="Thermal Print Receipt"
                        className="p-1 text-text-muted hover:text-text-primary hover:bg-light-background rounded transition"
                      >
                        <span className="material-symbols-outlined text-[16px]">print</span>
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Card View */}
      <div className="md:hidden divide-y divide-border">
        {bills.map((bill) => {
          const isCancelled = bill.status === 'cancelled';
          return (
            <article
              key={bill.id}
              onClick={() => onViewBill(bill)}
              className={`p-3.5 flex flex-col gap-2 hover:bg-light-background/60 active:bg-light-background transition cursor-pointer ${
                isCancelled ? 'bg-danger-subtle/10' : ''
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-text-primary">
                    {bill.bill_number}
                  </span>
                  {getPaymentBadge(bill.payment_mode)}
                </div>
                <div className="font-mono text-sm font-bold text-text-primary">
                  <span className={isCancelled ? 'line-through text-text-muted' : ''}>
                    ₹{bill.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-text-primary">
                  {bill.customer_name || 'Walk-in Customer'}
                </span>
                <span className="text-[10px] text-text-muted font-mono">{bill.time}</span>
              </div>

              <div className="text-[11px] text-text-muted truncate">
                {bill.items_summary}
              </div>

              <div className="flex items-center justify-between pt-1 text-[10px] text-text-muted border-t border-border-subtle">
                <span>By {bill.created_by_name}</span>
                {isCancelled ? (
                  <span className="font-semibold text-danger-dark">Cancelled</span>
                ) : (
                  <span className="font-semibold text-success-dark">Completed</span>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
