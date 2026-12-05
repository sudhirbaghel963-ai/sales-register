import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import { getShopSettings, subscribeCacheInvalidation } from '../../lib/appCache';
import type { CollectionRecord, CollectionAuditLog, ShopSettings } from '../../types';
import { formatPaymentModeUpper } from '../../utils/paymentModeUtils';
import { ExportExcelControl } from '../common/ExportExcelControl';
import { AnimatedModal } from '../common/Motion';

const CollectPaymentModal = lazy(() =>
  import('./CollectPaymentModal').then((m) => ({ default: m.CollectPaymentModal }))
);
const CollectionReceiptModal = lazy(() =>
  import('./CollectionReceiptModal').then((m) => ({ default: m.CollectionReceiptModal }))
);
const ReverseCollectionModal = lazy(() =>
  import('./ReverseCollectionModal').then((m) => ({ default: m.ReverseCollectionModal }))
);

interface CollectionsHistoryScreenProps {
  isActive?: boolean;
}

export const CollectionsHistoryScreen: React.FC<CollectionsHistoryScreenProps> = ({ isActive = true }) => {
  const [collections, setCollections] = useState<CollectionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shopSettings, setShopSettings] = useState<ShopSettings | null>(null);

  // Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [paymentModeFilter, setPaymentModeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'reversed'>('all');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // Modals State
  const [isCollectModalOpen, setIsCollectModalOpen] = useState(false);
  const [selectedForReceipt, setSelectedForReceipt] = useState<CollectionRecord | null>(null);
  const [selectedForReverse, setSelectedForReverse] = useState<CollectionRecord | null>(null);
  const [selectedForAuditView, setSelectedForAuditView] = useState<CollectionRecord | null>(null);
  const [auditLogs, setAuditLogs] = useState<CollectionAuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const needsRefreshRef = useRef(false);

  // Load Collections from customer_ledger + Shop Settings in parallel
  const loadCollections = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      needsRefreshRef.current = false;

      const [paymentsRes, reversalsRes, settingsData] = await Promise.all([
        supabase
          .from('customer_ledger')
          .select(`
            id,
            customer_id,
            bill_id,
            entry_type,
            amount,
            payment_mode,
            entry_date,
            recorded_by,
            reference_ledger_id,
            notes,
            created_at,
            customer:customers(id, name, phone, address),
            recorded_by_profile:profiles!customer_ledger_recorded_by_fkey(full_name, username)
          `)
          .eq('entry_type', 'credit_payment')
          .order('created_at', { ascending: false }),
        supabase
          .from('customer_ledger')
          .select('id, reference_ledger_id, entry_date, notes, created_at')
          .eq('entry_type', 'debit_reversal')
          .not('reference_ledger_id', 'is', null),
        getShopSettings(),
      ]);

      if (paymentsRes.error) throw paymentsRes.error;
      if (reversalsRes.error) throw reversalsRes.error;
      if (settingsData) setShopSettings(settingsData);

      const reversalMap = new Map<string, any>();
      (reversalsRes.data || []).forEach((rev: any) => {
        if (rev.reference_ledger_id) {
          reversalMap.set(rev.reference_ledger_id, rev);
        }
      });

      const enriched: CollectionRecord[] = (paymentsRes.data || []).map((item: any) => {
        const rev = reversalMap.get(item.id);
        return {
          ...item,
          is_reversed: Boolean(rev),
          reversal_entry: rev || null,
        };
      });

      setCollections(enriched);
    } catch (err: any) {
      console.error('Error fetching collections history:', err);
      setError(err.message || 'Failed to load debt collection records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCollections();

    const unsub = subscribeCacheInvalidation((scopes) => {
      if (scopes.has('settings')) {
        getShopSettings().then((s) => s && setShopSettings(s)).catch(() => {});
      }
      if (scopes.has('ledger') || scopes.has('customers') || scopes.has('all')) {
        if (isActiveRef.current) {
          loadCollections();
        } else {
          needsRefreshRef.current = true;
        }
      }
    });

    return unsub;
  }, [loadCollections]);

  useEffect(() => {
    if (isActive && needsRefreshRef.current) {
      loadCollections();
    }
  }, [isActive, loadCollections]);

  // Fetch Audit Logs when opening audit detail modal
  useEffect(() => {
    if (selectedForAuditView?.id) {
      const fetchAudits = async () => {
        try {
          setLoadingAudit(true);
          const { data } = await supabase
            .from('collection_audit_logs')
            .select(`
              *,
              performed_by_profile:profiles!collection_audit_logs_performed_by_fkey(full_name, username)
            `)
            .eq('ledger_id', selectedForAuditView.id);

          setAuditLogs((data as CollectionAuditLog[]) || []);
        } catch (err) {
          console.warn('Failed to fetch collection audit logs:', err);
        } finally {
          setLoadingAudit(false);
        }
      };
      fetchAudits();
    } else {
      setAuditLogs([]);
    }
  }, [selectedForAuditView]);

  // Filtered collections logic
  const filteredCollections = useMemo(() => {
    return collections.filter((c) => {
      // 1. Search Query: Customer name, phone, voucher ID, notes
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const voucherId = `rec-${c.id.slice(0, 8)}`.toLowerCase();
        const matchName = c.customer?.name?.toLowerCase().includes(q);
        const matchPhone = c.customer?.phone?.includes(q);
        const matchNotes = c.notes?.toLowerCase().includes(q);
        const matchVoucher = voucherId.includes(q) || c.id.toLowerCase().includes(q);

        if (!matchName && !matchPhone && !matchNotes && !matchVoucher) {
          return false;
        }
      }

      // 2. Date Range
      if (startDate && c.entry_date < startDate) return false;
      if (endDate && c.entry_date > endDate) return false;

      // 3. Payment Mode
      if (paymentModeFilter !== 'all' && c.payment_mode !== paymentModeFilter) return false;

      // 4. Status
      if (statusFilter === 'active' && c.is_reversed) return false;
      if (statusFilter === 'reversed' && !c.is_reversed) return false;

      return true;
    });
  }, [collections, searchQuery, startDate, endDate, paymentModeFilter, statusFilter]);

  // Reset page when filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, startDate, endDate, paymentModeFilter, statusFilter]);

  const totalPages = Math.ceil(filteredCollections.length / itemsPerPage) || 1;
  const paginatedCollections = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredCollections.slice(start, start + itemsPerPage);
  }, [filteredCollections, currentPage, itemsPerPage]);

  // Summary Metrics
  const summaryMetrics = useMemo(() => {
    let activeTotal = 0;
    let reversedTotal = 0;
    let activeCount = 0;
    let reversedCount = 0;

    collections.forEach((c) => {
      const amt = Number(c.amount) || 0;
      if (c.is_reversed) {
        reversedTotal += amt;
        reversedCount++;
      } else {
        activeTotal += amt;
        activeCount++;
      }
    });

    return {
      activeTotal,
      reversedTotal,
      activeCount,
      reversedCount,
      totalCount: collections.length,
    };
  }, [collections]);

  const formatINR = (val: number) =>
    `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

  const isFilterActive =
    searchQuery.trim() !== '' ||
    startDate !== '' ||
    endDate !== '' ||
    paymentModeFilter !== 'all' ||
    statusFilter !== 'all';

  const handleClearFilters = () => {
    setSearchQuery('');
    setStartDate('');
    setEndDate('');
    setPaymentModeFilter('all');
    setStatusFilter('all');
    setCurrentPage(1);
  };

  return (
    <div className="space-y-4">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-border shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-2xl text-emerald-700">price_check</span>
            <h1 className="text-lg font-bold text-text-primary tracking-tight">
              Debt Collections &amp; Receipts
            </h1>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200">
              {collections.length} Vouchers
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Real-time feed of credit payment collections, 80mm receipts, and immutable reversal audits
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ExportExcelControl
            title="Debt Collections"
            description="Export debt collection vouchers, modes, notes & status"
            defaultPreset="all_time"
            initialStartDate={startDate}
            initialEndDate={endDate}
            compactMobile
            activeFilterSummary={
              [
                searchQuery.trim() && `Search: "${searchQuery.trim()}"`,
                paymentModeFilter !== 'all' && `Mode: ${formatPaymentModeUpper(paymentModeFilter)}`,
                statusFilter !== 'all' && `Status: ${statusFilter}`,
              ]
                .filter(Boolean)
                .join(' • ') || undefined
            }
            onExport={async ({ preset, customStart, customEnd }) => {
              const svc = await import('../../utils/excelExportService');
              return svc.runDebtCollectionsPageExport({
                preset,
                customStart,
                customEnd,
                searchQuery,
                paymentModeFilter,
                statusFilter,
              });
            }}
          />

          <button
            onClick={loadCollections}
            disabled={loading}
            className="p-2 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg border border-border transition flex items-center justify-center"
            title="Refresh list"
          >
            <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
          </button>

          <button
            onClick={() => setIsCollectModalOpen(true)}
            className="py-2 px-3.5 bg-emerald-700 hover:bg-emerald-800 active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            <span>Collect Payment</span>
          </button>
        </div>
      </div>

      {/* 2. Summary KPI Ribbon */}
      <div className="vm-section-enter vm-stagger-1 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="vm-card-hover bg-white border border-border p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
            Total Active Collected
          </span>
          <div className="text-base sm:text-lg font-black text-emerald-800 font-mono mt-0.5">
            {formatINR(summaryMetrics.activeTotal)}
          </div>
          <p className="text-[10px] text-emerald-700 font-medium">Valid debt recovery</p>
        </div>

        <div className="bg-white border border-border p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
            Active Vouchers
          </span>
          <div className="text-base sm:text-lg font-black text-text-primary font-mono mt-0.5">
            {summaryMetrics.activeCount}
          </div>
          <p className="text-[10px] text-text-muted">Settled receipts</p>
        </div>

        <div className="bg-white border border-border p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
            Reversed Collections
          </span>
          <div className="text-base sm:text-lg font-black text-purple-700 font-mono mt-0.5">
            {summaryMetrics.reversedCount} ({formatINR(summaryMetrics.reversedTotal)})
          </div>
          <p className="text-[10px] text-text-muted">Voided / bounced entries</p>
        </div>

        <div className="bg-white border border-border p-3 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
            Total Historical Records
          </span>
          <div className="text-base sm:text-lg font-black text-text-primary font-mono mt-0.5">
            {summaryMetrics.totalCount}
          </div>
          <p className="text-[10px] text-text-muted">Immutable ledger integrity</p>
        </div>
      </div>

      {/* 3. Search and Multi-Filter Bar */}
      <div className="vm-section-enter vm-stagger-2 bg-white border border-border rounded-xl p-3.5 space-y-3 shadow-xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1">
            <span className="material-symbols-outlined absolute left-3 top-2.5 text-[18px] text-text-muted">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by customer name, phone, voucher ID, or reference notes..."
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

        {/* Filter Controls Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-border/60 text-xs">
          <div>
            <label className="block text-[10px] font-bold text-text-muted uppercase mb-1">From Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-2 py-1.5 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-text-muted uppercase mb-1">To Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full px-2 py-1.5 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-text-muted uppercase mb-1">Payment Mode</label>
            <select
              value={paymentModeFilter}
              onChange={(e) => setPaymentModeFilter(e.target.value)}
              className="w-full px-2 py-1.5 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary capitalize"
            >
              <option value="all">All Tenders</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="card">Card</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-text-muted uppercase mb-1">Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="w-full px-2 py-1.5 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary capitalize"
            >
              <option value="all">All Vouchers</option>
              <option value="active">Active (Settled)</option>
              <option value="reversed">Reversed</option>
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
          <button onClick={loadCollections} className="underline font-bold hover:text-red-900">
            Retry
          </button>
        </div>
      )}

      {/* 4. Table / Cards Container */}
      <div className="vm-section-enter vm-stagger-3 bg-white border border-border rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center space-y-2">
            <div className="w-6 h-6 border-2 border-emerald-700 border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs text-text-muted">Loading payment collection history...</p>
          </div>
        ) : paginatedCollections.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <span className="material-symbols-outlined text-4xl text-text-muted">price_check</span>
            <h3 className="text-sm font-bold text-text-primary">No collections found</h3>
            <p className="text-xs text-text-muted max-w-xs mx-auto">
              {isFilterActive
                ? 'No collections matched your filters. Try clearing filters.'
                : 'No debt collections recorded yet. Click Collect Payment to record your first receipt.'}
            </p>
            {isFilterActive && (
              <button
                onClick={handleClearFilters}
                className="mt-2 px-3 py-1.5 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-background border-b border-border text-[11px] text-text-muted font-bold tracking-wider uppercase">
                    <th className="py-3 px-4">Voucher ID</th>
                    <th className="py-3 px-3">Date &amp; Time</th>
                    <th className="py-3 px-3">Customer</th>
                    <th className="py-3 px-3">Payment Tender</th>
                    <th className="py-3 px-3">Reference / Notes</th>
                    <th className="py-3 px-3 text-right">Amount Received</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3">Recorded By</th>
                    <th className="py-3 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {paginatedCollections.map((col) => {
                    const formattedDate = new Date(col.entry_date).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    });
                    const formattedTime = new Date(col.created_at).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    const voucherId = `REC-${col.id.slice(0, 8).toUpperCase()}`;

                    return (
                      <tr
                        key={col.id}
                        className={`hover:bg-zinc-50/80 transition ${
                          col.is_reversed ? 'bg-purple-50/20 text-zinc-500' : ''
                        }`}
                      >
                        {/* Voucher ID */}
                        <td className="py-3 px-4 font-mono font-bold text-primary">
                          <button
                            onClick={() => setSelectedForAuditView(col)}
                            className="hover:underline text-left"
                            title="View Voucher Details & Audit"
                          >
                            {voucherId}
                          </button>
                        </td>

                        {/* Date & Time */}
                        <td className="py-3 px-3 text-text-muted text-[11px]">
                          <div>{formattedDate}</div>
                          <div className="text-[10px] text-zinc-400">{formattedTime}</div>
                        </td>

                        {/* Customer */}
                        <td className="py-3 px-3">
                          <div className="font-semibold text-text-primary">
                            {col.customer?.name || 'Customer'}
                          </div>
                          {col.customer?.phone && (
                            <div className="text-[10px] text-text-muted">{col.customer.phone}</div>
                          )}
                        </td>

                        {/* Payment Tender */}
                        <td className="py-3 px-3">
                          <span className="inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            {formatPaymentModeUpper(col.payment_mode)}
                          </span>
                        </td>

                        {/* Reference / Notes */}
                        <td className="py-3 px-3 max-w-[180px]">
                          <div className="truncate text-[11px] text-text-muted" title={col.notes || ''}>
                            {col.notes || <span className="text-zinc-400 italic">—</span>}
                          </div>
                        </td>

                        {/* Amount */}
                        <td className="py-3 px-3 text-right">
                          <span
                            className={`font-mono font-extrabold text-sm ${
                              col.is_reversed ? 'line-through text-zinc-400' : 'text-emerald-800'
                            }`}
                          >
                            {formatINR(Number(col.amount))}
                          </span>
                        </td>

                        {/* Status */}
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                              col.is_reversed
                                ? 'bg-purple-100 text-purple-800 border border-purple-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {col.is_reversed ? 'REVERSED' : 'SETTLED'}
                          </span>
                        </td>

                        {/* Recorded By */}
                        <td className="py-3 px-3 text-text-muted text-[11px]">
                          {col.recorded_by_profile?.full_name || col.recorded_by_profile?.username || 'Staff'}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={() => setSelectedForReceipt(col)}
                              className="p-1.5 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-md transition"
                              title="Print 80mm Receipt"
                            >
                              <span className="material-symbols-outlined text-[18px]">print</span>
                            </button>

                            <button
                              onClick={() => setSelectedForAuditView(col)}
                              className="p-1.5 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-md transition"
                              title="View Audit Info"
                            >
                              <span className="material-symbols-outlined text-[18px]">history</span>
                            </button>

                            {!col.is_reversed && (
                              <button
                                onClick={() => setSelectedForReverse(col)}
                                className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-md transition"
                                title="Reverse Collection"
                              >
                                <span className="material-symbols-outlined text-[18px]">undo</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View */}
            <div className="lg:hidden divide-y divide-border">
              {paginatedCollections.map((col) => {
                const voucherId = `REC-${col.id.slice(0, 8).toUpperCase()}`;
                const formattedDate = new Date(col.entry_date).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                });

                return (
                  <div
                    key={col.id}
                    className={`p-3.5 space-y-2.5 transition ${
                      col.is_reversed ? 'bg-purple-50/20' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-xs text-primary">{voucherId}</span>
                        <span
                          className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full ${
                            col.is_reversed
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {col.is_reversed ? 'REVERSED' : 'SETTLED'}
                        </span>
                      </div>
                      <span className="text-[11px] text-text-muted">{formattedDate}</span>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold text-text-primary">
                          {col.customer?.name || 'Customer'}
                        </div>
                        <div className="text-[11px] text-text-muted">
                          Tender: <span className="uppercase font-medium text-text-primary">{formatPaymentModeUpper(col.payment_mode)}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div
                          className={`font-mono font-extrabold text-sm ${
                            col.is_reversed ? 'line-through text-zinc-400' : 'text-emerald-800'
                          }`}
                        >
                          {formatINR(Number(col.amount))}
                        </div>
                        <div className="text-[10px] text-text-muted">
                          By: {col.recorded_by_profile?.username || 'Staff'}
                        </div>
                      </div>
                    </div>

                    {col.notes && (
                      <p className="text-[10px] text-text-muted italic bg-zinc-50 p-1.5 rounded">
                        Note: {col.notes}
                      </p>
                    )}

                    <div className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-border/60">
                      <button
                        onClick={() => setSelectedForReceipt(col)}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 text-text-primary rounded flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined text-[14px]">print</span>
                        <span>Receipt</span>
                      </button>

                      <button
                        onClick={() => setSelectedForAuditView(col)}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 text-text-primary rounded flex items-center gap-1"
                      >
                        <span className="material-symbols-outlined text-[14px]">history</span>
                        <span>Audit</span>
                      </button>

                      {!col.is_reversed && (
                        <button
                          onClick={() => setSelectedForReverse(col)}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-red-50 text-red-600 hover:bg-red-100 rounded flex items-center gap-1"
                        >
                          <span className="material-symbols-outlined text-[14px]">undo</span>
                          <span>Reverse</span>
                        </button>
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
                  {Math.min(currentPage * itemsPerPage, filteredCollections.length)} of{' '}
                  {filteredCollections.length} vouchers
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

      {/* Collect Payment Modal */}
      {isCollectModalOpen && (
        <Suspense fallback={null}>
          <CollectPaymentModal
            isOpen={true}
            onClose={() => setIsCollectModalOpen(false)}
            onSuccess={() => {
              loadCollections();
            }}
            shopSettings={shopSettings}
          />
        </Suspense>
      )}

      {/* Reverse Collection Modal */}
      {selectedForReverse && (
        <Suspense fallback={null}>
          <ReverseCollectionModal
            collection={selectedForReverse}
            isOpen={true}
            onClose={() => setSelectedForReverse(null)}
            onSuccess={() => {
              loadCollections();
            }}
          />
        </Suspense>
      )}

      {/* Printable Receipt Modal */}
      {selectedForReceipt && (
        <Suspense fallback={null}>
          <CollectionReceiptModal
            collection={{
              id: selectedForReceipt.id,
              customer_id: selectedForReceipt.customer_id,
              customer_name: selectedForReceipt.customer?.name || 'Customer',
              customer_phone: selectedForReceipt.customer?.phone || null,
              amount: Number(selectedForReceipt.amount),
              payment_mode: selectedForReceipt.payment_mode,
              collection_date: selectedForReceipt.entry_date,
              notes: selectedForReceipt.notes,
              previous_balance: Number(selectedForReceipt.amount), // Fallback
              remaining_balance: 0,
              created_at: selectedForReceipt.created_at,
              recorded_by_name: selectedForReceipt.recorded_by_profile?.full_name || selectedForReceipt.recorded_by_profile?.username,
            }}
            shopSettings={shopSettings}
            isOpen={true}
            onClose={() => setSelectedForReceipt(null)}
          />
        </Suspense>
      )}

      {/* Collection Audit Log Modal */}
      {selectedForAuditView && (
        <AnimatedModal
          isOpen={true}
          onClose={() => setSelectedForAuditView(null)}
          panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-md w-full p-4 space-y-3"
        >
          {(requestClose) => (
            <>
              <div className="flex items-center justify-between border-b border-border pb-2">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[20px] text-primary">history</span>
                  <h3 className="text-sm font-bold text-text-primary">
                    Voucher Audit: REC-{selectedForAuditView.id.slice(0, 8).toUpperCase()}
                  </h3>
                </div>
                <button
                  onClick={requestClose}
                  className="text-text-muted hover:text-text-primary"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>

            <div className="space-y-2 text-xs">
              <div className="p-3 bg-light-background rounded-lg space-y-1">
                <div className="flex justify-between">
                  <span className="text-text-muted">Customer:</span>
                  <span className="font-semibold text-text-primary">{selectedForAuditView.customer?.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Amount:</span>
                  <span className="font-mono font-bold text-emerald-800">
                    ₹{Number(selectedForAuditView.amount).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Status:</span>
                  <span className={`font-bold ${selectedForAuditView.is_reversed ? 'text-purple-700' : 'text-emerald-700'}`}>
                    {selectedForAuditView.is_reversed ? 'Reversed' : 'Active (Settled)'}
                  </span>
                </div>
              </div>

              {selectedForAuditView.is_reversed && (
                <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg space-y-1 text-purple-900">
                  <div className="font-bold flex items-center gap-1">
                    <span className="material-symbols-outlined text-[16px]">undo</span>
                    <span>Reversal Information</span>
                  </div>
                  <p className="text-[11px]">
                    Reversal Date: {selectedForAuditView.reversal_entry?.entry_date}
                  </p>
                  <p className="text-[11px]">
                    Note: {selectedForAuditView.reversal_entry?.notes}
                  </p>
                </div>
              )}

              {/* Audit trail from collection_audit_logs */}
              <div>
                <h4 className="font-bold text-[11px] text-text-muted uppercase mb-1">
                  Immutable Audit Logs
                </h4>
                {loadingAudit ? (
                  <p className="text-text-muted text-[11px]">Loading audit records...</p>
                ) : auditLogs.length === 0 ? (
                  <p className="text-text-muted text-[11px] italic">No modification or reversal events recorded.</p>
                ) : (
                  <div className="space-y-1.5">
                    {auditLogs.map((log) => (
                      <div key={log.id} className="p-2 bg-zinc-50 border border-border rounded text-[11px] space-y-0.5">
                        <div className="flex justify-between font-bold text-purple-800">
                          <span>ACTION: {log.action}</span>
                          <span className="text-text-muted font-normal">
                            {new Date(log.created_at).toLocaleDateString('en-IN')}
                          </span>
                        </div>
                        <p className="text-text-primary">Reason: {log.reason}</p>
                        <p className="text-text-muted text-[10px]">
                          Performed by: {log.performed_by_profile?.full_name || log.performed_by_profile?.username || 'Staff'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-border">
              <button
                onClick={requestClose}
                className="px-4 py-1.5 bg-zinc-800 text-white text-xs font-semibold rounded-lg"
              >
                Close
              </button>
            </div>
            </>
          )}
        </AnimatedModal>
      )}
    </div>
  );
};
