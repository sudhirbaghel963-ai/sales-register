import React, { useState, useEffect, useCallback } from 'react';
import { CalmMetrics } from './CalmMetrics';
import { CalmBreakdown, type DebtorCustomer } from './CalmBreakdown';
import { CalmOrdersTable } from './CalmOrdersTable';
import { ThermalReceipt } from '../billing/ThermalReceipt';
import { supabase } from '../../lib/supabase';
import { getTodayIST } from '../../utils/dateRangeUtils';
import type {
  Bill,
  KPIStats,
  PaymentBreakdown,
  ShopSettings,
  PersistedBillResult,
} from '../../types';

interface DashboardProps {
  onNewBillClick: () => void;
}

const defaultBreakdown: PaymentBreakdown[] = [
  { mode: 'upi', label: 'UPI / QR', amount: 0, percentage: 0, color: '#2563EB' },
  { mode: 'cash', label: 'Cash Drawer', amount: 0, percentage: 0, color: '#059669' },
  { mode: 'udhaar', label: 'Udhaar (Credit)', amount: 0, percentage: 0, color: '#DC2626' },
  { mode: 'card', label: 'Debit/Credit Card', amount: 0, percentage: 0, color: '#6366F1' },
  { mode: 'bank_transfer', label: 'Bank / Cheque', amount: 0, percentage: 0, color: '#D97706' },
];

const defaultKPIs: KPIStats = {
  today_gross_sales: 0,
  today_bills_count: 0,
  today_cash_inflow: 0,
  today_udhaar_collections: 0,
  total_outstanding_udhaar: 0,
  debtor_customers_count: 0,
  recovered_accounts_count: 0,
};

export const Dashboard: React.FC<DashboardProps> = ({ onNewBillClick }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [kpis, setKpis] = useState<KPIStats>(defaultKPIs);
  const [paymentBreakdown, setPaymentBreakdown] = useState<PaymentBreakdown[]>(defaultBreakdown);
  const [recentBills, setRecentBills] = useState<Bill[]>([]);
  const [debtorCustomers, setDebtorCustomers] = useState<DebtorCustomer[]>([]);
  const [shopSettings, setShopSettings] = useState<ShopSettings | null>(null);

  const [selectedBill, setSelectedBill] = useState<Bill | null>(null);
  const [rawBillsMap, setRawBillsMap] = useState<Map<string, any>>(new Map());
  const [billForThermalPrint, setBillForThermalPrint] = useState<PersistedBillResult | null>(null);

  // Dynamic header date in Asia/Kolkata timezone
  const currentDateFormatted = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());

  const currentDateShort = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());

  const loadDashboardData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const todayIST = getTodayIST();

      // Parallel fetch from live Supabase tables & views
      const [billsRes, ledgerRes, balancesRes, settingsRes] = await Promise.all([
        supabase
          .from('bills')
          .select(`
            id,
            bill_number,
            bill_date,
            customer_id,
            total_amount,
            payment_mode,
            status,
            created_at,
            notes,
            customer:customers(id, name, phone, address),
            created_by_profile:profiles!bills_created_by_fkey(full_name, username),
            bill_items(id, product_name, quantity, unit, unit_price, total_price)
          `)
          .order('created_at', { ascending: false }),

        supabase
          .from('customer_ledger')
          .select('id, customer_id, entry_type, amount, payment_mode, entry_date, created_at')
          .eq('entry_date', todayIST),

        supabase.from('customer_balances').select('*'),

        supabase.from('shop_settings').select('*').maybeSingle(),
      ]);

      if (billsRes.error) throw billsRes.error;
      if (ledgerRes.error) throw ledgerRes.error;
      if (balancesRes.error) throw balancesRes.error;

      if (settingsRes.data) {
        setShopSettings(settingsRes.data);
      }

      const allBills = billsRes.data || [];
      const todayLedger = ledgerRes.data || [];
      const balances = balancesRes.data || [];

      // Store raw bills for quick thermal print lookup
      const billMap = new Map<string, any>();
      allBills.forEach((b: any) => billMap.set(b.id, b));
      setRawBillsMap(billMap);

      // 1. Transform bills for CalmOrdersTable
      const transformedBills: Bill[] = allBills.map((b: any) => {
        const timeStr = b.created_at
          ? new Date(b.created_at).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
              timeZone: 'Asia/Kolkata',
            })
          : '';

        const itemsSummary =
          (b.bill_items || [])
            .map((item: any) => `${item.product_name} (${item.quantity} ${item.unit || ''})`.trim())
            .join(', ') || 'No line items';

        return {
          id: b.id,
          bill_number: b.bill_number,
          bill_date: b.bill_date,
          time: timeStr,
          customer_name: b.customer?.name || 'Walk-in Customer',
          customer_phone: b.customer?.phone || '',
          total_amount: Number(b.total_amount) || 0,
          payment_mode: b.payment_mode,
          status: b.status,
          created_by_name:
            b.created_by_profile?.full_name || b.created_by_profile?.username || 'Partner',
          items_summary: itemsSummary,
        };
      });
      setRecentBills(transformedBills);

      // 2. Compute KPIs for today
      // Filter non-cancelled bills belonging to today (IST)
      const todayCompletedBills = allBills.filter(
        (b: any) => b.bill_date === todayIST && b.status !== 'cancelled'
      );

      const todayGrossSales = todayCompletedBills.reduce(
        (acc: number, b: any) => acc + (Number(b.total_amount) || 0),
        0
      );
      const todayBillsCount = todayCompletedBills.length;

      // Realized Cash in drawer today:
      // Cash bills today + cash debt collections today - cash reversals today
      const cashSalesToday = todayCompletedBills
        .filter((b: any) => b.payment_mode === 'cash')
        .reduce((acc: number, b: any) => acc + (Number(b.total_amount) || 0), 0);

      const cashCollectionsToday = todayLedger
        .filter((l: any) => l.entry_type === 'credit_payment' && l.payment_mode === 'cash')
        .reduce((acc: number, l: any) => acc + (Number(l.amount) || 0), 0);

      const cashReversalsToday = todayLedger
        .filter((l: any) => l.entry_type === 'debit_reversal' && l.payment_mode === 'cash')
        .reduce((acc: number, l: any) => acc + (Number(l.amount) || 0), 0);

      const todayCashInflow = Math.max(0, cashSalesToday + cashCollectionsToday - cashReversalsToday);

      // Udhaar Recovered today
      const collectionsToday = todayLedger.filter((l: any) => l.entry_type === 'credit_payment');
      const reversalsToday = todayLedger.filter((l: any) => l.entry_type === 'debit_reversal');

      const totalCollections = collectionsToday.reduce(
        (acc: number, l: any) => acc + (Number(l.amount) || 0),
        0
      );
      const totalReversals = reversalsToday.reduce(
        (acc: number, l: any) => acc + (Number(l.amount) || 0),
        0
      );
      const todayUdhaarCollections = Math.max(0, totalCollections - totalReversals);

      const recoveredAccountsSet = new Set(collectionsToday.map((l: any) => l.customer_id));
      const recoveredAccountsCount = recoveredAccountsSet.size;

      // Total Market Debt (Udhaar Due) from customer_balances view
      const debtorList = balances
        .filter((c: any) => (Number(c.outstanding_balance) || 0) > 0)
        .map((c: any) => ({
          customer_id: c.customer_id,
          name: c.name,
          phone: c.phone,
          outstanding_balance: Number(c.outstanding_balance) || 0,
        }));

      const totalOutstandingUdhaar = debtorList.reduce(
        (acc: number, c: any) => acc + c.outstanding_balance,
        0
      );
      const debtorCustomersCount = debtorList.length;

      setDebtorCustomers(debtorList);

      setKpis({
        today_gross_sales: todayGrossSales,
        today_bills_count: todayBillsCount,
        today_cash_inflow: todayCashInflow,
        today_udhaar_collections: todayUdhaarCollections,
        total_outstanding_udhaar: totalOutstandingUdhaar,
        debtor_customers_count: debtorCustomersCount,
        recovered_accounts_count: recoveredAccountsCount,
      });

      // 3. Compute Sales by Tender Mode for today
      const tenderSums = {
        upi: 0,
        cash: 0,
        udhaar: 0,
        card: 0,
        bank_transfer: 0,
      };

      todayCompletedBills.forEach((b: any) => {
        const amt = Number(b.total_amount) || 0;
        if (b.payment_mode === 'upi') tenderSums.upi += amt;
        else if (b.payment_mode === 'cash') tenderSums.cash += amt;
        else if (b.payment_mode === 'udhaar') tenderSums.udhaar += amt;
        else if (b.payment_mode === 'card') tenderSums.card += amt;
        else if (b.payment_mode === 'bank_transfer' || b.payment_mode === 'cheque')
          tenderSums.bank_transfer += amt;
      });

      const calcPercentage = (amt: number) => {
        if (todayGrossSales <= 0) return 0;
        return Math.round((amt / todayGrossSales) * 1000) / 10;
      };

      setPaymentBreakdown([
        {
          mode: 'upi',
          label: 'UPI / QR',
          amount: tenderSums.upi,
          percentage: calcPercentage(tenderSums.upi),
          color: '#2563EB',
        },
        {
          mode: 'cash',
          label: 'Cash Drawer',
          amount: tenderSums.cash,
          percentage: calcPercentage(tenderSums.cash),
          color: '#059669',
        },
        {
          mode: 'udhaar',
          label: 'Udhaar (Credit)',
          amount: tenderSums.udhaar,
          percentage: calcPercentage(tenderSums.udhaar),
          color: '#DC2626',
        },
        {
          mode: 'card',
          label: 'Debit/Credit Card',
          amount: tenderSums.card,
          percentage: calcPercentage(tenderSums.card),
          color: '#6366F1',
        },
        {
          mode: 'bank_transfer',
          label: 'Bank / Cheque',
          amount: tenderSums.bank_transfer,
          percentage: calcPercentage(tenderSums.bank_transfer),
          color: '#D97706',
        },
      ]);
    } catch (err: any) {
      console.error('Error loading overview dashboard data:', err);
      setError(err.message || 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial fetch and real-time subscription
  useEffect(() => {
    loadDashboardData();

    // Subscribe to live Postgres table changes
    const channel = supabase
      .channel('dashboard-realtime-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bills' }, () => {
        loadDashboardData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_ledger' }, () => {
        loadDashboardData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customers' }, () => {
        loadDashboardData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadDashboardData]);

  const handlePrintThermal = (bill: Bill) => {
    const rawBill = rawBillsMap.get(bill.id);
    if (rawBill) {
      const persistedBill: PersistedBillResult = {
        id: rawBill.id,
        bill_number: rawBill.bill_number,
        bill_date: rawBill.bill_date,
        customer: rawBill.customer
          ? {
              id: rawBill.customer.id,
              name: rawBill.customer.name,
              phone: rawBill.customer.phone,
              address: rawBill.customer.address,
            }
          : null,
        total_amount: Number(rawBill.total_amount),
        payment_mode: rawBill.payment_mode,
        notes: rawBill.notes,
        created_at: rawBill.created_at,
        items: (rawBill.bill_items || []).map((item: any) => ({
          product_name: item.product_name,
          unit: item.unit || 'Piece',
          quantity: Number(item.quantity) || 1,
          unit_price: Number(item.unit_price) || 0,
          total_price: Number(item.total_price) || 0,
        })),
      };
      setBillForThermalPrint(persistedBill);
    } else {
      window.print();
    }
  };

  return (
    <div className="space-y-4">
      {/* Calm Page Header with Dynamic Current Date */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-1">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base sm:text-lg lg:text-headline-lg font-bold text-cm-text tracking-tight">
              Sales &amp; Financial Overview
            </h1>
            {loading && (
              <span className="w-3.5 h-3.5 border-2 border-cm-primary border-t-transparent rounded-full animate-spin inline-block" />
            )}
          </div>
          <p className="text-[11px] sm:text-xs text-cm-text-muted">
            Daily register, cash drawer reconciliation &amp; debtor Khata tracking
          </p>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-cm-input bg-cm-surface border border-cm-border text-[11px] sm:text-xs text-cm-text-muted shadow-sm shrink-0">
            <span className="material-symbols-outlined text-[14px] sm:text-[15px]">calendar_today</span>
            <span className="hidden sm:inline">{currentDateFormatted}</span>
            <span className="sm:hidden font-mono font-medium">{currentDateShort}</span>
          </div>

          <button
            type="button"
            onClick={onNewBillClick}
            className="h-7 sm:h-8 px-2.5 sm:px-3.5 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.98] text-white text-[11px] sm:text-xs font-semibold rounded-cm-input transition flex items-center gap-1 sm:gap-1.5 shadow-sm shrink-0 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[15px] sm:text-[16px]">add</span>
            <span>New Bill</span>
            <span className="hidden sm:inline font-mono text-[10px] text-zinc-300">(F2)</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-cm-badge-critical-bg border border-red-200 text-cm-badge-critical-text text-xs rounded-cm-card flex items-center gap-2">
          <span className="material-symbols-outlined text-[18px]">error</span>
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadDashboardData()}
            className="underline ml-auto font-semibold hover:opacity-80"
          >
            Retry
          </button>
        </div>
      )}

      {/* 1. Calm KPI Metric Cards */}
      <CalmMetrics stats={kpis} />

      {/* 2. Tender Mode Distribution & Fast Debt Recovery */}
      <CalmBreakdown
        data={paymentBreakdown}
        debtorCustomers={debtorCustomers}
        shopSettings={shopSettings}
        onCollectionSuccess={loadDashboardData}
      />

      {/* 3. Orders Index Table */}
      <CalmOrdersTable
        bills={recentBills}
        onViewBill={(bill) => setSelectedBill(bill)}
        onPrintThermal={handlePrintThermal}
      />

      {/* Clean Detail Modal */}
      {selectedBill && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-cm-surface border border-cm-border rounded-cm-card shadow-cm-modal max-w-md w-full p-5 space-y-3.5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-cm-border pb-2.5">
              <div>
                <span className="text-[10px] uppercase font-bold text-cm-text-muted tracking-wider">
                  Order Details
                </span>
                <h3 className="font-bold text-base text-cm-text font-mono">
                  {selectedBill.bill_number}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBill(null)}
                className="p-1 text-cm-text-muted hover:text-cm-text rounded-cm-sm hover:bg-cm-surface-subtle"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-cm-divider">
                <span className="text-cm-text-muted">Date &amp; Time:</span>
                <span className="font-mono text-cm-text">
                  {selectedBill.bill_date} • {selectedBill.time}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-cm-divider">
                <span className="text-cm-text-muted">Customer:</span>
                <span className="font-semibold text-cm-text">
                  {selectedBill.customer_name || 'Walk-in Customer'}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-cm-divider">
                <span className="text-cm-text-muted">Tender Mode:</span>
                <span className="font-bold uppercase text-cm-text">{selectedBill.payment_mode}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-cm-divider">
                <span className="text-cm-text-muted">Billed By Partner:</span>
                <span className="text-cm-text">{selectedBill.created_by_name}</span>
              </div>
              <div className="py-1.5">
                <span className="text-cm-text-muted block mb-1">Purchased Line Items:</span>
                <div className="p-2.5 rounded-cm-input bg-cm-surface-subtle border border-cm-border text-cm-text font-mono text-[11px] max-h-28 overflow-y-auto">
                  {selectedBill.items_summary}
                </div>
              </div>
              <div className="flex justify-between pt-2 text-sm font-bold border-t border-cm-border">
                <span>Total Amount:</span>
                <span className="font-mono text-base text-cm-text">
                  ₹{selectedBill.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  handlePrintThermal(selectedBill);
                  setSelectedBill(null);
                }}
                className="flex-1 h-9 bg-cm-surface hover:bg-cm-surface-hover text-cm-text font-semibold text-xs rounded-cm-input border border-cm-border flex items-center justify-center gap-1.5 transition"
              >
                <span className="material-symbols-outlined text-[16px]">print</span>
                Thermal Print
              </button>
              <button
                type="button"
                onClick={() => setSelectedBill(null)}
                className="flex-1 h-9 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.98] text-white font-semibold text-xs rounded-cm-input shadow-sm transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Thermal Receipt Modal */}
      {billForThermalPrint && (
        <ThermalReceipt
          bill={billForThermalPrint}
          shopSettings={shopSettings}
          onClose={() => setBillForThermalPrint(null)}
          onNewBill={() => {
            setBillForThermalPrint(null);
            onNewBillClick();
          }}
        />
      )}
    </div>
  );
};
