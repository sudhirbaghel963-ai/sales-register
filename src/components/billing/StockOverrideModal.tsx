import React, { useState } from 'react';
import type { InsufficientStockItem } from '../../types';
import { formatStockQty } from '../../utils/inventoryUtils';
import { AnimatedModal } from '../common/Motion';

interface StockOverrideModalProps {
  isOpen: boolean;
  warningMessage: string;
  shortageItems: InsufficientStockItem[];
  isSubmitting: boolean;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirmOverride: (overrideReason: string) => void;
}

export const StockOverrideModal: React.FC<StockOverrideModalProps> = ({
  isOpen,
  warningMessage,
  shortageItems,
  isSubmitting,
  confirmLabel = 'Authorize Override & Complete Sale',
  onCancel,
  onConfirmOverride,
}) => {
  const [reason, setReason] = useState('');

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onCancel}
      closeOnBackdrop={!isSubmitting}
      zIndexClass="z-60"
      backdropClassName="bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      panelClassName="bg-white border border-amber-300 rounded-xl shadow-2xl max-w-lg w-full overflow-hidden"
    >
      {(requestClose) => (
        <>
          {/* Header */}
          <div className="p-4 border-b border-amber-200 bg-amber-50 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-900">
              <span className="material-symbols-outlined text-[22px] text-amber-600">warning</span>
              <h3 className="text-sm font-bold">Insufficient Stock — Authorized Override</h3>
            </div>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={requestClose}
              className="p-1 text-amber-800 hover:bg-amber-100 rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 text-xs">
          <p className="text-sm font-semibold text-text-primary leading-relaxed">
            {warningMessage}
          </p>

          {shortageItems.length > 0 && (
            <div className="border border-border rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-light-background border-b border-border text-[10px] font-bold uppercase tracking-wider text-text-muted">
                    <th className="py-2 px-3">Product</th>
                    <th className="py-2 px-2 text-right">Available</th>
                    <th className="py-2 px-2 text-right">Requested</th>
                    <th className="py-2 px-3 text-right text-red-700">Shortage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono">
                  {shortageItems.map((item, idx) => (
                    <tr key={`${item.product_name}-${idx}`}>
                      <td className="py-2 px-3 font-sans font-semibold text-text-primary">
                        {item.product_name}
                      </td>
                      <td className="py-2 px-2 text-right text-text-secondary">
                        {formatStockQty(item.available)} {item.unit}
                      </td>
                      <td className="py-2 px-2 text-right font-bold text-text-primary">
                        {formatStockQty(item.requested)} {item.unit}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-red-600">
                        -{formatStockQty(item.shortage)} {item.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-text-primary mb-1">
              Override Reason (Recorded in Audit Trail)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. New stock arrived physically but entry pending"
              className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
            />
          </div>

          <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-800 flex items-start gap-2">
            <span className="material-symbols-outlined text-[16px] text-red-600 shrink-0">inventory</span>
            <span>
              Confirming this override will deduct the full billed quantity, allow stock to become negative, and log an immutable override entry in Inventory Movement History.
            </span>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={requestClose}
              className="px-3.5 py-2 border border-border rounded-lg text-xs font-semibold text-text-secondary hover:bg-zinc-100 transition"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onConfirmOverride(reason.trim() || 'Authorized insufficient-stock override')}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
            >
              {isSubmitting ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  <span>Authorizing...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">verified_user</span>
                  <span>{confirmLabel}</span>
                </>
              )}
            </button>
          </div>
        </div>
        </>
      )}
    </AnimatedModal>
  );
};
