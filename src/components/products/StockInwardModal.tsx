import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { Product } from '../../types';
import { createIdempotencyKey, formatStockQty } from '../../utils/inventoryUtils';
import { AnimatedModal } from '../common/Motion';

interface StockInwardModalProps {
  isOpen: boolean;
  products: Product[];
  preselectedProduct?: Product | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const StockInwardModal: React.FC<StockInwardModalProps> = ({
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
  const [quantity, setQuantity] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [movementDate, setMovementDate] = useState(todayIST);
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      idempotencyKeyRef.current = null;
      setProductId(preselectedProduct?.id || products[0]?.id || '');
      setQuantity('');
      setPurchasePrice(
        preselectedProduct?.purchase_price !== null && preselectedProduct?.purchase_price !== undefined
          ? String(preselectedProduct.purchase_price)
          : ''
      );
      setSupplierName('');
      setMovementDate(todayIST);
      setNotes('');
      setError(null);
    }
  }, [isOpen, preselectedProduct, products, todayIST]);

  const selectedProduct = products.find((p) => p.id === productId);
  const parsedQty = Number(quantity) || 0;
  const currentStock = Number(selectedProduct?.available_stock ?? 0);
  const projectedStock = Math.round((currentStock + parsedQty) * 1000) / 1000;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!productId) {
      setError('Please select a product.');
      return;
    }

    const qtyNum = Number(quantity);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setError('Quantity received must be greater than zero.');
      return;
    }

    const priceNum = purchasePrice.trim() === '' ? null : Number(purchasePrice);
    if (priceNum !== null && (!Number.isFinite(priceNum) || priceNum < 0)) {
      setError('Purchase price cannot be negative.');
      return;
    }

    if (movementDate > todayIST) {
      setError(`Future-dated stock inward is not allowed (Max: ${todayIST}).`);
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createIdempotencyKey('stockin');
    }

    try {
      setIsSubmitting(true);

      const { error: rpcErr } = await supabase.rpc('rpc_inventory_stock_in', {
        p_product_id: productId,
        p_quantity: Math.round(qtyNum * 1000) / 1000,
        p_purchase_price: priceNum !== null ? Math.round(priceNum * 100) / 100 : null,
        p_supplier_name: supplierName.trim() || null,
        p_movement_date: movementDate,
        p_notes: notes.trim() || null,
        p_idempotency_key: idempotencyKeyRef.current,
      });

      if (rpcErr) throw rpcErr;

      idempotencyKeyRef.current = null;
      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Stock inward error:', err);
      setError(err.message || 'Failed to record stock inward.');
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
              <span className="material-symbols-outlined text-emerald-600 text-xl">add_shopping_cart</span>
              <div>
                <h2 className="text-sm font-bold text-text-primary">Add Stock (Stock Inward)</h2>
                <p className="text-[11px] text-text-muted">Record newly received inventory &amp; supplier batch</p>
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
                const nextId = e.target.value;
                setProductId(nextId);
                const nextProd = products.find((p) => p.id === nextId);
                if (nextProd?.purchase_price !== null && nextProd?.purchase_price !== undefined) {
                  setPurchasePrice(String(nextProd.purchase_price));
                } else {
                  setPurchasePrice('');
                }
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

          {selectedProduct && (
            <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-800 block">
                  Current Stock
                </span>
                <span className="font-mono font-bold text-sm text-text-primary">
                  {formatStockQty(currentStock)} {selectedProduct.default_unit}
                </span>
              </div>
              <span className="material-symbols-outlined text-emerald-600">arrow_forward</span>
              <div className="text-right">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-800 block">
                  After Stock In
                </span>
                <span className="font-mono font-extrabold text-sm text-emerald-700">
                  {formatStockQty(projectedStock)} {selectedProduct.default_unit}
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-text-primary mb-1">
                Quantity Received <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                step="0.001"
                min="0.001"
                required
                autoFocus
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
                Purchase Price (Optional ₹)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                placeholder="Per unit cost"
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-text-primary mb-1">
                Supplier Name (Optional)
              </label>
              <input
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="e.g. Shree Traders"
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block font-bold text-text-primary mb-1">
                Receipt Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                max={todayIST}
                value={movementDate}
                onChange={(e) => setMovementDate(e.target.value)}
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-text-primary mb-1">Notes (Optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Invoice #INV-442, Batch A"
              className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
            />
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
              disabled={isSubmitting || products.length === 0}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
            >
              {isSubmitting ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  <span>Recording...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">check_circle</span>
                  <span>Save Stock Inward</span>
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
