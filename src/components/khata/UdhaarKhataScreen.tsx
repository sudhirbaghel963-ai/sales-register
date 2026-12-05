import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import { subscribeCacheInvalidation } from '../../lib/appCache';
import type { CustomerWithStats } from '../../types';
import { ExportExcelControl } from '../common/ExportExcelControl';

const CustomerDetailDrawer = lazy(() =>
  import('../customers/CustomerDetailDrawer').then((m) => ({ default: m.CustomerDetailDrawer }))
);
const CollectPaymentModal = lazy(() =>
  import('../collections/CollectPaymentModal').then((m) => ({ default: m.CollectPaymentModal }))
);

interface UdhaarKhataScreenProps {
  isActive?: boolean;
}

export const UdhaarKhataScreen: React.FC<UdhaarKhataScreenProps> = ({ isActive = true }) => {
  const [khataCustomers, setKhataCustomers] = useState<CustomerWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'outstanding' | 'settled'>('all');
  const [sortBy, setSortBy] = useState<'highest_debt' | 'recent_activity' | 'name'>('highest_debt');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // Selected customer for dedicated Udhaar ledger drawer
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [collectingCustomer, setCollectingCustomer] = useState<CustomerWithStats | null>(null);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const needsRefreshRef = useRef(false);

  // Load ONLY customers with genuine Udhaar history (all 4 queries in parallel)
  const loadKhataData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      needsRefreshRef.current = false;

      const [custRes, balRes, billsRes, ledgerRes] = await Promise.all([
        supabase
          .from('customers')
          .select('id, name, phone, address, is_active, created_at, updated_at')
          .order('name', { ascending: true }),
        supabase
          .from('customer_balances')
          .select('customer_id, outstanding_balance'),
        supabase
          .from('bills')
          .select('customer_id, total_amount, bill_date')
          .eq('status', 'completed')
          .eq('payment_mode', 'udhaar')
          .not('customer_id', 'is', null),
        supabase
          .from('customer_ledger')
          .select('customer_id, amount, entry_type, created_at, entry_date'),
      ]);

      if (custRes.error) throw custRes.error;
      if (balRes.error) throw balRes.error;
      if (billsRes.error) throw billsRes.error;
      if (ledgerRes.error) throw ledgerRes.error;

      const balanceMap = new Map<string, number>();
      (balRes.data || []).forEach((b: any) => {
        balanceMap.set(b.customer_id, Number(b.outstanding_balance) || 0);
      });

      const udhaarBillsMap = new Map<
        string,
        { totalUdhaar: number; count: number; lastUdhaarDate: string | null }
      >();

      (billsRes.data || []).forEach((b: any) => {
        if (b.customer_id) {
          const cur = udhaarBillsMap.get(b.customer_id) || {
            totalUdhaar: 0,
            count: 0,
            lastUdhaarDate: null,
          };
          const amt = Number(b.total_amount) || 0;
          cur.totalUdhaar += amt;
          cur.count += 1;
          if (!cur.lastUdhaarDate || b.bill_date > cur.lastUdhaarDate) {
            cur.lastUdhaarDate = b.bill_date;
          }
          udhaarBillsMap.set(b.customer_id, cur);
        }
      });

      const ledgerCollectionsMap = new Map<string, number>();
      const ledgerEntryCountMap = new Map<string, number>();
      const lastLedgerDateMap = new Map<string, string>();

      (ledgerRes.data || []).forEach((l: any) => {
        const prevCount = ledgerEntryCountMap.get(l.customer_id) || 0;
        ledgerEntryCountMap.set(l.customer_id, prevCount + 1);

        if (l.entry_type === 'credit_payment') {
          const prevCol = ledgerCollectionsMap.get(l.customer_id) || 0;
          ledgerCollectionsMap.set(l.customer_id, prevCol + Number(l.amount));
        }

        const dateStr = l.entry_date || l.created_at;
        if (dateStr) {
          const prevDate = lastLedgerDateMap.get(l.customer_id);
          if (!prevDate || dateStr > prevDate) {
            lastLedgerDateMap.set(l.customer_id, dateStr);
          }
        }
      });

      // Filter: ONLY customers with actual Udhaar history!
      const khataList: CustomerWithStats[] = [];

      (custRes.data || []).forEach((c: any) => {
        const u = udhaarBillsMap.get(c.id);
        const bal = balanceMap.get(c.id) || 0;
        const collections = ledgerCollectionsMap.get(c.id) || 0;
        const ledgerCount = ledgerEntryCountMap.get(c.id) || 0;

        const totalUdhaar = u ? u.totalUdhaar : 0;
        const hasUdhaarHistory = totalUdhaar > 0 || bal !== 0 || ledgerCount > 0;

        if (hasUdhaarHistory) {
          const lastDate = u?.lastUdhaarDate || lastLedgerDateMap.get(c.id) || c.created_at;

          khataList.push({
            ...c,
            total_purchases: totalUdhaar,
            total_udhaar: totalUdhaar,
            total_received: collections,
            total_collections: collections,
            outstanding_balance: bal,
            bills_count: u ? u.count : 0,
            last_transaction_date: lastDate,
            last_udhaar_date: lastDate,
            has_udhaar_history: true,
          });
        }
      });

      setKhataCustomers(khataList);
    } catch (err: any) {
      console.error('Failed to load Credit Ledger:', err);
      setError(err.message || 'Failed to load Credit Ledger data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadKhataData();

    const unsub = subscribeCacheInvalidation((scopes) => {
      if (scopes.has('bills') || scopes.has('ledger') || scopes.has('customers') || scopes.has('all')) {
        if (isActiveRef.current) {
          loadKhataData();
        } else {
          needsRefreshRef.current = true;
        }
      }
    });

    return unsub;
  }, [loadKhataData]);

  useEffect(() => {
    if (isActive && needsRefreshRef.current) {
      loadKhataData();
    }
  }, [isActive, loadKhataData]);

  // Filtered & Sorted Khata accounts
  const filteredAndSortedCustomers = useMemo(() => {
    const list = khataCustomers.filter((c) => {
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchName = c.name.toLowerCase().includes(q);
        const matchPhone = c.phone?.toLowerCase().includes(q);
        if (!matchName && !matchPhone) return false;
      }

      // Status filter
      if (statusFilter === 'outstanding' && c.outstanding_balance <= 0) {
        return false;
      }
      if (statusFilter === 'settled' && c.outstanding_balance > 0) {
        return false;
      }

      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'highest_debt') {
        return b.outstanding_balance - a.outstanding_balance;
      }
      if (sortBy === 'recent_activity') {
        const dateA = a.last_transaction_date || '';
        const dateB = b.last_transaction_date || '';
        return dateB.localeCompare(dateA);
      }
      return a.name.localeCompare(b.name);
    });

    return list;
  }, [khataCustomers, searchQuery, statusFilter, sortBy]);

  // Pagination
  const totalPages = Math.ceil(filteredAndSortedCustomers.length / itemsPerPage) || 1;
  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredAndSortedCustomers.slice(start, start + itemsPerPage);
  }, [filteredAndSortedCustomers, currentPage, itemsPerPage]);

  // KPI summaries for Khata
  const kpis = useMemo(() => {
    let totalMarketDebt = 0;
    let activeDebtorsCount = 0;
    let settledAccountsCount = 0;
    let totalCreditDisbursed = 0;

    khataCustomers.forEach((c) => {
      totalCreditDisbursed += c.total_udhaar;
      if (c.outstanding_balance > 0) {
        totalMarketDebt += c.outstanding_balance;
        activeDebtorsCount += 1;
      } else {
        settledAccountsCount += 1;
      }
    });

    return {
      totalMarketDebt,
      activeDebtorsCount,
      settledAccountsCount,
      totalCreditDisbursed,
    };
  }, [khataCustomers]);

  const formatINR = (val: number) =>
    `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg sm:text-headline-lg font-bold text-cm-text tracking-tight">
              Credit Ledger
            </h1>
            <span className="text-[10px] px-2 py-0.5 rounded-cm-pill font-bold bg-cm-badge-pending-bg text-cm-badge-pending-text border border-amber-300">
              Credit Management
            </span>
            {loading && (
              <span className="w-3.5 h-3.5 border-2 border-cm-primary border-t-transparent rounded-full animate-spin inline-block" />
            )}
          </div>
          <p className="text-xs text-cm-text-muted">
            Dedicated customer credit ledger, recovery reconciliation &amp; debtor account tracking
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <ExportExcelControl
            title="Outstanding Balances"
            description="Opening balance, period credit, payments, adjustments & closing balance"
            defaultPreset="this_month"
            activeFilterSummary={
              [
                searchQuery.trim() && `Search: "${searchQuery.trim()}"`,
                statusFilter !== 'all' && `Status: ${statusFilter}`,
                `Sort: ${sortBy.replace('_', ' ')}`,
              ]
                .filter(Boolean)
                .join(' • ')
            }
            onExport={async ({ preset, customStart, customEnd }) => {
              const svc = await import('../../utils/excelExportService');
              return svc.runOutstandingBalancesPageExport({
                preset,
                customStart,
                customEnd,
                searchQuery,
                statusFilter,
                sortBy,
              });
            }}
          />
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px]">error</span>
          <span>{error}</span>
          <button type="button" onClick={loadKhataData} className="underline ml-auto font-semibold">
            Retry
          </button>
        </div>
      )}

      {/* KPI Metric Cards */}
      <div className="vm-section-enter vm-stagger-1 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="vm-card-hover bg-cm-surface border border-cm-border p-3.5 rounded-cm-card shadow-sm">
          <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">
            Outstanding Balance
          </span>
          <span className="font-mono text-xl font-extrabold text-amber-900 block mt-1">
            {formatINR(kpis.totalMarketDebt)}
          </span>
          <span className="text-[10px] text-amber-800 font-medium">Pending Market Debt</span>
        </div>

        <div className="bg-cm-surface border border-cm-border p-3.5 rounded-cm-card shadow-sm">
          <span className="text-[10px] font-bold text-cm-text-muted uppercase tracking-wider block">
            Active Debtors
          </span>
          <span className="font-mono text-xl font-bold text-cm-text block mt-1">
            {kpis.activeDebtorsCount}
          </span>
          <span className="text-[10px] text-cm-text-muted">Accounts with balance &gt; 0</span>
        </div>

        <div className="bg-cm-surface border border-cm-border p-3.5 rounded-cm-card shadow-sm">
          <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">
            Settled Accounts
          </span>
          <span className="font-mono text-xl font-bold text-emerald-700 block mt-1">
            {kpis.settledAccountsCount}
          </span>
          <span className="text-[10px] text-emerald-700 font-medium">Historical credit cleared</span>
        </div>

        <div className="bg-cm-surface border border-cm-border p-3.5 rounded-cm-card shadow-sm">
          <span className="text-[10px] font-bold text-cm-text-muted uppercase tracking-wider block">
            Total Credit Issued
          </span>
          <span className="font-mono text-xl font-bold text-primary block mt-1">
            {formatINR(kpis.totalCreditDisbursed)}
          </span>
          <span className="text-[10px] text-cm-text-muted">Lifetime credit sales</span>
        </div>
      </div>

      {/* Filter Tabs & Search Bar */}
      <div className="vm-section-enter vm-stagger-2 bg-cm-surface border border-cm-border rounded-cm-card p-3 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {/* Status Segmented Buttons */}
          <div className="flex bg-light-background p-0.5 rounded-cm-input border border-cm-border text-xs font-semibold">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1 rounded-cm-input transition ${
                statusFilter === 'all'
                  ? 'bg-white text-cm-text shadow-xs font-bold'
                  : 'text-cm-text-muted hover:text-cm-text'
              }`}
            >
              All Accounts ({khataCustomers.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('outstanding')}
              className={`px-3 py-1 rounded-cm-input transition ${
                statusFilter === 'outstanding'
                  ? 'bg-amber-100 text-amber-900 shadow-xs font-bold'
                  : 'text-cm-text-muted hover:text-cm-text'
              }`}
            >
              Outstanding ({kpis.activeDebtorsCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('settled')}
              className={`px-3 py-1 rounded-cm-input transition ${
                statusFilter === 'settled'
                  ? 'bg-emerald-100 text-emerald-900 shadow-xs font-bold'
                  : 'text-cm-text-muted hover:text-cm-text'
              }`}
            >
              Settled ({kpis.settledAccountsCount})
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-2 flex-1 md:max-w-md md:justify-end">
          <div className="relative w-full sm:w-64">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-cm-text-muted text-[17px]">
              search
            </span>
            <input
              type="text"
              placeholder="Search debtor name or phone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-light-background border border-cm-border rounded-cm-input text-cm-text focus:outline-none focus:border-cm-primary focus:bg-white font-medium"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-cm-text-muted hover:text-cm-text"
              >
                <span className="material-symbols-outlined text-[15px]">close</span>
              </button>
            )}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="w-full sm:w-auto px-2.5 py-1.5 text-xs bg-light-background border border-cm-border rounded-cm-input text-cm-text font-medium focus:outline-none focus:border-cm-primary"
          >
            <option value="highest_debt">Highest Outstanding</option>
            <option value="recent_activity">Recent Transaction</option>
            <option value="name">Name (A-Z)</option>
          </select>
        </div>
      </div>

      {/* Udhaar Khata Table */}
      <div className="vm-section-enter vm-stagger-3 bg-cm-surface border border-cm-border rounded-cm-card shadow-sm overflow-hidden">
        {loading && khataCustomers.length === 0 ? (
          <div className="p-12 text-center text-cm-text-muted flex flex-col items-center gap-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span className="text-xs">Loading Credit Ledger...</span>
          </div>
        ) : filteredAndSortedCustomers.length === 0 ? (
          <div className="p-10 text-center text-cm-text-muted space-y-2">
            <span className="material-symbols-outlined text-4xl text-zinc-300">menu_book</span>
            <p className="text-xs font-semibold text-text-primary">
              {searchQuery
                ? 'No credit accounts matching your search.'
                : statusFilter === 'outstanding'
                ? 'No active outstanding debtor accounts.'
                : statusFilter === 'settled'
                ? 'No settled credit accounts yet.'
                : 'No customers with credit history found.'}
            </p>
            <p className="text-[11px] text-text-muted max-w-sm mx-auto">
              Customers who make purchases via Credit (On Account) mode or receive credit entries will automatically appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-light-background border-b border-cm-border text-[11px] font-bold text-cm-text-muted uppercase tracking-wider">
                    <th className="py-2.5 px-3">Customer Name</th>
                    <th className="py-2.5 px-3">Phone</th>
                    <th className="py-2.5 px-3 text-right">Total Credit</th>
                    <th className="py-2.5 px-3 text-right">Total Collected</th>
                    <th className="py-2.5 px-3 text-right">Outstanding Balance</th>
                    <th className="py-2.5 px-3">Last Credit Date</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                    <th className="py-2.5 px-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cm-border">
                  {paginatedCustomers.map((cust) => {
                    const isOutstanding = cust.outstanding_balance > 0;
                    const formattedLastUdhaar = cust.last_transaction_date
                      ? new Date(cust.last_transaction_date).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })
                      : '—';

                    return (
                      <tr
                        key={cust.id}
                        onClick={() => setSelectedCustomerId(cust.id)}
                        className="hover:bg-cm-surface-hover cursor-pointer transition"
                      >
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-amber-100 text-amber-800 font-bold flex items-center justify-center text-xs shrink-0">
                              {cust.name.charAt(0).toUpperCase()}
                            </div>
                            <span className="font-semibold text-cm-text">{cust.name}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-cm-text-muted whitespace-nowrap">
                          {cust.phone || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-text-primary whitespace-nowrap">
                          {formatINR(cust.total_udhaar)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {formatINR(cust.total_collections || 0)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-extrabold whitespace-nowrap">
                          {isOutstanding ? (
                            <span className="text-amber-900">{formatINR(cust.outstanding_balance)}</span>
                          ) : (
                            <span className="text-emerald-700 font-semibold">₹0.00</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-cm-text-muted whitespace-nowrap">
                          {formattedLastUdhaar}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <span
                            className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase ${
                              isOutstanding
                                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            }`}
                          >
                            {isOutstanding ? 'Outstanding' : 'Settled'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1.5">
                            {isOutstanding ? (
                              <button
                                type="button"
                                onClick={() => setCollectingCustomer(cust)}
                                className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[11px] font-bold shadow-xs transition flex items-center gap-1"
                              >
                                <span className="material-symbols-outlined text-[13px]">price_check</span>
                                <span>Collect</span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setSelectedCustomerId(cust.id)}
                              className="px-2.5 py-1 bg-light-background hover:bg-zinc-200 border border-cm-border rounded text-[11px] font-semibold text-cm-text transition flex items-center gap-1"
                            >
                              <span className="material-symbols-outlined text-[13px]">menu_book</span>
                              <span>Ledger</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination footer */}
            {totalPages > 1 && (
              <div className="p-3 border-t border-cm-border flex items-center justify-between text-xs text-cm-text-muted bg-light-background">
                <span>
                  Showing {Math.min((currentPage - 1) * itemsPerPage + 1, filteredAndSortedCustomers.length)}–
                  {Math.min(currentPage * itemsPerPage, filteredAndSortedCustomers.length)} of {filteredAndSortedCustomers.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    disabled={currentPage === 1}
                    onClick={() => setCurrentPage((p) => p - 1)}
                    className="px-2 py-1 border border-cm-border rounded bg-white disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <span className="px-2 font-mono font-semibold text-cm-text">
                    {currentPage} / {totalPages}
                  </span>
                  <button
                    disabled={currentPage === totalPages}
                    onClick={() => setCurrentPage((p) => p + 1)}
                    className="px-2 py-1 border border-cm-border rounded bg-white disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Customer Detail Drawer with live Khata ledger */}
      {selectedCustomerId && (
        <Suspense fallback={null}>
          <CustomerDetailDrawer
            customerId={selectedCustomerId}
            isOpen={Boolean(selectedCustomerId)}
            onClose={() => {
              setSelectedCustomerId(null);
              loadKhataData();
            }}
            onCustomerUpdated={loadKhataData}
          />
        </Suspense>
      )}

      {/* Collect Payment Modal */}
      {collectingCustomer && (
        <Suspense fallback={null}>
          <CollectPaymentModal
            isOpen={Boolean(collectingCustomer)}
            preselectedCustomerId={collectingCustomer.id}
            onClose={() => setCollectingCustomer(null)}
            onSuccess={() => {
              setCollectingCustomer(null);
              loadKhataData();
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
