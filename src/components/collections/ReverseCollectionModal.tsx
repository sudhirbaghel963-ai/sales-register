import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { CollectionRecord } from '../../types';
import { formatPaymentModeUpper } from '../../utils/paymentModeUtils';
import { AnimatedModal } from '../common/Motion';

interface ReverseCollectionModalProps {
  collection: CollectionRecord;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const ReverseCollectionModal: React.FC<ReverseCollectionModalProps> = ({
  collection,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleReverseCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setError('An explicit reversal reason must be provided for auditing.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const { error: rpcError } = await supabase.rpc('rpc_reverse_collection', {
        p_target_ledger_id: collection.id,
        p_reversal_reason: trimmedReason,
      });

      if (rpcError) {
        throw new Error(rpcError.message || 'Failed to reverse payment collection.');
      }

      emitCacheInvalidation('collection_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Error reversing collection:', err);
      setError(err.message || 'Failed to reverse payment collection.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const receiptNumber = `REC-${collection.id.slice(0, 8).toUpperCase()}`;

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
              <span className="material-symbols-outlined text-[20px]">undo</span>
              <h3 className="text-sm font-bold text-text-primary">Reverse Collection Voucher</h3>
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
        <form onSubmit={handleReverseCollection} className="p-4 space-y-4 text-xs">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
              <span>{error}</span>
            </div>
          )}

          {/* Collection Metadata Summary */}
          <div className="p-3 bg-light-background border border-border rounded-lg space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-text-muted">Voucher ID:</span>
              <span className="font-semibold text-text-primary font-mono">{receiptNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Customer:</span>
              <span className="font-semibold text-text-primary">
                {collection.customer?.name || 'Customer'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Collection Amount:</span>
              <span className="font-bold text-emerald-800 font-mono">
                ₹{Number(collection.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Tender Mode:</span>
              <span className="font-semibold uppercase text-text-primary">{formatPaymentModeUpper(collection.payment_mode)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Collected Date:</span>
              <span>{new Date(collection.entry_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
            </div>
          </div>

          {/* Warning Banner */}
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-lg flex items-start gap-2">
            <span className="material-symbols-outlined text-[18px] shrink-0 text-amber-700">warning</span>
            <div>
              <p className="font-bold">Debt Balance Restoration</p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Reversing this collection will automatically restore{' '}
                <span className="font-bold">
                  ₹{Number(collection.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>{' '}
                to the customer&apos;s pending balance. An immutable record will be stored in `collection_audit_logs`.
              </p>
            </div>
          </div>

          {/* Reason Input */}
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-text-primary">
              Reversal Reason <span className="text-red-500">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Cheque bounced, duplicate payment entry, incorrect customer selected..."
              className="w-full px-3 py-2 text-xs border border-border rounded-lg focus:ring-1 focus:ring-primary focus:border-primary resize-none"
              disabled={isSubmitting}
            />
          </div>

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="px-3 py-2 text-xs font-semibold text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg transition"
            >
              Keep Collection
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !reason.trim()}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Reversing...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">undo</span>
                  <span>Confirm Reversal</span>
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
