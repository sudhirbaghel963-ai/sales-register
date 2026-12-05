import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { Product, SupportedUnit } from '../../types';
import { SUPPORTED_UNITS } from '../../types';
import { createIdempotencyKey, formatStockQty } from '../../utils/inventoryUtils';
import { AnimatedModal } from '../common/Motion';

interface ProductModalProps {
  isOpen: boolean;
  productToEdit?: Product | null;
  existingProducts: Product[];
  onClose: () => void;
  onSuccess: () => void;
}

export const ProductModal: React.FC<ProductModalProps> = ({
  isOpen,
  productToEdit,
  existingProducts,
  onClose,
  onSuccess,
}) => {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<SupportedUnit>('Piece');
  const [barcode, setBarcode] = useState('');
  const [minStockAlert, setMinStockAlert] = useState('0');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [openingStock, setOpeningStock] = useState('0');
  const [openingSupplier, setOpeningSupplier] = useState('');
  const [openingNotes, setOpeningNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const createKeyRef = useRef<string | null>(null);

  useEffect(() => {
    createKeyRef.current = null;
    if (productToEdit) {
      setName(productToEdit.name);
      setUnit((productToEdit.default_unit as SupportedUnit) || 'Piece');
      setBarcode(productToEdit.barcode || '');
      setMinStockAlert(String(productToEdit.min_stock_alert ?? 0));
      setPurchasePrice(
        productToEdit.purchase_price !== null && productToEdit.purchase_price !== undefined
          ? String(productToEdit.purchase_price)
          : ''
      );
      setSellingPrice(
        productToEdit.selling_price !== null && productToEdit.selling_price !== undefined
          ? String(productToEdit.selling_price)
          : ''
      );
      setOpeningStock('0');
      setOpeningSupplier('');
      setOpeningNotes('');
    } else {
      setName('');
      setUnit('Piece');
      setBarcode('');
      setMinStockAlert('0');
      setPurchasePrice('');
      setSellingPrice('');
      setOpeningStock('0');
      setOpeningSupplier('');
      setOpeningNotes('');
    }
    setError(null);
  }, [productToEdit, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Product name is required.');
      return;
    }

    const parsedMinAlert = minStockAlert.trim() === '' ? 0 : Number(minStockAlert);
    if (!Number.isFinite(parsedMinAlert) || parsedMinAlert < 0) {
      setError('Minimum stock alert level must be zero or positive.');
      return;
    }

    const parsedPurchase =
      purchasePrice.trim() === '' ? null : Number(purchasePrice);
    if (parsedPurchase !== null && (!Number.isFinite(parsedPurchase) || parsedPurchase < 0)) {
      setError('Purchase price cannot be negative.');
      return;
    }

    const parsedSelling =
      sellingPrice.trim() === '' ? null : Number(sellingPrice);
    if (parsedSelling !== null && (!Number.isFinite(parsedSelling) || parsedSelling < 0)) {
      setError('Selling price cannot be negative.');
      return;
    }

    const parsedOpening = openingStock.trim() === '' ? 0 : Number(openingStock);
    if (!productToEdit && (!Number.isFinite(parsedOpening) || parsedOpening < 0)) {
      setError('Opening stock cannot be negative.');
      return;
    }

    // Check case-insensitive duplicate name
    const isDuplicate = existingProducts.some(
      (p) =>
        p.name.trim().toLowerCase() === trimmedName.toLowerCase() &&
        p.id !== productToEdit?.id
    );

    if (isDuplicate) {
      setError(`A product with the name "${trimmedName}" already exists.`);
      return;
    }

    try {
      setIsSubmitting(true);

      if (productToEdit) {
        // Edit product metadata only (stock updates strictly via Stock Inward / Adjustment RPCs)
        const { error: updateErr } = await supabase
          .from('products')
          .update({
            name: trimmedName,
            default_unit: unit,
            barcode: barcode.trim() || null,
            min_stock_alert: Math.round(parsedMinAlert * 1000) / 1000,
            purchase_price: parsedPurchase !== null ? Math.round(parsedPurchase * 100) / 100 : null,
            selling_price: parsedSelling !== null ? Math.round(parsedSelling * 100) / 100 : null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', productToEdit.id);

        if (updateErr) throw updateErr;
      } else {
        if (!createKeyRef.current) {
          createKeyRef.current = createIdempotencyKey('prod');
        }

        const { error: rpcErr } = await supabase.rpc('rpc_inventory_create_product', {
          p_name: trimmedName,
          p_default_unit: unit,
          p_barcode: barcode.trim() || null,
          p_min_stock_alert: Math.round(parsedMinAlert * 1000) / 1000,
          p_purchase_price: parsedPurchase !== null ? Math.round(parsedPurchase * 100) / 100 : null,
          p_selling_price: parsedSelling !== null ? Math.round(parsedSelling * 100) / 100 : null,
          p_opening_stock: Math.round(parsedOpening * 1000) / 1000,
          p_supplier_name: openingSupplier.trim() || null,
          p_notes: openingNotes.trim() || null,
          p_idempotency_key: createKeyRef.current,
        });

        if (rpcErr) throw rpcErr;
      }

      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Error saving product:', err);
      setError(err.message || 'Failed to save product. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isSubmitting}
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-lg w-full my-auto overflow-hidden"
    >
      {(requestClose) => (
        <>
          <div className="p-4 border-b border-border flex items-center justify-between bg-light-background">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-xl">
                {productToEdit ? 'edit_square' : 'add_box'}
              </span>
              <h2 className="text-sm font-bold text-text-primary">
                {productToEdit ? 'Edit Product & Inventory Settings' : 'Add New Product'}
              </h2>
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto text-xs">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-[16px]">error</span>
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-text-primary mb-1">
              Product Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Copper Wire 1.5mm, PVC Pipe 1 inch..."
              className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">
                Unit <span className="text-red-500">*</span>
              </label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as SupportedUnit)}
                className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition font-medium"
              >
                {SUPPORTED_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">
                Minimum Stock Alert Level
              </label>
              <input
                type="number"
                step="0.001"
                min="0"
                value={minStockAlert}
                onChange={(e) => setMinStockAlert(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary font-mono transition"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">
                Purchase Price (Optional ₹)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                placeholder="e.g. 120.00"
                className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary font-mono transition"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-text-primary mb-1">
                Default Selling Price (Optional ₹)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="e.g. 150.00"
                className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary font-mono transition"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-text-primary mb-1">
              Barcode / SKU (Optional)
            </label>
            <input
              type="text"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="e.g. 890123456789"
              className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
            />
          </div>

          {productToEdit ? (
            <div className="p-3 rounded-lg bg-light-background border border-border flex items-center justify-between">
              <span className="text-text-muted font-medium">Current Available Stock:</span>
              <span className="font-mono font-bold text-text-primary">
                {formatStockQty(productToEdit.available_stock ?? 0)} {productToEdit.default_unit}
              </span>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-light-background border border-border space-y-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                Opening Stock (Optional)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-text-primary mb-1">
                    Initial Quantity ({unit})
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={openingStock}
                    onChange={(e) => setOpeningStock(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-white font-mono focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-text-primary mb-1">
                    Supplier Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={openingSupplier}
                    onChange={(e) => setOpeningSupplier(e.target.value)}
                    placeholder="e.g. Bharat Distributors"
                    className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-white focus:ring-1 focus:ring-primary"
                  />
                </div>
              </div>
              {Number(openingStock) > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-text-primary mb-1">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={openingNotes}
                    onChange={(e) => setOpeningNotes(e.target.value)}
                    placeholder="Opening inventory note..."
                    className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-white focus:ring-1 focus:ring-primary"
                  />
                </div>
              )}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="px-4 py-2 border border-border text-xs font-semibold rounded-lg hover:bg-zinc-100 transition text-text-muted hover:text-text-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 bg-primary hover:bg-primary-hover active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">save</span>
                  <span>{productToEdit ? 'Update Product' : 'Save Product'}</span>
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
