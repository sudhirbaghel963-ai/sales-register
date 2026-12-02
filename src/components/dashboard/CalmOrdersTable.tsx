import React, { useState, useMemo } from 'react';
import type { Bill } from '../../types';

interface CalmOrdersTableProps {
  bills: Bill[];
  isLoading?: boolean;
  onViewBill: (bill: Bill) => void;
  onPrintThermal: (bill: Bill) => void;
}

export const CalmOrdersTable: React.FC<CalmOrdersTableProps> = React.memo(({
  bills,
  isLoading = false,
  onViewBill,
  onPrintThermal,
}) => {
  const [activeTab, setActiveTab] = useState<'all' | 'completed' | 'udhaar' | 'cancelled'>('all');
  const [filterQuery, setFilterQuery] = useState('');

  const { completedCount, udhaarCount, cancelledCount } = useMemo(() => {
    let completed = 0;
    let udhaar = 0;
    let cancelled = 0;
    for (const b of bills) {
      if (b.status === 'completed') completed++;
      else if (b.status === 'cancelled') cancelled++;
      if (b.payment_mode === 'udhaar') udhaar++;
    }
    return { completedCount: completed, udhaarCount: udhaar, cancelledCount: cancelled };
  }, [bills]);

  const filteredBills = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return bills.filter((bill) => {
      if (activeTab === 'completed' && bill.status !== 'completed') return false;
      if (activeTab === 'cancelled' && bill.status !== 'cancelled') return false;
      if (activeTab === 'udhaar' && bill.payment_mode !== 'udhaar') return false;

      if (q) {
        const matchNumber = bill.bill_number.toLowerCase().includes(q);
        const matchCustomer = (bill.customer_name || '').toLowerCase().includes(q);
        const matchItems = (bill.items_summary || '').toLowerCase().includes(q);
        return matchNumber || matchCustomer || matchItems;
      }
      return true;
    });
  }, [bills, activeTab, filterQuery]);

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
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-badge-pending-bg text-cm-badge-pending-text">Credit</span>;
      case 'card':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-badge-neutral-bg text-cm-badge-neutral-text">Card</span>;
      case 'bank_transfer':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-badge-neutral-bg text-cm-badge-neutral-text">Bank</span>;
      case 'cheque':
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-badge-neutral-bg text-cm-badge-neutral-text">Cheque</span>;
      default:
        return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-cm-pill bg-cm-badge-neutral-bg text-cm-badge-neutral-text">{mode}</span>;
    }
  };

  const handleExport = () => {
    if (bills.length === 0) {
      alert('No orders available to export.');
      return;
    }

    const headers = [
      'Bill Number',
      'Date',
      'Time',
      'Customer Name',
      'Customer Phone',
      'Payment Mode',
      'Status',
      'Total Amount',
      'Billed By',
      'Items',
    ];

    const rows = filteredBills.map((b) => [
      b.bill_number,
      b.bill_date,
      b.time,
      `"${(b.customer_name || 'Walk-in Customer').replace(/"/g, '""')}"`,
      `"${b.customer_phone || ''}"`,
      b.payment_mode,
      b.status,
      b.total_amount,
      `"${(b.created_by_name || '').replace(/"/g, '""')}"`,
      `"${(b.items_summary || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `sales_orders_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="bg-cm-surface border border-cm-border rounded-cm-card shadow-cm-card overflow-hidden">
      {/* Tab Filter Header */}
      <div className="border-b border-cm-border px-2.5 sm:px-4 pt-1 sm:pt-2 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs border-b-2 whitespace-nowrap transition ${
              activeTab === 'all'
                ? 'border-cm-text text-cm-text font-semibold'
                : 'border-transparent text-cm-text-muted hover:text-cm-text'
            }`}
          >
            All Orders ({bills.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('completed')}
            className={`px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs border-b-2 whitespace-nowrap transition ${
              activeTab === 'completed'
                ? 'border-cm-text text-cm-text font-semibold'
                : 'border-transparent text-cm-text-muted hover:text-cm-text'
            }`}
          >
            Completed ({completedCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('udhaar')}
            className={`px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs border-b-2 whitespace-nowrap transition ${
              activeTab === 'udhaar'
                ? 'border-cm-text text-cm-text font-semibold'
                : 'border-transparent text-cm-text-muted hover:text-cm-text'
            }`}
          >
            Credit ({udhaarCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cancelled')}
            className={`px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs border-b-2 whitespace-nowrap transition ${
              activeTab === 'cancelled'
                ? 'border-cm-text text-cm-text font-semibold'
                : 'border-transparent text-cm-text-muted hover:text-cm-text'
            }`}
          >
            Cancelled ({cancelledCount})
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2 pb-1.5">
          <button
            type="button"
            onClick={handleExport}
            disabled={bills.length === 0}
            className="h-7 px-2.5 text-xs font-medium text-cm-text bg-cm-surface border border-cm-border hover:bg-cm-surface-hover rounded-cm-input transition flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
          >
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

      {/* Main Content: Either Skeleton, Empty State or Populated Table */}
      {isLoading && bills.length === 0 ? (
        <div className="p-4 space-y-2.5">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="h-10 bg-cm-divider/50 rounded-cm-input animate-pulse" />
          ))}
        </div>
      ) : filteredBills.length === 0 ? (
        <div className="py-12 px-4 text-center">
          <div className="w-12 h-12 rounded-full bg-cm-surface-subtle border border-cm-border mx-auto flex items-center justify-center text-cm-text-disabled mb-3">
            <span className="material-symbols-outlined text-[24px]">receipt_long</span>
          </div>
          <h4 className="text-sm font-semibold text-cm-text">No transactions recorded</h4>
          <p className="text-xs text-cm-text-muted mt-1 max-w-sm mx-auto">
            {filterQuery
              ? `No orders matching "${filterQuery}".`
              : activeTab === 'all'
              ? 'No sales or credit orders in the register yet for today.'
              : `No ${activeTab} orders recorded.`}
          </p>
        </div>
      ) : (
        <>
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
                            type="button"
                            onClick={() => onViewBill(bill)}
                            title="View details"
                            className="p-1 text-cm-text-muted hover:text-cm-text hover:bg-cm-divider rounded-cm-sm transition"
                          >
                            <span className="material-symbols-outlined text-[16px]">visibility</span>
                          </button>
                          <button
                            type="button"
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
        </>
      )}
    </div>
  );
});
