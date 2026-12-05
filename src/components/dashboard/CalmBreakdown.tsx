import React, { useState, useMemo, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import { getTodayIST } from '../../utils/dateRangeUtils';
import { AnimatedDropdown } from '../common/AnimatedDropdown';
import type { PaymentBreakdown, PaymentMode, PersistedCollectionResult, ShopSettings } from '../../types';

const CollectionReceiptModal = lazy(() =>
  import('../collections/CollectionReceiptModal').then((m) => ({ default: m.CollectionReceiptModal }))
);

export interface DebtorCustomer {
  customer_id: string;
  name: string;
  phone?: string | null;
  outstanding_balance: number;
}

interface CalmBreakdownProps {
  data: PaymentBreakdown[];
  debtorCustomers?: DebtorCustomer[];
  shopSettings?: ShopSettings | null;
  onCollectionSuccess?: () => void;
}

export const CalmBreakdown: React.FC<CalmBreakdownProps> = React.memo(({
  data,
  debtorCustomers = [],
  shopSettings,
  onCollectionSuccess,
}) => {
  const [quickCustQuery, setQuickCustQuery] = useState('');
  const [selectedDebtor, setSelectedDebtor] = useState<DebtorCustomer | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [quickAmount, setQuickAmount] = useState('');
  const [quickMode, setQuickMode] = useState<PaymentMode>('cash');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);
  const [receiptResult, setReceiptResult] = useState<PersistedCollectionResult | null>(null);

  // Filter debtor customers matching query
  const matchingDebtors = useMemo(() => {
    if (!quickCustQuery.trim()) return debtorCustomers.slice(0, 5);
    const q = quickCustQuery.toLowerCase().trim();
    return debtorCustomers.filter(
      (c) => c.name.toLowerCase().includes(q) || (c.phone && c.phone.includes(q))
    );
  }, [debtorCustomers, quickCustQuery]);

  const handleSelectDebtor = (debtor: DebtorCustomer) => {
    setSelectedDebtor(debtor);
    setQuickCustQuery(debtor.name);
    setIsDropdownOpen(false);
    setFeedback(null);
  };

  const handleCollect = async () => {
    setFeedback(null);
    if (!selectedDebtor) {
      setFeedback({ type: 'error', message: 'Please search and select a debtor customer first.' });
      return;
    }

    const amount = Number(quickAmount);
    if (isNaN(amount) || amount <= 0) {
      setFeedback({ type: 'error', message: 'Enter a valid payment amount greater than ₹0.' });
      return;
    }

    if (amount > selectedDebtor.outstanding_balance) {
      setFeedback({
        type: 'error',
        message: `Amount ₹${amount.toLocaleString('en-IN')} exceeds outstanding balance (₹${selectedDebtor.outstanding_balance.toLocaleString('en-IN')}).`,
      });
      return;
    }

    try {
      setIsSubmitting(true);
      const todayIST = getTodayIST();

      const { data: ledgerId, error: rpcError } = await supabase.rpc('rpc_record_collection', {
        p_customer_id: selectedDebtor.customer_id,
        p_amount: amount,
        p_payment_mode: quickMode,
        p_collection_date: todayIST,
        p_notes: 'Quick collection from Overview dashboard',
      });

      if (rpcError) {
        throw new Error(rpcError.message || 'Failed to record collection');
      }

      const receipt: PersistedCollectionResult = {
        id: (ledgerId as string) || `REC-${Date.now()}`,
        customer_id: selectedDebtor.customer_id,
        customer_name: selectedDebtor.name,
        customer_phone: selectedDebtor.phone || null,
        amount,
        payment_mode: quickMode,
        collection_date: todayIST,
        notes: 'Quick collection from Overview dashboard',
        previous_balance: selectedDebtor.outstanding_balance,
        remaining_balance: Math.max(0, selectedDebtor.outstanding_balance - amount),
        created_at: new Date().toISOString(),
      };

      setReceiptResult(receipt);
      setFeedback({
        type: 'success',
        message: `Successfully collected ₹${amount.toLocaleString('en-IN')} from ${selectedDebtor.name}.`,
      });

      // Reset form
      setQuickCustQuery('');
      setSelectedDebtor(null);
      setQuickAmount('');
      setQuickMode('cash');

      emitCacheInvalidation('collection_mutated');

      if (onCollectionSuccess) {
        onCollectionSuccess();
      }
    } catch (err: any) {
      console.error('Quick collection error:', err);
      setFeedback({ type: 'error', message: err.message || 'Error recording payment.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalSalesFromTenders = data.reduce((acc, curr) => acc + curr.amount, 0);

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4">
        {/* 1. Payment Methods Breakdown */}
        <div className="vm-section-enter vm-stagger-2 vm-card-hover lg:col-span-7 bg-cm-surface border border-cm-border rounded-cm-card p-3.5 sm:p-4 lg:p-5 shadow-cm-card flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-semibold text-xs sm:text-sm text-cm-text">
                Sales by Tender Mode
              </h3>
              <span className="text-[10px] sm:text-[11px] font-medium text-cm-text-muted bg-cm-surface-subtle px-1.5 sm:px-2 py-0.5 rounded-cm-pill border border-cm-border">
                Single-Mode Rule
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-cm-text-muted mb-2.5 sm:mb-3">
              Today's distribution across tender modes
            </p>

            {/* Color Breakdown Bar */}
            <div className="h-2 w-full rounded-cm-pill overflow-hidden flex bg-cm-divider mb-3">
              {totalSalesFromTenders > 0 ? (
                data.map((item) => (
                  <div
                    key={item.mode}
                    style={{ width: `${item.percentage}%`, backgroundColor: item.color }}
                    title={`${item.label}: ₹${item.amount.toLocaleString('en-IN')} (${item.percentage}%)`}
                    className="h-full transition-all duration-300"
                  />
                ))
              ) : (
                <div className="w-full h-full bg-cm-divider" title="No sales recorded today" />
              )}
            </div>

            {/* Legend Items */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 sm:gap-2">
              {data.map((item) => (
                <div key={item.mode} className="p-1.5 sm:p-2 rounded-cm-input bg-cm-surface-subtle border border-cm-divider">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.color }}></span>
                    <span className="text-[10px] sm:text-[11px] text-cm-text-muted truncate">{item.label}</span>
                  </div>
                  <div className="font-mono text-xs font-bold text-cm-text truncate">
                    ₹{item.amount.toLocaleString('en-IN')}
                    <span className="text-[9px] sm:text-[10px] text-cm-text-disabled font-sans font-normal ml-1">
                      ({item.percentage}%)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-2 sm:pt-2.5 mt-2.5 sm:mt-3 border-t border-cm-divider text-[10px] sm:text-[11px] text-cm-text-muted flex justify-between">
            <span>Policy: Exactly 1 mode per transaction</span>
            <span className="text-cm-text font-medium">No split tender</span>
          </div>
        </div>

        {/* 2. Rapid Debt Collection Module */}
        <div className="vm-section-enter vm-stagger-3 vm-card-hover lg:col-span-5 bg-cm-surface border border-cm-border rounded-cm-card p-3.5 sm:p-4 lg:p-5 shadow-cm-card flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-semibold text-xs sm:text-sm text-cm-text flex items-center gap-1.5">
                <span className="material-symbols-outlined text-cm-badge-paid-text text-[17px]">payments</span>
                Collect Credit Payment
              </h3>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-cm-pill bg-cm-badge-neutral-bg text-cm-badge-neutral-text">
                Ledger Entry
              </span>
            </div>
            <p className="text-xs text-cm-text-muted mb-3">
              Record customer debt settlement (Not sales revenue)
            </p>

            {feedback && (
              <div
                className={`p-2 rounded-cm-input text-xs mb-2.5 flex items-center gap-1.5 ${
                  feedback.type === 'error'
                    ? 'bg-cm-badge-critical-bg text-cm-badge-critical-text'
                    : 'bg-cm-badge-paid-bg text-cm-badge-paid-text'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">
                  {feedback.type === 'error' ? 'error' : 'check_circle'}
                </span>
                <span className="truncate">{feedback.message}</span>
              </div>
            )}

            <div className="space-y-2.5">
              {/* Search Customer Input */}
              <div className="relative">
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-semibold text-cm-text-muted uppercase tracking-wider">
                    Customer Name / Phone
                  </label>
                  {selectedDebtor && (
                    <span className="text-[10px] text-cm-badge-critical-text font-semibold font-mono">
                      Due: ₹{selectedDebtor.outstanding_balance.toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    value={quickCustQuery}
                    onChange={(e) => {
                      setQuickCustQuery(e.target.value);
                      setIsDropdownOpen(true);
                      if (selectedDebtor && e.target.value !== selectedDebtor.name) {
                        setSelectedDebtor(null);
                      }
                    }}
                    onFocus={() => setIsDropdownOpen(true)}
                    placeholder="Search debtor customer..."
                    className="w-full px-2.5 py-1.5 text-xs bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text placeholder:text-cm-text-disabled focus:outline-none transition pr-7"
                  />
                  {quickCustQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickCustQuery('');
                        setSelectedDebtor(null);
                        setFeedback(null);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-cm-text-muted hover:text-cm-text"
                    >
                      <span className="material-symbols-outlined text-[14px]">close</span>
                    </button>
                  )}
                </div>

                {/* Dropdown Menu */}
                <AnimatedDropdown
                  isOpen={Boolean(isDropdownOpen && quickCustQuery)}
                  className="absolute left-0 right-0 top-full mt-1 bg-cm-surface border border-cm-border rounded-cm-card shadow-lg z-30 max-h-44 overflow-y-auto"
                >
                  {matchingDebtors.length > 0 ? (
                    matchingDebtors.map((debtor) => (
                      <button
                        key={debtor.customer_id}
                        type="button"
                        onClick={() => handleSelectDebtor(debtor)}
                        className="w-full px-3 py-2 text-left hover:bg-cm-surface-hover flex items-center justify-between text-xs border-b border-cm-divider last:border-0"
                      >
                        <div>
                          <div className="font-semibold text-cm-text">{debtor.name}</div>
                          {debtor.phone && (
                            <div className="text-[10px] text-cm-text-muted font-mono">{debtor.phone}</div>
                          )}
                        </div>
                        <span className="font-mono font-bold text-cm-badge-critical-text text-[11px]">
                          ₹{debtor.outstanding_balance.toLocaleString('en-IN')}
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-3 text-center text-xs text-cm-text-muted">
                      No debtor customers found.
                    </div>
                  )}
                </AnimatedDropdown>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-cm-text-muted uppercase tracking-wider mb-1">
                    Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={quickAmount}
                    onChange={(e) => setQuickAmount(e.target.value)}
                    placeholder="0.00"
                    disabled={!selectedDebtor}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text focus:outline-none transition disabled:opacity-50 disabled:bg-cm-surface-subtle"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-cm-text-muted uppercase tracking-wider mb-1">
                    Tender Mode
                  </label>
                  <select
                    value={quickMode}
                    onChange={(e) => setQuickMode(e.target.value as PaymentMode)}
                    disabled={!selectedDebtor}
                    className="w-full px-2 py-1.5 text-xs bg-cm-surface border border-cm-border-input hover:border-cm-text-muted focus:border-cm-primary rounded-cm-input text-cm-text focus:outline-none transition cursor-pointer disabled:opacity-50 disabled:bg-cm-surface-subtle"
                  >
                    <option value="cash">Cash Drawer</option>
                    <option value="upi">UPI / QR Code</option>
                    <option value="card">Debit/Credit Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2.5 mt-3 border-t border-cm-divider flex items-center justify-between">
            <span className="text-[11px] text-cm-text-muted">Updates ledger balance</span>
            <button
              type="button"
              onClick={handleCollect}
              disabled={isSubmitting || !selectedDebtor || !quickAmount}
              className="h-8 px-3.5 bg-cm-primary hover:bg-cm-primary-hover active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-cm-input transition flex items-center gap-1.5"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Recording...</span>
                </>
              ) : (
                <span>Collect &amp; Print</span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Optional Collection Thermal Receipt Modal */}
      {receiptResult && (
        <Suspense fallback={null}>
          <CollectionReceiptModal
            collection={receiptResult}
            shopSettings={shopSettings}
            isOpen={Boolean(receiptResult)}
            onClose={() => setReceiptResult(null)}
          />
        </Suspense>
      )}
    </>
  );
});
