import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Category, Product, SubCategory } from '../../types';
import { formatStockQty } from '../../utils/inventoryUtils';

interface PosCategoryCascadeSelectorProps {
  categories: Category[];
  subCategories: SubCategory[];
  products: Product[];
  selectedProductId?: string | null;
  onSelectProduct: (product: Product) => void;
}

const UNCATEGORIZED_KEY = '__uncategorized__';
const DIRECT_KEY = '__direct__';

/**
 * Flexible Category -> Optional Sub-Category -> Product selector for POS & Bill Editing.
 * Supports:
 *   1. Categories with sub-categories (e.g. Wire -> Ligend Wire -> 0.75 mm)
 *   2. Categories with direct products (e.g. Switches -> 6A Switch)
 *   3. Categories with both direct products and sub-categories
 *   4. Uncategorized / legacy standalone products
 */
export const PosCategoryCascadeSelector: React.FC<PosCategoryCascadeSelectorProps> = ({
  categories,
  subCategories,
  products,
  selectedProductId,
  onSelectProduct,
}) => {
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [selectedSubCategoryId, setSelectedSubCategoryId] = useState('');
  const prevSelectedIdRef = useRef<string | null | undefined>(selectedProductId);

  const selectedProduct = useMemo(
    () => (selectedProductId ? products.find((p) => p.id === selectedProductId) || null : null),
    [products, selectedProductId]
  );

  // Sync cascade dropdowns when a product is chosen via search autocomplete or row reset
  useEffect(() => {
    const prevId = prevSelectedIdRef.current;
    prevSelectedIdRef.current = selectedProductId;

    if (selectedProduct?.category_id) {
      setSelectedCategoryId(selectedProduct.category_id);
      setSelectedSubCategoryId(selectedProduct.sub_category_id || DIRECT_KEY);
    } else if (selectedProduct && !selectedProduct.category_id) {
      setSelectedCategoryId(UNCATEGORIZED_KEY);
      setSelectedSubCategoryId('');
    } else if (prevId && !selectedProductId) {
      setSelectedCategoryId('');
      setSelectedSubCategoryId('');
    }
  }, [selectedProductId, selectedProduct]);

  const uncategorizedProducts = useMemo(
    () => products.filter((p) => !p.category_id),
    [products]
  );

  const availableSubCategories = useMemo(() => {
    if (!selectedCategoryId || selectedCategoryId === UNCATEGORIZED_KEY) return [];
    return subCategories.filter((s) => s.category_id === selectedCategoryId);
  }, [subCategories, selectedCategoryId]);

  const directProductsInCategory = useMemo(() => {
    if (!selectedCategoryId || selectedCategoryId === UNCATEGORIZED_KEY) return [];
    return products.filter((p) => p.category_id === selectedCategoryId && !p.sub_category_id);
  }, [products, selectedCategoryId]);

  const availableProducts = useMemo(() => {
    if (!selectedCategoryId) return [];
    if (selectedCategoryId === UNCATEGORIZED_KEY) {
      return uncategorizedProducts;
    }
    if (selectedSubCategoryId === DIRECT_KEY) {
      return directProductsInCategory;
    }
    if (selectedSubCategoryId) {
      return products.filter((p) => p.sub_category_id === selectedSubCategoryId);
    }
    // When category is chosen & no sub-category is selected yet:
    // if category has no sub-categories, immediately show direct products;
    // if category has both, show all category products unless narrowed by sub-category
    return products.filter((p) => p.category_id === selectedCategoryId);
  }, [
    products,
    uncategorizedProducts,
    directProductsInCategory,
    selectedCategoryId,
    selectedSubCategoryId,
  ]);

  const hasSubStep =
    Boolean(selectedCategoryId) &&
    selectedCategoryId !== UNCATEGORIZED_KEY &&
    availableSubCategories.length > 0;

  return (
    <div className="grid grid-cols-3 gap-1 mb-1">
      <select
        aria-label="Category"
        value={selectedCategoryId}
        onChange={(e) => {
          const nextCat = e.target.value;
          setSelectedCategoryId(nextCat);
          const subsForNext =
            nextCat && nextCat !== UNCATEGORIZED_KEY
              ? subCategories.filter((s) => s.category_id === nextCat)
              : [];
          const hasDirect =
            nextCat && nextCat !== UNCATEGORIZED_KEY
              ? products.some((p) => p.category_id === nextCat && !p.sub_category_id)
              : false;
          setSelectedSubCategoryId(subsForNext.length === 0 && hasDirect ? DIRECT_KEY : '');
        }}
        className="w-full px-1.5 py-1 text-[11px] bg-light-background border border-border rounded text-text-primary focus:outline-none focus:border-primary focus:bg-white font-medium truncate"
      >
        <option value="">
          {categories.length === 0 ? 'Category (None yet)' : 'Category...'}
        </option>
        {categories.map((cat) => (
          <option key={cat.id} value={cat.id}>
            {cat.name}
          </option>
        ))}
        {uncategorizedProducts.length > 0 && (
          <option value={UNCATEGORIZED_KEY}>Uncategorized</option>
        )}
      </select>

      <select
        aria-label="Sub-Category (Optional)"
        value={selectedSubCategoryId}
        disabled={!hasSubStep}
        onChange={(e) => setSelectedSubCategoryId(e.target.value)}
        className="w-full px-1.5 py-1 text-[11px] bg-light-background border border-border rounded text-text-primary focus:outline-none focus:border-primary focus:bg-white disabled:opacity-50 font-medium truncate"
      >
        <option value="">
          {!selectedCategoryId
            ? 'Sub-Category...'
            : !hasSubStep
            ? 'No Sub-Categories'
            : 'All in Category'}
        </option>
        {directProductsInCategory.length > 0 && (
          <option value={DIRECT_KEY}>Direct Products Only</option>
        )}
        {availableSubCategories.map((sc) => (
          <option key={sc.id} value={sc.id}>
            {sc.name}
          </option>
        ))}
      </select>

      <select
        aria-label="Product"
        value={
          selectedProduct && availableProducts.some((p) => p.id === selectedProduct.id)
            ? selectedProduct.id
            : ''
        }
        disabled={!selectedCategoryId || availableProducts.length === 0}
        onChange={(e) => {
          const picked = availableProducts.find((p) => p.id === e.target.value);
          if (picked) {
            onSelectProduct(picked);
          }
        }}
        className="w-full px-1.5 py-1 text-[11px] bg-light-background border border-border rounded text-text-primary focus:outline-none focus:border-primary focus:bg-white disabled:opacity-50 font-medium truncate"
      >
        <option value="">
          {!selectedCategoryId
            ? 'Select Product...'
            : availableProducts.length === 0
            ? 'No products'
            : 'Select Product...'}
        </option>
        {availableProducts.map((p) => {
          const priceTag =
            p.selling_price !== null && p.selling_price !== undefined && Number(p.selling_price) > 0
              ? ` • ₹${Number(p.selling_price)}`
              : '';
          const stockTag = `${formatStockQty(p.available_stock ?? 0)} ${p.default_unit || 'Pc'}`;
          const subTag =
            !selectedSubCategoryId && p.sub_category_name ? `${p.sub_category_name} → ` : '';
          return (
            <option key={p.id} value={p.id}>
              {subTag}
              {p.name} ({stockTag}
              {priceTag})
            </option>
          );
        })}
      </select>
    </div>
  );
};
