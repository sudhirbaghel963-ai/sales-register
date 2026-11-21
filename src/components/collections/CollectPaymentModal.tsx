import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import type { Customer, PaymentMode, PersistedCollectionResult, ShopSettings } from '../../types';
import { CollectionReceiptModal } from './CollectionReceiptModal';

interface CollectPaymentModalProps {
  isOpen: boolean;
  preselectedCustomerId?: string | null;
  onClose: () => void;
  onSuccess: (result: PersistedCollectionResult) => void;
  shopSettings?: ShopSettings | null;
}

export const CollectPaymentModal: React.FC<CollectPaymentModalProps> = ({
  isOpen,
  preselectedCustomerId,
  onClose,
  onSuccess,
  shopSettings,
}) => {
  const [customers, setCustomers] = useState<(Customer & { outstanding_balance: number })[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(preselectedCustomerId || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);

  // Form Fields
  const [amount, setAmount] = useState<number | ''>('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash');
  const [collectionDate, setCollectionDate] = useState<string>('');
  const [referenceNotes, setReferenceNotes] = useState('');

  // Submission State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdReceipt, setCreatedReceipt] = useState<PersistedCollectionResult | null>(null);

  // Max allowed date is today in IST
  const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  // Load Customers with Balances
  useEffect(() => {
    if (isOpen) {
      setCollectionDate(todayIST);
      setAmount('');
      setPaymentMode('cash');
      setReferenceNotes('');
      setError(null);
      setCreatedReceipt(null);
      setSelectedCustomerId(preselectedCustomerId || '');

      const loadCustomersWithBalances = async () => {
        try {
          const [cRes, bRes] = await Promise.all([
            supabase.from('customers').select('*').order('name'),
            supabase.from('customer_balances').select('*'),
          ]);

          const balanceMap = new Map<string, number>();
          (bRes.data || []).forEach((b) => {
            balanceMap.set(b.customer_id, Number(b.outstanding_balance) || 0);
          });

          const enriched = (cRes.data || []).map((c) => ({
            ...c,
            outstanding_balance: balanceMap.get(c.id) || 0,
          }));

          setCustomers(enriched);
        } catch (err) {
          console.warn('Failed to load customers for payment collection:', err);
        }
      };

      loadCustomersWithBalances();
    }
  }, [isOpen, preselectedCustomerId, todayIST]);

  if (!isOpen && !createdReceipt) return null;

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);
  const currentOutstanding = selectedCustomer ? selectedCustomer.outstanding_balance : 0;

  // Filtered customer list for search
  const filteredCustomers = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.phone && c.phone.includes(searchQuery))
  );

  const numericAmount = typeof amount === 'number' ? amount : 0;
  const remainingBalance = Math.max(0, Number((currentOutstanding - numericAmount).toFixed(2)));

  const handleCollectPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedCustomerId) {
      setError('Please select a customer.');
      return;
    }

    if (!numericAmount || numericAmount <= 0) {
      setError('Collection amount must be strictly greater than zero.');
      return;
    }

    if (currentOutstanding <= 0) {
      setError('Customer has no pending outstanding debt to collect.');
      return;
    }

    if (numericAmount > currentOutstanding) {
      setError(
        `Collection amount (₹${numericAmount.toFixed(2)}) cannot exceed the customer's outstanding balance (₹${currentOutstanding.toFixed(2)}).`
      );
      return;
    }

    if (collectionDate > todayIST) {
      setError(`Future-dated collections are not allowed (Max date: ${todayIST}).`);
      return;
    }

    if (paymentMode === 'udhaar') {
      setError('Udhaar cannot be used as a payment mode to collect debt.');
      return;
    }

    try {
      setIsSubmitting(true);

      const notesPayload = referenceNotes.trim() ? referenceNotes.trim() : null;

      const { data: ledgerId, error: rpcError } = await supabase.rpc('rpc_record_collection', {
        p_customer_id: selectedCustomerId,
        p_amount: numericAmount,
        p_payment_mode: paymentMode,
        p_collection_date: collectionDate,
        p_notes: notesPayload,
      });

      if (rpcError) {
        throw new Error(rpcError.message || 'Failed to record collection.');
      }

      const receiptResult: PersistedCollectionResult = {
        id: ledgerId as string,
        customer_id: selectedCustomerId,
        customer_name: selectedCustomer?.name || 'Customer',
        customer_phone: selectedCustomer?.phone || null,
        amount: numericAmount,
        payment_mode: paymentMode,
        collection_date: collectionDate,
        notes: notesPayload,
        previous_balance: currentOutstanding,
        remaining_balance: remainingBalance,
        created_at: new Date().toISOString(),
      };

      onSuccess(receiptResult);
      setCreatedReceipt(receiptResult);
    } catch (err: any) {
      console.error('Error recording payment collection:', err);
      setError(err.message || 'Failed to record payment collection.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      {isOpen && !createdReceipt && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-border rounded-xl shadow-2xl max-w-lg w-full my-auto overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="p-4 border-b border-border bg-cm-surface flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-emerald-700">
                  price_check
                </span>
                <h3 className="text-sm font-bold text-text-primary">Collect Khata Payment</h3>
              </div>
              <button
                onClick={onClose}
                disabled={isSubmitting}
                className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* Form Body */}
            <form onSubmit={handleCollectPayment} className="p-4 sm:p-5 space-y-4 text-xs">
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
                  <span>{error}</span>
                </div>
              )}

              {/* 1. Customer Selection */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Customer <span className="text-red-500">*</span>
                </label>
                {preselectedCustomerId && selectedCustomer ? (
                  <div className="p-3 bg-light-background border border-border rounded-lg flex items-center justify-between">
                    <div>
                      <div className="font-bold text-sm text-text-primary">{selectedCustomer.name}</div>
                      <div className="text-[11px] text-text-muted">{selectedCustomer.phone || 'No phone'}</div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] uppercase font-bold text-text-muted block">
                        Outstanding Due
                      </span>
                      <span className="font-mono font-black text-sm text-amber-800">
                        ₹{currentOutstanding.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      type="text"
                      value={
                        selectedCustomer
                          ? `${selectedCustomer.name} (Due: ₹${selectedCustomer.outstanding_balance})`
                          : searchQuery
                      }
                      onChange={(e) => {
                        setSelectedCustomerId('');
                        setSearchQuery(e.target.value);
                        setIsCustomerDropdownOpen(true);
                      }}
                      onFocus={() => setIsCustomerDropdownOpen(true)}
                      placeholder="Search customer by name or phone..."
                      className="w-full px-3 py-2 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary focus:border-primary"
                    />
                    {isCustomerDropdownOpen && !selectedCustomerId && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-border rounded-lg shadow-lg max-h-48 overflow-y-auto z-20 divide-y divide-border">
                        {filteredCustomers.length > 0 ? (
                          filteredCustomers.map((cust) => (
                            <button
                              type="button"
                              key={cust.id}
                              onClick={() => {
                                setSelectedCustomerId(cust.id);
                                setIsCustomerDropdownOpen(false);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-zinc-50 flex items-center justify-between transition"
                            >
                              <div>
                                <div className="font-semibold text-xs text-text-primary">
                                  {cust.name}
                                </div>
                                {cust.phone && (
                                  <div className="text-[10px] text-text-muted">{cust.phone}</div>
                                )}
                              </div>
                              <span
                                className={`font-mono text-xs font-bold ${
                                  cust.outstanding_balance > 0 ? 'text-amber-800' : 'text-emerald-700'
                                }`}
                              >
                                ₹{cust.outstanding_balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </span>
                            </button>
                          ))
                        ) : (
                          <div className="p-3 text-center text-text-muted text-[11px]">
                            No matching customer found.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Outstanding Alert Warning if Zero */}
              {selectedCustomer && currentOutstanding <= 0 && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-lg flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px]">check_circle</span>
                  <span>This customer has no pending debt. Outstanding balance is fully settled.</span>
                </div>
              )}

              {/* 2. Amount Input & Quick Chips */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Collection Amount (₹) <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-text-muted">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={currentOutstanding > 0 ? currentOutstanding : undefined}
                    required
                    value={amount}
                    onChange={(e) =>
                      setAmount(e.target.value === '' ? '' : Number(e.target.value))
                    }
                    placeholder="0.00"
                    disabled={isSubmitting || currentOutstanding <= 0}
                    className="w-full pl-7 pr-3 py-2 text-sm font-mono font-bold border border-border rounded-lg focus:ring-1 focus:ring-primary focus:border-primary"
                  />
                </div>

                {/* Quick Selection Chips */}
                {currentOutstanding > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <button
                      type="button"
                      onClick={() => setAmount(currentOutstanding)}
                      className="px-2.5 py-1 text-[11px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-900 rounded-md transition"
                    >
                      Full Balance (₹{currentOutstanding.toFixed(2)})
                    </button>
                    {currentOutstanding > 500 && (
                      <button
                        type="button"
                        onClick={() => setAmount(500)}
                        className="px-2 py-1 text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 text-zinc-700 rounded-md transition"
                      >
                        ₹500
                      </button>
                    )}
                    {currentOutstanding > 1000 && (
                      <button
                        type="button"
                        onClick={() => setAmount(1000)}
                        className="px-2 py-1 text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 text-zinc-700 rounded-md transition"
                      >
                        ₹1,000
                      </button>
                    )}
                    {currentOutstanding > 2000 && (
                      <button
                        type="button"
                        onClick={() => setAmount(2000)}
                        className="px-2 py-1 text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 text-zinc-700 rounded-md transition"
                      >
                        ₹2,000
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* 3. Payment Mode & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-text-primary mb-1">
                    Payment Tender <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                    disabled={isSubmitting}
                    className="w-full px-3 py-2 border border-border rounded-lg text-xs capitalize font-medium focus:ring-1 focus:ring-primary focus:border-primary"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="bank_transfer">Bank Transfer (NEFT/IMPS)</option>
                    <option value="card">Card</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-primary mb-1">
                    Collection Date <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    max={todayIST}
                    value={collectionDate}
                    onChange={(e) => setCollectionDate(e.target.value)}
                    disabled={isSubmitting}
                    className="w-full px-3 py-2 border border-border rounded-lg text-xs focus:ring-1 focus:ring-primary focus:border-primary"
                  />
                </div>
              </div>

              {/* 4. Optional Reference Notes */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Reference / Cheque / Notes (Optional)
                </label>
                <input
                  type="text"
                  value={referenceNotes}
                  onChange={(e) => setReferenceNotes(e.target.value)}
                  placeholder="e.g. UPI Ref #492048, Cheque #00412, Received by Staff"
                  disabled={isSubmitting}
                  className="w-full px-3 py-2 border border-border rounded-lg text-xs focus:ring-1 focus:ring-primary focus:border-primary"
                />
              </div>

              {/* Balance Summary Card */}
              {selectedCustomer && currentOutstanding > 0 && (
                <div className="p-3 bg-zinc-50 border border-border rounded-lg space-y-1.5 text-xs">
                  <div className="flex justify-between text-text-muted">
                    <span>Current Outstanding:</span>
                    <span className="font-mono font-medium">₹{currentOutstanding.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-emerald-800">
                    <span>Payment to Collect:</span>
                    <span className="font-mono">₹{numericAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-text-primary pt-1 border-t border-zinc-200">
                    <span>Remaining Balance:</span>
                    <span className="font-mono text-primary font-extrabold">
                      ₹{remainingBalance.toFixed(2)}
                    </span>
                  </div>
                </div>
              )}

              {/* Confirmation & Actions */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="px-3 py-2 text-xs font-semibold text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmitting ||
                    !selectedCustomerId ||
                    numericAmount <= 0 ||
                    currentOutstanding <= 0 ||
                    numericAmount > currentOutstanding
                  }
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition"
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Recording...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[16px]">price_check</span>
                      <span>Confirm &amp; Collect ₹{numericAmount.toFixed(2)}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Receipt Modal */}
      {createdReceipt && (
        <CollectionReceiptModal
          collection={createdReceipt}
          shopSettings={shopSettings}
          isOpen={true}
          onClose={() => {
            setCreatedReceipt(null);
            onClose();
          }}
        />
      )}
    </>
  );
};
