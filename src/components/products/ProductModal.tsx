import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { Product, SupportedUnit } from '../../types';
import { SUPPORTED_UNITS } from '../../types';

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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (productToEdit) {
      setName(productToEdit.name);
      setUnit((productToEdit.default_unit as SupportedUnit) || 'Piece');
      setBarcode(productToEdit.barcode || '');
    } else {
      setName('');
      setUnit('Piece');
      setBarcode('');
    }
    setError(null);
  }, [productToEdit, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Product name is required.');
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
        // Edit existing product (Preserves UUID)
        const { error: updateErr } = await supabase
          .from('products')
          .update({
            name: trimmedName,
            default_unit: unit,
            barcode: barcode.trim() || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', productToEdit.id);

        if (updateErr) throw updateErr;
      } else {
        // Create new product
        const { error: insertErr } = await supabase
          .from('products')
          .insert({
            name: trimmedName,
            default_unit: unit,
            barcode: barcode.trim() || null,
            is_active: true,
          });

        if (insertErr) throw insertErr;
      }

      emitCacheInvalidation('product_mutated');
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
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="p-4 border-b border-border flex items-center justify-between bg-light-background">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-xl">
              {productToEdit ? 'edit_square' : 'add_box'}
            </span>
            <h2 className="text-sm font-bold text-text-primary">
              {productToEdit ? 'Edit Product' : 'Add New Product'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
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
              placeholder="e.g. Copper Wire 1.5mm, LED Tube Light..."
              className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-text-primary mb-1">
              Default Measurement Unit <span className="text-red-500">*</span>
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
            <p className="text-[11px] text-text-muted mt-1">
              Price and quantity will be entered manually during POS billing.
            </p>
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

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
            <button
              type="button"
              onClick={onClose}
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
      </div>
    </div>
  );
};
