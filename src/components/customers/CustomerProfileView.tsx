import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import type { CustomerWithStats, CustomerLedgerEntry, BillWithDetails, ShopSettings } from '../../types';
import { formatPaymentModeUpper } from '../../utils/paymentModeUtils';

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

interface CustomerProfileViewProps {
  customerId: string;
  onBack: () => void;
  shopSettings?: ShopSettings | null;
}

export const CustomerProfileView: React.FC<CustomerProfileViewProps> = ({
  customerId,
  onBack,
  shopSettings,
}) => {
  const [customer, setCustomer] = useState<CustomerWithStats | null>(null);
  const [ledgerEntries, setLedgerEntries] = useState<CustomerLedgerEntry[]>([]);
  const [customerBills, setCustomerBills] = useState<BillWithDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Active section tab for detailed history
  const [activeTab, setActiveTab] = useState<'purchases' | 'payments' | 'udhaar'>('purchases');

  // Modals
  const [selectedBillForDetail, setSelectedBillForDetail] = useState<BillWithDetails | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isCollectModalOpen, setIsCollectModalOpen] = useState(false);
  const [isRefundModalOpen, setIsRefundModalOpen] = useState(false);
  const [collectionToReverse, setCollectionToReverse] = useState<any | null>(null);

  const loadProfileData = async () => {
    try {
      setLoading(true);
      setError(null);

      // Parallel fetch of customer info, balance, bills, and ledger entries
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
          .order('bill_date', { ascending: false }),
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

      const totalReceived = totalNonUdhaar + totalCollections;

      setCustomer({
        ...custData,
        total_purchases: totalPurchases,
        total_udhaar: totalUdhaar,
        total_received: totalReceived,
        outstanding_balance: outstanding,
        bills_count: bills.filter((b) => b.status === 'completed').length,
        last_transaction_date: bills[0]?.bill_date || null,
        total_collections: totalCollections,
      });

      setLedgerEntries([...calculatedLedger].reverse());
      setCustomerBills(bills);
    } catch (err: any) {
      console.error('Failed to load customer profile:', err);
      setError(err.message || 'Failed to load customer profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (customerId) {
      loadProfileData();
    }
  }, [customerId]);

  // Combined payment history: Collections from ledger + direct payments on completed non-udhaar bills
  const paymentHistory = useMemo(() => {
    const list: {
      id: string;
      date: string;
      amount: number;
      method: string;
      type: string;
      reference: string;
      notes?: string | null;
    }[] = [];

    // Collections from customer ledger
    ledgerEntries.forEach((l) => {
      if (l.entry_type === 'credit_payment') {
        list.push({
          id: `col-${l.id}`,
          date: l.entry_date || l.created_at,
          amount: Number(l.amount),
          method: l.payment_mode ? formatPaymentModeUpper(l.payment_mode) : 'CASH',
          type: 'Credit Collection',
          reference: l.bill?.bill_number ? `Bill #${l.bill.bill_number}` : 'Ledger Settlement',
          notes: l.notes,
        });
      }
    });

    // Direct payments from completed non-udhaar bills
    customerBills.forEach((b) => {
      if (b.status === 'completed' && b.payment_mode !== 'udhaar') {
        list.push({
          id: `bill-${b.id}`,
          date: b.bill_date,
          amount: Number(b.total_amount),
          method: formatPaymentModeUpper(b.payment_mode),
          type: 'Direct POS Payment',
          reference: `Bill #${b.bill_number}`,
          notes: b.notes,
        });
      }
    });

    list.sort((a, b) => b.date.localeCompare(a.date));
    return list;
  }, [ledgerEntries, customerBills]);

  const phoneLinks = useMemo(() => {
    if (!customer?.phone) return null;
    const raw = customer.phone.trim();
    const digitsOnly = raw.replace(/\D/g, '');
    if (!digitsOnly) return null;
    const waPhone = digitsOnly.length === 10 ? `91${digitsOnly}` : digitsOnly;
    return {
      callHref: `tel:${raw}`,
      waHref: `https://wa.me/${waPhone}`,
    };
  }, [customer?.phone]);

  const formatINR = (val: number) =>
    `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

  if (loading) {
    return (
      <div className="bg-white border border-border rounded-xl p-12 text-center flex flex-col items-center justify-center gap-2 shadow-sm">
        <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        <span className="text-xs text-text-muted">Loading complete customer profile...</span>
      </div>
    );
  }

  if (error || !customer) {
    return (
      <div className="bg-white border border-border rounded-xl p-8 text-center space-y-3 shadow-sm">
        <span className="material-symbols-outlined text-4xl text-danger">error</span>
        <h3 className="text-sm font-bold text-text-primary">Could not load customer</h3>
        <p className="text-xs text-danger font-medium">{error || 'Customer profile not found.'}</p>
        <button
          onClick={onBack}
          className="px-4 py-2 bg-light-background hover:bg-zinc-200 border border-border text-xs font-semibold rounded-lg transition"
        >
          ← Back to Customers Directory
        </button>
      </div>
    );
  }

  const createdDateFormatted = customer.created_at
    ? new Date(customer.created_at).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : 'Not recorded';

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      {/* Top Header & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="p-1.5 bg-white hover:bg-zinc-100 border border-border rounded-lg text-text-muted hover:text-text-primary shadow-xs transition flex items-center justify-center"
            title="Back to Customers Directory"
          >
            <span className="material-symbols-outlined text-[20px]">arrow_back</span>
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-text-primary tracking-tight">
                {customer.name}
              </h1>
              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-primary-subtle text-primary border border-primary/20">
                Customer Profile
              </span>
            </div>
            <p className="text-xs text-text-muted">
              {customer.phone || 'No phone'} • Created on {createdDateFormatted}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {phoneLinks && (
            <>
              <a
                href={phoneLinks.callHref}
                className="px-3 py-1.5 bg-white hover:bg-zinc-100 text-text-primary border border-border rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
                title="Call Customer"
              >
                <span className="material-symbols-outlined text-[16px] text-emerald-600">call</span>
                <span>Call</span>
              </a>
              <a
                href={phoneLinks.waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition"
                title="Chat on WhatsApp"
              >
                <span className="material-symbols-outlined text-[16px]">chat</span>
                <span>WhatsApp</span>
              </a>
            </>
          )}

          <button
            type="button"
            onClick={() => setIsEditModalOpen(true)}
            className="px-3 py-1.5 bg-white hover:bg-zinc-100 text-text-primary border border-border rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-xs transition"
          >
            <span className="material-symbols-outlined text-[16px]">edit</span>
            <span>Edit Profile</span>
          </button>

          {customer.outstanding_balance > 0 && (
            <button
              type="button"
              onClick={() => setIsCollectModalOpen(true)}
              className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition"
            >
              <span className="material-symbols-outlined text-[16px]">price_check</span>
              <span>Collect Payment</span>
            </button>
          )}
        </div>
      </div>

      {/* SECTION A & B: Profile Information & Purchase Summary */}
      <div className="vm-section-enter vm-stagger-1 grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* SECTION A: Personal Information */}
        <div className="vm-card-hover bg-white border border-border rounded-xl p-4 shadow-sm space-y-3">
          <div className="flex items-center gap-2 border-b border-border pb-2">
            <span className="material-symbols-outlined text-primary text-[18px]">person</span>
            <h2 className="text-xs font-bold text-text-primary uppercase tracking-wider">
              A. Personal Information
            </h2>
          </div>

          <div className="space-y-2 text-xs">
            <div>
              <span className="text-[10px] text-text-muted uppercase font-semibold block">Full Name</span>
              <span className="font-bold text-text-primary text-sm">{customer.name}</span>
            </div>

            <div>
              <span className="text-[10px] text-text-muted uppercase font-semibold block">Phone Number</span>
              <span className="font-mono font-medium text-text-primary">
                {customer.phone || 'Not provided'}
              </span>
            </div>

            <div>
              <span className="text-[10px] text-text-muted uppercase font-semibold block">Billing Address</span>
              <span className="text-text-secondary leading-relaxed">
                {customer.address || 'No physical address recorded'}
              </span>
            </div>

            <div className="pt-1 border-t border-border/60">
              <span className="text-[10px] text-text-muted uppercase font-semibold block">Account Created</span>
              <span className="text-text-muted">{createdDateFormatted}</span>
            </div>
          </div>
        </div>

        {/* SECTION B: Purchase Summary (4 metric cards) */}
        <div className="lg:col-span-2 bg-white border border-border rounded-xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[18px]">analytics</span>
              <h2 className="text-xs font-bold text-text-primary uppercase tracking-wider">
                B. Purchase &amp; Financial Summary
              </h2>
            </div>
            <span className="text-[11px] text-text-muted">Live Supabase ledger values</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {/* Total Purchases Count */}
            <div className="p-3 bg-light-background border border-border rounded-lg">
              <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider block">
                Total Purchases
              </span>
              <span className="font-mono font-bold text-lg text-text-primary block mt-1">
                {customer.bills_count}
              </span>
              <span className="text-[10px] text-text-muted">Completed orders</span>
            </div>

            {/* Total Purchase Value */}
            <div className="p-3 bg-light-background border border-border rounded-lg">
              <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider block">
                Purchase Value
              </span>
              <span className="font-mono font-bold text-lg text-primary block mt-1">
                {formatINR(customer.total_purchases)}
              </span>
              <span className="text-[10px] text-text-muted">Cumulative gross</span>
            </div>

            {/* Total Amount Paid */}
            <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-lg">
              <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block">
                Total Paid
              </span>
              <span className="font-mono font-bold text-lg text-emerald-700 block mt-1">
                {formatINR(customer.total_received)}
              </span>
              <span className="text-[10px] text-emerald-700 font-medium">Realized revenue</span>
            </div>

            {/* Current Outstanding Udhaar Balance */}
            <div
              className={`p-3 rounded-lg border ${
                customer.outstanding_balance > 0
                  ? 'bg-amber-50/80 border-amber-200'
                  : 'bg-emerald-50/60 border-emerald-200'
              }`}
            >
              <span
                className={`text-[10px] font-bold uppercase tracking-wider block ${
                  customer.outstanding_balance > 0 ? 'text-amber-800' : 'text-emerald-800'
                }`}
              >
                Outstanding Due
              </span>
              <span
                className={`font-mono font-extrabold text-lg block mt-1 ${
                  customer.outstanding_balance > 0 ? 'text-amber-900' : 'text-emerald-700'
                }`}
              >
                {formatINR(customer.outstanding_balance)}
              </span>
              <span
                className={`text-[10px] font-bold ${
                  customer.outstanding_balance > 0 ? 'text-amber-800' : 'text-emerald-700'
                }`}
              >
                {customer.outstanding_balance > 0 ? 'Market Debt Pending' : 'Fully Settled (₹0 Due)'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* TABS FOR SECTIONS C, D, E */}
      <div className="vm-section-enter vm-stagger-2 bg-white border border-border rounded-xl shadow-sm overflow-hidden">
        {/* Tab navigation */}
        <div className="flex border-b border-border bg-light-background/60 px-3 pt-2 gap-2 text-xs font-semibold overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('purchases')}
            className={`py-2.5 px-3.5 border-b-2 rounded-t-lg transition flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'purchases'
                ? 'border-primary text-primary font-bold bg-white'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">receipt_long</span>
            <span>C. Purchase History ({customerBills.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('payments')}
            className={`py-2.5 px-3.5 border-b-2 rounded-t-lg transition flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'payments'
                ? 'border-primary text-primary font-bold bg-white'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">payments</span>
            <span>D. Payment History ({paymentHistory.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('udhaar')}
            className={`py-2.5 px-3.5 border-b-2 rounded-t-lg transition flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'udhaar'
                ? 'border-primary text-primary font-bold bg-white'
                : 'border-transparent text-text-muted hover:text-text-primary'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">menu_book</span>
            <span>E. Credit Ledger ({ledgerEntries.length})</span>
          </button>
        </div>

        <div className="p-4 sm:p-5">
          {/* SECTION C: Purchase History */}
          {activeTab === 'purchases' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-1">
                <div>
                  <h3 className="text-xs font-bold text-text-primary uppercase tracking-wider">
                    All Bills &amp; Invoices
                  </h3>
                  <p className="text-[11px] text-text-muted">
                    Itemized product quantities, payment mode, and settlement status
                  </p>
                </div>
              </div>

              {customerBills.length === 0 ? (
                <div className="p-8 text-center text-text-muted bg-light-background rounded-lg border border-border">
                  <span className="material-symbols-outlined text-3xl mb-1 text-zinc-400">receipt</span>
                  <p className="text-xs">No invoices recorded for this customer yet.</p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-border rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-light-background text-text-secondary text-[11px] font-bold uppercase tracking-wider border-b border-border">
                        <th className="py-2.5 px-3">Bill #</th>
                        <th className="py-2.5 px-2">Date</th>
                        <th className="py-2.5 px-3 min-w-[200px]">Items Purchased &amp; Qty</th>
                        <th className="py-2.5 px-2">Tender</th>
                        <th className="py-2.5 px-3 text-right">Bill Total</th>
                        <th className="py-2.5 px-3 text-right">Paid Amount</th>
                        <th className="py-2.5 px-3 text-right">Remaining Due</th>
                        <th className="py-2.5 px-2 text-center">Status</th>
                        <th className="py-2.5 px-2 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {customerBills.map((bill) => {
                        const isCancelled = bill.status === 'cancelled';
                        const itemsSummary = (bill.bill_items || [])
                          .map((i: any) => `${i.product_name} (${i.quantity} ${i.unit || ''})`.trim())
                          .join(', ') || 'No line items';

                        const totalAmt = Number(bill.total_amount) || 0;
                        const isUdhaar = bill.payment_mode === 'udhaar';
                        // For cash/upi/card: 100% paid on bill creation.
                        // For udhaar: paid according to settled state or balance.
                        const paidAmount = isCancelled
                          ? 0
                          : !isUdhaar
                          ? totalAmt
                          : customer.outstanding_balance === 0
                          ? totalAmt
                          : Math.max(0, totalAmt - customer.outstanding_balance);

                        const remainingDue = isCancelled
                          ? 0
                          : !isUdhaar
                          ? 0
                          : totalAmt - paidAmount;

                        return (
                          <tr
                            key={bill.id}
                            className={`hover:bg-zinc-50 transition ${
                              isCancelled ? 'bg-red-50/20 text-zinc-400' : ''
                            }`}
                          >
                            <td className="py-2.5 px-3 font-mono font-bold text-primary whitespace-nowrap">
                              {bill.bill_number}
                            </td>
                            <td className="py-2.5 px-2 text-text-muted whitespace-nowrap">
                              {new Date(bill.bill_date).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </td>
                            <td className="py-2.5 px-3 text-text-primary text-[11px] max-w-xs truncate" title={itemsSummary}>
                              {itemsSummary}
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
                              <span
                                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                  bill.payment_mode === 'udhaar'
                                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                    : bill.payment_mode === 'cash'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-blue-100 text-blue-800'
                                }`}
                              >
                                {formatPaymentModeUpper(bill.payment_mode)}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-text-primary whitespace-nowrap">
                              {formatINR(totalAmt)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                              {formatINR(paidAmount)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                              <span className={remainingDue > 0 ? 'text-amber-800' : 'text-zinc-500'}>
                                {formatINR(remainingDue)}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-center whitespace-nowrap">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  isCancelled
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {bill.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setSelectedBillForDetail(bill)}
                                className="px-2.5 py-1 text-xs font-semibold text-primary bg-primary-subtle hover:bg-primary/20 rounded transition flex items-center gap-1 mx-auto"
                              >
                                <span className="material-symbols-outlined text-[14px]">visibility</span>
                                <span>Receipt</span>
                              </button>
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

          {/* SECTION D: Payment History */}
          {activeTab === 'payments' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-1">
                <div>
                  <h3 className="text-xs font-bold text-text-primary uppercase tracking-wider">
                    Payment Collections &amp; Realized Revenue
                  </h3>
                  <p className="text-[11px] text-text-muted">
                    Full audit trail of POS payments and debt collections
                  </p>
                </div>
              </div>

              {paymentHistory.length === 0 ? (
                <div className="p-8 text-center text-text-muted bg-light-background rounded-lg border border-border">
                  <span className="material-symbols-outlined text-3xl mb-1 text-zinc-400">payments</span>
                  <p className="text-xs">No payments recorded for this customer yet.</p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-border rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-light-background text-text-secondary text-[11px] font-bold uppercase tracking-wider border-b border-border">
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Type</th>
                        <th className="py-2.5 px-3">Tender Method</th>
                        <th className="py-2.5 px-3">Reference / Bill</th>
                        <th className="py-2.5 px-3 text-right">Amount Received</th>
                        <th className="py-2.5 px-3">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {paymentHistory.map((pmt) => (
                        <tr key={pmt.id} className="hover:bg-zinc-50 transition">
                          <td className="py-2.5 px-3 text-text-muted whitespace-nowrap">
                            {new Date(pmt.date).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-text-primary whitespace-nowrap">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                pmt.type === 'Credit Collection'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {pmt.type}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-text-secondary whitespace-nowrap">
                            {pmt.method}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-primary whitespace-nowrap">
                            {pmt.reference}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-extrabold text-emerald-700 whitespace-nowrap">
                            {formatINR(pmt.amount)}
                          </td>
                          <td className="py-2.5 px-3 text-text-muted text-[11px]">
                            {pmt.notes || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* SECTION E: Credit History (Customer Ledger) */}
          {activeTab === 'udhaar' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-1">
                <div>
                  <h3 className="text-xs font-bold text-text-primary uppercase tracking-wider">
                    Customer Ledger &amp; Running Balance
                  </h3>
                  <p className="text-[11px] text-text-muted">
                    Double-entry customer ledger tracking credit sales, collections, reversals, and refunds
                  </p>
                </div>

                {customer.outstanding_balance > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsCollectModalOpen(true)}
                    className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1 transition"
                  >
                    <span className="material-symbols-outlined text-[15px]">price_check</span>
                    <span>Collect Payment</span>
                  </button>
                )}
              </div>

              {ledgerEntries.length === 0 ? (
                <div className="p-8 text-center text-text-muted bg-light-background rounded-lg border border-border">
                  <span className="material-symbols-outlined text-3xl mb-1 text-zinc-400">menu_book</span>
                  <p className="text-xs">No credit or collection entries recorded for this account.</p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-border rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-light-background text-text-secondary text-[11px] font-bold uppercase tracking-wider border-b border-border">
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-2">Type</th>
                        <th className="py-2.5 px-3">Ref / Invoice #</th>
                        <th className="py-2.5 px-3 text-right">Debit (+)</th>
                        <th className="py-2.5 px-3 text-right">Credit (-)</th>
                        <th className="py-2.5 px-3 text-right">Running Balance</th>
                        <th className="py-2.5 px-2 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {ledgerEntries.map((entry) => {
                        const isDebit =
                          entry.entry_type === 'debit_sale' ||
                          entry.entry_type === 'debit_reversal' ||
                          entry.entry_type === 'debit_refund';

                        const formattedEntryDate = new Date(
                          entry.entry_date || entry.created_at
                        ).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        });

                        return (
                          <tr key={entry.id} className="hover:bg-zinc-50 transition">
                            <td className="py-2.5 px-3 text-text-muted whitespace-nowrap">
                              {formattedEntryDate}
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  entry.entry_type === 'debit_sale'
                                    ? 'bg-amber-100 text-amber-800'
                                    : entry.entry_type === 'credit_payment'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : entry.entry_type === 'debit_reversal' ||
                                      entry.entry_type === 'credit_reversal'
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-blue-100 text-blue-700'
                                }`}
                              >
                                {entry.entry_type === 'debit_sale'
                                  ? 'Sale Debit'
                                  : entry.entry_type === 'credit_payment'
                                  ? 'Collection Credit'
                                  : entry.entry_type === 'debit_reversal'
                                  ? 'Bill Cancelled'
                                  : entry.entry_type === 'credit_reversal'
                                  ? 'Collection Reversed'
                                  : 'Refund Issued'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono font-semibold text-primary whitespace-nowrap">
                              {entry.bill?.bill_number ? `Bill #${entry.bill.bill_number}` : entry.notes || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-900 whitespace-nowrap">
                              {isDebit ? formatINR(Number(entry.amount)) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                              {!isDebit ? formatINR(Number(entry.amount)) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-extrabold text-text-primary whitespace-nowrap">
                              {entry.running_balance !== undefined
                                ? formatINR(entry.running_balance)
                                : '—'}
                            </td>
                            <td className="py-2.5 px-2 text-center whitespace-nowrap">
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
                                  className="p-1 text-red-500 hover:text-red-700 hover:bg-red-50 rounded transition"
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
        </div>
      </div>

      {/* Bill Detail / Thermal Receipt Modal */}
      {selectedBillForDetail && (
        <Suspense fallback={null}>
          <BillDetailModal
            bill={selectedBillForDetail}
            isOpen={true}
            onClose={() => setSelectedBillForDetail(null)}
            onEditClick={() => {}}
            onCancelClick={() => {}}
            shopSettings={shopSettings}
          />
        </Suspense>
      )}

      {/* Edit Customer Profile Modal */}
      {isEditModalOpen && (
        <Suspense fallback={null}>
          <CustomerModal
            isOpen={isEditModalOpen}
            customer={customer}
            onClose={() => setIsEditModalOpen(false)}
            onSuccess={() => {
              setIsEditModalOpen(false);
              loadProfileData();
            }}
          />
        </Suspense>
      )}

      {/* Collect Udhaar Payment Modal */}
      {isCollectModalOpen && customer && (
        <Suspense fallback={null}>
          <CollectPaymentModal
            isOpen={isCollectModalOpen}
            preselectedCustomerId={customer.id}
            onClose={() => setIsCollectModalOpen(false)}
            onSuccess={() => {
              setIsCollectModalOpen(false);
              loadProfileData();
            }}
          />
        </Suspense>
      )}

      {/* Reverse Collection Modal */}
      {collectionToReverse && (
        <Suspense fallback={null}>
          <ReverseCollectionModal
            isOpen={Boolean(collectionToReverse)}
            collection={collectionToReverse}
            onClose={() => setCollectionToReverse(null)}
            onSuccess={() => {
              setCollectionToReverse(null);
              loadProfileData();
            }}
          />
        </Suspense>
      )}

      {/* Refund Modal */}
      {isRefundModalOpen && (
        <Suspense fallback={null}>
          <RefundModal
            isOpen={isRefundModalOpen}
            customer={customer}
            onClose={() => setIsRefundModalOpen(false)}
            onSuccess={() => {
              setIsRefundModalOpen(false);
              loadProfileData();
            }}
          />
        </Suspense>
      )}
    </div>
  );
};
