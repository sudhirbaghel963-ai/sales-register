import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { BillWithDetails } from '../../types';
import { formatPaymentModeUpper } from '../../utils/paymentModeUtils';
import { AnimatedModal } from '../common/Motion';

interface CancelBillModalProps {
  bill: BillWithDetails;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const CancelBillModal: React.FC<CancelBillModalProps> = ({
  bill,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCancelBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setError('Please provide a valid cancellation reason.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const { error: rpcError } = await supabase.rpc('rpc_cancel_bill', {
        p_bill_id: bill.id,
        p_cancellation_reason: trimmedReason,
      });

      if (rpcError) {
        throw new Error(rpcError.message || 'Failed to cancel bill.');
      }

      emitCacheInvalidation('bill_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Bill cancellation error:', err);
      setError(err.message || 'An unexpected error occurred while cancelling the bill.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isUdhaar = bill.payment_mode === 'udhaar';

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
            <div className="flex items-center gap-2 text-danger">
              <span className="material-symbols-outlined text-[20px]">cancel</span>
              <h3 className="text-sm font-bold text-text-primary">Cancel Bill {bill.bill_number}</h3>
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
        <form onSubmit={handleCancelBill} className="p-4 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
              <span>{error}</span>
            </div>
          )}

          {/* Bill summary overview */}
          <div className="p-3 bg-light-background border border-border rounded-lg space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-text-muted">Invoice No:</span>
              <span className="font-semibold text-text-primary font-mono">{bill.bill_number}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Customer:</span>
              <span className="font-semibold text-text-primary">
                {bill.customer ? bill.customer.name : 'Walk-in Customer'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Amount:</span>
              <span className="font-bold text-text-primary">
                ₹{Number(bill.total_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Payment Tender:</span>
              <span className="font-semibold uppercase text-text-primary">{formatPaymentModeUpper(bill.payment_mode)}</span>
            </div>
          </div>

          {/* Credit Specific Warning */}
          {isUdhaar && (
            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-lg flex items-start gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0 text-amber-600">warning</span>
              <div>
                <p className="font-semibold">Credit Ledger Reversal</p>
                <p className="text-[11px] mt-0.5 text-amber-700">
                  This bill was sold on credit. Cancelling will automatically record a credit reversal of{' '}
                  <span className="font-bold">
                    ₹{Number(bill.total_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>{' '}
                  in the customer&apos;s digital ledger.
                </p>
              </div>
            </div>
          )}

          {/* Inventory Stock Restoration Notice */}
          <div className="p-3 bg-blue-50 border border-blue-200 text-blue-800 text-xs rounded-lg flex items-start gap-2">
            <span className="material-symbols-outlined text-[18px] shrink-0 text-blue-600">inventory_2</span>
            <div>
              <p className="font-semibold">Automatic Inventory Restoration</p>
              <p className="text-[11px] mt-0.5 text-blue-700">
                All sold item quantities on this bill will be restored back to product stock and recorded in Inventory Movement History.
              </p>
            </div>
          </div>

          {/* Reason Input */}
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-text-primary">
              Cancellation Reason <span className="text-red-500">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Customer returned items, wrong order entered, billing mistake..."
              className="w-full px-3 py-2 text-xs border border-border rounded-lg focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary resize-none placeholder:text-zinc-400"
              disabled={isSubmitting}
            />
            <p className="text-[10px] text-text-muted">
              This reason will be permanently recorded in the immutable audit log.
            </p>
          </div>

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="px-3 py-2 text-xs font-semibold text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg transition"
            >
              Keep Bill
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !reason.trim()}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Cancelling...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">delete_forever</span>
                  <span>Confirm Cancellation</span>
                </>
              )}
            </button>
          </div>
        </form>
        </>
      )}
    </AnimatedModal>
  );
};
