import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import { subscribeCacheInvalidation } from '../../lib/appCache';
import type { CustomerWithStats } from '../../types';
import { ExportExcelControl } from '../common/ExportExcelControl';

const CustomerModal = lazy(() =>
  import('./CustomerModal').then((m) => ({ default: m.CustomerModal }))
);
const CustomerProfileView = lazy(() =>
  import('./CustomerProfileView').then((m) => ({ default: m.CustomerProfileView }))
);

interface CustomersDirectoryScreenProps {
  isActive?: boolean;
}

export const CustomersDirectoryScreen: React.FC<CustomersDirectoryScreenProps> = ({ isActive = true }) => {
  const [customers, setCustomers] = useState<CustomerWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'highest_purchases' | 'recent_purchase' | 'highest_debt'>('name');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // Selected customer for full profile view
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);

  // Add customer modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const needsRefreshRef = useRef(false);

  // Load ALL customers from database along with stats in parallel
  const loadCustomers = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      needsRefreshRef.current = false;

      // Parallel fetch of customers, balances, and completed customer bills
      const [custRes, balRes, billsRes] = await Promise.all([
        supabase
          .from('customers')
          .select('id, name, phone, address, is_active, created_at, updated_at')
          .order('name', { ascending: true }),
        supabase
          .from('customer_balances')
          .select('customer_id, outstanding_balance'),
        supabase
          .from('bills')
          .select('customer_id, total_amount, payment_mode, bill_date')
          .eq('status', 'completed')
          .not('customer_id', 'is', null),
      ]);

      if (custRes.error) throw custRes.error;
      if (balRes.error) throw balRes.error;
      if (billsRes.error) throw billsRes.error;

      const balanceMap = new Map<string, number>();
      (balRes.data || []).forEach((b: any) => {
        balanceMap.set(b.customer_id, Number(b.outstanding_balance) || 0);
      });

      // Aggregate purchases per customer (already filtered to status === 'completed' in SQL)
      const purchaseMap = new Map<
        string,
        { total: number; udhaar: number; count: number; lastPurchaseDate: string | null }
      >();

      (billsRes.data || []).forEach((b: any) => {
        if (b.customer_id) {
          const cur = purchaseMap.get(b.customer_id) || {
            total: 0,
            udhaar: 0,
            count: 0,
            lastPurchaseDate: null,
          };
          const amt = Number(b.total_amount) || 0;
          cur.total += amt;
          cur.count += 1;
          if (b.payment_mode === 'udhaar') {
            cur.udhaar += amt;
          }
          if (!cur.lastPurchaseDate || b.bill_date > cur.lastPurchaseDate) {
            cur.lastPurchaseDate = b.bill_date;
          }
          purchaseMap.set(b.customer_id, cur);
        }
      });

      // Merge into CustomerWithStats for all customers
      const enriched: CustomerWithStats[] = (custRes.data || []).map((c: any) => {
        const p = purchaseMap.get(c.id) || {
          total: 0,
          udhaar: 0,
          count: 0,
          lastPurchaseDate: null,
        };
        const bal = balanceMap.get(c.id) || 0;

        return {
          ...c,
          total_purchases: p.total,
          total_udhaar: p.udhaar,
          total_received: p.total - bal,
          outstanding_balance: bal,
          bills_count: p.count,
          last_transaction_date: p.lastPurchaseDate,
        };
      });

      setCustomers(enriched);
    } catch (err: any) {
      console.error('Failed to load customers directory:', err);
      setError(err.message || 'Failed to load customers directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCustomers();

    const unsub = subscribeCacheInvalidation((scopes) => {
      if (scopes.has('bills') || scopes.has('ledger') || scopes.has('customers') || scopes.has('all')) {
        if (isActiveRef.current) {
          loadCustomers();
        } else {
          needsRefreshRef.current = true;
        }
      }
    });

    return unsub;
  }, [loadCustomers]);

  useEffect(() => {
    if (isActive && needsRefreshRef.current) {
      loadCustomers();
    }
  }, [isActive, loadCustomers]);

  // Filtered & Sorted customers
  const filteredAndSortedCustomers = useMemo(() => {
    const list = customers.filter((c) => {
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchName = c.name.toLowerCase().includes(q);
        const matchPhone = c.phone?.toLowerCase().includes(q);
        if (!matchName && !matchPhone) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'highest_purchases') {
        return b.total_purchases - a.total_purchases;
      }
      if (sortBy === 'highest_debt') {
        return b.outstanding_balance - a.outstanding_balance;
      }
      if (sortBy === 'recent_purchase') {
        const dateA = a.last_transaction_date || '';
        const dateB = b.last_transaction_date || '';
        return dateB.localeCompare(dateA);
      }
      return a.name.localeCompare(b.name);
    });

    return list;
  }, [customers, searchQuery, sortBy]);

  // Pagination
  const totalPages = Math.ceil(filteredAndSortedCustomers.length / itemsPerPage) || 1;
  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredAndSortedCustomers.slice(start, start + itemsPerPage);
  }, [filteredAndSortedCustomers, currentPage, itemsPerPage]);

  const summaryKPIs = useMemo(() => {
    let totalPurchasesSum = 0;
    let totalOrdersCount = 0;
    let totalOutstandingSum = 0;

    customers.forEach((c) => {
      totalPurchasesSum += c.total_purchases;
      totalOrdersCount += c.bills_count;
      if (c.outstanding_balance > 0) {
        totalOutstandingSum += c.outstanding_balance;
      }
    });

    return {
      totalCustomers: customers.length,
      totalPurchasesSum,
      totalOrdersCount,
      totalOutstandingSum,
    };
  }, [customers]);

  const formatINR = (val: number) =>
    `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

  // If a customer is selected, show their full Customer Profile View
  if (selectedCustomerId) {
    return (
      <Suspense fallback={
        <div className="py-12 text-center">
          <div className="w-6 h-6 border-2 border-cm-primary border-t-transparent rounded-full animate-spin mx-auto" />
        </div>
      }>
        <CustomerProfileView
          customerId={selectedCustomerId}
          onBack={() => {
            setSelectedCustomerId(null);
            loadCustomers();
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg sm:text-headline-lg font-bold text-cm-text tracking-tight">
              Customer Directory
            </h1>
            {loading && (
              <span className="w-3.5 h-3.5 border-2 border-cm-primary border-t-transparent rounded-full animate-spin inline-block" />
            )}
          </div>
          <p className="text-xs text-cm-text-muted">
            Directory of all registered customers, lifetime purchases &amp; account status
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <ExportExcelControl
            title="Customers"
            description="Export customers directory with period purchases, payments & balances"
            defaultPreset="all_time"
            compactMobile
            activeFilterSummary={
              [
                searchQuery.trim() && `Search: "${searchQuery.trim()}"`,
                sortBy !== 'name' && `Sort: ${sortBy.replace('_', ' ')}`,
              ]
                .filter(Boolean)
                .join(' • ') || undefined
            }
            onExport={async ({ preset, customStart, customEnd }) => {
              const svc = await import('../../utils/excelExportService');
              return svc.runCustomersPageExport({
                preset,
                customStart,
                customEnd,
                searchQuery,
                sortBy,
              });
            }}
          />

          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="h-8 px-3.5 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.98] text-white text-xs font-semibold rounded-cm-input transition flex items-center gap-1.5 shadow-sm shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]">person_add</span>
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px]">error</span>
          <span>{error}</span>
          <button
            type="button"
            onClick={loadCustomers}
            className="underline ml-auto font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="vm-section-enter vm-stagger-1 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="vm-card-hover bg-cm-surface border border-cm-border p-3.5 rounded-cm-card shadow-sm">
          <span className="text-[10px] font-bold text-cm-text-muted uppercase tracking-wider block">
            Total Customers
          </span>
          <span className="font-mono text-xl font-bold text-cm-text block mt-1">
            {summaryKPIs.totalCustomers}
          </span>
          <span className="text-[10px] text-cm-text-muted">Registered accounts</span>
        </div>

        <div className="bg-cm-surface border border-cm-border p-3.5 rounded-cm-card shadow-sm">
          <span className="text-[10px] font-bold text-cm-text-muted uppercase tracking-wider block">
            Cumulative Purchases
          </span>
          <span className="font-mono text-xl font-bold text-primary block mt-1">
            {formatINR(summaryKPIs.totalPurchasesSum)}
          </span>
          <span className="text-[10px] text-cm-text-muted">Across all completed orders</span>
        </div>

        <div className="bg-cm-surface border border-cm-border p-3.5 rounded-cm-card shadow-sm">
          <span className="text-[10px] font-bold text-cm-text-muted uppercase tracking-wider block">
            Invoiced Orders
          </span>
          <span className="font-mono text-xl font-bold text-cm-text block mt-1">
            {summaryKPIs.totalOrdersCount}
          </span>
          <span className="text-[10px] text-cm-text-muted">Total customer bills</span>
        </div>

        <div className="bg-cm-surface border border-cm-border p-3.5 rounded-cm-card shadow-sm">
          <span className="text-[10px] font-bold text-cm-text-muted uppercase tracking-wider block">
            Total Market Due
          </span>
          <span className="font-mono text-xl font-extrabold text-amber-800 block mt-1">
            {formatINR(summaryKPIs.totalOutstandingSum)}
          </span>
          <span className="text-[10px] text-amber-800 font-semibold">Active credit balance</span>
        </div>
      </div>

      {/* Search & Sort Filter Bar */}
      <div className="vm-section-enter vm-stagger-2 bg-cm-surface border border-cm-border rounded-cm-card p-3 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-cm-text-muted text-[17px]">
            search
          </span>
          <input
            type="text"
            placeholder="Search customer by name or phone..."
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

        <div className="flex items-center gap-2 text-xs">
          <span className="text-cm-text-muted text-[11px] font-medium">Sort by:</span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-2.5 py-1.5 text-xs bg-light-background border border-cm-border rounded-cm-input text-cm-text font-medium focus:outline-none focus:border-cm-primary"
          >
            <option value="name">Name (A-Z)</option>
            <option value="highest_purchases">Highest Purchase Value</option>
            <option value="highest_debt">Highest Outstanding Due</option>
            <option value="recent_purchase">Recent Purchase Date</option>
          </select>
        </div>
      </div>

      {/* Customers Table */}
      <div className="vm-section-enter vm-stagger-3 bg-cm-surface border border-cm-border rounded-cm-card shadow-sm overflow-hidden">
        {loading && customers.length === 0 ? (
          <div className="p-12 text-center text-cm-text-muted flex flex-col items-center gap-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span className="text-xs">Loading customer directory...</span>
          </div>
        ) : filteredAndSortedCustomers.length === 0 ? (
          <div className="p-10 text-center text-cm-text-muted space-y-2">
            <span className="material-symbols-outlined text-4xl text-zinc-300">group_off</span>
            <p className="text-xs font-semibold text-text-primary">
              {searchQuery ? 'No customers matching your search.' : 'No customers saved yet.'}
            </p>
            <p className="text-[11px] text-text-muted max-w-xs mx-auto">
              Customers added in POS billing or saved manually will automatically appear in this directory.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-light-background border-b border-cm-border text-[11px] font-bold text-cm-text-muted uppercase tracking-wider">
                    <th className="py-2.5 px-3">Customer Name</th>
                    <th className="py-2.5 px-3">Phone Number</th>
                    <th className="py-2.5 px-3 text-center">Total Purchases</th>
                    <th className="py-2.5 px-3 text-right">Purchase Value</th>
                    <th className="py-2.5 px-3 text-right">Outstanding Balance</th>
                    <th className="py-2.5 px-3">Last Purchase</th>
                    <th className="py-2.5 px-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cm-border">
                  {paginatedCustomers.map((cust) => {
                    const formattedLastPurchase = cust.last_transaction_date
                      ? new Date(cust.last_transaction_date).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })
                      : 'Never';

                    return (
                      <tr
                        key={cust.id}
                        onClick={() => setSelectedCustomerId(cust.id)}
                        className="hover:bg-cm-surface-hover cursor-pointer transition"
                      >
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-primary-subtle text-primary font-bold flex items-center justify-center text-xs shrink-0">
                              {cust.name.charAt(0).toUpperCase()}
                            </div>
                            <span className="font-semibold text-cm-text">{cust.name}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-cm-text-muted whitespace-nowrap">
                          {cust.phone || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold text-cm-text">
                          {cust.bills_count}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-primary whitespace-nowrap">
                          {formatINR(cust.total_purchases)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                          {cust.outstanding_balance > 0 ? (
                            <span className="text-amber-800">
                              {formatINR(cust.outstanding_balance)}
                            </span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-800">
                              Settled (₹0)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-cm-text-muted whitespace-nowrap">
                          {formattedLastPurchase}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline">
                            <span>Profile</span>
                            <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
                          </span>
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

      {/* Add Customer Modal */}
      {isAddModalOpen && (
        <Suspense fallback={null}>
          <CustomerModal
            isOpen={isAddModalOpen}
            onClose={() => setIsAddModalOpen(false)}
            onSuccess={() => {
              setIsAddModalOpen(false);
              loadCustomers();
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
