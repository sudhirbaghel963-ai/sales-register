import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { Category, Product, SubCategory, SupportedUnit } from '../../types';
import { SUPPORTED_UNITS } from '../../types';
import {
  createIdempotencyKey,
  formatStockQty,
  generateProductSkuCandidate,
} from '../../utils/inventoryUtils';
import { AnimatedModal } from '../common/Motion';

interface ProductModalProps {
  isOpen: boolean;
  categories: Category[];
  subCategories: SubCategory[];
  initialCategoryId?: string | null;
  initialSubCategoryId?: string | null;
  productToEdit?: Product | null;
  existingProducts: Product[];
  onClose: () => void;
  onSuccess: () => void;
}

export const ProductModal: React.FC<ProductModalProps> = ({
  isOpen,
  categories,
  subCategories,
  initialCategoryId,
  initialSubCategoryId,
  productToEdit,
  existingProducts,
  onClose,
  onSuccess,
}) => {
  const [name, setName] = useState('');
  const [categoryMode, setCategoryMode] = useState<'existing' | 'new'>('existing');
  const [categoryId, setCategoryId] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');

  const [subCategoryMode, setSubCategoryMode] = useState<'existing' | 'new'>('existing');
  const [subCategoryId, setSubCategoryId] = useState('');
  const [newSubCategoryName, setNewSubCategoryName] = useState('');

  const [sku, setSku] = useState('');
  const [unit, setUnit] = useState<SupportedUnit>('Piece');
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
    if (!isOpen) return;
    createKeyRef.current = null;
    setCategoryMode('existing');
    setSubCategoryMode('existing');
    setNewCategoryName('');
    setNewSubCategoryName('');
    setError(null);

    if (productToEdit) {
      setName(productToEdit.name);
      setCategoryId(productToEdit.category_id || '');
      setSubCategoryId(productToEdit.sub_category_id || '');
      setUnit((productToEdit.default_unit as SupportedUnit) || 'Piece');
      setSku(productToEdit.sku || productToEdit.barcode || '');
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
      const defaultCat = initialCategoryId || categories[0]?.id || '';
      const defaultSub =
        initialSubCategoryId &&
        subCategories.some(
          (s) => s.id === initialSubCategoryId && s.category_id === defaultCat
        )
          ? initialSubCategoryId
          : '';
      setName('');
      setCategoryId(defaultCat);
      setSubCategoryId(defaultSub);
      setUnit('Piece');
      setSku('');
      setMinStockAlert('0');
      setPurchasePrice('');
      setSellingPrice('');
      setOpeningStock('0');
      setOpeningSupplier('');
      setOpeningNotes('');
    }
  }, [isOpen, productToEdit, initialCategoryId, initialSubCategoryId, categories, subCategories]);

  // Show only sub-categories belonging to the selected category
  const filteredSubCategories = useMemo(() => {
    if (categoryMode !== 'existing' || !categoryId) return [];
    return subCategories.filter((s) => s.category_id === categoryId);
  }, [subCategories, categoryId, categoryMode]);

  const selectedCategoryName = useMemo(() => {
    if (categoryMode === 'new') return newCategoryName.trim();
    return categories.find((c) => c.id === categoryId)?.name || '';
  }, [categories, categoryId, categoryMode, newCategoryName]);

  const selectedSubCategoryName = useMemo(() => {
    if (subCategoryMode === 'new') return newSubCategoryName.trim();
    return filteredSubCategories.find((s) => s.id === subCategoryId)?.name || '';
  }, [filteredSubCategories, subCategoryId, subCategoryMode, newSubCategoryName]);

  const handleGenerateSku = () => {
    setSku(
      generateProductSkuCandidate(
        name.trim() || 'ITEM',
        selectedCategoryName,
        selectedSubCategoryName
      )
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Product name is required.');
      return;
    }

    if (categoryMode === 'new' && !newCategoryName.trim()) {
      setError('New category name is required.');
      return;
    }

    if (subCategoryMode === 'new' && !newSubCategoryName.trim()) {
      setError('New sub-category name is required.');
      return;
    }

    if (
      subCategoryMode === 'new' &&
      categoryMode === 'existing' &&
      !categoryId
    ) {
      setError('Select or create a category before adding a sub-category.');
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

    const finalSku =
      sku.trim() ||
      generateProductSkuCandidate(
        trimmedName,
        selectedCategoryName,
        selectedSubCategoryName
      );

    // Client-side duplicate check scoped to same category + sub-category + name (or duplicate SKU)
    if (categoryMode === 'existing' && subCategoryMode === 'existing') {
      const targetCatId = categoryId || null;
      const targetSubId = targetCatId && subCategoryId ? subCategoryId : null;
      const isDuplicateName = existingProducts.some(
        (p) =>
          p.id !== productToEdit?.id &&
          p.name.trim().toLowerCase() === trimmedName.toLowerCase() &&
          (p.category_id ?? null) === targetCatId &&
          (p.sub_category_id ?? null) === targetSubId
      );
      if (isDuplicateName) {
        setError(`"${trimmedName}" already exists inside this location.`);
        return;
      }
    }

    const isDuplicateSku = existingProducts.some(
      (p) =>
        p.id !== productToEdit?.id &&
        Boolean(p.sku) &&
        p.sku!.trim().toLowerCase() === finalSku.toLowerCase()
    );
    if (isDuplicateSku) {
      setError(`SKU / Product Code "${finalSku}" is already used by another active product.`);
      return;
    }

    try {
      setIsSubmitting(true);

      let resolvedCategoryId: string | null = categoryId || null;
      if (categoryMode === 'new') {
        const { data: createdCatId, error: catErr } = await supabase.rpc(
          'rpc_inventory_save_category',
          {
            p_id: null,
            p_name: newCategoryName.trim(),
            p_description: null,
          }
        );
        if (catErr) throw catErr;
        resolvedCategoryId = createdCatId as string;
      }

      let resolvedSubCategoryId: string | null =
        resolvedCategoryId && subCategoryId ? subCategoryId : null;

      if (resolvedCategoryId && subCategoryMode === 'new') {
        const { data: createdSubId, error: subErr } = await supabase.rpc(
          'rpc_inventory_save_sub_category',
          {
            p_id: null,
            p_category_id: resolvedCategoryId,
            p_name: newSubCategoryName.trim(),
          }
        );
        if (subErr) throw subErr;
        resolvedSubCategoryId = createdSubId as string;
      }

      if (!productToEdit && !createKeyRef.current) {
        createKeyRef.current = createIdempotencyKey('catprod');
      }

      const { error: rpcErr } = await supabase.rpc(
        'rpc_inventory_save_category_product',
        {
          p_id: productToEdit?.id || null,
          p_name: trimmedName,
          p_category_id: resolvedCategoryId,
          p_sub_category_id: resolvedSubCategoryId,
          p_sku: finalSku,
          p_default_unit: unit,
          p_min_stock_alert: Math.round(parsedMinAlert * 1000) / 1000,
          p_purchase_price:
            parsedPurchase !== null ? Math.round(parsedPurchase * 100) / 100 : null,
          p_selling_price:
            parsedSelling !== null ? Math.round(parsedSelling * 100) / 100 : null,
          p_opening_stock: productToEdit ? 0 : Math.round(parsedOpening * 1000) / 1000,
          p_supplier_name: productToEdit ? null : openingSupplier.trim() || null,
          p_notes: productToEdit ? null : openingNotes.trim() || null,
          p_idempotency_key: productToEdit ? null : createKeyRef.current,
        }
      );

      if (rpcErr) throw rpcErr;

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
                {productToEdit ? 'Edit Product & Category Placement' : 'Add New Product'}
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
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
                <span className="material-symbols-outlined text-[16px]">error</span>
                <span>{error}</span>
              </div>
            )}

            {/* 1. Product Name */}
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
                placeholder="e.g. 1.5 mm, 6A Switch, Surya 5W LED..."
                className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
              />
            </div>

            {/* 2 & 3. Category + Optional Sub-Category */}
            <div className="p-3 rounded-lg bg-light-background border border-border space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Category */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-text-primary">Category</label>
                    <button
                      type="button"
                      onClick={() => {
                        if (categoryMode === 'existing') {
                          setCategoryMode('new');
                          setSubCategoryId('');
                        } else {
                          setCategoryMode('existing');
                          setNewCategoryName('');
                        }
                      }}
                      className="text-[10px] font-bold text-primary hover:underline"
                    >
                      {categoryMode === 'existing' ? '+ New Category' : 'Choose Existing'}
                    </button>
                  </div>

                  {categoryMode === 'new' ? (
                    <input
                      type="text"
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      placeholder="New category name (e.g. Wire)"
                      className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-white focus:ring-1 focus:ring-primary font-semibold"
                    />
                  ) : (
                    <select
                      value={categoryId}
                      onChange={(e) => {
                        setCategoryId(e.target.value);
                        setSubCategoryId('');
                      }}
                      className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-white focus:ring-1 focus:ring-primary font-semibold"
                    >
                      <option value="">Uncategorized (No Category)</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Optional Sub-Category */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-text-primary">
                      Sub-Category <span className="text-text-muted font-normal">(Optional)</span>
                    </label>
                    {(categoryMode === 'new' ? Boolean(newCategoryName.trim()) : Boolean(categoryId)) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (subCategoryMode === 'existing') {
                            setSubCategoryMode('new');
                            setSubCategoryId('');
                          } else {
                            setSubCategoryMode('existing');
                            setNewSubCategoryName('');
                          }
                        }}
                        className="text-[10px] font-bold text-primary hover:underline"
                      >
                        {subCategoryMode === 'existing' ? '+ New Sub-Category' : 'Choose Existing'}
                      </button>
                    )}
                  </div>

                  {subCategoryMode === 'new' &&
                  (categoryMode === 'new' ? Boolean(newCategoryName.trim()) : Boolean(categoryId)) ? (
                    <input
                      type="text"
                      value={newSubCategoryName}
                      onChange={(e) => setNewSubCategoryName(e.target.value)}
                      placeholder="Sub-category name (e.g. Polycab)"
                      className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-white focus:ring-1 focus:ring-primary font-semibold"
                    />
                  ) : (
                    <select
                      disabled={categoryMode === 'new' || !categoryId}
                      value={subCategoryId}
                      onChange={(e) => setSubCategoryId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-white disabled:opacity-50 focus:ring-1 focus:ring-primary font-medium"
                    >
                      <option value="">
                        {!categoryId
                          ? 'Select a category first...'
                          : 'None — Direct Product under Category'}
                      </option>
                      {filteredSubCategories.map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          {sc.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <p className="text-[10px] text-text-muted">
                Leave Sub-Category as &ldquo;None&rdquo; to save this product directly under the selected Category.
              </p>
            </div>

            {/* 4. SKU / Product Code */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-text-primary">
                  SKU / Product Code <span className="text-red-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={handleGenerateSku}
                  className="text-[10px] font-bold text-primary hover:underline"
                >
                  Auto-generate SKU
                </button>
              </div>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="Leave blank to auto-generate or enter code e.g. WIRE-POL-15"
                className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono transition"
              />
            </div>

            {/* 5. Purchase & Selling Prices */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">
                  Purchase Price (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  placeholder="e.g. 120.00"
                  className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">
                  Selling Price (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  placeholder="e.g. 150.00"
                  className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono transition"
                />
              </div>
            </div>

            {/* 6. Unit & Min Alert */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">
                  Unit <span className="text-red-500">*</span>
                </label>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as SupportedUnit)}
                  className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-medium"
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
                  className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-mono"
                />
              </div>
            </div>

            {/* 7. Opening Stock / Existing Stock Badge */}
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
                      Opening Quantity ({unit})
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
