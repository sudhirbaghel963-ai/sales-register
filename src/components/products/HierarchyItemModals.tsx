import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { MainProduct, Product, SubProduct, SupportedUnit } from '../../types';
import { SUPPORTED_UNITS } from '../../types';
import {
  createIdempotencyKey,
  formatStockQty,
  generateVariantSkuCandidate,
} from '../../utils/inventoryUtils';
import { AnimatedModal } from '../common/Motion';

interface MainProductModalProps {
  isOpen: boolean;
  mainProduct?: MainProduct | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const MainProductFormModal: React.FC<MainProductModalProps> = ({
  isOpen,
  mainProduct,
  onClose,
  onSuccess,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(mainProduct?.name || '');
      setDescription(mainProduct?.description || '');
      setError(null);
    }
  }, [isOpen, mainProduct]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Main product name is required.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);
      const { error: rpcErr } = await supabase.rpc('rpc_inventory_save_main_product', {
        p_id: mainProduct?.id || null,
        p_name: name.trim(),
        p_description: description.trim() || null,
      });
      if (rpcErr) throw rpcErr;

      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to save main product.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isSubmitting}
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden"
    >
      {(requestClose) => (
        <>
          <div className="p-4 border-b border-border bg-light-background flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-xl">category</span>
              <h2 className="text-sm font-bold text-text-primary">
                {mainProduct ? 'Edit Main Product' : 'Add Main Product'}
              </h2>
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
                Main Product Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Wire, Switches, Ceiling Fans..."
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block font-bold text-text-primary mb-1">
                Description (Optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Category notes..."
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="pt-2 flex justify-end gap-2 border-t border-border">
              <button
                type="button"
                onClick={requestClose}
                disabled={isSubmitting}
                className="px-4 py-2 border border-border rounded-lg font-semibold text-text-muted hover:bg-zinc-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 bg-primary hover:bg-primary-hover disabled:opacity-50 text-white font-bold rounded-lg"
              >
                {isSubmitting ? 'Saving...' : mainProduct ? 'Save Changes' : 'Create Main Product'}
              </button>
            </div>
          </form>
        </>
      )}
    </AnimatedModal>
  );
};

interface SubProductModalProps {
  isOpen: boolean;
  mainProducts: MainProduct[];
  initialMainProductId?: string;
  subProduct?: SubProduct | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const SubProductFormModal: React.FC<SubProductModalProps> = ({
  isOpen,
  mainProducts,
  initialMainProductId,
  subProduct,
  onClose,
  onSuccess,
}) => {
  const [mainMode, setMainMode] = useState<'existing' | 'new'>('existing');
  const [mainProductId, setMainProductId] = useState('');
  const [newMainName, setNewMainName] = useState('');
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      const hasExisting = mainProducts.length > 0;
      setMainMode(subProduct || hasExisting ? 'existing' : 'new');
      setMainProductId(subProduct?.main_product_id || initialMainProductId || mainProducts[0]?.id || '');
      setNewMainName('');
      setName(subProduct?.name || '');
      setError(null);
    }
  }, [isOpen, subProduct, initialMainProductId, mainProducts]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Sub-product / Brand name is required.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError(null);

      let resolvedMainId = mainProductId;
      if (!subProduct && mainMode === 'new') {
        if (!newMainName.trim()) {
          setError('New Main Product name is required.');
          setIsSubmitting(false);
          return;
        }
        const { data: createdMainId, error: mainErr } = await supabase.rpc(
          'rpc_inventory_save_main_product',
          {
            p_id: null,
            p_name: newMainName.trim(),
            p_description: null,
          }
        );
        if (mainErr) throw mainErr;
        resolvedMainId = createdMainId as string;
      }

      if (!resolvedMainId) {
        setError('Parent main product is required.');
        setIsSubmitting(false);
        return;
      }

      const { error: rpcErr } = await supabase.rpc('rpc_inventory_save_sub_product', {
        p_id: subProduct?.id || null,
        p_main_product_id: resolvedMainId,
        p_name: name.trim(),
      });
      if (rpcErr) throw rpcErr;

      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to save sub-product.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isSubmitting}
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden"
    >
      {(requestClose) => (
        <>
          <div className="p-4 border-b border-border bg-light-background flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-xl">branding_watermark</span>
              <h2 className="text-sm font-bold text-text-primary">
                {subProduct ? 'Edit Sub-Product / Brand' : 'Add Sub-Product / Brand'}
              </h2>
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

            {!subProduct && mainProducts.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMainMode('existing')}
                  className={`py-1.5 px-2.5 rounded-lg border font-bold text-[11px] transition ${
                    mainMode === 'existing'
                      ? 'bg-primary/10 border-primary text-primary'
                      : 'bg-light-background border-border text-text-secondary'
                  }`}
                >
                  Existing Main Product
                </button>
                <button
                  type="button"
                  onClick={() => setMainMode('new')}
                  className={`py-1.5 px-2.5 rounded-lg border font-bold text-[11px] transition ${
                    mainMode === 'new'
                      ? 'bg-primary/10 border-primary text-primary'
                      : 'bg-light-background border-border text-text-secondary'
                  }`}
                >
                  + New Main Product
                </button>
              </div>
            )}

            {!subProduct && mainMode === 'new' ? (
              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Main Product Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newMainName}
                  onChange={(e) => setNewMainName(e.target.value)}
                  placeholder="e.g. Wire, Switches, Ceiling Fans..."
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-semibold"
                />
              </div>
            ) : (
              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Main Product <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  disabled={Boolean(subProduct)}
                  value={mainProductId}
                  onChange={(e) => setMainProductId(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background disabled:opacity-70 focus:bg-white focus:ring-1 focus:ring-primary font-semibold"
                >
                  <option value="" disabled>
                    Select Main Product...
                  </option>
                  {mainProducts.map((mp) => (
                    <option key={mp.id} value={mp.id}>
                      {mp.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block font-bold text-text-primary mb-1">
                Sub-Product / Brand Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ligend Wire, Polycab..."
                className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="pt-2 flex justify-end gap-2 border-t border-border">
              <button
                type="button"
                onClick={requestClose}
                disabled={isSubmitting}
                className="px-4 py-2 border border-border rounded-lg font-semibold text-text-muted hover:bg-zinc-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 bg-primary hover:bg-primary-hover disabled:opacity-50 text-white font-bold rounded-lg"
              >
                {isSubmitting ? 'Saving...' : subProduct ? 'Save Changes' : 'Add Sub-Product'}
              </button>
            </div>
          </form>
        </>
      )}
    </AnimatedModal>
  );
};

interface VariantFormModalProps {
  isOpen: boolean;
  mainProducts: MainProduct[];
  subProducts: SubProduct[];
  initialMainProductId?: string;
  initialSubProductId?: string;
  variantToEdit?: Product | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const VariantFormModal: React.FC<VariantFormModalProps> = ({
  isOpen,
  mainProducts,
  subProducts,
  initialMainProductId,
  initialSubProductId,
  variantToEdit,
  onClose,
  onSuccess,
}) => {
  const [mainProductId, setMainProductId] = useState('');
  const [subProductId, setSubProductId] = useState('');
  const [variantSize, setVariantSize] = useState('');
  const [sku, setSku] = useState('');
  const [unit, setUnit] = useState<SupportedUnit>('Piece');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [minStockAlert, setMinStockAlert] = useState('0');
  const [openingStock, setOpeningStock] = useState('0');
  const [supplierName, setSupplierName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const createKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    createKeyRef.current = null;
    setError(null);

    if (variantToEdit) {
      const mId = variantToEdit.main_product_id || initialMainProductId || mainProducts[0]?.id || '';
      const validSubs = subProducts.filter((s) => s.main_product_id === mId);
      setMainProductId(mId);
      setSubProductId(variantToEdit.sub_product_id || initialSubProductId || validSubs[0]?.id || '');
      setVariantSize(variantToEdit.variant_size || variantToEdit.name || '');
      setSku(variantToEdit.sku || variantToEdit.barcode || '');
      setUnit((variantToEdit.default_unit as SupportedUnit) || 'Piece');
      setPurchasePrice(
        variantToEdit.purchase_price !== null && variantToEdit.purchase_price !== undefined
          ? String(variantToEdit.purchase_price)
          : ''
      );
      setSellingPrice(
        variantToEdit.selling_price !== null && variantToEdit.selling_price !== undefined
          ? String(variantToEdit.selling_price)
          : ''
      );
      setMinStockAlert(String(variantToEdit.min_stock_alert ?? 0));
      setOpeningStock('0');
      setSupplierName('');
    } else {
      const mId = initialMainProductId || mainProducts[0]?.id || '';
      const validSubs = subProducts.filter((s) => s.main_product_id === mId);
      setMainProductId(mId);
      setSubProductId(initialSubProductId || validSubs[0]?.id || '');
      setVariantSize('');
      setSku('');
      setUnit('Piece');
      setPurchasePrice('');
      setSellingPrice('');
      setMinStockAlert('0');
      setOpeningStock('0');
      setSupplierName('');
    }
  }, [isOpen, variantToEdit, initialMainProductId, initialSubProductId, mainProducts, subProducts]);

  const availableSubs = subProducts.filter((s) => s.main_product_id === mainProductId);

  const handleMainChange = (nextMainId: string) => {
    setMainProductId(nextMainId);
    const nextSubs = subProducts.filter((s) => s.main_product_id === nextMainId);
    setSubProductId(nextSubs[0]?.id || '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!mainProductId || !subProductId) {
      setError('Select both Main Product and Sub-Product / Brand.');
      return;
    }
    if (!variantSize.trim()) {
      setError('Size / Variant name is required.');
      return;
    }

    const parsedMin = minStockAlert.trim() === '' ? 0 : Number(minStockAlert);
    const parsedPur = purchasePrice.trim() === '' ? null : Number(purchasePrice);
    const parsedSell = sellingPrice.trim() === '' ? null : Number(sellingPrice);
    const parsedOpen = openingStock.trim() === '' ? 0 : Number(openingStock);

    if (!Number.isFinite(parsedMin) || parsedMin < 0) {
      setError('Min stock alert must be zero or positive.');
      return;
    }
    if (parsedPur !== null && (!Number.isFinite(parsedPur) || parsedPur < 0)) {
      setError('Purchase price cannot be negative.');
      return;
    }
    if (parsedSell !== null && (!Number.isFinite(parsedSell) || parsedSell < 0)) {
      setError('Selling price cannot be negative.');
      return;
    }
    if (!variantToEdit && (!Number.isFinite(parsedOpen) || parsedOpen < 0)) {
      setError('Opening stock cannot be negative.');
      return;
    }

    const mainObj = mainProducts.find((m) => m.id === mainProductId);
    const subObj = subProducts.find((s) => s.id === subProductId);
    const resolvedSku =
      sku.trim() ||
      generateVariantSkuCandidate(mainObj?.name || '', subObj?.name || '', variantSize);

    try {
      setIsSubmitting(true);
      if (!variantToEdit && !createKeyRef.current) {
        createKeyRef.current = createIdempotencyKey('var');
      }

      const { error: rpcErr } = await supabase.rpc('rpc_inventory_save_variant', {
        p_id: variantToEdit?.id || null,
        p_main_product_id: mainProductId,
        p_sub_product_id: subProductId,
        p_variant_size: variantSize.trim(),
        p_sku: resolvedSku,
        p_default_unit: unit,
        p_min_stock_alert: Math.round(parsedMin * 1000) / 1000,
        p_purchase_price: parsedPur !== null ? Math.round(parsedPur * 100) / 100 : null,
        p_selling_price: parsedSell !== null ? Math.round(parsedSell * 100) / 100 : null,
        p_opening_stock: Math.round(parsedOpen * 1000) / 1000,
        p_supplier_name: supplierName.trim() || null,
        p_notes: null,
        p_idempotency_key: variantToEdit ? null : createKeyRef.current,
      });

      if (rpcErr) throw rpcErr;

      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to save variant.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isSubmitting}
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-lg w-full overflow-hidden"
    >
      {(requestClose) => (
        <>
          <div className="p-4 border-b border-border bg-light-background flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-xl">
                {variantToEdit ? 'edit_square' : 'add_box'}
              </span>
              <h2 className="text-sm font-bold text-text-primary">
                {variantToEdit ? 'Edit Product Variant' : 'Add Product Variant / Size'}
              </h2>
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

          <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto text-xs">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg flex items-center gap-2">
                <span className="material-symbols-outlined text-[16px]">error</span>
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Main Product <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={mainProductId}
                  onChange={(e) => handleMainChange(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-semibold"
                >
                  <option value="" disabled>
                    Choose Main Product...
                  </option>
                  {mainProducts.map((mp) => (
                    <option key={mp.id} value={mp.id}>
                      {mp.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Sub-Product / Brand <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={subProductId}
                  onChange={(e) => setSubProductId(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-semibold"
                >
                  <option value="" disabled>
                    Choose Sub-Product...
                  </option>
                  {availableSubs.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Size / Variant <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={variantSize}
                  onChange={(e) => setVariantSize(e.target.value)}
                  placeholder="e.g. 1.5 mm, 4 mm, 48 inch"
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-semibold"
                />
              </div>

              <div>
                <label className="block font-bold text-text-primary mb-1">
                  SKU / Product Code
                </label>
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="Auto-generated if blank"
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Unit <span className="text-red-500">*</span>
                </label>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as SupportedUnit)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-medium"
                >
                  {SUPPORTED_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Min Stock Alert
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={minStockAlert}
                  onChange={(e) => setMinStockAlert(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Purchase Price (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-text-primary mb-1">
                  Selling Price (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono font-bold"
                />
              </div>
            </div>

            {variantToEdit ? (
              <div className="p-3 rounded-lg bg-light-background border border-border flex items-center justify-between">
                <span className="text-text-muted font-medium">Current Available Stock:</span>
                <span className="font-mono font-bold text-text-primary">
                  {formatStockQty(variantToEdit.available_stock ?? 0)} {variantToEdit.default_unit}
                </span>
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-light-background border border-border grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-text-primary mb-1">
                    Opening Stock ({unit})
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={openingStock}
                    onChange={(e) => setOpeningStock(e.target.value)}
                    className="w-full px-3 py-2 border border-border rounded-lg bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-text-primary mb-1">
                    Supplier (Optional)
                  </label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="Supplier name"
                    className="w-full px-3 py-2 border border-border rounded-lg bg-white"
                  />
                </div>
              </div>
            )}

            <div className="pt-2 flex justify-end gap-2 border-t border-border">
              <button
                type="button"
                onClick={requestClose}
                disabled={isSubmitting}
                className="px-4 py-2 border border-border rounded-lg font-semibold text-text-muted hover:bg-zinc-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || availableSubs.length === 0}
                className="px-4 py-2 bg-primary hover:bg-primary-hover disabled:opacity-50 text-white font-bold rounded-lg"
              >
                {isSubmitting ? 'Saving...' : variantToEdit ? 'Save Changes' : 'Add Variant'}
              </button>
            </div>
          </form>
        </>
      )}
    </AnimatedModal>
  );
};

export interface DeleteTarget {
  level: 'main' | 'sub' | 'variant';
  id: string;
  label: string;
  detail?: string;
}

interface DeleteHierarchyConfirmModalProps {
  target: DeleteTarget | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const DeleteHierarchyConfirmModal: React.FC<DeleteHierarchyConfirmModalProps> = ({
  target,
  onClose,
  onSuccess,
}) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [target]);

  const handleDelete = async () => {
    if (!target) return;
    try {
      setIsDeleting(true);
      setError(null);

      let rpcError: any = null;
      if (target.level === 'main') {
        const res = await supabase.rpc('rpc_inventory_delete_main_product', {
          p_main_product_id: target.id,
        });
        rpcError = res.error;
      } else if (target.level === 'sub') {
        const res = await supabase.rpc('rpc_inventory_delete_sub_product', {
          p_sub_product_id: target.id,
        });
        rpcError = res.error;
      } else {
        const res = await supabase.rpc('rpc_inventory_delete_variant', {
          p_variant_id: target.id,
        });
        rpcError = res.error;
      }

      if (rpcError) throw rpcError;

      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Delete failed.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={Boolean(target)}
      onClose={onClose}
      closeOnBackdrop={!isDeleting}
      panelClassName="bg-white border border-red-200 rounded-xl shadow-2xl max-w-md w-full overflow-hidden"
    >
      {(requestClose) => (
        <>
          <div className="p-4 border-b border-red-100 bg-red-50 flex items-center justify-between">
            <div className="flex items-center gap-2 text-red-900">
              <span className="material-symbols-outlined text-red-600 text-xl">delete_forever</span>
              <h2 className="text-sm font-bold">
                Confirm{' '}
                {target?.level === 'main'
                  ? 'Main Product'
                  : target?.level === 'sub'
                  ? 'Sub-Product'
                  : 'Variant'}{' '}
                Removal
              </h2>
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={isDeleting}
              className="p-1 text-red-700 hover:bg-red-100 rounded-lg"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          <div className="p-5 space-y-3 text-xs">
            {error && (
              <div className="p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg">
                {error}
              </div>
            )}
            <p className="text-sm font-semibold text-text-primary">
              Remove &ldquo;{target?.label}&rdquo;?
            </p>
            {target?.detail && <p className="text-text-secondary">{target.detail}</p>}
            <p className="p-2.5 rounded-lg bg-light-background border border-border text-[11px] text-text-secondary">
              Past bills, customer ledger balances, and historical audit movements remain safely preserved if this item has prior transactions.
            </p>

            <div className="pt-2 flex justify-end gap-2 border-t border-border">
              <button
                type="button"
                onClick={requestClose}
                disabled={isDeleting}
                className="px-4 py-2 border border-border rounded-lg font-semibold text-text-secondary hover:bg-zinc-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={isDeleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-lg"
              >
                {isDeleting ? 'Removing...' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        </>
      )}
    </AnimatedModal>
  );
};
