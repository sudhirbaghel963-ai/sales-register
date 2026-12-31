import React, { useMemo, useState, useEffect } from 'react';
import type { Product } from '../../types';
import { formatStockQty } from '../../utils/inventoryUtils';

interface CategoryProductSelectProps {
  products: Product[];
  value: string;
  onChange: (productId: string) => void;
  label?: string;
}

const UNCATEGORIZED_KEY = '__uncategorized__';
const DIRECT_KEY = '__direct__';

/**
 * Reusable Category -> Optional Sub-Category -> Product selector for inventory modals.
 * Supports categories with sub-categories, categories with direct products, and uncategorized items.
 */
export const CategoryProductSelect: React.FC<CategoryProductSelectProps> = ({
  products,
  value,
  onChange,
  label = 'Product',
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedSubCategory, setSelectedSubCategory] = useState<string>('all');

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === value) || null,
    [products, value]
  );

  // Sync category filters when preselected product changes
  useEffect(() => {
    if (!selectedProduct) return;
    if (selectedProduct.category_id) {
      setSelectedCategory(selectedProduct.category_id);
      setSelectedSubCategory(selectedProduct.sub_category_id || DIRECT_KEY);
    } else {
      setSelectedCategory(UNCATEGORIZED_KEY);
      setSelectedSubCategory('all');
    }
  }, [selectedProduct?.id, selectedProduct?.category_id, selectedProduct?.sub_category_id]);

  const hasUncategorizedProducts = useMemo(
    () => products.some((p) => !p.category_id),
    [products]
  );

  const categoryOptions = useMemo(() => {
    const map = new Map<string, string>();
    products.forEach((p) => {
      if (p.category_id && p.category_name) {
        map.set(p.category_id, p.category_name);
      }
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products]);

  const subCategoryOptions = useMemo(() => {
    if (selectedCategory === 'all' || selectedCategory === UNCATEGORIZED_KEY) return [];
    const map = new Map<string, string>();
    products.forEach((p) => {
      if (p.category_id === selectedCategory && p.sub_category_id && p.sub_category_name) {
        map.set(p.sub_category_id, p.sub_category_name);
      }
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, selectedCategory]);

  const hasDirectInSelectedCategory = useMemo(() => {
    if (selectedCategory === 'all' || selectedCategory === UNCATEGORIZED_KEY) return false;
    return products.some((p) => p.category_id === selectedCategory && !p.sub_category_id);
  }, [products, selectedCategory]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (selectedCategory === UNCATEGORIZED_KEY) {
        return !p.category_id;
      }
      if (selectedCategory !== 'all') {
        if (p.category_id !== selectedCategory) return false;
        if (selectedSubCategory === DIRECT_KEY) {
          return !p.sub_category_id;
        }
        if (selectedSubCategory !== 'all' && p.sub_category_id !== selectedSubCategory) {
          return false;
        }
      }
      return true;
    });
  }, [products, selectedCategory, selectedSubCategory]);

  const handleCategoryChange = (nextCategory: string) => {
    setSelectedCategory(nextCategory);
    setSelectedSubCategory('all');
    const matches = products.filter((p) =>
      nextCategory === 'all'
        ? true
        : nextCategory === UNCATEGORIZED_KEY
        ? !p.category_id
        : p.category_id === nextCategory
    );
    if (matches.length > 0 && !matches.some((m) => m.id === value)) {
      onChange(matches[0].id);
    }
  };

  const handleSubCategoryChange = (nextSub: string) => {
    setSelectedSubCategory(nextSub);
    const matches = products.filter((p) => {
      if (selectedCategory !== 'all' && p.category_id !== selectedCategory) return false;
      if (nextSub === DIRECT_KEY) return !p.sub_category_id;
      if (nextSub !== 'all' && p.sub_category_id !== nextSub) return false;
      return true;
    });
    if (matches.length > 0 && !matches.some((m) => m.id === value)) {
      onChange(matches[0].id);
    }
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
            Category
          </label>
          <select
            value={selectedCategory}
            onChange={(e) => handleCategoryChange(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-medium"
          >
            <option value="all">All Categories</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            {hasUncategorizedProducts && (
              <option value={UNCATEGORIZED_KEY}>Uncategorized Products</option>
            )}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
            Sub-Category (Optional)
          </label>
          <select
            disabled={
              selectedCategory === 'all' ||
              selectedCategory === UNCATEGORIZED_KEY ||
              (subCategoryOptions.length === 0 && !hasDirectInSelectedCategory)
            }
            value={selectedSubCategory}
            onChange={(e) => handleSubCategoryChange(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary disabled:opacity-50 font-medium"
          >
            <option value="all">All in Category</option>
            {hasDirectInSelectedCategory && (
              <option value={DIRECT_KEY}>Direct Category Products</option>
            )}
            {subCategoryOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs font-bold text-text-primary mb-1">
          {label} <span className="text-red-500">*</span>
        </label>
        <select
          value={filteredProducts.some((v) => v.id === value) ? value : filteredProducts[0]?.id || ''}
          onChange={(e) => onChange(e.target.value)}
          className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-semibold"
        >
          {filteredProducts.map((p) => {
            const path = [p.category_name, p.sub_category_name].filter(Boolean).join(' → ');
            return (
              <option key={p.id} value={p.id}>
                {p.name}
                {path ? ` (${path})` : ''} • {formatStockQty(p.available_stock ?? 0)} {p.default_unit}
              </option>
            );
          })}
        </select>
      </div>
    </div>
  );
};
