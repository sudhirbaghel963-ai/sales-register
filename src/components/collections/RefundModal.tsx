import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { CustomerWithStats, PaymentMode } from '../../types';
import { AnimatedModal } from '../common/Motion';

interface RefundModalProps {
  customer: CustomerWithStats;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const RefundModal: React.FC<RefundModalProps> = ({
  customer,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [amount, setAmount] = useState<number | ''>('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash');
  const [refundReason, setRefundReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  // Maximum refundable amount is the advance credit balance (when balance < 0)
  const isAdvanceEligible = customer.outstanding_balance < 0;
  const maxRefundable = isAdvanceEligible ? Math.abs(customer.outstanding_balance) : 0;
  const numericAmount = typeof amount === 'number' ? amount : 0;

  const handleIssueRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isAdvanceEligible) {
      setError('According to accounting rules, refunds can only be issued against advance credit balances (negative balance).');
      return;
    }

    if (!numericAmount || numericAmount <= 0) {
      setError('Refund amount must be strictly greater than zero.');
      return;
    }

    if (numericAmount > maxRefundable) {
      setError(`Refund amount (₹${numericAmount.toFixed(2)}) exceeds available customer advance balance (₹${maxRefundable.toFixed(2)}).`);
      return;
    }

    const trimmedReason = refundReason.trim();
    if (!trimmedReason) {
      setError('An explicit reason must be provided to issue a refund.');
      return;
    }

    try {
      setIsSubmitting(true);

      const { error: rpcErr } = await supabase.rpc('rpc_record_refund', {
        p_customer_id: customer.id,
        p_amount: numericAmount,
        p_payment_mode: paymentMode,
        p_refund_date: todayIST,
        p_linked_bill_id: null,
        p_refund_reason: trimmedReason,
      });

      if (rpcErr) {
        throw new Error(rpcErr.message || 'Failed to record refund.');
      }

      emitCacheInvalidation('collection_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Error recording refund:', err);
      setError(err.message || 'Failed to record refund.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isSubmitting}
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-md w-full my-auto overflow-hidden"
    >
      {(requestClose) => (
        <>
          {/* Header */}
          <div className="p-4 border-b border-border bg-cm-surface flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] text-amber-700">currency_exchange</span>
              <h3 className="text-sm font-bold text-text-primary">Issue Customer Refund</h3>
            </div>
            <button
              onClick={requestClose}
              disabled={isSubmitting}
              className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

        {/* Body */}
        <form onSubmit={handleIssueRefund} className="p-4 space-y-4 text-xs">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
              <span>{error}</span>
            </div>
          )}

          {/* Customer & Advance Balance Info */}
          <div className="p-3 bg-light-background border border-border rounded-lg space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-text-muted">Customer:</span>
              <span className="font-semibold text-text-primary">{customer.name}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Current Ledger Balance:</span>
              <span className={`font-mono font-bold ${customer.outstanding_balance < 0 ? 'text-blue-700' : 'text-amber-800'}`}>
                {customer.outstanding_balance < 0
                  ? `₹${Math.abs(customer.outstanding_balance).toFixed(2)} (Advance Available)`
                  : `₹${customer.outstanding_balance.toFixed(2)} (Debt)`}
              </span>
            </div>
          </div>

          {!isAdvanceEligible ? (
            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <span className="material-symbols-outlined text-[16px] text-amber-700">info</span>
                <span>Refund Eligibility Notice</span>
              </div>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                Under the accounting rules in `rpc_record_refund`, cash/bank refunds can only be issued when a customer has an **advance credit balance** (overpayment). This customer currently has no excess advance.
              </p>
            </div>
          ) : (
            <>
              {/* Refund Amount */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Refund Amount (₹) <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-text-muted">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={maxRefundable}
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="0.00"
                    disabled={isSubmitting}
                    className="w-full pl-7 pr-3 py-2 text-sm font-mono font-bold border border-border rounded-lg focus:ring-1 focus:ring-primary focus:border-primary"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setAmount(maxRefundable)}
                  className="mt-1.5 text-[10px] text-primary font-semibold hover:underline"
                >
                  Refund Full Advance (₹{maxRefundable.toFixed(2)})
                </button>
              </div>

              {/* Payment Mode */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Payout Tender <span className="text-red-500">*</span>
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
                  <option value="cheque">Cheque</option>
                </select>
              </div>

              {/* Refund Reason */}
              <div>
                <label className="block text-xs font-semibold text-text-primary mb-1">
                  Reason for Refund <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g. Returned advance deposit, order cancelled by mutual agreement..."
                  disabled={isSubmitting}
                  className="w-full px-3 py-2 border border-border rounded-lg text-xs resize-none focus:ring-1 focus:ring-primary focus:border-primary"
                />
              </div>
            </>
          )}

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="px-3 py-2 text-xs font-semibold text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg transition"
            >
              Cancel
            </button>
            {isAdvanceEligible && (
              <button
                type="submit"
                disabled={isSubmitting || numericAmount <= 0 || numericAmount > maxRefundable || !refundReason.trim()}
                className="px-4 py-2 bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    <span>Processing...</span>
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[16px]">currency_exchange</span>
                    <span>Issue Refund of ₹{numericAmount.toFixed(2)}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </form>
        </>
      )}
    </AnimatedModal>
  );
};
