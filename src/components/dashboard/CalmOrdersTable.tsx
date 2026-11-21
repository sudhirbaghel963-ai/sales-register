import React, { useState } from 'react';
import type { Bill } from '../../types';

interface CalmOrdersTableProps {
  bills: Bill[];
  onViewBill: (bill: Bill) => void;
  onPrintThermal: (bill: Bill) => void;
}

export const CalmOrdersTable: React.FC<CalmOrdersTableProps> = ({
  bills,
  onViewBill,
  onPrintThermal,
}) => {
  const [activeTab, setActiveTab] = useState<'all' | 'completed' | 'udhaar' | 'cancelled'>('all');
  const [filterQuery, setFilterQuery] = useState('');

  const filteredBills = bills.filter((bill) => {
    if (activeTab === 'completed' && bill.status !== 'completed') return false;
    if (activeTab === 'cancelled' && bill.status !== 'cancelled') return false;
    if (activeTab === 'udhaar' && bill.payment_mode !== 'udhaar') return false;

    if (filterQuery) {
      const q = filterQuery.toLowerCase();
      const matchNumber = bill.bill_number.toLowerCase().includes(q);
      const matchCustomer = (bill.customer_name || '').toLowerCase().includes(q);
      const matchItems = bill.items_summary.toLowerCase().includes(q);
      return matchNumber || matchCustomer || matchItems;
    }
    return true;
  });

  const getStatusBadge = (status: string) => {
    if (status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-cm-pill bg-cm-badge-paid-bg text-cm-badge-paid-text">
          <span className="w-1.5 h-1.5 rounded-full bg-cm-badge-paid-text"></span>
          Paid
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-cm-pill bg-cm-badge-critical-bg text-cm-badge-critical-text">
        <span className="w-1.5 h-1.5 rounded-full bg-cm-badge-critical-text"></span>
        Cancelled
      </span>
    );
  };

  const getPaymentBadge = (mode: string) => {
    switch (mode) {
      case 'upi':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-badge-paid-bg text-cm-badge-paid-text">UPI / QR</span>;
      case 'cash':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-surface-subtle text-cm-text border border-cm-border">Cash</span>;
      case 'udhaar':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-badge-pending-bg text-cm-badge-pending-text">Udhaar</span>;
      case 'card':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-badge-neutral-bg text-cm-badge-neutral-text">Card</span>;
      case 'bank_transfer':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-badge-neutral-bg text-cm-badge-neutral-text">Bank</span>;
      default:
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-badge-neutral-bg text-cm-badge-neutral-text">{mode}</span>;
    }
  };

  return (
    <div className="bg-cm-surface border border-cm-border rounded-cm-card shadow-cm-card overflow-hidden">
      {/* Tab Filter Header */}
      <div className="border-b border-cm-border px-3 sm:px-4 pt-2 flex items-center justify-between overflow-x-auto">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3 py-2 text-xs border-b-2 transition ${
              activeTab === 'all'
                ? 'border-cm-text text-cm-text font-semibold'
                : 'border-transparent text-cm-text-muted hover:text-cm-text'
            }`}
          >
            All Orders ({bills.length})
          </button>
          <button
            onClick={() => setActiveTab('completed')}
            className={`px-3 py-2 text-xs border-b-2 transition ${
              activeTab === 'completed'
                ? 'border-cm-text text-cm-text font-semibold'
                : 'border-transparent text-cm-text-muted hover:text-cm-text'
            }`}
          >
            Completed
          </button>
          <button
            onClick={() => setActiveTab('udhaar')}
            className={`px-3 py-2 text-xs border-b-2 transition ${
              activeTab === 'udhaar'
                ? 'border-cm-text text-cm-text font-semibold'
                : 'border-transparent text-cm-text-muted hover:text-cm-text'
            }`}
          >
            Udhaar (Credit)
          </button>
          <button
            onClick={() => setActiveTab('cancelled')}
            className={`px-3 py-2 text-xs border-b-2 transition ${
              activeTab === 'cancelled'
                ? 'border-cm-text text-cm-text font-semibold'
                : 'border-transparent text-cm-text-muted hover:text-cm-text'
            }`}
          >
            Cancelled
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2 pb-1.5">
          <button className="h-7 px-2.5 text-xs font-medium text-cm-text bg-cm-surface border border-cm-border hover:bg-cm-surface-hover rounded-cm-input transition flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px]">file_download</span>
            Export
          </button>
        </div>
      </div>

      {/* Search Input Bar */}
      <div className="p-2.5 border-b border-cm-border bg-cm-surface-subtle flex items-center gap-2">
        <div className="relative flex-1">
          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-cm-text-disabled text-[16px]">
            search
          </span>
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter orders by customer, items or bill #..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-cm-surface border border-cm-border rounded-cm-input text-cm-text placeholder:text-cm-text-disabled focus:outline-none focus:border-cm-primary"
          />
        </div>
      </div>

      {/* Desktop Table View */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-cm-surface border-b border-cm-border text-cm-text-muted text-[11px]">
              <th className="py-2.5 px-4 font-semibold">Order</th>
              <th className="py-2.5 px-4 font-semibold">Time</th>
              <th className="py-2.5 px-4 font-semibold">Customer</th>
              <th className="py-2.5 px-4 font-semibold">Tender Mode</th>
              <th className="py-2.5 px-4 font-semibold">Status</th>
              <th className="py-2.5 px-4 font-semibold">Items</th>
              <th className="py-2.5 px-4 font-semibold text-right">Total Amount</th>
              <th className="py-2.5 px-4 font-semibold text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cm-divider">
            {filteredBills.map((bill) => {
              const isCancelled = bill.status === 'cancelled';
              return (
                <tr
                  key={bill.id}
                  className="hover:bg-cm-surface-hover transition cursor-pointer"
                  onClick={() => onViewBill(bill)}
                >
                  <td className="py-3 px-4 font-semibold text-cm-text font-mono">
                    #{bill.bill_number.replace('INV-2026-', '')}
                  </td>
                  <td className="py-3 px-4 text-cm-text-muted font-mono text-[11px]">
                    {bill.time}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-cm-text">{bill.customer_name || 'Walk-in Customer'}</div>
                    {bill.customer_phone && (
                      <div className="text-[10px] text-cm-text-muted font-mono">{bill.customer_phone}</div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    {getPaymentBadge(bill.payment_mode)}
                  </td>
                  <td className="py-3 px-4">
                    {getStatusBadge(bill.status)}
                  </td>
                  <td className="py-3 px-4 max-w-[200px] truncate text-cm-text-muted" title={bill.items_summary}>
                    {bill.items_summary}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-cm-text">
                    <span className={isCancelled ? 'line-through text-cm-text-disabled' : ''}>
                      ₹{bill.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => onViewBill(bill)}
                        title="View details"
                        className="p-1 text-cm-text-muted hover:text-cm-text hover:bg-cm-divider rounded-cm-sm transition"
                      >
                        <span className="material-symbols-outlined text-[16px]">visibility</span>
                      </button>
                      <button
                        onClick={() => onPrintThermal(bill)}
                        title="Print Thermal Receipt"
                        className="p-1 text-cm-text-muted hover:text-cm-text hover:bg-cm-divider rounded-cm-sm transition"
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

      {/* Mobile Feed */}
      <div className="md:hidden divide-y divide-cm-divider">
        {filteredBills.map((bill) => (
          <div
            key={bill.id}
            onClick={() => onViewBill(bill)}
            className="p-3.5 space-y-1.5 hover:bg-cm-surface-hover active:bg-cm-surface-subtle transition cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-cm-text font-mono text-xs">
                #{bill.bill_number.replace('INV-2026-', '')}
              </span>
              <span className="font-mono font-bold text-sm text-cm-text">
                ₹{bill.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-cm-text">{bill.customer_name || 'Walk-in'}</span>
              <div className="flex items-center gap-1.5">
                {getPaymentBadge(bill.payment_mode)}
                {getStatusBadge(bill.status)}
              </div>
            </div>
            <div className="text-[11px] text-cm-text-muted truncate">
              {bill.items_summary}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
