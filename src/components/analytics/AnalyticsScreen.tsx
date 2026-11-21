import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import {
  type DatePreset,
  getTodayIST,
  getDateRangeFromPreset,
} from '../../utils/dateRangeUtils';
import { exportCompleteWorkbook } from '../../utils/excelExport';

export const AnalyticsScreen: React.FC = () => {
  const [datePreset, setDatePreset] = useState<DatePreset>('last_30_days');
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Raw Database Data
  const [bills, setBills] = useState<any[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<any[]>([]);
  const [balances, setBalances] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [billItems, setBillItems] = useState<any[]>([]);

  const todayIST = getTodayIST();

  // Compute active date boundaries
  const activeDateRange = useMemo(() => {
    if (datePreset === 'custom') {
      return {
        startDate: customStart || todayIST,
        endDate: customEnd || todayIST,
      };
    }
    return getDateRangeFromPreset(datePreset);
  }, [datePreset, customStart, customEnd, todayIST]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      // 1. Fetch bills with items & customer
      const { data: bData, error: bErr } = await supabase
        .from('bills')
        .select('*, customer:customers(*), bill_items(*), created_by_profile:profiles!created_by(full_name)')
        .order('bill_date', { ascending: false });
      if (bErr) throw bErr;

      // 2. Fetch ledger
      const { data: lData, error: lErr } = await supabase
        .from('customer_ledger')
        .select('*, customer:customers(*), recorded_by_profile:profiles!recorded_by(full_name)')
        .order('entry_date', { ascending: false });
      if (lErr) throw lErr;

      // 3. Fetch customer balances view
      const { data: balData, error: balErr } = await supabase
        .from('customer_balances')
        .select('*');
      if (balErr) throw balErr;

      // 4. Fetch all customers
      const { data: cData, error: cErr } = await supabase
        .from('customers')
        .select('*')
        .order('name');
      if (cErr) throw cErr;

      // 5. Fetch all historical bill_items
      const { data: biData, error: biErr } = await supabase
        .from('bill_items')
        .select('*, bill:bills(status, bill_date)');
      if (biErr) throw biErr;

      setBills(bData || []);
      setLedgerEntries(lData || []);
      setBalances(balData || []);
      setCustomers(cData || []);
      setBillItems(biData || []);
    } catch (err: any) {
      console.error('Analytics load exception:', err);
      setError(err.message || 'Failed to load analytics records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Filter bills by selected date range
  const filteredCompletedBills = useMemo(() => {
    const { startDate, endDate } = activeDateRange;
    return bills.filter((b) => {
      if (b.status !== 'completed') return false; // Strictly exclude cancelled bills from sales
      return b.bill_date >= startDate && b.bill_date <= endDate;
    });
  }, [bills, activeDateRange]);

  // Filter ledger collections by selected date range
  const filteredCollections = useMemo(() => {
    const { startDate, endDate } = activeDateRange;
    return ledgerEntries.filter((l) => {
      const ed = l.entry_date || l.created_at?.slice(0, 10);
      return ed >= startDate && ed <= endDate;
    });
  }, [ledgerEntries, activeDateRange]);

  // Calculate Sales KPI Metrics
  const kpis = useMemo(() => {
    let totalSales = 0;
    let cashSales = 0;
    let upiSales = 0;
    let cardSales = 0;
    let bankSales = 0;
    let chequeSales = 0;
    let udhaarSales = 0;

    filteredCompletedBills.forEach((b) => {
      const amt = Number(b.total_amount) || 0;
      totalSales += amt;

      switch (b.payment_mode) {
        case 'cash':
          cashSales += amt;
          break;
        case 'upi':
          upiSales += amt;
          break;
        case 'card':
          cardSales += amt;
          break;
        case 'bank_transfer':
          bankSales += amt;
          break;
        case 'cheque':
          chequeSales += amt;
          break;
        case 'udhaar':
          udhaarSales += amt;
          break;
      }
    });

    const billCount = filteredCompletedBills.length;
    const avgBillValue = billCount > 0 ? totalSales / billCount : 0;

    // Collections math
    let grossCollections = 0;
    let reversedCollections = 0;
    filteredCollections.forEach((l) => {
      const amt = Number(l.amount) || 0;
      if (l.entry_type === 'credit_payment') {
        grossCollections += amt;
      } else if (l.entry_type === 'debit_reversal') {
        reversedCollections += amt;
      }
    });
    const netCollections = grossCollections - reversedCollections;

    // Customer balances & total outstanding
    let totalOutstandingUdhaar = 0;
    let activeDebtorCount = 0;
    balances.forEach((bal) => {
      const bAmt = Number(bal.outstanding_balance) || 0;
      if (bAmt > 0) {
        totalOutstandingUdhaar += bAmt;
        activeDebtorCount++;
      }
    });

    return {
      totalSales,
      billCount,
      avgBillValue,
      cashSales,
      upiSales,
      cardSales,
      bankSales,
      chequeSales,
      udhaarSales,
      grossCollections,
      reversedCollections,
      netCollections,
      totalOutstandingUdhaar,
      activeDebtorCount,
    };
  }, [filteredCompletedBills, filteredCollections, balances]);

  // Aggregate daily sales trend for chart
  const dailySalesTrend = useMemo(() => {
    const map = new Map<string, { date: string; sales: number; bills: number; udhaar: number; cashUpi: number }>();

    filteredCompletedBills.forEach((b) => {
      const d = b.bill_date;
      const cur = map.get(d) || { date: d, sales: 0, bills: 0, udhaar: 0, cashUpi: 0 };
      const amt = Number(b.total_amount) || 0;
      cur.sales += amt;
      cur.bills += 1;
      if (b.payment_mode === 'udhaar') {
        cur.udhaar += amt;
      } else {
        cur.cashUpi += amt;
      }
      map.set(d, cur);
    });

    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [filteredCompletedBills]);

  // Top Customers by Purchases
  const topCustomersByPurchases = useMemo(() => {
    const custMap = new Map<string, { id: string; name: string; phone: string; purchases: number; bills: number }>();

    bills.forEach((b) => {
      if (b.status === 'completed' && b.customer_id) {
        const cur = custMap.get(b.customer_id) || {
          id: b.customer_id,
          name: b.customer?.name || 'Customer',
          phone: b.customer?.phone || '',
          purchases: 0,
          bills: 0,
        };
        cur.purchases += Number(b.total_amount) || 0;
        cur.bills += 1;
        custMap.set(b.customer_id, cur);
      }
    });

    return Array.from(custMap.values())
      .sort((a, b) => b.purchases - a.purchases)
      .slice(0, 5);
  }, [bills]);

  // Top Debtors by Outstanding Balance
  const topDebtors = useMemo(() => {
    return balances
      .filter((b) => Number(b.outstanding_balance) > 0)
      .sort((a, b) => Number(b.outstanding_balance) - Number(a.outstanding_balance))
      .slice(0, 5);
  }, [balances]);

  // Handle Complete Excel Export
  const handleExportWorkbook = () => {
    const paymentModeTotals = [
      { mode: 'cash', amount: kpis.cashSales, count: filteredCompletedBills.filter((b) => b.payment_mode === 'cash').length },
      { mode: 'upi', amount: kpis.upiSales, count: filteredCompletedBills.filter((b) => b.payment_mode === 'upi').length },
      { mode: 'card', amount: kpis.cardSales, count: filteredCompletedBills.filter((b) => b.payment_mode === 'card').length },
      { mode: 'bank_transfer', amount: kpis.bankSales, count: filteredCompletedBills.filter((b) => b.payment_mode === 'bank_transfer').length },
      { mode: 'cheque', amount: kpis.chequeSales, count: filteredCompletedBills.filter((b) => b.payment_mode === 'cheque').length },
      { mode: 'udhaar', amount: kpis.udhaarSales, count: filteredCompletedBills.filter((b) => b.payment_mode === 'udhaar').length },
    ];

    // Compute Product sales aggregates
    const prodMap = new Map<string, { product_name: string; unit: string; quantity_sold: number; bill_count: number; total_sales: number }>();
    billItems.forEach((bi) => {
      if (bi.bill?.status === 'completed') {
        const key = `${bi.product_name}__${bi.unit}`;
        const cur = prodMap.get(key) || {
          product_name: bi.product_name,
          unit: bi.unit,
          quantity_sold: 0,
          bill_count: 0,
          total_sales: 0,
        };
        cur.quantity_sold += Number(bi.quantity) || 0;
        cur.bill_count += 1;
        cur.total_sales += Number(bi.total_price) || 0;
        prodMap.set(key, cur);
      }
    });

    exportCompleteWorkbook({
      bills: filteredCompletedBills,
      summary: {
        period: `${activeDateRange.startDate} to ${activeDateRange.endDate}`,
        totalCompletedSales: kpis.totalSales,
        billCount: kpis.billCount,
        averageBillValue: kpis.avgBillValue,
        paymentModeTotals,
        grossCollections: kpis.grossCollections,
        reversedCollections: kpis.reversedCollections,
        netCollections: kpis.netCollections,
        outstandingUdhaar: kpis.totalOutstandingUdhaar,
      },
      customers: customers.map((c) => {
        const balObj = balances.find((b) => b.customer_id === c.id);
        return {
          ...c,
          outstanding_balance: balObj ? Number(balObj.outstanding_balance) : 0,
        };
      }),
      collections: filteredCollections,
      productSales: Array.from(prodMap.values()),
    });
  };

  const formatINR = (val: number) =>
    `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="space-y-5">
      {/* 1. Header Toolbar & Date Preset Bar */}
      <div className="bg-white p-4 rounded-xl border border-border shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-2xl text-primary">analytics</span>
            <h1 className="text-lg font-bold text-text-primary tracking-tight">
              Business Intelligence &amp; Analytics
            </h1>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Real-time sales performance, tender distribution, and customer Khata insights in Asia/Kolkata timezone
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleExportWorkbook}
            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
            title="Download full 5-sheet Excel workbook"
          >
            <span className="material-symbols-outlined text-[16px]">file_download</span>
            <span>Export Excel</span>
          </button>

          <button
            onClick={loadData}
            disabled={loading}
            className="p-2 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg border border-border transition flex items-center justify-center"
            title="Refresh database records"
          >
            <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
          </button>
        </div>
      </div>

      {/* 2. Date Filter Ribbon */}
      <div className="bg-white border border-border rounded-xl p-3.5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'today', label: 'Today' },
            { id: 'yesterday', label: 'Yesterday' },
            { id: 'last_7_days', label: 'Last 7 Days' },
            { id: 'last_30_days', label: 'Last 30 Days' },
            { id: 'this_month', label: 'This Month' },
            { id: 'last_month', label: 'Last Month' },
            { id: 'this_year', label: 'This Year' },
            { id: 'custom', label: 'Custom Range' },
          ].map((preset) => (
            <button
              key={preset.id}
              onClick={() => setDatePreset(preset.id as DatePreset)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition ${
                datePreset === preset.id
                  ? 'bg-primary text-white border-primary shadow-xs'
                  : 'bg-white text-text-muted border-border hover:bg-zinc-50'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border/70 animate-in fade-in">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-text-muted">From:</span>
              <input
                type="date"
                max={todayIST}
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1 text-xs border border-border rounded-lg bg-light-background"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-text-muted">To:</span>
              <input
                type="date"
                max={todayIST}
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1 text-xs border border-border rounded-lg bg-light-background"
              />
            </div>
            <span className="text-[11px] text-text-muted">
              (Filtered period: {activeDateRange.startDate} to {activeDateRange.endDate})
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center justify-between">
          <span>{error}</span>
          <button onClick={loadData} className="underline font-bold">
            Retry
          </button>
        </div>
      )}

      {/* 3. Sales KPI Cards Ribbon */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-border p-4 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
            Total Sales
          </span>
          <div className="text-xl font-black text-primary font-mono mt-1">
            {formatINR(kpis.totalSales)}
          </div>
          <p className="text-[10px] text-text-muted mt-0.5">Completed bills only</p>
        </div>

        <div className="bg-white border border-border p-4 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
            Total Bills Count
          </span>
          <div className="text-xl font-black text-text-primary font-mono mt-1">
            {kpis.billCount}
          </div>
          <p className="text-[10px] text-text-muted mt-0.5">Excludes cancellations</p>
        </div>

        <div className="bg-white border border-border p-4 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
            Average Bill Value
          </span>
          <div className="text-xl font-black text-text-primary font-mono mt-1">
            {formatINR(kpis.avgBillValue)}
          </div>
          <p className="text-[10px] text-text-muted mt-0.5">Mean per transaction</p>
        </div>

        <div className="bg-white border border-border p-4 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-amber-900 uppercase tracking-wider">
            Total Udhaar Sales
          </span>
          <div className="text-xl font-black text-amber-900 font-mono mt-1">
            {formatINR(kpis.udhaarSales)}
          </div>
          <p className="text-[10px] text-text-muted mt-0.5">Billed on credit</p>
        </div>

        <div className="bg-white border border-border p-4 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
            Cash Sales
          </span>
          <div className="text-lg font-black text-emerald-700 font-mono mt-1">
            {formatINR(kpis.cashSales)}
          </div>
        </div>

        <div className="bg-white border border-border p-4 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
            UPI Sales
          </span>
          <div className="text-lg font-black text-emerald-700 font-mono mt-1">
            {formatINR(kpis.upiSales)}
          </div>
        </div>

        <div className="bg-white border border-border p-4 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-blue-800 uppercase tracking-wider">
            Card Sales
          </span>
          <div className="text-lg font-black text-blue-700 font-mono mt-1">
            {formatINR(kpis.cardSales)}
          </div>
        </div>

        <div className="bg-white border border-border p-4 rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-indigo-800 uppercase tracking-wider">
            Bank &amp; Cheque Sales
          </span>
          <div className="text-lg font-black text-indigo-700 font-mono mt-1">
            {formatINR(kpis.bankSales + kpis.chequeSales)}
          </div>
        </div>
      </div>

      {/* 4. Sales Trends & Payment Distribution Visuals */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Daily Sales Trend Chart Card */}
        <div className="lg:col-span-2 bg-white border border-border rounded-xl p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <div>
              <h3 className="text-xs font-bold text-text-primary uppercase tracking-wider">
                Daily Sales Revenue Trend
              </h3>
              <p className="text-[11px] text-text-muted">Chronological performance across selected period</p>
            </div>
            <span className="text-xs font-mono font-bold text-primary">
              {dailySalesTrend.length} Active Days
            </span>
          </div>

          {dailySalesTrend.length === 0 ? (
            <div className="py-16 text-center text-xs text-text-muted">
              No sales recorded for this date range.
            </div>
          ) : (
            <div className="space-y-2 pt-2">
              {/* Responsive Pure CSS/SVG Bar Chart */}
              <div className="space-y-1.5">
                {dailySalesTrend.map((day) => {
                  const maxSale = Math.max(...dailySalesTrend.map((d) => d.sales), 1);
                  const pct = Math.round((day.sales / maxSale) * 100);

                  return (
                    <div key={day.date} className="flex items-center gap-3 text-xs">
                      <span className="w-20 font-mono text-[11px] text-text-muted shrink-0">
                        {day.date.slice(5)}
                      </span>
                      <div className="flex-1 bg-zinc-100 rounded-full h-4 overflow-hidden flex">
                        <div
                          style={{ width: `${pct}%` }}
                          className="bg-primary hover:bg-primary-hover transition-all rounded-full h-full flex items-center justify-end px-2"
                        ></div>
                      </div>
                      <span className="w-24 text-right font-mono font-bold text-text-primary shrink-0">
                        {formatINR(day.sales)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Payment Mode Breakdown */}
        <div className="bg-white border border-border rounded-xl p-4 shadow-xs space-y-3">
          <div className="border-b border-border pb-2">
            <h3 className="text-xs font-bold text-text-primary uppercase tracking-wider">
              Tender Mode Distribution
            </h3>
            <p className="text-[11px] text-text-muted">Sales proportion by payment instrument</p>
          </div>

          <div className="space-y-2.5 pt-2">
            {[
              { label: 'Cash', val: kpis.cashSales, color: 'bg-emerald-600' },
              { label: 'UPI', val: kpis.upiSales, color: 'bg-teal-600' },
              { label: 'Udhaar', val: kpis.udhaarSales, color: 'bg-amber-600' },
              { label: 'Card', val: kpis.cardSales, color: 'bg-blue-600' },
              { label: 'Bank / Cheque', val: kpis.bankSales + kpis.chequeSales, color: 'bg-indigo-600' },
            ].map((pm) => {
              const total = kpis.totalSales || 1;
              const pct = Math.round((pm.val / total) * 100);

              return (
                <div key={pm.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-text-primary">{pm.label}</span>
                    <span className="font-mono text-text-muted">
                      {formatINR(pm.val)} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full bg-zinc-100 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-full ${pm.color} rounded-full transition-all`}
                      style={{ width: `${pct}%` }}
                    ></div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 5. Customer Khata & Collections Performance Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Top Customers by Sales */}
        <div className="bg-white border border-border rounded-xl p-4 shadow-xs space-y-3">
          <div className="border-b border-border pb-2">
            <h3 className="text-xs font-bold text-text-primary uppercase tracking-wider">
              Top Customers By Purchases
            </h3>
            <p className="text-[11px] text-text-muted">Highest lifetime volume buyers</p>
          </div>

          {topCustomersByPurchases.length === 0 ? (
            <p className="text-xs text-text-muted py-6 text-center">No customer purchases recorded.</p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {topCustomersByPurchases.map((c, i) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-zinc-100 text-zinc-600 flex items-center justify-center font-bold text-[10px]">
                      {i + 1}
                    </span>
                    <div>
                      <div className="font-bold text-text-primary">{c.name}</div>
                      <div className="text-[10px] text-text-muted">{c.bills} bill(s) recorded</div>
                    </div>
                  </div>
                  <div className="font-mono font-bold text-primary">{formatINR(c.purchases)}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top Debtors by Outstanding */}
        <div className="bg-white border border-border rounded-xl p-4 shadow-xs space-y-3">
          <div className="border-b border-border pb-2">
            <h3 className="text-xs font-bold text-amber-900 uppercase tracking-wider">
              Pending Khata Debtor Accounts
            </h3>
            <p className="text-[11px] text-text-muted">Top outstanding receivables across store</p>
          </div>

          {topDebtors.length === 0 ? (
            <p className="text-xs text-text-muted py-6 text-center">No outstanding debts. All accounts settled!</p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {topDebtors.map((d, i) => (
                <div key={d.customer_id} className="py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center font-bold text-[10px]">
                      {i + 1}
                    </span>
                    <div>
                      <div className="font-bold text-text-primary">{d.name}</div>
                      <div className="text-[10px] text-text-muted">{d.phone || 'No phone'}</div>
                    </div>
                  </div>
                  <div className="font-mono font-bold text-amber-900">
                    {formatINR(Number(d.outstanding_balance))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
