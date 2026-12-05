import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { getShopSettings, subscribeCacheInvalidation } from '../../lib/appCache';
import type { BillWithDetails, ShopSettings } from '../../types';
import { formatPaymentModeLabel, formatPaymentModeUpper } from '../../utils/paymentModeUtils';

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

interface SalesOperatorTodaySalesProps {
  onNewBillClick?: () => void;
  isActive?: boolean;
}

export const SalesOperatorTodaySales: React.FC<SalesOperatorTodaySalesProps> = ({
  onNewBillClick,
  isActive = true,
}) => {
  const { user, profile } = useAuth();
  const [bills, setBills] = useState<BillWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shopSettings, setShopSettings] = useState<ShopSettings | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [paymentModeFilter, setPaymentModeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const [selectedBillForDetail, setSelectedBillForDetail] = useState<BillWithDetails | null>(null);
  const [selectedBillForEdit, setSelectedBillForEdit] = useState<BillWithDetails | null>(null);
  const [selectedBillForCancel, setSelectedBillForCancel] = useState<BillWithDetails | null>(null);
  const [selectedBillForPrint, setSelectedBillForPrint] = useState<BillWithDetails | null>(null);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const needsRefreshRef = useRef(false);

  const todayIST = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const loadTodayBills = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      needsRefreshRef.current = false;

      const [rpcRes, settingsData] = await Promise.all([
        supabase.rpc('rpc_operator_get_today_bills'),
        getShopSettings(),
      ]);

      if (rpcRes.error) {
        throw rpcRes.error;
      }

      if (settingsData) setShopSettings(settingsData);
      const list = (Array.isArray(rpcRes.data) ? rpcRes.data : []) as unknown as BillWithDetails[];
      setBills(list);
    } catch (err: any) {
      console.error("Error fetching operator's today bills:", err);
      setError(err.message || "Failed to load today's sales.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTodayBills();

    const unsub = subscribeCacheInvalidation((scopes) => {
      if (scopes.has('settings')) {
        getShopSettings().then((s) => s && setShopSettings(s)).catch(() => {});
      }
      if (scopes.has('bills') || scopes.has('all')) {
        if (isActiveRef.current) {
          loadTodayBills();
        } else {
          needsRefreshRef.current = true;
        }
      }
    });

    return unsub;
  }, [loadTodayBills]);

  useEffect(() => {
    if (isActive && needsRefreshRef.current) {
      needsRefreshRef.current = false;
      loadTodayBills();
    }
  }, [isActive, loadTodayBills]);

  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const billMatch = b.bill_number?.toLowerCase().includes(q);
        const custMatch = b.customer?.name?.toLowerCase().includes(q);
        const phoneMatch = b.customer?.phone?.toLowerCase().includes(q);
        const itemMatch = b.bill_items?.some((item) => item.product_name.toLowerCase().includes(q));
        if (!billMatch && !custMatch && !phoneMatch && !itemMatch) return false;
      }
      if (paymentModeFilter !== 'all' && b.payment_mode !== paymentModeFilter) return false;
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      return true;
    });
  }, [bills, searchQuery, paymentModeFilter, statusFilter]);

  const summary = useMemo(() => {
    let totalSales = 0;
    let completedCount = 0;
    let cancelledCount = 0;

    bills.forEach((b) => {
      if (b.status === 'completed') {
        totalSales += Number(b.total_amount) || 0;
        completedCount++;
      } else if (b.status === 'cancelled') {
        cancelledCount++;
      }
    });

    return {
      totalSales,
      completedCount,
      cancelledCount,
      totalCount: bills.length,
    };
  }, [bills]);

  const isEligibleToMutate = (bill: BillWithDetails) =>
    bill.status === 'completed' &&
    bill.bill_date === todayIST &&
    Boolean(user?.id) &&
    bill.created_by === user?.id;

  const formatINR = (val: number) =>
    `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-border shadow-xs">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-2xl">today</span>
              <span>Today&apos;s Sales</span>
            </h1>
            <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-primary-subtle text-primary border border-primary/20">
              {todayIST} (IST)
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Bills created today by{' '}
            <strong className="text-text-primary">
              {profile?.full_name || profile?.username || 'Sales Operator'}
            </strong>
          </p>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button
            type="button"
            onClick={loadTodayBills}
            disabled={loading}
            className="p-2 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg border border-border transition flex items-center justify-center"
            title="Refresh Today's Sales"
          >
            <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
          </button>

          {onNewBillClick && (
            <button
              type="button"
              onClick={onNewBillClick}
              className="py-2 px-3.5 bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
            >
              <span className="material-symbols-outlined text-[17px]">add</span>
              <span>New Sale</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="vm-section-enter vm-stagger-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="vm-card-hover bg-white border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted block">
              Today&apos;s Total Sales
            </span>
            <span className="text-2xl font-extrabold font-mono text-primary mt-1 block">
              {formatINR(summary.totalSales)}
            </span>
            <span className="text-[11px] text-text-muted mt-0.5 block">
              Active completed bills today
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary-subtle text-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[22px]">payments</span>
          </div>
        </div>

        <div className="vm-card-hover bg-white border border-border rounded-xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted block">
              Number of Bills Created Today
            </span>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-extrabold font-mono text-text-primary">
                {summary.completedCount}
              </span>
              <span className="text-xs font-medium text-text-muted">
                active {summary.cancelledCount > 0 ? `• ${summary.cancelledCount} cancelled` : ''}
              </span>
            </div>
            <span className="text-[11px] text-text-muted mt-0.5 block">
              Total records today: {summary.totalCount}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[22px]">receipt_long</span>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">error</span>
            <span>{error}</span>
          </div>
          <button type="button" onClick={loadTodayBills} className="underline font-bold">
            Retry
          </button>
        </div>
      )}

      {/* Search & Filter Toolbar (Today's Bills Only) */}
      <div className="vm-section-enter vm-stagger-2 bg-white border border-border rounded-xl p-3.5 shadow-xs flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <span className="material-symbols-outlined absolute left-3 top-2.5 text-[18px] text-text-muted">
            search
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search today's bills by Bill #, Customer, or Item..."
            className="w-full pl-9 pr-8 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-2 text-text-muted hover:text-text-primary"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={paymentModeFilter}
            onChange={(e) => setPaymentModeFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
          >
            <option value="all">All Payment Modes</option>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="card">Card</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="cheque">Cheque</option>
            <option value="udhaar">Credit</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
          >
            <option value="all">All Statuses</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      {/* Today's Bills Table / Cards */}
      <div className="bg-white border border-border rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center space-y-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs text-text-muted">Loading today&apos;s sales...</p>
          </div>
        ) : filteredBills.length === 0 ? (
          <div className="py-16 text-center space-y-2 px-4">
            <span className="material-symbols-outlined text-4xl text-text-muted">receipt_long</span>
            <h3 className="text-sm font-bold text-text-primary">No bills found for today</h3>
            <p className="text-xs text-text-muted max-w-xs mx-auto">
              {searchQuery || paymentModeFilter !== 'all' || statusFilter !== 'all'
                ? 'Try clearing your search or filters.'
                : 'Create your first sale today using the New Sale button.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-background border-b border-border text-[11px] text-text-muted font-bold uppercase tracking-wider">
                    <th className="py-3 px-4">Bill Number</th>
                    <th className="py-3 px-4">Date &amp; Time</th>
                    <th className="py-3 px-4">Customer Name</th>
                    <th className="py-3 px-4">Payment Mode</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Total Amount</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {filteredBills.map((bill) => {
                    const isCancelled = bill.status === 'cancelled';
                    const canMutate = isEligibleToMutate(bill);
                    const timeStr = new Date(bill.created_at).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    const dateStr = new Date(bill.bill_date || bill.created_at).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    });

                    return (
                      <tr key={bill.id} className="hover:bg-zinc-50/70 transition">
                        <td className="py-3 px-4 font-mono font-bold text-text-primary">
                          <button
                            type="button"
                            onClick={() => setSelectedBillForDetail(bill)}
                            className="hover:text-primary hover:underline text-left"
                          >
                            {bill.bill_number}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-text-muted">
                          <div className="font-medium text-text-primary">{dateStr}</div>
                          <div className="text-[11px] font-mono">{timeStr}</div>
                        </td>
                        <td className="py-3 px-4 font-medium text-text-primary">
                          {bill.customer ? bill.customer.name : 'Walk-in Customer'}
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-block px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 text-[11px] font-semibold">
                            {formatPaymentModeLabel(bill.payment_mode)}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                              isCancelled
                                ? 'bg-red-100 text-red-700 border border-red-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {bill.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-text-primary">
                          {formatINR(Number(bill.total_amount) || 0)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedBillForDetail(bill)}
                              className="p-1.5 text-text-muted hover:text-primary hover:bg-zinc-100 rounded-md transition"
                              title="View Bill Details"
                            >
                              <span className="material-symbols-outlined text-[17px]">visibility</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedBillForPrint(bill)}
                              className="p-1.5 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-md transition"
                              title="Print / Share Receipt"
                            >
                              <span className="material-symbols-outlined text-[17px]">print</span>
                            </button>
                            {canMutate && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setSelectedBillForEdit(bill)}
                                  className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-md transition"
                                  title="Edit Bill"
                                >
                                  <span className="material-symbols-outlined text-[17px]">edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSelectedBillForCancel(bill)}
                                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-md transition"
                                  title="Cancel Bill"
                                >
                                  <span className="material-symbols-outlined text-[17px]">cancel</span>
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

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-border">
              {filteredBills.map((bill) => {
                const isCancelled = bill.status === 'cancelled';
                const canMutate = isEligibleToMutate(bill);
                const timeStr = new Date(bill.created_at).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                const dateStr = new Date(bill.bill_date || bill.created_at).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                });

                return (
                  <div key={bill.id} className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <button
                          type="button"
                          onClick={() => setSelectedBillForDetail(bill)}
                          className="font-mono font-bold text-sm text-text-primary hover:text-primary"
                        >
                          {bill.bill_number}
                        </button>
                        <div className="text-[11px] text-text-muted">
                          {dateStr}, {timeStr} •{' '}
                          <span className="font-medium text-text-primary">
                            {bill.customer ? bill.customer.name : 'Walk-in Customer'}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono font-extrabold text-sm text-text-primary">
                          {formatINR(Number(bill.total_amount) || 0)}
                        </div>
                        <span
                          className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                            isCancelled
                              ? 'bg-red-100 text-red-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {bill.status}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-zinc-100 text-zinc-700">
                        {formatPaymentModeUpper(bill.payment_mode)}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedBillForDetail(bill)}
                          className="px-2.5 py-1 text-[11px] font-semibold border border-border rounded-md text-text-primary"
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedBillForPrint(bill)}
                          className="px-2.5 py-1 text-[11px] font-semibold border border-border rounded-md text-text-primary"
                        >
                          Print
                        </button>
                        {canMutate && (
                          <>
                            <button
                              type="button"
                              onClick={() => setSelectedBillForEdit(bill)}
                              className="px-2.5 py-1 text-[11px] font-semibold border border-blue-200 bg-blue-50 text-blue-700 rounded-md"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedBillForCancel(bill)}
                              className="px-2.5 py-1 text-[11px] font-semibold border border-red-200 bg-red-50 text-red-700 rounded-md"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Modals (Reusing existing BillDetailModal, EditBillModal, CancelBillModal, ThermalReceipt) */}
      {selectedBillForDetail && (
        <Suspense fallback={null}>
          <BillDetailModal
            bill={selectedBillForDetail}
            isOpen={true}
            onClose={() => setSelectedBillForDetail(null)}
            onEditClick={(b) => setSelectedBillForEdit(b)}
            onCancelClick={(b) => setSelectedBillForCancel(b)}
            shopSettings={shopSettings}
          />
        </Suspense>
      )}

      {selectedBillForEdit && (
        <Suspense fallback={null}>
          <EditBillModal
            bill={selectedBillForEdit}
            isOpen={true}
            onClose={() => setSelectedBillForEdit(null)}
            onSuccess={loadTodayBills}
          />
        </Suspense>
      )}

      {selectedBillForCancel && (
        <Suspense fallback={null}>
          <CancelBillModal
            bill={selectedBillForCancel}
            isOpen={true}
            onClose={() => setSelectedBillForCancel(null)}
            onSuccess={loadTodayBills}
          />
        </Suspense>
      )}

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
                  }
                : null,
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
              total_amount: Number(selectedBillForPrint.total_amount),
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
    </div>
  );
};
