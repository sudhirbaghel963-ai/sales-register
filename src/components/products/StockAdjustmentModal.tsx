import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { Product } from '../../types';
import { createIdempotencyKey, formatStockQty } from '../../utils/inventoryUtils';
import { AnimatedModal } from '../common/Motion';

interface StockAdjustmentModalProps {
  isOpen: boolean;
  products: Product[];
  preselectedProduct?: Product | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const StockAdjustmentModal: React.FC<StockAdjustmentModalProps> = ({
  isOpen,
  products,
  preselectedProduct,
  onClose,
  onSuccess,
}) => {
  const todayIST = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const [productId, setProductId] = useState('');
  const [direction, setDirection] = useState<'add' | 'deduct'>('add');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [adjustmentDate, setAdjustmentDate] = useState(todayIST);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      idempotencyKeyRef.current = null;
      setProductId(preselectedProduct?.id || products[0]?.id || '');
      setDirection('add');
      setQuantity('');
      setReason('');
      setAdjustmentDate(todayIST);
      setError(null);
    }
  }, [isOpen, preselectedProduct, products, todayIST]);

  const selectedProduct = products.find((p) => p.id === productId);
  const parsedQty = Number(quantity) || 0;
  const signedDelta = direction === 'add' ? parsedQty : -parsedQty;
  const currentStock = Number(selectedProduct?.available_stock ?? 0);
  const projectedStock = Math.round((currentStock + signedDelta) * 1000) / 1000;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!productId) {
      setError('Please select a product.');
      return;
    }

    const qtyNum = Number(quantity);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setError('Adjustment quantity must be greater than zero.');
      return;
    }

    if (!reason.trim()) {
      setError('A clear reason is required for manual stock adjustments.');
      return;
    }

    if (adjustmentDate > todayIST) {
      setError(`Future-dated adjustments are not allowed (Max: ${todayIST}).`);
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createIdempotencyKey('adj');
    }

    const signedAdjustment =
      direction === 'add'
        ? Math.round(qtyNum * 1000) / 1000
        : -Math.round(qtyNum * 1000) / 1000;

    try {
      setIsSubmitting(true);

      const { error: rpcErr } = await supabase.rpc('rpc_inventory_adjust_stock', {
        p_product_id: productId,
        p_adjustment_qty: signedAdjustment,
        p_reason: reason.trim(),
        p_adjustment_date: adjustmentDate,
        p_idempotency_key: idempotencyKeyRef.current,
      });

      if (rpcErr) throw rpcErr;

      idempotencyKeyRef.current = null;
      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Stock adjustment error:', err);
      setError(err.message || 'Failed to adjust stock.');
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
          <div className="p-4 border-b border-border bg-light-background flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-purple-700 text-xl">tune</span>
              <div>
                <h2 className="text-sm font-bold text-text-primary">Manual Stock Adjustment</h2>
                <p className="text-[11px] text-text-muted">Reconcile physical count, damage, or shrinkage</p>
              </div>
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-[16px]">error</span>
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block font-bold text-text-primary mb-1">
              Product <span className="text-red-500">*</span>
            </label>
            <select
              required
              value={productId}
              onChange={(e) => {
                idempotencyKeyRef.current = null;
                setProductId(e.target.value);
              }}
              className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-medium"
            >
              <option value="" disabled>
                Select product...
              </option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatStockQty(p.available_stock ?? 0)} {p.default_unit})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                idempotencyKeyRef.current = null;
                setDirection('add');
              }}
              className={`py-2 px-3 rounded-lg border font-bold flex items-center justify-center gap-1.5 transition ${
                direction === 'add'
                  ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                  : 'bg-light-background border-border text-text-secondary hover:bg-white'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">add_circle</span>
              <span>Increase Stock (+)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                idempotencyKeyRef.current = null;
                setDirection('deduct');
              }}
              className={`py-2 px-3 rounded-lg border font-bold flex items-center justify-center gap-1.5 transition ${
                direction === 'deduct'
                  ? 'bg-red-50 border-red-500 text-red-800'
                  : 'bg-light-background border-border text-text-secondary hover:bg-white'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">remove_circle</span>
              <span>Deduct Stock (-)</span>
            </button>
          </div>

          {selectedProduct && (
            <div className="p-3 rounded-lg bg-light-background border border-border flex items-center justify-between">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block">
                  Current Stock
                </span>
                <span className="font-mono font-bold text-sm text-text-primary">
                  {formatStockQty(currentStock)} {selectedProduct.default_unit}
                </span>
              </div>
              <span className="material-symbols-outlined text-text-muted">arrow_forward</span>
              <div className="text-right">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block">
                  New Stock
                </span>
                <span
                  className={`font-mono font-extrabold text-sm ${
                    projectedStock < 0 ? 'text-red-700' : 'text-text-primary'
                  }`}
                >
                  {formatStockQty(projectedStock)} {selectedProduct.default_unit}
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-text-primary mb-1">
                Adjustment Quantity <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                step="0.001"
                min="0.001"
                required
                value={quantity}
                onChange={(e) => {
                  idempotencyKeyRef.current = null;
                  setQuantity(e.target.value);
                }}
                placeholder={`In ${selectedProduct?.default_unit || 'Units'}`}
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono font-bold"
              />
            </div>

            <div>
              <label className="block font-bold text-text-primary mb-1">
                Adjustment Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                max={todayIST}
                value={adjustmentDate}
                onChange={(e) => setAdjustmentDate(e.target.value)}
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-text-primary mb-1">
              Adjustment Reason <span className="text-red-500">*</span>
            </label>
            <textarea
              required
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Physical audit count mismatch, damaged units removed..."
              className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary resize-none"
            />
            <p className="text-[10px] text-text-muted mt-1">
              Recorded permanently in immutable Inventory Movement History.
            </p>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="px-4 py-2 border border-border rounded-lg font-semibold text-text-muted hover:bg-zinc-100 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !reason.trim()}
              className="px-4 py-2 bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
            >
              {isSubmitting ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  <span>Adjusting...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">save</span>
                  <span>Confirm Adjustment</span>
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
