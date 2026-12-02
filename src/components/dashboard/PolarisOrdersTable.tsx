import React, { useState } from 'react';
import type { Bill } from '../../types';

interface PolarisOrdersTableProps {
  bills: Bill[];
  onViewBill: (bill: Bill) => void;
  onPrintThermal: (bill: Bill) => void;
}

export const PolarisOrdersTable: React.FC<PolarisOrdersTableProps> = ({
  bills,
  onViewBill,
  onPrintThermal,
}) => {
  const [activeTab, setActiveTab] = useState<'all' | 'completed' | 'udhaar' | 'cancelled'>('all');
  const [filterQuery, setFilterQuery] = useState('');

  const filteredBills = bills.filter((bill) => {
    // Tab filter
    if (activeTab === 'completed' && bill.status !== 'completed') return false;
    if (activeTab === 'cancelled' && bill.status !== 'cancelled') return false;
    if (activeTab === 'udhaar' && bill.payment_mode !== 'udhaar') return false;

    // Search query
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
        <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-polaris-success-subtle text-polaris-success">
          <span className="w-1.5 h-1.5 rounded-full bg-polaris-success"></span>
          Paid
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-polaris-critical-subtle text-polaris-critical">
        <span className="w-1.5 h-1.5 rounded-full bg-polaris-critical"></span>
        Cancelled
      </span>
    );
  };

  const getPaymentBadge = (mode: string) => {
    switch (mode) {
      case 'upi':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 uppercase">UPI / QR</span>;
      case 'cash':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 uppercase">Cash</span>;
      case 'udhaar':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-red-50 text-red-700 uppercase">Credit</span>;
      case 'card':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 uppercase">Card</span>;
      case 'bank_transfer':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-800 uppercase">Bank</span>;
      default:
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-zinc-100 text-zinc-800 uppercase">{mode}</span>;
    }
  };

  return (
    <div className="bg-polaris-surface border border-polaris-border rounded-xl shadow-polaris-card overflow-hidden">
      {/* Polaris Segmented View Tabs */}
      <div className="border-b border-polaris-border px-3 pt-2 flex items-center justify-between overflow-x-auto">
        <div className="flex items-center gap-1">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition ${
              activeTab === 'all'
                ? 'border-polaris-text text-polaris-text font-semibold'
                : 'border-transparent text-polaris-text-subdued hover:text-polaris-text'
            }`}
          >
            All Orders ({bills.length})
          </button>
          <button
            onClick={() => setActiveTab('completed')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition ${
              activeTab === 'completed'
                ? 'border-polaris-text text-polaris-text font-semibold'
                : 'border-transparent text-polaris-text-subdued hover:text-polaris-text'
            }`}
          >
            Completed
          </button>
          <button
            onClick={() => setActiveTab('udhaar')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition ${
              activeTab === 'udhaar'
                ? 'border-polaris-text text-polaris-text font-semibold'
                : 'border-transparent text-polaris-text-subdued hover:text-polaris-text'
            }`}
          >
            Credit (On Account)
          </button>
          <button
            onClick={() => setActiveTab('cancelled')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition ${
              activeTab === 'cancelled'
                ? 'border-polaris-text text-polaris-text font-semibold'
                : 'border-transparent text-polaris-text-subdued hover:text-polaris-text'
            }`}
          >
            Cancelled
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2 pb-1.5">
          <button className="px-2.5 py-1 text-xs font-medium text-polaris-text bg-white border border-polaris-border hover:bg-polaris-surface-hover rounded-lg transition shadow-sm flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px]">file_download</span>
            Export
          </button>
        </div>
      </div>

      {/* Polaris Table Search & Filter Bar */}
      <div className="p-2.5 border-b border-polaris-border bg-polaris-surface flex items-center gap-2">
        <div className="relative flex-1">
          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-polaris-text-subdued text-[16px]">
            filter_list
          </span>
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter orders by customer, items or order #..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-polaris-border rounded-lg text-polaris-text placeholder:text-polaris-text-disabled focus:outline-none focus:border-zinc-700"
          />
        </div>
      </div>

      {/* Polaris Index Table (Desktop) */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-polaris-surface border-b border-polaris-border text-polaris-text-subdued font-medium text-[11px]">
              <th className="py-2.5 px-4 font-semibold">Order</th>
              <th className="py-2.5 px-4 font-semibold">Date &amp; Time</th>
              <th className="py-2.5 px-4 font-semibold">Customer</th>
              <th className="py-2.5 px-4 font-semibold">Payment</th>
              <th className="py-2.5 px-4 font-semibold">Status</th>
              <th className="py-2.5 px-4 font-semibold">Items</th>
              <th className="py-2.5 px-4 font-semibold text-right">Total</th>
              <th className="py-2.5 px-4 font-semibold text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-polaris-border-subtle">
            {filteredBills.map((bill) => {
              const isCancelled = bill.status === 'cancelled';
              return (
                <tr
                  key={bill.id}
                  className={`hover:bg-polaris-surface-hover transition cursor-pointer ${
                    isCancelled ? 'bg-red-50/20' : ''
                  }`}
                  onClick={() => onViewBill(bill)}
                >
                  <td className="py-3 px-4 font-semibold text-polaris-interactive font-mono">
                    #{bill.bill_number.replace('INV-2026-', '')}
                  </td>
                  <td className="py-3 px-4 text-polaris-text-subdued font-mono text-[11px]">
                    {bill.time}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-polaris-text">{bill.customer_name || 'Walk-in customer'}</div>
                    {bill.customer_phone && (
                      <div className="text-[10px] text-polaris-text-subdued font-mono">{bill.customer_phone}</div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    {getPaymentBadge(bill.payment_mode)}
                  </td>
                  <td className="py-3 px-4">
                    {getStatusBadge(bill.status)}
                  </td>
                  <td className="py-3 px-4 max-w-[200px] truncate text-polaris-text-subdued" title={bill.items_summary}>
                    {bill.items_summary}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-polaris-text">
                    <span className={isCancelled ? 'line-through text-polaris-text-disabled' : ''}>
                      ₹{bill.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => onViewBill(bill)}
                        title="View details"
                        className="p-1 text-polaris-text-subdued hover:text-polaris-text hover:bg-polaris-border-subtle rounded transition"
                      >
                        <span className="material-symbols-outlined text-[16px]">visibility</span>
                      </button>
                      <button
                        onClick={() => onPrintThermal(bill)}
                        title="Print Thermal Receipt"
                        className="p-1 text-polaris-text-subdued hover:text-polaris-text hover:bg-polaris-border-subtle rounded transition"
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
      <div className="md:hidden divide-y divide-polaris-border-subtle">
        {filteredBills.map((bill) => (
          <div
            key={bill.id}
            onClick={() => onViewBill(bill)}
            className="p-3.5 space-y-2 hover:bg-polaris-surface-hover active:bg-polaris-surface-selected transition cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-polaris-interactive font-mono text-xs">
                #{bill.bill_number.replace('INV-2026-', '')}
              </span>
              <span className="font-mono font-bold text-sm text-polaris-text">
                ₹{bill.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-polaris-text">{bill.customer_name || 'Walk-in'}</span>
              <div className="flex items-center gap-1.5">
                {getPaymentBadge(bill.payment_mode)}
                {getStatusBadge(bill.status)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
