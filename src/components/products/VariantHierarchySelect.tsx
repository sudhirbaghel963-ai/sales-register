import React, { useMemo, useState, useEffect } from 'react';
import type { Product } from '../../types';
import { formatStockQty } from '../../utils/inventoryUtils';

interface VariantHierarchySelectProps {
  products: Product[];
  value: string;
  onChange: (variantId: string) => void;
  label?: string;
}

const STANDALONE_KEY = '__standalone__';

/**
 * Reusable Main Product -> Sub-Product -> Variant selector for stock & inventory modals.
 * Gracefully handles standalone legacy products alongside nested 3-level variants.
 */
export const VariantHierarchySelect: React.FC<VariantHierarchySelectProps> = ({
  products,
  value,
  onChange,
  label = 'Product / Variant',
}) => {
  const [selectedMain, setSelectedMain] = useState<string>('all');
  const [selectedSub, setSelectedSub] = useState<string>('all');

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === value) || null,
    [products, value]
  );

  // Sync hierarchy filters when preselected product changes from parent modal
  useEffect(() => {
    if (!selectedProduct) return;
    if (selectedProduct.main_product_id) {
      setSelectedMain(selectedProduct.main_product_id);
      setSelectedSub(selectedProduct.sub_product_id || 'all');
    } else {
      setSelectedMain(STANDALONE_KEY);
      setSelectedSub('all');
    }
  }, [selectedProduct?.id, selectedProduct?.main_product_id, selectedProduct?.sub_product_id]);

  const hasStandaloneProducts = useMemo(
    () => products.some((p) => !p.main_product_id),
    [products]
  );

  const mainOptions = useMemo(() => {
    const map = new Map<string, string>();
    products.forEach((p) => {
      if (p.main_product_id && p.main_product_name) {
        map.set(p.main_product_id, p.main_product_name);
      }
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products]);

  const subOptions = useMemo(() => {
    if (selectedMain === 'all' || selectedMain === STANDALONE_KEY) return [];
    const map = new Map<string, string>();
    products.forEach((p) => {
      if (p.main_product_id === selectedMain && p.sub_product_id && p.sub_product_name) {
        map.set(p.sub_product_id, p.sub_product_name);
      }
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, selectedMain]);

  const filteredVariants = useMemo(() => {
    return products.filter((p) => {
      if (selectedMain === STANDALONE_KEY) {
        return !p.main_product_id;
      }
      if (selectedMain !== 'all') {
        if (p.main_product_id !== selectedMain) return false;
        if (selectedSub !== 'all' && p.sub_product_id !== selectedSub) return false;
      }
      return true;
    });
  }, [products, selectedMain, selectedSub]);

  const handleMainFilterChange = (nextMain: string) => {
    setSelectedMain(nextMain);
    setSelectedSub('all');
    const matches = products.filter((p) =>
      nextMain === 'all'
        ? true
        : nextMain === STANDALONE_KEY
        ? !p.main_product_id
        : p.main_product_id === nextMain
    );
    if (matches.length > 0 && !matches.some((m) => m.id === value)) {
      onChange(matches[0].id);
    }
  };

  const handleSubFilterChange = (nextSub: string) => {
    setSelectedSub(nextSub);
    const matches = products.filter((p) => {
      if (selectedMain !== 'all' && p.main_product_id !== selectedMain) return false;
      if (nextSub !== 'all' && p.sub_product_id !== nextSub) return false;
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
            Main Product
          </label>
          <select
            value={selectedMain}
            onChange={(e) => handleMainFilterChange(e.target.value)}
            className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-light-background text-xs font-medium focus:bg-white focus:ring-1 focus:ring-primary"
          >
            <option value="all">All Main Products</option>
            {mainOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
            {hasStandaloneProducts && (
              <option value={STANDALONE_KEY}>Direct / Standalone</option>
            )}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase tracking-wider text-text-muted mb-1">
            Sub-Product / Brand
          </label>
          <select
            value={selectedSub}
            disabled={selectedMain === 'all' || selectedMain === STANDALONE_KEY || subOptions.length === 0}
            onChange={(e) => handleSubFilterChange(e.target.value)}
            className="w-full px-2.5 py-1.5 border border-border rounded-lg bg-light-background disabled:opacity-50 text-xs font-medium focus:bg-white focus:ring-1 focus:ring-primary"
          >
            <option value="all">All Brands / Sub-Products</option>
            {subOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block font-bold text-text-primary mb-1">
          {label} <span className="text-red-500">*</span>
        </label>
        <select
          required
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-medium"
        >
          <option value="" disabled>
            Select variant...
          </option>
          {filteredVariants.map((p) => {
            const labelText =
              p.main_product_name && p.sub_product_name && p.variant_size
                ? `${p.main_product_name} → ${p.sub_product_name} → ${p.variant_size}`
                : p.name;
            return (
              <option key={p.id} value={p.id}>
                {labelText} ({formatStockQty(p.available_stock ?? 0)} {p.default_unit})
              </option>
            );
          })}
        </select>
      </div>
    </div>
  );
};
