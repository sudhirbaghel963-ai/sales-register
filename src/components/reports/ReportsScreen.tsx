import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { getAnalyticsSnapshot, subscribeCacheInvalidation } from '../../lib/appCache';
import { formatPaymentModeUpper } from '../../utils/paymentModeUtils';
import {
  type DatePreset,
  getTodayIST,
  getDateRangeFromPreset,
} from '../../utils/dateRangeUtils';

interface ReportsScreenProps {
  isActive?: boolean;
}

export const ReportsScreen: React.FC<ReportsScreenProps> = ({ isActive = true }) => {
  const [activeReportTab, setActiveReportTab] = useState<'sales' | 'payment_mode' | 'udhaar' | 'collections' | 'products'>('sales');

  // Filters
  const [datePreset, setDatePreset] = useState<DatePreset>('last_30_days');
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter] = useState<string>('all');
  const [statusFilter] = useState<string>('completed');

  const [loading, setLoading] = useState(true);

  // Raw Database Data
  const [bills, setBills] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [balances, setBalances] = useState<any[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<any[]>([]);
  const [billItems, setBillItems] = useState<any[]>([]);

  const todayIST = getTodayIST();

  const activeDateRange = useMemo(() => {
    if (datePreset === 'custom') {
      return {
        startDate: customStart || todayIST,
        endDate: customEnd || todayIST,
      };
    }
    return getDateRangeFromPreset(datePreset);
  }, [datePreset, customStart, customEnd, todayIST]);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const needsRefreshRef = useRef(false);

  const loadData = useCallback(async (force = false) => {
    try {
      setLoading(true);
      needsRefreshRef.current = false;

      const snapshot = await getAnalyticsSnapshot(force);
      setBills(snapshot.bills);
      setCustomers(snapshot.customers);
      setBalances(snapshot.balances);
      setLedgerEntries(snapshot.ledgerEntries);
      setBillItems(snapshot.billItems);
    } catch (err: any) {
      console.error('Reports load exception:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(false);

    const unsub = subscribeCacheInvalidation((scopes) => {
      if (scopes.has('bills') || scopes.has('ledger') || scopes.has('customers') || scopes.has('all')) {
        if (isActiveRef.current) {
          loadData(false);
        } else {
          needsRefreshRef.current = true;
        }
      }
    });

    return unsub;
  }, [loadData]);

  useEffect(() => {
    if (isActive && needsRefreshRef.current) {
      loadData(false);
    }
  }, [isActive, loadData]);

  // Format INR
  const formatINR = (val: number) =>
    `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // 1. Filtered Sales Report Data
  const filteredSalesData = useMemo(() => {
    const { startDate, endDate } = activeDateRange;
    return bills.filter((b) => {
      // Date filter
      if (b.bill_date < startDate || b.bill_date > endDate) return false;

      // Status filter
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;

      // Payment mode filter
      if (modeFilter !== 'all' && b.payment_mode !== modeFilter) return false;

      // Search filter (customer name, bill number)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchNum = b.bill_number?.toLowerCase().includes(q);
        const matchCust = b.customer?.name?.toLowerCase().includes(q);
        if (!matchNum && !matchCust) return false;
      }

      return true;
    });
  }, [bills, activeDateRange, statusFilter, modeFilter, searchQuery]);

  // Sales Report Totals (Excludes cancelled bills from active revenue)
  const salesSummary = useMemo(() => {
    let completedTotal = 0;
    let completedCount = 0;
    let cancelledCount = 0;

    filteredSalesData.forEach((b) => {
      if (b.status === 'completed') {
        completedTotal += Number(b.total_amount) || 0;
        completedCount++;
      } else {
        cancelledCount++;
      }
    });

    return { completedTotal, completedCount, cancelledCount };
  }, [filteredSalesData]);

  // 2. Filtered Payment Mode Data
  const paymentModeData = useMemo(() => {
    const { startDate, endDate } = activeDateRange;
    const modes = ['cash', 'upi', 'card', 'bank_transfer', 'cheque', 'udhaar'];
    const map = new Map<string, { mode: string; total: number; count: number }>();

    modes.forEach((m) => map.set(m, { mode: m, total: 0, count: 0 }));

    bills.forEach((b) => {
      if (b.status === 'completed' && b.bill_date >= startDate && b.bill_date <= endDate) {
        const cur = map.get(b.payment_mode) || { mode: b.payment_mode, total: 0, count: 0 };
        cur.total += Number(b.total_amount) || 0;
        cur.count += 1;
        map.set(b.payment_mode, cur);
      }
    });

    return Array.from(map.values());
  }, [bills, activeDateRange]);

  // 3. Filtered Udhaar Report Data
  const filteredUdhaarData = useMemo(() => {
    const balMap = new Map<string, number>();
    balances.forEach((b) => balMap.set(b.customer_id, Number(b.outstanding_balance) || 0));

    // Udhaar bills sum per customer
    const udhaarMap = new Map<string, { totalUdhaar: number; lastDate: string | null }>();
    bills.forEach((b) => {
      if (b.status === 'completed' && b.payment_mode === 'udhaar' && b.customer_id) {
        const cur = udhaarMap.get(b.customer_id) || { totalUdhaar: 0, lastDate: null };
        cur.totalUdhaar += Number(b.total_amount) || 0;
        if (!cur.lastDate || b.bill_date > cur.lastDate) cur.lastDate = b.bill_date;
        udhaarMap.set(b.customer_id, cur);
      }
    });

    // Collection payments sum per customer
    const colMap = new Map<string, number>();
    ledgerEntries.forEach((l) => {
      if (l.entry_type === 'credit_payment') {
        const prev = colMap.get(l.customer_id) || 0;
        colMap.set(l.customer_id, prev + Number(l.amount));
      }
    });

    return customers
      .map((c) => {
        const u = udhaarMap.get(c.id) || { totalUdhaar: 0, lastDate: null };
        const bal = balMap.get(c.id) || 0;
        const col = colMap.get(c.id) || 0;

        return {
          ...c,
          total_udhaar: u.totalUdhaar,
          total_received: col,
          outstanding_balance: bal,
          last_transaction_date: u.lastDate,
        };
      })
      .filter((c) => {
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          if (!c.name.toLowerCase().includes(q) && !c.phone?.includes(q)) return false;
        }
        if (statusFilter === 'debtors' && c.outstanding_balance <= 0) return false;
        if (statusFilter === 'settled' && c.outstanding_balance !== 0) return false;
        return true;
      })
      .sort((a, b) => b.outstanding_balance - a.outstanding_balance);
  }, [customers, balances, bills, ledgerEntries, searchQuery, statusFilter]);

  // 4. Filtered Collections Report Data
  const filteredCollectionsData = useMemo(() => {
    const { startDate, endDate } = activeDateRange;
    return ledgerEntries.filter((l) => {
      const ed = l.entry_date || l.created_at?.slice(0, 10);
      if (ed < startDate || ed > endDate) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchCust = l.customer?.name?.toLowerCase().includes(q);
        const matchNotes = l.notes?.toLowerCase().includes(q);
        if (!matchCust && !matchNotes) return false;
      }
      return true;
    });
  }, [ledgerEntries, activeDateRange, searchQuery]);

  const collectionsSummary = useMemo(() => {
    let gross = 0;
    let reversed = 0;
    let count = 0;

    filteredCollectionsData.forEach((l) => {
      const amt = Number(l.amount) || 0;
      if (l.entry_type === 'credit_payment') {
        gross += amt;
        count++;
      } else if (l.entry_type === 'debit_reversal') {
        reversed += amt;
      }
    });

    return { gross, reversed, net: gross - reversed, count };
  }, [filteredCollectionsData]);

  // 5. Product Sales Report Data
  const productSalesData = useMemo(() => {
    const { startDate, endDate } = activeDateRange;
    const map = new Map<string, { product_name: string; unit: string; quantity_sold: number; bill_count: number; total_sales: number }>();

    billItems.forEach((bi) => {
      if (bi.bill?.status === 'completed' && bi.bill?.bill_date >= startDate && bi.bill?.bill_date <= endDate) {
        const key = `${bi.product_name}__${bi.unit}`;
        const cur = map.get(key) || {
          product_name: bi.product_name,
          unit: bi.unit,
          quantity_sold: 0,
          bill_count: 0,
          total_sales: 0,
        };
        cur.quantity_sold += Number(bi.quantity) || 0;
        cur.bill_count += 1;
        cur.total_sales += Number(bi.total_price) || 0;
        map.set(key, cur);
      }
    });

    return Array.from(map.values())
      .filter((p) => {
        if (!searchQuery.trim()) return true;
        return p.product_name.toLowerCase().includes(searchQuery.toLowerCase().trim());
      })
      .sort((a, b) => b.total_sales - a.total_sales);
  }, [billItems, activeDateRange, searchQuery]);

  return (
    <div className="space-y-4">
      {/* 1. Header Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-2xl text-primary">assessment</span>
            <h1 className="text-lg font-bold text-text-primary tracking-tight">
              Reports &amp; Audited Statements
            </h1>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Structured business registers with automated Indian currency formatting &amp; Excel downloads
          </p>
        </div>

        <button
          onClick={() => loadData(true)}
          disabled={loading}
          className="p-2 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg border border-border transition flex items-center justify-center self-start sm:self-auto"
          title="Refresh database records"
        >
          <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
            refresh
          </span>
        </button>
      </div>

      {/* 2. Report Type Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-2">
        {[
          { id: 'sales', label: 'Sales Register', icon: 'receipt_long' },
          { id: 'payment_mode', label: 'Payment Modes', icon: 'payments' },
          { id: 'udhaar', label: 'Credit Ledger Report', icon: 'menu_book' },
          { id: 'collections', label: 'Collections Register', icon: 'price_check' },
          { id: 'products', label: 'Product Sales Volume', icon: 'inventory_2' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => {
              setActiveReportTab(tab.id as any);
              setSearchQuery('');
            }}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition ${
              activeReportTab === tab.id
                ? 'bg-primary text-white border-primary shadow-xs'
                : 'bg-white text-text-muted border-border hover:bg-zinc-50'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* 3. Filters & Export Bar */}
      <div className="vm-section-enter vm-stagger-1 bg-white border border-border rounded-xl p-3.5 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Date Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'today', label: 'Today' },
              { id: 'last_7_days', label: '7D' },
              { id: 'last_30_days', label: '30D' },
              { id: 'this_month', label: 'This Month' },
              { id: 'custom', label: 'Custom' },
            ].map((preset) => (
              <button
                key={preset.id}
                onClick={() => setDatePreset(preset.id as DatePreset)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition ${
                  datePreset === preset.id
                    ? 'bg-zinc-800 text-white border-zinc-800'
                    : 'bg-white text-text-muted border-border hover:bg-zinc-50'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative flex-1 max-w-sm">
            <span className="material-symbols-outlined absolute left-2.5 top-2 text-[16px] text-text-muted">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search in current report..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-border rounded-lg bg-light-background"
            />
          </div>

          {/* Export Button (Lazy-loads SheetJS xlsx only when exporting) */}
          <button
            onClick={async () => {
              const excel = await import('../../utils/excelExport');
              if (activeReportTab === 'sales') {
                excel.exportSalesReportToExcel(filteredSalesData);
              } else if (activeReportTab === 'udhaar') {
                excel.exportUdhaarReportToExcel(filteredUdhaarData);
              } else if (activeReportTab === 'collections') {
                excel.exportCollectionReportToExcel(filteredCollectionsData);
              } else if (activeReportTab === 'products') {
                excel.exportProductSalesReportToExcel(productSalesData);
              }
            }}
            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition self-end md:self-auto shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]">file_download</span>
            <span>Download XLSX</span>
          </button>
        </div>

        {datePreset === 'custom' && (
          <div className="flex items-center gap-3 pt-2 border-t border-border/70 text-xs text-text-muted">
            <div className="flex items-center gap-1.5">
              <span>Start:</span>
              <input
                type="date"
                max={todayIST}
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2 py-1 text-xs border border-border rounded"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span>End:</span>
              <input
                type="date"
                max={todayIST}
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2 py-1 text-xs border border-border rounded"
              />
            </div>
          </div>
        )}
      </div>

      {/* 4. Active Report Tables */}
      <div className="vm-section-enter vm-stagger-2 bg-white border border-border rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center space-y-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs text-text-muted">Loading report records...</p>
          </div>
        ) : activeReportTab === 'sales' ? (
          /* Report 1: Sales Register */
          <div className="space-y-3">
            <div className="p-3 bg-light-background border-b border-border flex items-center justify-between text-xs">
              <span className="font-semibold text-text-primary">
                {salesSummary.completedCount} Completed Bills | {salesSummary.cancelledCount} Cancelled
              </span>
              <span className="font-bold font-mono text-primary text-sm">
                Active Total: {formatINR(salesSummary.completedTotal)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-light-background/60 border-b border-border text-[11px] font-bold text-text-muted uppercase tracking-wider">
                    <th className="py-2.5 px-4">Bill Number</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Payment Mode</th>
                    <th className="py-2.5 px-3 text-right">Items</th>
                    <th className="py-2.5 px-4 text-right">Total Amount</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredSalesData.map((b) => (
                    <tr key={b.id} className="hover:bg-zinc-50/70">
                      <td className="py-2.5 px-4 font-mono font-bold text-text-primary">{b.bill_number}</td>
                      <td className="py-2.5 px-3 font-mono text-text-muted">{b.bill_date}</td>
                      <td className="py-2.5 px-3">{b.customer?.name || 'Walk-in Customer'}</td>
                      <td className="py-2.5 px-3 font-semibold uppercase text-text-muted">{formatPaymentModeUpper(b.payment_mode)}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{b.bill_items?.length || 1}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-text-primary">
                        {formatINR(Number(b.total_amount))}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            b.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {b.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : activeReportTab === 'payment_mode' ? (
          /* Report 2: Payment Mode Breakdown */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-light-background border-b border-border text-[11px] font-bold text-text-muted uppercase tracking-wider">
                  <th className="py-3 px-4">Tender Instrument</th>
                  <th className="py-3 px-4 text-center">Transaction Count</th>
                  <th className="py-3 px-4 text-right">Completed Sales Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paymentModeData.map((pm) => (
                  <tr key={pm.mode} className="hover:bg-zinc-50">
                    <td className="py-3 px-4 font-bold uppercase text-text-primary">{formatPaymentModeUpper(pm.mode)}</td>
                    <td className="py-3 px-4 text-center font-mono font-semibold">{pm.count} bills</td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-text-primary">
                      {formatINR(pm.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : activeReportTab === 'udhaar' ? (
          /* Report 3: Udhaar Customer Report */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-light-background border-b border-border text-[11px] font-bold text-text-muted uppercase tracking-wider">
                  <th className="py-3 px-4">Customer Name</th>
                  <th className="py-3 px-3">Phone</th>
                  <th className="py-3 px-3 text-right">Total Credit</th>
                  <th className="py-3 px-3 text-right">Total Collected</th>
                  <th className="py-3 px-4 text-right">Outstanding Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredUdhaarData.map((c) => (
                  <tr key={c.id} className="hover:bg-zinc-50">
                    <td className="py-2.5 px-4 font-bold text-text-primary">{c.name}</td>
                    <td className="py-2.5 px-3 text-text-muted font-mono">{c.phone || '—'}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{formatINR(c.total_udhaar)}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700">{formatINR(c.total_received)}</td>
                    <td className="py-2.5 px-4 text-right">
                      <span
                        className={`font-mono font-extrabold text-xs px-2 py-0.5 rounded-full ${
                          c.outstanding_balance > 0
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {formatINR(c.outstanding_balance)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : activeReportTab === 'collections' ? (
          /* Report 4: Collections Register */
          <div className="space-y-3">
            <div className="p-3 bg-light-background border-b border-border flex items-center justify-between text-xs">
              <span className="font-semibold text-text-primary">
                Gross: {formatINR(collectionsSummary.gross)} | Reversed: {formatINR(collectionsSummary.reversed)}
              </span>
              <span className="font-bold font-mono text-emerald-700 text-sm">
                Net Collections: {formatINR(collectionsSummary.net)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-light-background/60 border-b border-border text-[11px] font-bold text-text-muted uppercase tracking-wider">
                    <th className="py-2.5 px-4">Voucher No</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Payment Mode</th>
                    <th className="py-2.5 px-4 text-right">Amount</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredCollectionsData.map((col) => {
                    const isReversal = col.entry_type === 'debit_reversal';
                    return (
                      <tr key={col.id} className="hover:bg-zinc-50">
                        <td className="py-2.5 px-4 font-mono font-bold text-text-primary">
                          REC-{col.id.slice(0, 8).toUpperCase()}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-text-muted">
                          {col.entry_date || col.created_at?.slice(0, 10)}
                        </td>
                        <td className="py-2.5 px-3 font-semibold">{col.customer?.name || 'Walk-in'}</td>
                        <td className="py-2.5 px-3 uppercase text-text-muted">{formatPaymentModeUpper(col.payment_mode)}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-text-primary">
                          {formatINR(Number(col.amount))}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isReversal ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {isReversal ? 'Reversed' : 'Active'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* Report 5: Product Sales Report */
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-light-background border-b border-border text-[11px] font-bold text-text-muted uppercase tracking-wider">
                  <th className="py-3 px-4">Product Name</th>
                  <th className="py-3 px-3">Unit</th>
                  <th className="py-3 px-3 text-right">Quantity Sold</th>
                  <th className="py-3 px-3 text-center">Bill Count</th>
                  <th className="py-3 px-4 text-right">Total Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {productSalesData.map((p) => (
                  <tr key={`${p.product_name}__${p.unit}`} className="hover:bg-zinc-50">
                    <td className="py-2.5 px-4 font-bold text-text-primary">{p.product_name}</td>
                    <td className="py-2.5 px-3 text-text-muted font-medium">{p.unit}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold">{p.quantity_sold}</td>
                    <td className="py-2.5 px-3 text-center font-mono text-text-muted">{p.bill_count}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold text-primary">
                      {formatINR(p.total_sales)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
