import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import type { CustomerWithStats } from '../../types';
import { CustomerModal } from './CustomerModal';
import { CustomerDetailDrawer } from './CustomerDetailDrawer';
import { CollectPaymentModal } from '../collections/CollectPaymentModal';

export const CustomersScreen: React.FC = () => {
  const [customers, setCustomers] = useState<CustomerWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'debtors' | 'settled'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'highest_debt' | 'recent_activity'>('highest_debt');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // Modals & Drawer State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [customerToEdit, setCustomerToEdit] = useState<CustomerWithStats | null>(null);
  const [selectedCustomerIdForDrawer, setSelectedCustomerIdForDrawer] = useState<string | null>(null);
  const [collectingCustomer, setCollectingCustomer] = useState<CustomerWithStats | null>(null);

  // Load Customers along with balances and purchase totals
  const loadCustomers = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      // 1. Fetch customers
      const { data: custData, error: custErr } = await supabase
        .from('customers')
        .select('*')
        .order('name', { ascending: true });

      if (custErr) throw custErr;

      // 2. Fetch balances from customer_balances view
      const { data: balanceData, error: balErr } = await supabase
        .from('customer_balances')
        .select('*');

      if (balErr) throw balErr;

      const balanceMap = new Map<string, number>();
      (balanceData || []).forEach((b) => {
        balanceMap.set(b.customer_id, Number(b.outstanding_balance) || 0);
      });

      // 3. Fetch completed bills per customer to calculate purchases & udhaar
      const { data: billsData, error: billsErr } = await supabase
        .from('bills')
        .select('customer_id, total_amount, payment_mode, status, bill_date')
        .not('customer_id', 'is', null);

      if (billsErr) throw billsErr;

      // Also fetch ledger collections
      const { data: ledgerData } = await supabase
        .from('customer_ledger')
        .select('customer_id, amount, entry_type, created_at');

      const collectionsMap = new Map<string, number>();
      const lastLedgerDateMap = new Map<string, string>();
      (ledgerData || []).forEach((l) => {
        if (l.entry_type === 'credit_payment') {
          const prev = collectionsMap.get(l.customer_id) || 0;
          collectionsMap.set(l.customer_id, prev + Number(l.amount));
        }
        if (l.created_at) {
          const prev = lastLedgerDateMap.get(l.customer_id);
          if (!prev || l.created_at > prev) {
            lastLedgerDateMap.set(l.customer_id, l.created_at);
          }
        }
      });

      // Aggregate purchases per customer (excluding cancelled bills!)
      const purchaseMap = new Map<string, { total: number; udhaar: number; nonUdhaar: number; count: number; lastDate: string | null }>();
      (billsData || []).forEach((b) => {
        if (b.status === 'completed' && b.customer_id) {
          const cur = purchaseMap.get(b.customer_id) || { total: 0, udhaar: 0, nonUdhaar: 0, count: 0, lastDate: null };
          const amt = Number(b.total_amount) || 0;
          cur.total += amt;
          cur.count += 1;
          if (b.payment_mode === 'udhaar') {
            cur.udhaar += amt;
          } else {
            cur.nonUdhaar += amt;
          }
          if (!cur.lastDate || b.bill_date > cur.lastDate) {
            cur.lastDate = b.bill_date;
          }
          purchaseMap.set(b.customer_id, cur);
        }
      });

      // Merge into CustomerWithStats
      const enriched: CustomerWithStats[] = (custData || []).map((c) => {
        const p = purchaseMap.get(c.id) || { total: 0, udhaar: 0, nonUdhaar: 0, count: 0, lastDate: null };
        const bal = balanceMap.get(c.id) || 0;
        const col = collectionsMap.get(c.id) || 0;
        const totalReceived = p.nonUdhaar + col;
        const ledgerDate = lastLedgerDateMap.get(c.id) || null;
        const mostRecentActivity = p.lastDate && ledgerDate
          ? (p.lastDate > ledgerDate ? p.lastDate : ledgerDate)
          : (p.lastDate || ledgerDate || c.created_at);

        return {
          ...c,
          total_purchases: p.total,
          total_udhaar: p.udhaar,
          total_received: totalReceived,
          outstanding_balance: bal,
          bills_count: p.count,
          last_transaction_date: mostRecentActivity,
        };
      });

      setCustomers(enriched);
    } catch (err: any) {
      console.error('Failed to load customers:', err);
      setError(err.message || 'Failed to load customers list.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  // Filtered & Sorted customers logic
  const filteredAndSortedCustomers = useMemo(() => {
    const list = customers.filter((c) => {
      // Search: Name, phone, address
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchName = c.name.toLowerCase().includes(q);
        const matchPhone = c.phone?.toLowerCase().includes(q);
        const matchAddress = c.address?.toLowerCase().includes(q);
        if (!matchName && !matchPhone && !matchAddress) return false;
      }

      // Status filter
      if (statusFilter === 'debtors' && c.outstanding_balance <= 0) {
        return false;
      }
      if (statusFilter === 'settled' && c.outstanding_balance !== 0) {
        return false;
      }

      return true;
    });

    // Sorting
    list.sort((a, b) => {
      if (sortBy === 'highest_debt') {
        return b.outstanding_balance - a.outstanding_balance;
      }
      if (sortBy === 'recent_activity') {
        const dateA = a.last_transaction_date || a.created_at || '';
        const dateB = b.last_transaction_date || b.created_at || '';
        return dateB.localeCompare(dateA);
      }
      return a.name.localeCompare(b.name);
    });

    return list;
  }, [customers, searchQuery, statusFilter, sortBy]);

  // Reset page when filter or sort changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, sortBy]);

  // Pagination slicing
  const totalPages = Math.ceil(filteredAndSortedCustomers.length / itemsPerPage) || 1;
  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredAndSortedCustomers.slice(start, start + itemsPerPage);
  }, [filteredAndSortedCustomers, currentPage, itemsPerPage]);

  // Overall KPI statistics
  const summaryKPIs = useMemo(() => {
    let totalOutstanding = 0;
    let debtorCount = 0;
    let totalPurchasesSum = 0;
    let totalCollectedSum = 0;

    customers.forEach((c) => {
      if (c.outstanding_balance > 0) {
        totalOutstanding += c.outstanding_balance;
        debtorCount++;
      }
      totalPurchasesSum += c.total_purchases;
      totalCollectedSum += c.total_received;
    });

    return {
      totalCustomers: customers.length,
      totalOutstanding,
      debtorCount,
      totalPurchasesSum,
      totalCollectedSum,
    };
  }, [customers]);

  const formatINR = (val: number) =>
    `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

  return (
    <div className="space-y-4">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-border shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-2xl text-primary">menu_book</span>
            <h1 className="text-lg font-bold text-text-primary tracking-tight">
              Customer Khata &amp; Ledger
            </h1>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200">
              {customers.length} Accounts
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Digital Udhaar ledger, credit management, running balances &amp; collection workflows
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadCustomers}
            disabled={loading}
            className="p-2 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg border border-border transition flex items-center justify-center"
            title="Refresh Khata directory"
          >
            <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
          </button>

          <button
            onClick={() => setIsAddModalOpen(true)}
            className="py-2 px-3.5 bg-primary hover:bg-primary-hover active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[18px]">person_add</span>
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {/* 2. Customer Summary KPI Ribbon */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-border p-3.5 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px] text-amber-700">pending</span>
            Total Outstanding Khata
          </span>
          <div className="text-base sm:text-xl font-black text-amber-900 font-mono mt-1">
            {formatINR(summaryKPIs.totalOutstanding)}
          </div>
          <p className="text-[10px] text-text-muted mt-0.5">Pending across {summaryKPIs.debtorCount} debtor accounts</p>
        </div>

        <div className="bg-white border border-border p-3.5 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px] text-emerald-600">payments</span>
            Total Received
          </span>
          <div className="text-base sm:text-xl font-black text-emerald-700 font-mono mt-1">
            {formatINR(summaryKPIs.totalCollectedSum)}
          </div>
          <p className="text-[10px] text-text-muted mt-0.5">Cash, UPI &amp; bank collections</p>
        </div>

        <div className="bg-white border border-border p-3.5 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px] text-text-muted">people</span>
            Debtors vs Settled
          </span>
          <div className="text-base sm:text-xl font-black text-text-primary font-mono mt-1">
            {summaryKPIs.debtorCount} / {summaryKPIs.totalCustomers}
          </div>
          <p className="text-[10px] text-text-muted mt-0.5">
            {summaryKPIs.totalCustomers - summaryKPIs.debtorCount} accounts cleared
          </p>
        </div>

        <div className="bg-white border border-border p-3.5 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider flex items-center gap-1">
            <span className="material-symbols-outlined text-[14px] text-primary">shopping_bag</span>
            Total Customer Sales
          </span>
          <div className="text-base sm:text-xl font-black text-primary font-mono mt-1">
            {formatINR(summaryKPIs.totalPurchasesSum)}
          </div>
          <p className="text-[10px] text-text-muted mt-0.5">All non-cancelled purchases</p>
        </div>
      </div>

      {/* 3. Search, Filter and Sort Bar */}
      <div className="bg-white border border-border rounded-xl p-3.5 space-y-3 shadow-xs">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1">
            <span className="material-symbols-outlined absolute left-3 top-2.5 text-[18px] text-text-muted">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by customer name, phone, or address..."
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

          {/* Status Quick Filter Buttons */}
          <div className="flex items-center gap-1.5 self-start md:self-auto">
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
                statusFilter === 'all'
                  ? 'bg-zinc-800 text-white border-zinc-800'
                  : 'bg-white text-text-muted border-border hover:bg-zinc-50'
              }`}
            >
              All ({customers.length})
            </button>
            <button
              onClick={() => setStatusFilter('debtors')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
                statusFilter === 'debtors'
                  ? 'bg-amber-800 text-white border-amber-800'
                  : 'bg-white text-amber-800 border-border hover:bg-amber-50'
              }`}
            >
              Pending Khata ({summaryKPIs.debtorCount})
            </button>
            <button
              onClick={() => setStatusFilter('settled')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
                statusFilter === 'settled'
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-white text-emerald-700 border-border hover:bg-emerald-50'
              }`}
            >
              Settled ({summaryKPIs.totalCustomers - summaryKPIs.debtorCount})
            </button>
          </div>

          {/* Sort Dropdown */}
          <div className="flex items-center gap-1.5 self-end md:self-auto">
            <span className="text-[11px] font-semibold text-text-muted">Sort:</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="text-xs border border-border rounded-lg px-2.5 py-1.5 bg-white font-medium text-text-primary focus:ring-1 focus:ring-primary focus:border-primary transition"
            >
              <option value="highest_debt">Highest Outstanding</option>
              <option value="recent_activity">Recent Activity</option>
              <option value="name">Name (A-Z)</option>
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
          <button onClick={loadCustomers} className="underline font-bold hover:text-red-900">
            Retry
          </button>
        </div>
      )}

      {/* 4. Table / Cards Container */}
      <div className="bg-white border border-border rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center space-y-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs text-text-muted">Loading customer records &amp; Khata ledger...</p>
          </div>
        ) : paginatedCustomers.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <span className="material-symbols-outlined text-4xl text-text-muted">menu_book</span>
            <h3 className="text-sm font-bold text-text-primary">No customers found</h3>
            <p className="text-xs text-text-muted max-w-xs mx-auto">
              {searchQuery || statusFilter !== 'all'
                ? 'No customer matched your search or status filter. Try clearing filters.'
                : 'Your customer directory is empty. Click Add Customer to get started.'}
            </p>
            <button
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
                setSortBy('highest_debt');
              }}
              className="mt-2 px-3 py-1.5 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Table View (Hidden on mobile) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-background border-b border-border text-[11px] text-text-muted font-bold tracking-wider uppercase">
                    <th className="py-3 px-4">Customer Name</th>
                    <th className="py-3 px-3">Contact &amp; Phone</th>
                    <th className="py-3 px-3">Address</th>
                    <th className="py-3 px-3 text-right">Total Purchases</th>
                    <th className="py-3 px-3 text-right">Total Received</th>
                    <th className="py-3 px-4 text-right">Outstanding Khata</th>
                    <th className="py-3 px-4 text-center">Khata Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {paginatedCustomers.map((c) => {
                    const isDebtor = c.outstanding_balance > 0;
                    const isAdvance = c.outstanding_balance < 0;

                    // Clean phone for tel/whatsapp
                    const rawPhone = c.phone?.trim();
                    const phoneDigits = rawPhone?.replace(/\D/g, '');
                    const waPhone = phoneDigits ? (phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits) : null;

                    return (
                      <tr key={c.id} className="hover:bg-zinc-50/80 transition">
                        {/* Name */}
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => setSelectedCustomerIdForDrawer(c.id)}
                            className="font-bold text-sm text-primary hover:underline text-left block"
                          >
                            {c.name}
                          </button>
                          <span className="text-[10px] text-text-muted">
                            {c.bills_count} bill(s) recorded
                          </span>
                        </td>

                        {/* Contact & Quick Call / WA */}
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-medium text-text-primary">
                              {c.phone || <span className="text-zinc-400 italic">No phone</span>}
                            </span>
                            {phoneDigits && (
                              <div className="flex items-center gap-1 ml-1">
                                <a
                                  href={`tel:${rawPhone}`}
                                  className="p-1 text-emerald-600 hover:bg-emerald-50 rounded transition"
                                  title="Call Customer"
                                >
                                  <span className="material-symbols-outlined text-[15px]">call</span>
                                </a>
                                <a
                                  href={`https://wa.me/${waPhone}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1 text-emerald-700 hover:bg-emerald-50 rounded transition"
                                  title="Chat on WhatsApp"
                                >
                                  <span className="material-symbols-outlined text-[15px]">chat</span>
                                </a>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Address */}
                        <td className="py-3 px-3 max-w-[180px]">
                          <div className="truncate text-[11px] text-text-muted" title={c.address || ''}>
                            {c.address || <span className="text-zinc-400 italic">—</span>}
                          </div>
                        </td>

                        {/* Total Purchases */}
                        <td className="py-3 px-3 text-right font-mono font-medium text-text-primary">
                          {formatINR(c.total_purchases)}
                        </td>

                        {/* Total Received */}
                        <td className="py-3 px-3 text-right font-mono font-medium text-emerald-700">
                          {formatINR(c.total_received)}
                        </td>

                        {/* Outstanding Khata */}
                        <td className="py-3 px-4 text-right">
                          <span
                            className={`inline-block font-mono font-extrabold text-xs px-2.5 py-1 rounded-full ${
                              isDebtor
                                ? 'bg-amber-100 text-amber-900 border border-amber-200'
                                : isAdvance
                                ? 'bg-blue-100 text-blue-900 border border-blue-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {formatINR(c.outstanding_balance)}
                          </span>
                        </td>

                        {/* Khata Actions */}
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            {isDebtor ? (
                              <button
                                onClick={() => setCollectingCustomer(c)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] rounded-lg shadow-xs flex items-center gap-1 transition"
                                title="Record payment collection"
                              >
                                <span className="material-symbols-outlined text-[14px]">payments</span>
                                <span>Collect</span>
                              </button>
                            ) : (
                              <button
                                disabled
                                className="px-2.5 py-1 bg-zinc-100 text-zinc-400 font-semibold text-[11px] rounded-lg cursor-not-allowed"
                                title="No pending Khata balance"
                              >
                                Settled
                              </button>
                            )}

                            <button
                              onClick={() => setSelectedCustomerIdForDrawer(c.id)}
                              className="px-2.5 py-1 border border-border bg-white hover:bg-zinc-100 text-text-primary font-semibold text-[11px] rounded-lg transition flex items-center gap-1"
                              title="View Khata ledger & transaction history"
                            >
                              <span className="material-symbols-outlined text-[14px]">menu_book</span>
                              <span>View Khata</span>
                            </button>

                            <button
                              onClick={() => setCustomerToEdit(c)}
                              className="p-1 text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded-md transition"
                              title="Edit Customer Profile"
                            >
                              <span className="material-symbols-outlined text-[16px]">edit</span>
                            </button>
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
              {paginatedCustomers.map((c) => {
                const isDebtor = c.outstanding_balance > 0;
                const rawPhone = c.phone?.trim();
                const phoneDigits = rawPhone?.replace(/\D/g, '');
                const waPhone = phoneDigits ? (phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits) : null;

                return (
                  <div key={c.id} className="p-3.5 space-y-2.5 hover:bg-zinc-50 transition">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <button
                          type="button"
                          onClick={() => setSelectedCustomerIdForDrawer(c.id)}
                          className="font-bold text-sm text-primary text-left hover:underline"
                        >
                          {c.name}
                        </button>
                        <div className="text-[11px] text-text-muted mt-0.5">
                          {c.phone || 'No phone'}
                        </div>
                      </div>

                      <div className="text-right">
                        <span
                          className={`inline-block font-mono font-bold text-xs px-2 py-0.5 rounded-full ${
                            isDebtor
                              ? 'bg-amber-100 text-amber-900 border border-amber-200'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {formatINR(c.outstanding_balance)}
                        </span>
                        <div className="text-[10px] text-text-muted mt-0.5">Khata Due</div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-text-muted pt-1 border-t border-border/60">
                      <span>Purchases: <strong className="text-text-primary">{formatINR(c.total_purchases)}</strong></span>
                      <span>{c.bills_count} bill(s)</span>
                    </div>

                    {/* Mobile Quick Action Buttons */}
                    <div className="flex items-center justify-between pt-1 gap-2">
                      <div className="flex items-center gap-1.5">
                        {phoneDigits && (
                          <>
                            <a
                              href={`tel:${rawPhone}`}
                              className="px-2 py-1 text-[11px] font-semibold bg-zinc-100 text-emerald-700 rounded flex items-center gap-1"
                            >
                              <span className="material-symbols-outlined text-[13px]">call</span>
                              <span>Call</span>
                            </a>
                            <a
                              href={`https://wa.me/${waPhone}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 text-[11px] font-semibold bg-emerald-600 text-white rounded flex items-center gap-1"
                            >
                              <span className="material-symbols-outlined text-[13px]">chat</span>
                              <span>WA</span>
                            </a>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isDebtor && (
                          <button
                            onClick={() => setCollectingCustomer(c)}
                            className="px-2.5 py-1 text-[11px] font-bold bg-emerald-600 text-white rounded-md shadow-xs flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[13px]">payments</span>
                            <span>Collect</span>
                          </button>
                        )}
                        <button
                          onClick={() => setSelectedCustomerIdForDrawer(c.id)}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-primary text-white rounded-md hover:bg-primary-hover flex items-center gap-1"
                        >
                          <span className="material-symbols-outlined text-[13px]">menu_book</span>
                          <span>Khata</span>
                        </button>
                      </div>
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
                  {Math.min(currentPage * itemsPerPage, filteredAndSortedCustomers.length)} of{' '}
                  {filteredAndSortedCustomers.length} accounts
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

      {/* Add New Customer Modal */}
      {isAddModalOpen && (
        <CustomerModal
          isOpen={true}
          onClose={() => setIsAddModalOpen(false)}
          onSuccess={() => {
            loadCustomers();
          }}
        />
      )}

      {/* Edit Customer Modal */}
      {customerToEdit && (
        <CustomerModal
          isOpen={true}
          customer={customerToEdit}
          onClose={() => setCustomerToEdit(null)}
          onSuccess={() => {
            loadCustomers();
          }}
        />
      )}

      {/* Detailed Customer Profile & Khata Drawer */}
      {selectedCustomerIdForDrawer && (
        <CustomerDetailDrawer
          customerId={selectedCustomerIdForDrawer}
          isOpen={true}
          onClose={() => setSelectedCustomerIdForDrawer(null)}
          onCustomerUpdated={() => {
            loadCustomers();
          }}
        />
      )}

      {/* Quick Collect Payment Modal */}
      {collectingCustomer && (
        <CollectPaymentModal
          isOpen={true}
          preselectedCustomerId={collectingCustomer.id}
          onClose={() => setCollectingCustomer(null)}
          onSuccess={() => {
            setCollectingCustomer(null);
            loadCustomers();
          }}
        />
      )}
    </div>
  );
};
