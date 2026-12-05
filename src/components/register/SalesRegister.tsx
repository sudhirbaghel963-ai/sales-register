import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import { getShopSettings, subscribeCacheInvalidation } from '../../lib/appCache';
import type { BillWithDetails, ShopSettings } from '../../types';
import { formatPaymentModeLabel, formatPaymentModeUpper } from '../../utils/paymentModeUtils';
import { formatAdjustmentINR } from '../../utils/billAdjustmentUtils';
import { ExportExcelControl } from '../common/ExportExcelControl';

const BillDetailModal = lazy(() =>
  import('./BillDetailModal').then((m) => ({ default: m.BillDetailModal }))
);
const EditBillModal = lazy(() =>
  import('./EditBillModal').then((m) => ({ default: m.EditBillModal }))
);
const CancelBillModal = lazy(() =>
  import('./CancelBillModal').then((m) => ({ default: m.CancelBillModal }))
);
const ThermalReceipt = lazy(() =>
  import('../billing/ThermalReceipt').then((m) => ({ default: m.ThermalReceipt }))
);
const CustomerDetailDrawer = lazy(() =>
  import('../customers/CustomerDetailDrawer').then((m) => ({ default: m.CustomerDetailDrawer }))
);

interface SalesRegisterProps {
  onNewBillClick?: () => void;
  isActive?: boolean;
}

export const SalesRegister: React.FC<SalesRegisterProps> = ({ onNewBillClick, isActive = true }) => {
  // Data State
  const [bills, setBills] = useState<BillWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shopSettings, setShopSettings] = useState<ShopSettings | null>(null);

  // Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [paymentModeFilter, setPaymentModeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [creatorFilter, setCreatorFilter] = useState<string>('all');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // Modals State
  const [selectedBillForDetail, setSelectedBillForDetail] = useState<BillWithDetails | null>(null);
  const [selectedBillForEdit, setSelectedBillForEdit] = useState<BillWithDetails | null>(null);
  const [selectedBillForCancel, setSelectedBillForCancel] = useState<BillWithDetails | null>(null);
  const [selectedBillForPrint, setSelectedBillForPrint] = useState<BillWithDetails | null>(null);
  const [selectedCustomerIdForDrawer, setSelectedCustomerIdForDrawer] = useState<string | null>(null);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const needsRefreshRef = useRef(false);

  // Load Bills from Supabase with selective columns
  const loadBills = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      needsRefreshRef.current = false;

      const [billsRes, settingsData] = await Promise.all([
        supabase
          .from('bills')
          .select(`
            id,
            bill_number,
            bill_date,
            customer_id,
            subtotal_amount,
            adjustment_amount,
            total_amount,
            payment_mode,
            status,
            created_by,
            cancelled_by,
            cancelled_at,
            cancellation_reason,
            notes,
            created_at,
            updated_at,
            customer:customers(id, name, phone, address),
            created_by_profile:profiles!bills_created_by_fkey(full_name, username),
            cancelled_by_profile:profiles!bills_cancelled_by_fkey(full_name, username),
            bill_items(id, bill_id, product_id, product_name, unit, quantity, unit_price, total_price, sort_order)
          `)
          .order('created_at', { ascending: false }),
        getShopSettings(),
      ]);

      if (billsRes.error) {
        throw billsRes.error;
      }

      if (settingsData) setShopSettings(settingsData);
      setBills((billsRes.data as unknown as BillWithDetails[]) || []);
    } catch (err: any) {
      console.error('Error fetching bills:', err);
      setError(err.message || 'Failed to load sales register records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBills();

    const unsub = subscribeCacheInvalidation((scopes) => {
      if (scopes.has('settings')) {
        getShopSettings().then((s) => s && setShopSettings(s)).catch(() => {});
      }
      if (scopes.has('bills') || scopes.has('customers') || scopes.has('all')) {
        if (isActiveRef.current) {
          loadBills();
        } else {
          needsRefreshRef.current = true;
        }
      }
    });

    return unsub;
  }, [loadBills]);

  useEffect(() => {
    if (isActive && needsRefreshRef.current) {
      loadBills();
    }
  }, [isActive, loadBills]);

  // Unique creators list for filter dropdown
  const creators = useMemo(() => {
    const map = new Map<string, string>();
    bills.forEach((b) => {
      if (b.created_by && b.created_by_profile) {
        map.set(b.created_by, b.created_by_profile.full_name || b.created_by_profile.username);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [bills]);

  // Clear all filters
  const handleClearFilters = () => {
    setSearchQuery('');
    setStartDate('');
    setEndDate('');
    setPaymentModeFilter('all');
    setStatusFilter('all');
    setCreatorFilter('all');
    setCurrentPage(1);
  };

  const isFilterActive =
    searchQuery.trim() !== '' ||
    startDate !== '' ||
    endDate !== '' ||
    paymentModeFilter !== 'all' ||
    statusFilter !== 'all' ||
    creatorFilter !== 'all';

  // Filtered Bills logic
  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      // 1. Search filter: Bill number, Customer name, Customer phone, Product name
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase();
        const billNumMatch = b.bill_number?.toLowerCase().includes(query);
        const custNameMatch = b.customer?.name?.toLowerCase().includes(query);
        const custPhoneMatch = b.customer?.phone?.toLowerCase().includes(query);
        const productMatch = b.bill_items?.some((item) =>
          item.product_name.toLowerCase().includes(query)
        );

        if (!billNumMatch && !custNameMatch && !custPhoneMatch && !productMatch) {
          return false;
        }
      }

      // 2. Date Range filter (using bill_date 'YYYY-MM-DD')
      if (startDate && b.bill_date < startDate) {
        return false;
      }
      if (endDate && b.bill_date > endDate) {
        return false;
      }

      // 3. Payment Mode filter
      if (paymentModeFilter !== 'all' && b.payment_mode !== paymentModeFilter) {
        return false;
      }

      // 4. Status filter
      if (statusFilter !== 'all' && b.status !== statusFilter) {
        return false;
      }

      // 5. Creator filter
      if (creatorFilter !== 'all' && b.created_by !== creatorFilter) {
        return false;
      }

      return true;
    });
  }, [bills, searchQuery, startDate, endDate, paymentModeFilter, statusFilter, creatorFilter]);

  // Reset page when filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, startDate, endDate, paymentModeFilter, statusFilter, creatorFilter]);

  // Pagination slicing
  const totalPages = Math.ceil(filteredBills.length / itemsPerPage) || 1;
  const paginatedBills = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredBills.slice(start, start + itemsPerPage);
  }, [filteredBills, currentPage, itemsPerPage]);

  // Summary Metrics of filtered bills
  const summaryMetrics = useMemo(() => {
    let activeTotal = 0;
    let completedCount = 0;
    let cancelledCount = 0;

    filteredBills.forEach((b) => {
      if (b.status === 'completed') {
        activeTotal += Number(b.total_amount) || 0;
        completedCount++;
      } else if (b.status === 'cancelled') {
        cancelledCount++;
      }
    });

    return {
      activeTotal,
      completedCount,
      cancelledCount,
      totalCount: filteredBills.length,
    };
  }, [filteredBills]);

  // Format currency
  const formatINR = (val: number) => {
    return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
  };

  return (
    <div className="space-y-4">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-border shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-2xl text-primary">receipt_long</span>
            <h1 className="text-lg font-bold text-text-primary tracking-tight">Sales Register</h1>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200">
              {bills.length} Total Bills
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Real-time sales invoices, line-item audits, edits and cancellation management
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ExportExcelControl
            title="Bills & Transactions"
            description="Export filtered bills register with itemized details"
            defaultPreset="all_time"
            initialStartDate={startDate}
            initialEndDate={endDate}
            compactMobile
            activeFilterSummary={
              [
                searchQuery.trim() && `Search: "${searchQuery.trim()}"`,
                paymentModeFilter !== 'all' && `Mode: ${formatPaymentModeLabel(paymentModeFilter)}`,
                statusFilter !== 'all' && `Status: ${statusFilter}`,
                creatorFilter !== 'all' && 'Created By filter active',
              ]
                .filter(Boolean)
                .join(' • ') || undefined
            }
            onExport={async ({ preset, customStart, customEnd }) => {
              const svc = await import('../../utils/excelExportService');
              return svc.runBillsTransactionsPageExport({
                preset,
                customStart,
                customEnd,
                searchQuery,
                paymentModeFilter,
                statusFilter,
                creatorFilter,
              });
            }}
          />

          <button
            onClick={loadBills}
            disabled={loading}
            className="p-2 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg border border-border transition flex items-center justify-center"
            title="Refresh list"
          >
            <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
          </button>

          {onNewBillClick && (
            <button
              onClick={onNewBillClick}
              className="py-2 px-3.5 bg-primary hover:bg-primary-hover active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              <span>New Bill (F2)</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Summary KPI Ribbon (Reflects Filtered Records) */}
      <div className="vm-section-enter vm-stagger-1 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="vm-card-hover bg-white border border-border p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Filtered Revenue</span>
          <div className="text-base sm:text-lg font-black text-primary font-mono mt-0.5">
            {formatINR(summaryMetrics.activeTotal)}
          </div>
          <p className="text-[10px] text-emerald-700 font-medium">Excludes cancelled bills</p>
        </div>

        <div className="bg-white border border-border p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Active Bills</span>
          <div className="text-base sm:text-lg font-black text-text-primary font-mono mt-0.5">
            {summaryMetrics.completedCount}
          </div>
          <p className="text-[10px] text-text-muted">Settled &amp; Credit valid</p>
        </div>

        <div className="bg-white border border-border p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Cancelled Bills</span>
          <div className="text-base sm:text-lg font-black text-red-600 font-mono mt-0.5">
            {summaryMetrics.cancelledCount}
          </div>
          <p className="text-[10px] text-text-muted">Reversed &amp; voided</p>
        </div>

        <div className="bg-white border border-border p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Total Matched</span>
          <div className="text-base sm:text-lg font-black text-text-primary font-mono mt-0.5">
            {summaryMetrics.totalCount}
          </div>
          <p className="text-[10px] text-text-muted">Current view records</p>
        </div>
      </div>

      {/* 3. Search and Multi-Filter Bar */}
      <div className="vm-section-enter vm-stagger-2 bg-white border border-border rounded-xl p-3.5 space-y-3 shadow-xs">
        {/* Main Search Row */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1">
            <span className="material-symbols-outlined absolute left-3 top-2.5 text-[18px] text-text-muted">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Bill #, Customer name, Phone, or Product name..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-text-muted hover:text-text-primary"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            )}
          </div>

          {isFilterActive && (
            <button
              onClick={handleClearFilters}
              className="px-3 py-2 text-xs font-semibold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg flex items-center justify-center gap-1 transition"
            >
              <span className="material-symbols-outlined text-[16px]">filter_alt_off</span>
              <span>Clear Filters</span>
            </button>
          )}
        </div>

        {/* Filter Selectors Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 pt-2 border-t border-border/60 text-xs">
          {/* Date From */}
          <div>
            <label className="block text-[10px] font-bold text-text-muted uppercase mb-1">From Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-2 py-1.5 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary"
            />
          </div>

          {/* Date To */}
          <div>
            <label className="block text-[10px] font-bold text-text-muted uppercase mb-1">To Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full px-2 py-1.5 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary"
            />
          </div>

          {/* Payment Mode */}
          <div>
            <label className="block text-[10px] font-bold text-text-muted uppercase mb-1">Payment Mode</label>
            <select
              value={paymentModeFilter}
              onChange={(e) => setPaymentModeFilter(e.target.value)}
              className="w-full px-2 py-1.5 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary capitalize"
            >
              <option value="all">All Modes</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="cheque">Cheque</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="udhaar">Credit (On Account)</option>
            </select>
          </div>

          {/* Bill Status */}
          <div>
            <label className="block text-[10px] font-bold text-text-muted uppercase mb-1">Bill Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-2 py-1.5 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary capitalize"
            >
              <option value="all">All Statuses</option>
              <option value="completed">Active (Completed)</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          {/* Billed By */}
          <div>
            <label className="block text-[10px] font-bold text-text-muted uppercase mb-1">Billed By</label>
            <select
              value={creatorFilter}
              onChange={(e) => setCreatorFilter(e.target.value)}
              className="w-full px-2 py-1.5 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary"
            >
              <option value="all">All Staff</option>
              {creators.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Error Notice */}
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">error</span>
            <span>{error}</span>
          </div>
          <button onClick={loadBills} className="underline font-bold hover:text-red-900">
            Retry
          </button>
        </div>
      )}

      {/* 4. Table / Card Container */}
      <div className="vm-section-enter vm-stagger-3 bg-white border border-border rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center space-y-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs text-text-muted">Loading sales register records...</p>
          </div>
        ) : paginatedBills.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <span className="material-symbols-outlined text-4xl text-text-muted">receipt</span>
            <h3 className="text-sm font-bold text-text-primary">No bills found</h3>
            <p className="text-xs text-text-muted max-w-xs mx-auto">
              {isFilterActive
                ? 'No transactions matched your search or filter criteria. Try clearing filters.'
                : 'No sales recorded yet. Click New Bill to create your first invoice.'}
            </p>
            {isFilterActive && (
              <button
                onClick={handleClearFilters}
                className="mt-2 px-3 py-1.5 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition"
              >
                Reset All Filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table View (Hidden on mobile) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-background border-b border-border text-[11px] text-text-muted font-bold tracking-wider uppercase">
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-3">Date &amp; Time</th>
                    <th className="py-3 px-3">Customer</th>
                    <th className="py-3 px-3">Items Summary</th>
                    <th className="py-3 px-3">Payment</th>
                    <th className="py-3 px-3 text-right">Amount</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3">Billed By</th>
                    <th className="py-3 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {paginatedBills.map((bill) => {
                    const isCancelled = bill.status === 'cancelled';
                    const formattedDate = new Date(bill.bill_date || bill.created_at).toLocaleDateString(
                      'en-IN',
                      { day: '2-digit', month: 'short', year: 'numeric' }
                    );
                    const formattedTime = new Date(bill.created_at).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });

                    // Build items summary preview
                    const itemsCount = bill.bill_items?.length || 0;
                    const itemsNames = (bill.bill_items || [])
                      .slice(0, 2)
                      .map((i) => i.product_name)
                      .join(', ');
                    const itemsExtra = itemsCount > 2 ? ` +${itemsCount - 2} more` : '';

                    return (
                      <tr
                        key={bill.id}
                        className={`hover:bg-zinc-50/80 transition ${
                          isCancelled ? 'bg-red-50/30 text-zinc-500' : ''
                        }`}
                      >
                        {/* Invoice # */}
                        <td className="py-3 px-4">
                          <button
                            onClick={() => setSelectedBillForDetail(bill)}
                            className="font-mono font-bold text-primary hover:underline"
                          >
                            {bill.bill_number}
                          </button>
                        </td>

                        {/* Date & Time */}
                        <td className="py-3 px-3 text-text-muted text-[11px]">
                          <div>{formattedDate}</div>
                          <div className="text-[10px] text-zinc-400">{formattedTime}</div>
                        </td>

                        {/* Customer */}
                        <td className="py-3 px-3">
                          {bill.customer ? (
                            <button
                              type="button"
                              onClick={() => setSelectedCustomerIdForDrawer(bill.customer!.id)}
                              className="font-semibold text-text-primary hover:text-primary hover:underline text-left block"
                            >
                              {bill.customer.name}
                            </button>
                          ) : (
                            <div className="font-semibold text-text-primary">Walk-in Customer</div>
                          )}
                          {bill.customer?.phone && (
                            <div className="text-[10px] text-text-muted">{bill.customer.phone}</div>
                          )}
                        </td>

                        {/* Items Summary */}
                        <td className="py-3 px-3 max-w-[200px]">
                          <div className="truncate text-[11px] text-text-primary" title={itemsNames}>
                            <span className="font-bold text-zinc-700">{itemsCount} item{itemsCount > 1 ? 's' : ''}:</span>{' '}
                            {itemsNames}
                            {itemsExtra}
                          </div>
                        </td>

                        {/* Payment Mode */}
                        <td className="py-3 px-3">
                          <span
                            className={`inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              bill.payment_mode === 'udhaar'
                                ? 'bg-amber-100 text-amber-800'
                                : bill.payment_mode === 'cash'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {formatPaymentModeLabel(bill.payment_mode)}
                          </span>
                        </td>

                        {/* Total Amount */}
                        <td className="py-3 px-3 text-right">
                          <span
                            className={`font-mono font-bold text-sm block ${
                              isCancelled ? 'line-through text-zinc-400' : 'text-text-primary'
                            }`}
                          >
                            {formatINR(Number(bill.total_amount))}
                          </span>
                          {Math.abs(Number(bill.adjustment_amount || 0)) >= 0.01 && (
                            <span
                              className={`font-mono text-[10px] font-semibold block ${
                                Number(bill.adjustment_amount) < 0
                                  ? 'text-emerald-700'
                                  : 'text-blue-700'
                              }`}
                            >
                              Adj {formatAdjustmentINR(Number(bill.adjustment_amount))}
                            </span>
                          )}
                        </td>

                        {/* Status */}
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`inline-block text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                              isCancelled
                                ? 'bg-red-100 text-red-700'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {isCancelled ? 'CANCELLED' : 'COMPLETED'}
                          </span>
                        </td>

                        {/* Billed By */}
                        <td className="py-3 px-3 text-text-muted text-[11px]">
                          {bill.created_by_profile?.full_name || bill.created_by_profile?.username || 'Staff'}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => setSelectedBillForDetail(bill)}
                              title="View Bill Details"
                              className="p-1.5 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-md transition"
                            >
                              <span className="material-symbols-outlined text-[18px]">visibility</span>
                            </button>

                            <button
                              onClick={() => setSelectedBillForPrint(bill)}
                              title="Print 80mm Receipt"
                              className="p-1.5 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-md transition"
                            >
                              <span className="material-symbols-outlined text-[18px]">print</span>
                            </button>

                            {!isCancelled && (
                              <>
                                <button
                                  onClick={() => setSelectedBillForEdit(bill)}
                                  title="Edit Bill"
                                  className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-md transition"
                                >
                                  <span className="material-symbols-outlined text-[18px]">edit</span>
                                </button>
                                <button
                                  onClick={() => setSelectedBillForCancel(bill)}
                                  title="Cancel Bill"
                                  className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-md transition"
                                >
                                  <span className="material-symbols-outlined text-[18px]">cancel</span>
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card View (Visible on < lg) */}
            <div className="lg:hidden divide-y divide-border">
              {paginatedBills.map((bill) => {
                const isCancelled = bill.status === 'cancelled';
                const formattedDate = new Date(bill.bill_date || bill.created_at).toLocaleDateString(
                  'en-IN',
                  { day: '2-digit', month: 'short' }
                );
                const itemsCount = bill.bill_items?.length || 0;

                return (
                  <div
                    key={bill.id}
                    className={`p-3.5 space-y-2.5 transition ${
                      isCancelled ? 'bg-red-50/30' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-xs text-primary">
                          {bill.bill_number}
                        </span>
                        <span
                          className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full ${
                            isCancelled
                              ? 'bg-red-100 text-red-700'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {isCancelled ? 'CANCELLED' : 'COMPLETED'}
                        </span>
                      </div>
                      <span className="text-[11px] text-text-muted">{formattedDate}</span>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <div>
                        {bill.customer ? (
                          <button
                            type="button"
                            onClick={() => setSelectedCustomerIdForDrawer(bill.customer!.id)}
                            className="font-semibold text-text-primary hover:text-primary hover:underline text-left block"
                          >
                            {bill.customer.name}
                          </button>
                        ) : (
                          <div className="font-semibold text-text-primary">Walk-in Customer</div>
                        )}
                        <div className="text-[11px] text-text-muted">
                          {itemsCount} item{itemsCount > 1 ? 's' : ''} • Tender:{' '}
                          <span className="uppercase font-medium text-text-primary">
                            {formatPaymentModeUpper(bill.payment_mode)}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div
                          className={`font-mono font-black text-sm ${
                            isCancelled ? 'line-through text-zinc-400' : 'text-primary'
                          }`}
                        >
                          {formatINR(Number(bill.total_amount))}
                        </div>
                        <div className="text-[10px] text-text-muted">
                          By: {bill.created_by_profile?.username || 'Staff'}
                        </div>
                      </div>
                    </div>

                    {/* Mobile Quick Action Buttons */}
                    <div className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-border/60">
                      <button
                        onClick={() => setSelectedBillForDetail(bill)}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 text-text-primary rounded flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined text-[14px]">visibility</span>
                        <span>View</span>
                      </button>
                      <button
                        onClick={() => setSelectedBillForPrint(bill)}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 text-text-primary rounded flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined text-[14px]">print</span>
                        <span>Receipt</span>
                      </button>
                      {!isCancelled && (
                        <>
                          <button
                            onClick={() => setSelectedBillForEdit(bill)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100 rounded flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[14px]">edit</span>
                            <span>Edit</span>
                          </button>
                          <button
                            onClick={() => setSelectedBillForCancel(bill)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-red-50 text-red-600 hover:bg-red-100 rounded flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[14px]">cancel</span>
                            <span>Cancel</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="p-3 border-t border-border bg-light-background flex items-center justify-between text-xs">
                <span className="text-text-muted">
                  Showing {(currentPage - 1) * itemsPerPage + 1} to{' '}
                  {Math.min(currentPage * itemsPerPage, filteredBills.length)} of{' '}
                  {filteredBills.length} invoices
                </span>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                    disabled={currentPage === 1}
                    className="p-1 px-2.5 bg-white border border-border rounded text-text-primary disabled:opacity-40 hover:bg-zinc-50 transition"
                  >
                    Prev
                  </button>
                  <span className="px-2 font-semibold text-text-primary">
                    {currentPage} / {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                    disabled={currentPage === totalPages}
                    className="p-1 px-2.5 bg-white border border-border rounded text-text-primary disabled:opacity-40 hover:bg-zinc-50 transition"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* View Details Modal */}
      {selectedBillForDetail && (
        <Suspense fallback={null}>
          <BillDetailModal
            bill={selectedBillForDetail}
            isOpen={true}
            onClose={() => setSelectedBillForDetail(null)}
            onEditClick={(b) => setSelectedBillForEdit(b)}
            onCancelClick={(b) => setSelectedBillForCancel(b)}
            onCustomerClick={(cId) => setSelectedCustomerIdForDrawer(cId)}
            shopSettings={shopSettings}
          />
        </Suspense>
      )}

      {/* Edit Bill Modal */}
      {selectedBillForEdit && (
        <Suspense fallback={null}>
          <EditBillModal
            bill={selectedBillForEdit}
            isOpen={true}
            onClose={() => setSelectedBillForEdit(null)}
            onSuccess={() => {
              loadBills();
              setSelectedBillForDetail(null);
            }}
          />
        </Suspense>
      )}

      {/* Cancel Bill Modal */}
      {selectedBillForCancel && (
        <Suspense fallback={null}>
          <CancelBillModal
            bill={selectedBillForCancel}
            isOpen={true}
            onClose={() => setSelectedBillForCancel(null)}
            onSuccess={() => {
              loadBills();
              setSelectedBillForDetail(null);
            }}
          />
        </Suspense>
      )}

      {/* Thermal Receipt Modal */}
      {selectedBillForPrint && (
        <Suspense fallback={null}>
          <ThermalReceipt
            bill={{
              id: selectedBillForPrint.id,
              bill_number: selectedBillForPrint.bill_number,
              bill_date: selectedBillForPrint.bill_date,
              customer: selectedBillForPrint.customer
                ? {
                    id: selectedBillForPrint.customer.id,
                    name: selectedBillForPrint.customer.name,
                    phone: selectedBillForPrint.customer.phone,
                    address: selectedBillForPrint.customer.address,
                  }
                : null,
              total_amount: Number(selectedBillForPrint.total_amount),
              subtotal_amount:
                selectedBillForPrint.subtotal_amount !== null &&
                selectedBillForPrint.subtotal_amount !== undefined
                  ? Number(selectedBillForPrint.subtotal_amount)
                  : undefined,
              adjustment_amount:
                selectedBillForPrint.adjustment_amount !== null &&
                selectedBillForPrint.adjustment_amount !== undefined
                  ? Number(selectedBillForPrint.adjustment_amount)
                  : undefined,
              payment_mode: selectedBillForPrint.payment_mode,
              notes: selectedBillForPrint.notes,
              created_at: selectedBillForPrint.created_at,
              items: (selectedBillForPrint.bill_items || []).map((i) => ({
                product_name: i.product_name,
                unit: i.unit,
                quantity: Number(i.quantity),
                unit_price: Number(i.unit_price),
                total_price: Number(i.total_price),
              })),
            }}
            shopSettings={shopSettings}
            onClose={() => setSelectedBillForPrint(null)}
            onNewBill={() => {
              setSelectedBillForPrint(null);
              if (onNewBillClick) onNewBillClick();
            }}
          />
        </Suspense>
      )}

      {/* Customer Detail Drawer */}
      {selectedCustomerIdForDrawer && (
        <Suspense fallback={null}>
          <CustomerDetailDrawer
            customerId={selectedCustomerIdForDrawer}
            isOpen={true}
            onClose={() => setSelectedCustomerIdForDrawer(null)}
            onCustomerUpdated={() => loadBills()}
          />
        </Suspense>
      )}
    </div>
  );
};
