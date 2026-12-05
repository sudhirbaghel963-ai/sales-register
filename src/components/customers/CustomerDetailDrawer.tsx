import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import type { CustomerWithStats, CustomerLedgerEntry, BillWithDetails, ShopSettings } from '../../types';
import { formatPaymentModeUpper } from '../../utils/paymentModeUtils';
import { AnimatedDrawer } from '../common/Motion';

const BillDetailModal = lazy(() =>
  import('../register/BillDetailModal').then((m) => ({ default: m.BillDetailModal }))
);
const CustomerModal = lazy(() =>
  import('./CustomerModal').then((m) => ({ default: m.CustomerModal }))
);
const CollectPaymentModal = lazy(() =>
  import('../collections/CollectPaymentModal').then((m) => ({ default: m.CollectPaymentModal }))
);
const ReverseCollectionModal = lazy(() =>
  import('../collections/ReverseCollectionModal').then((m) => ({ default: m.ReverseCollectionModal }))
);
const RefundModal = lazy(() =>
  import('../collections/RefundModal').then((m) => ({ default: m.RefundModal }))
);

interface CustomerDetailDrawerProps {
  customerId: string;
  isOpen: boolean;
  onClose: () => void;
  onCustomerUpdated?: () => void;
  shopSettings?: ShopSettings | null;
}

export const CustomerDetailDrawer: React.FC<CustomerDetailDrawerProps> = ({
  customerId,
  isOpen,
  onClose,
  onCustomerUpdated,
  shopSettings,
}) => {
  const [customer, setCustomer] = useState<CustomerWithStats | null>(null);
  const [ledgerEntries, setLedgerEntries] = useState<CustomerLedgerEntry[]>([]);
  const [customerBills, setCustomerBills] = useState<BillWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Tabs
  const [activeTab, setActiveTab] = useState<'ledger' | 'bills'>('ledger');

  // Modals inside Drawer
  const [selectedBillForDetail, setSelectedBillForDetail] = useState<BillWithDetails | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isCollectModalOpen, setIsCollectModalOpen] = useState(false);
  const [isRefundModalOpen, setIsRefundModalOpen] = useState(false);
  const [collectionToReverse, setCollectionToReverse] = useState<any | null>(null);

  // Load Customer Profile, Ledger & Bills in parallel
  const loadCustomerData = async () => {
    try {
      setLoading(true);
      setError(null);

      const [custRes, balanceRes, billsRes, ledgerRes] = await Promise.all([
        supabase
          .from('customers')
          .select('id, name, phone, address, is_active, created_at, updated_at')
          .eq('id', customerId)
          .single(),
        supabase
          .from('customer_balances')
          .select('outstanding_balance')
          .eq('customer_id', customerId)
          .maybeSingle(),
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
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false }),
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
            bill:bills(id, bill_number, bill_date, total_amount, payment_mode, status),
            recorded_by_profile:profiles!customer_ledger_recorded_by_fkey(full_name, username)
          `)
          .eq('customer_id', customerId)
          .order('created_at', { ascending: true }),
      ]);

      if (custRes.error) throw custRes.error;
      if (billsRes.error) throw billsRes.error;
      if (ledgerRes.error) throw ledgerRes.error;

      const custData = custRes.data;
      const outstanding = Number(balanceRes.data?.outstanding_balance) || 0;
      const bills = (billsRes.data as unknown as BillWithDetails[]) || [];

      // Calculate financial statistics (excluding cancelled bills!)
      let totalPurchases = 0;
      let totalUdhaar = 0;
      let totalNonUdhaar = 0;

      bills.forEach((b) => {
        if (b.status === 'completed') {
          const amt = Number(b.total_amount) || 0;
          totalPurchases += amt;
          if (b.payment_mode === 'udhaar') {
            totalUdhaar += amt;
          } else {
            totalNonUdhaar += amt;
          }
        }
      });

      // Calculate running balance and total collections
      let running = 0;
      let totalCollections = 0;

      const calculatedLedger: CustomerLedgerEntry[] = (ledgerRes.data || []).map((entry: any) => {
        const amt = Number(entry.amount) || 0;
        if (
          entry.entry_type === 'debit_sale' ||
          entry.entry_type === 'debit_reversal' ||
          entry.entry_type === 'debit_refund'
        ) {
          running += amt;
        } else if (
          entry.entry_type === 'credit_payment' ||
          entry.entry_type === 'credit_reversal'
        ) {
          running -= amt;
          if (entry.entry_type === 'credit_payment') {
            totalCollections += amt;
          }
        }

        return {
          ...entry,
          running_balance: Number(running.toFixed(2)),
        };
      });

      // Total received = Non-Udhaar completed bills + Collections in ledger
      const totalReceived = totalNonUdhaar + totalCollections;

      setCustomer({
        ...custData,
        total_purchases: totalPurchases,
        total_udhaar: totalUdhaar,
        total_received: totalReceived,
        outstanding_balance: outstanding,
        bills_count: bills.length,
        last_transaction_date: bills[0]?.bill_date || null,
      });

      // Display ledger newest first
      setLedgerEntries([...calculatedLedger].reverse());
      setCustomerBills(bills);
    } catch (err: any) {
      console.error('Error loading customer details:', err);
      setError(err.message || 'Failed to load customer profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && customerId) {
      loadCustomerData();
    }
  }, [isOpen, customerId]);

  // Clean phone numbers for call & WhatsApp
  const phoneLinks = useMemo(() => {
    if (!customer?.phone) return null;
    const raw = customer.phone.trim();
    const digitsOnly = raw.replace(/\D/g, '');
    if (!digitsOnly) return null;

    // Format WhatsApp link: if 10 digits (India standard), prefix 91, otherwise use full digits
    const waPhone = digitsOnly.length === 10 ? `91${digitsOnly}` : digitsOnly;
    return {
      callHref: `tel:${raw}`,
      waHref: `https://wa.me/${waPhone}`,
    };
  }, [customer?.phone]);

  const formatINR = (val: number) =>
    `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

  return (
    <>
      <AnimatedDrawer isOpen={isOpen} onClose={onClose}>
        {(requestClose) => (
          <>
            {/* Drawer Header */}
            <div className="p-4 border-b border-border bg-cm-surface flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center text-sm">
                  {customer?.name ? customer.name.charAt(0).toUpperCase() : 'C'}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-text-primary leading-tight">
                    {customer?.name || 'Customer Profile'}
                  </h3>
                  <p className="text-[11px] text-text-muted">
                    {customer?.phone || 'No phone recorded'} • ID: {customerId.slice(0, 8)}...
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setIsEditModalOpen(true)}
                  className="px-2.5 py-1.5 text-xs font-semibold text-text-primary bg-white hover:bg-zinc-100 border border-border rounded-lg shadow-xs flex items-center gap-1 transition"
                >
                  <span className="material-symbols-outlined text-[15px]">edit</span>
                  <span>Edit</span>
                </button>
                <button
                  onClick={requestClose}
                  className="p-1.5 text-text-muted hover:text-text-primary rounded-lg transition"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
            </div>

        {/* Drawer Content Body */}
        {loading ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 p-6">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
            <span className="text-xs text-text-muted">Loading customer history &amp; ledger...</span>
          </div>
        ) : error || !customer ? (
          <div className="flex-1 p-6 text-center space-y-2">
            <span className="material-symbols-outlined text-3xl text-red-500">error</span>
            <p className="text-xs text-red-600 font-medium">{error || 'Customer not found.'}</p>
            <button
              onClick={loadCustomerData}
              className="px-3 py-1.5 bg-zinc-100 text-xs font-semibold rounded-lg"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
            {/* Quick Contact & Info Bar */}
            <div className="p-3.5 bg-light-background border border-border rounded-xl space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
                    Contact &amp; Address
                  </span>
                  <div className="font-semibold text-text-primary mt-0.5">
                    {customer.phone || 'Phone not available'}
                  </div>
                  {customer.address && (
                    <div className="text-[11px] text-text-muted flex items-start gap-1 mt-0.5">
                      <span className="material-symbols-outlined text-[13px] shrink-0 mt-0.5">
                        location_on
                      </span>
                      <span>{customer.address}</span>
                    </div>
                  )}
                </div>

                {/* Quick Call & WhatsApp CTAs */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {phoneLinks ? (
                    <>
                      <a
                        href={phoneLinks.callHref}
                        className="px-3 py-1.5 bg-white hover:bg-zinc-100 text-text-primary border border-border rounded-lg font-semibold flex items-center gap-1.5 shadow-xs transition"
                        title="Call Customer"
                      >
                        <span className="material-symbols-outlined text-[16px] text-emerald-600">
                          call
                        </span>
                        <span>Call</span>
                      </a>
                      <a
                        href={phoneLinks.waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold flex items-center gap-1.5 shadow-xs transition"
                        title="Chat on WhatsApp"
                      >
                        <span className="material-symbols-outlined text-[16px]">chat</span>
                        <span>WhatsApp</span>
                      </a>
                    </>
                  ) : (
                    <span className="text-[11px] text-text-muted italic">
                      Add phone to enable Call / WhatsApp
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Financial Summary Ribbon */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {/* Outstanding Balance */}
              <div className="bg-white border border-border p-3 rounded-xl shadow-xs">
                <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
                  Outstanding Balance
                </span>
                <div
                  className={`text-base font-extrabold font-mono mt-0.5 ${
                    customer.outstanding_balance > 0
                      ? 'text-amber-800'
                      : customer.outstanding_balance < 0
                      ? 'text-blue-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {formatINR(customer.outstanding_balance)}
                </div>
                <p className="text-[10px] text-text-muted font-medium">
                  {customer.outstanding_balance > 0
                    ? 'Pending Due'
                    : customer.outstanding_balance < 0
                    ? 'Advance Balance'
                    : 'Fully Settled'}
                </p>
              </div>

              {/* Total Completed Purchases */}
              <div className="bg-white border border-border p-3 rounded-xl shadow-xs">
                <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
                  Total Purchases
                </span>
                <div className="text-base font-extrabold font-mono text-primary mt-0.5">
                  {formatINR(customer.total_purchases)}
                </div>
                <p className="text-[10px] text-text-muted">{customer.bills_count} total bills</p>
              </div>

              {/* Total Udhaar Sales */}
              <div className="bg-white border border-border p-3 rounded-xl shadow-xs">
                <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
                  Total Credit Sales
                </span>
                <div className="text-base font-extrabold font-mono text-text-primary mt-0.5">
                  {formatINR(customer.total_udhaar)}
                </div>
                <p className="text-[10px] text-text-muted">Cumulative credit sales</p>
              </div>

              {/* Total Received */}
              <div className="bg-white border border-border p-3 rounded-xl shadow-xs">
                <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">
                  Total Received
                </span>
                <div className="text-base font-extrabold font-mono text-emerald-700 mt-0.5">
                  {formatINR(customer.total_received)}
                </div>
                <p className="text-[10px] text-text-muted">Collections + cash</p>
              </div>
            </div>

            {/* Quick Financial Action Banner */}
            {customer.outstanding_balance > 0 ? (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-3 shadow-xs">
                <div>
                  <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">
                    Pending Credit Recovery
                  </span>
                  <span className="font-mono font-bold text-sm text-amber-900">
                    ₹{customer.outstanding_balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })} Due
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCollectModalOpen(true)}
                  className="py-1.5 px-3.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
                >
                  <span className="material-symbols-outlined text-[16px]">price_check</span>
                  <span>Collect Payment</span>
                </button>
              </div>
            ) : customer.outstanding_balance < 0 ? (
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl flex items-center justify-between gap-3 shadow-xs">
                <div>
                  <span className="text-[10px] font-bold text-blue-800 uppercase tracking-wider block">
                    Advance Credit Balance
                  </span>
                  <span className="font-mono font-bold text-sm text-blue-900">
                    ₹{Math.abs(customer.outstanding_balance).toLocaleString('en-IN', { minimumFractionDigits: 2 })} Available
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsRefundModalOpen(true)}
                  className="py-1.5 px-3.5 bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
                >
                  <span className="material-symbols-outlined text-[16px]">currency_exchange</span>
                  <span>Issue Refund</span>
                </button>
              </div>
            ) : null}

            {/* Navigation Tabs */}
            <div className="flex border-b border-border text-xs font-semibold">
              <button
                onClick={() => setActiveTab('ledger')}
                className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 ${
                  activeTab === 'ledger'
                    ? 'border-primary text-primary font-bold'
                    : 'border-transparent text-text-muted hover:text-text-primary'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">account_balance_wallet</span>
                <span>Credit Ledger Entries ({ledgerEntries.length})</span>
              </button>

              <button
                onClick={() => setActiveTab('bills')}
                className={`py-2 px-3 border-b-2 transition flex items-center gap-1.5 ${
                  activeTab === 'bills'
                    ? 'border-primary text-primary font-bold'
                    : 'border-transparent text-text-muted hover:text-text-primary'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">receipt_long</span>
                <span>Invoices ({customerBills.length})</span>
              </button>
            </div>

            {/* Tab 1: Credit Ledger History */}
            {activeTab === 'ledger' && (
              <div className="space-y-2">
                {ledgerEntries.length === 0 ? (
                  <div className="p-8 text-center text-text-muted bg-zinc-50 border border-border rounded-xl">
                    <span className="material-symbols-outlined text-3xl mb-1 text-zinc-400">
                      receipt
                    </span>
                    <p className="text-xs">No credit or collection entries recorded yet.</p>
                  </div>
                ) : (
                  <div className="border border-border rounded-xl overflow-hidden shadow-xs">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-light-background border-b border-border text-[10px] font-bold text-text-muted uppercase tracking-wider">
                          <th className="py-2.5 px-3">Date</th>
                          <th className="py-2.5 px-2">Type</th>
                          <th className="py-2.5 px-2">Ref / Bill #</th>
                          <th className="py-2.5 px-2 text-right">Debit (+)</th>
                          <th className="py-2.5 px-2 text-right">Credit (-)</th>
                          <th className="py-2.5 px-3 text-right">Balance</th>
                          <th className="py-2.5 px-2 text-center">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border font-mono text-[11px]">
                        {ledgerEntries.map((entry) => {
                          const isDebit =
                            entry.entry_type === 'debit_sale' ||
                            entry.entry_type === 'debit_reversal' ||
                            entry.entry_type === 'debit_refund';
                          const isReversal =
                            entry.entry_type === 'credit_reversal' ||
                            entry.entry_type === 'debit_reversal';

                          const typeBadge =
                            entry.entry_type === 'debit_sale' ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800">
                                SALE
                              </span>
                            ) : entry.entry_type === 'credit_payment' ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800">
                                COLLECTION
                              </span>
                            ) : isReversal ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-100 text-purple-800">
                                REVERSAL
                              </span>
                            ) : entry.entry_type === 'debit_refund' ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-100 text-blue-800">
                                REFUND
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-zinc-100 text-zinc-700">
                                {entry.entry_type}
                              </span>
                            );

                          return (
                            <tr key={entry.id} className="hover:bg-zinc-50/80 transition">
                              <td className="py-2.5 px-3 font-sans text-text-muted">
                                {new Date(entry.entry_date).toLocaleDateString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                })}
                              </td>
                              <td className="py-2.5 px-2 font-sans">{typeBadge}</td>
                              <td className="py-2.5 px-2 font-sans">
                                {entry.bill ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const fullBill = customerBills.find(
                                        (b) => b.id === entry.bill?.id
                                      );
                                      if (fullBill) setSelectedBillForDetail(fullBill);
                                    }}
                                    className="font-bold text-primary hover:underline"
                                  >
                                    {entry.bill.bill_number}
                                  </button>
                                ) : (
                                  <span className="text-zinc-500 text-[10px]">
                                    {entry.notes ? entry.notes.slice(0, 20) : 'Ledger Voucher'}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-right font-bold text-amber-900">
                                {isDebit ? `₹${Number(entry.amount).toFixed(2)}` : '—'}
                              </td>
                              <td className="py-2.5 px-2 text-right font-bold text-emerald-700">
                                {!isDebit ? `₹${Number(entry.amount).toFixed(2)}` : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-extrabold text-text-primary">
                                {entry.running_balance !== undefined
                                  ? `₹${entry.running_balance.toFixed(2)}`
                                  : '—'}
                              </td>
                              <td className="py-2.5 px-2 text-center font-sans">
                                {entry.entry_type === 'credit_payment' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCollectionToReverse({
                                        id: entry.id,
                                        amount: entry.amount,
                                        payment_mode: entry.payment_mode || 'cash',
                                        entry_date: entry.entry_date,
                                        customer: { name: customer.name },
                                      })
                                    }
                                    className="p-1 text-red-500 hover:text-red-700 hover:bg-red-50 rounded"
                                    title="Reverse Collection"
                                  >
                                    <span className="material-symbols-outlined text-[15px]">undo</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Invoices / Orders */}
            {activeTab === 'bills' && (
              <div className="space-y-2">
                {customerBills.length === 0 ? (
                  <div className="p-8 text-center text-text-muted bg-zinc-50 border border-border rounded-xl">
                    <span className="material-symbols-outlined text-3xl mb-1 text-zinc-400">
                      receipt_long
                    </span>
                    <p className="text-xs">No invoices generated for this customer yet.</p>
                  </div>
                ) : (
                  <div className="border border-border rounded-xl overflow-hidden shadow-xs">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-light-background border-b border-border text-[10px] font-bold text-text-muted uppercase tracking-wider">
                          <th className="py-2.5 px-3">Invoice #</th>
                          <th className="py-2.5 px-2">Date</th>
                          <th className="py-2.5 px-2">Items</th>
                          <th className="py-2.5 px-2">Tender</th>
                          <th className="py-2.5 px-2 text-right">Amount</th>
                          <th className="py-2.5 px-3 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border text-[11px]">
                        {customerBills.map((b) => {
                          const isCancelled = b.status === 'cancelled';
                          return (
                            <tr
                              key={b.id}
                              onClick={() => setSelectedBillForDetail(b)}
                              className={`cursor-pointer hover:bg-zinc-50 transition ${
                                isCancelled ? 'bg-red-50/20 text-zinc-400' : ''
                              }`}
                            >
                              <td className="py-2.5 px-3 font-mono font-bold text-primary">
                                {b.bill_number}
                              </td>
                              <td className="py-2.5 px-2 text-text-muted">
                                {new Date(b.bill_date).toLocaleDateString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                })}
                              </td>
                              <td className="py-2.5 px-2 text-text-muted">
                                {b.bill_items?.length || 0} item(s)
                              </td>
                              <td className="py-2.5 px-2 uppercase font-medium">
                                {formatPaymentModeUpper(b.payment_mode)}
                              </td>
                              <td
                                className={`py-2.5 px-2 text-right font-mono font-bold ${
                                  isCancelled ? 'line-through text-zinc-400' : 'text-text-primary'
                                }`}
                              >
                                ₹{Number(b.total_amount).toFixed(2)}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span
                                  className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full ${
                                    isCancelled
                                      ? 'bg-red-100 text-red-700'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {isCancelled ? 'CANCELLED' : 'COMPLETED'}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
          </>
        )}
      </AnimatedDrawer>

        {/* Edit Customer Modal */}
        {isEditModalOpen && customer && (
          <Suspense fallback={null}>
            <CustomerModal
              isOpen={true}
              customer={customer}
              onClose={() => setIsEditModalOpen(false)}
              onSuccess={() => {
                loadCustomerData();
                if (onCustomerUpdated) onCustomerUpdated();
              }}
            />
          </Suspense>
        )}

        {/* Collect Payment Modal */}
        {isCollectModalOpen && customer && (
          <Suspense fallback={null}>
            <CollectPaymentModal
              isOpen={true}
              preselectedCustomerId={customer.id}
              onClose={() => setIsCollectModalOpen(false)}
              onSuccess={() => {
                loadCustomerData();
                if (onCustomerUpdated) onCustomerUpdated();
              }}
              shopSettings={shopSettings}
            />
          </Suspense>
        )}

        {/* Issue Refund Modal */}
        {isRefundModalOpen && customer && (
          <Suspense fallback={null}>
            <RefundModal
              customer={customer}
              isOpen={true}
              onClose={() => setIsRefundModalOpen(false)}
              onSuccess={() => {
                loadCustomerData();
                if (onCustomerUpdated) onCustomerUpdated();
              }}
            />
          </Suspense>
        )}

        {/* Reverse Collection Modal */}
        {collectionToReverse && (
          <Suspense fallback={null}>
            <ReverseCollectionModal
              collection={collectionToReverse}
              isOpen={true}
              onClose={() => setCollectionToReverse(null)}
              onSuccess={() => {
                loadCustomerData();
                if (onCustomerUpdated) onCustomerUpdated();
              }}
            />
          </Suspense>
        )}

        {/* Related Bill Details Modal */}
        {selectedBillForDetail && (
          <Suspense fallback={null}>
            <BillDetailModal
              bill={selectedBillForDetail}
              isOpen={true}
              onClose={() => setSelectedBillForDetail(null)}
              onEditClick={() => {}}
              onCancelClick={() => {}}
            />
          </Suspense>
        )}
    </>
  );
};
