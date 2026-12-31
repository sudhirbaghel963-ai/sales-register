import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MainProduct, Product, SubProduct } from '../../types';
import { formatStockQty } from '../../utils/inventoryUtils';

interface PosVariantCascadeSelectorProps {
  mainProducts: MainProduct[];
  subProducts: SubProduct[];
  variants: Product[];
  selectedProductId?: string | null;
  onSelectVariant: (variant: Product) => void;
}

const STANDALONE_KEY = '__standalone__';

/**
 * 3-step Main Product -> Sub-Product -> Variant selector for POS & Bill Editing.
 * Always visible (even when catalog only has standalone items) and syncs
 * bidirectionally with smart search autocomplete.
 */
export const PosVariantCascadeSelector: React.FC<PosVariantCascadeSelectorProps> = ({
  mainProducts,
  subProducts,
  variants,
  selectedProductId,
  onSelectVariant,
}) => {
  const [selectedMainId, setSelectedMainId] = useState('');
  const [selectedSubId, setSelectedSubId] = useState('');
  const prevSelectedIdRef = useRef<string | null | undefined>(selectedProductId);

  const selectedVariant = useMemo(
    () => (selectedProductId ? variants.find((v) => v.id === selectedProductId) || null : null),
    [variants, selectedProductId]
  );

  // Sync cascade state when a variant is picked/cleared from search autocomplete or row reset
  useEffect(() => {
    const prevId = prevSelectedIdRef.current;
    prevSelectedIdRef.current = selectedProductId;

    if (selectedVariant?.main_product_id && selectedVariant?.sub_product_id) {
      setSelectedMainId(selectedVariant.main_product_id);
      setSelectedSubId(selectedVariant.sub_product_id);
    } else if (selectedVariant && !selectedVariant.main_product_id) {
      setSelectedMainId(STANDALONE_KEY);
      setSelectedSubId('');
    } else if (prevId && !selectedProductId) {
      setSelectedMainId('');
      setSelectedSubId('');
    }
  }, [selectedProductId, selectedVariant]);

  const standaloneVariants = useMemo(
    () => variants.filter((v) => !v.main_product_id),
    [variants]
  );

  const availableSubs = useMemo(() => {
    if (!selectedMainId || selectedMainId === STANDALONE_KEY) return [];
    return subProducts.filter((s) => s.main_product_id === selectedMainId);
  }, [subProducts, selectedMainId]);

  const availableVariants = useMemo(() => {
    if (selectedMainId === STANDALONE_KEY) {
      return standaloneVariants;
    }
    if (!selectedSubId) return [];
    return variants.filter((v) => v.sub_product_id === selectedSubId);
  }, [variants, standaloneVariants, selectedMainId, selectedSubId]);

  return (
    <div className="grid grid-cols-3 gap-1 mb-1">
      <select
        aria-label="Main Product"
        value={selectedMainId}
        onChange={(e) => {
          setSelectedMainId(e.target.value);
          setSelectedSubId('');
        }}
        className="w-full px-1.5 py-1 text-[11px] bg-light-background border border-border rounded text-text-primary focus:outline-none focus:border-primary focus:bg-white font-medium truncate"
      >
        <option value="">
          {mainProducts.length === 0 ? 'Main Product (None yet)' : 'Main Product...'}
        </option>
        {mainProducts.map((mp) => (
          <option key={mp.id} value={mp.id}>
            {mp.name}
          </option>
        ))}
        {standaloneVariants.length > 0 && (
          <option value={STANDALONE_KEY}>Direct / Standalone</option>
        )}
      </select>

      <select
        aria-label="Sub-Product / Brand"
        value={selectedSubId}
        disabled={!selectedMainId || selectedMainId === STANDALONE_KEY || availableSubs.length === 0}
        onChange={(e) => setSelectedSubId(e.target.value)}
        className="w-full px-1.5 py-1 text-[11px] bg-light-background border border-border rounded text-text-primary focus:outline-none focus:border-primary focus:bg-white disabled:opacity-50 font-medium truncate"
      >
        <option value="">Sub-Product / Brand...</option>
        {availableSubs.map((sp) => (
          <option key={sp.id} value={sp.id}>
            {sp.name}
          </option>
        ))}
      </select>

      <select
        aria-label="Size / Variant"
        value={
          selectedVariant &&
          ((selectedMainId === STANDALONE_KEY && !selectedVariant.main_product_id) ||
            selectedVariant.sub_product_id === selectedSubId)
            ? selectedVariant.id
            : ''
        }
        disabled={
          selectedMainId === STANDALONE_KEY
            ? standaloneVariants.length === 0
            : !selectedSubId || availableVariants.length === 0
        }
        onChange={(e) => {
          const picked = availableVariants.find((v) => v.id === e.target.value);
          if (picked) {
            onSelectVariant(picked);
          }
        }}
        className="w-full px-1.5 py-1 text-[11px] bg-light-background border border-border rounded text-text-primary focus:outline-none focus:border-primary focus:bg-white disabled:opacity-50 font-medium truncate"
      >
        <option value="">Size / Variant...</option>
        {availableVariants.map((v) => {
          const priceTag =
            v.selling_price !== null && v.selling_price !== undefined && Number(v.selling_price) > 0
              ? ` • ₹${Number(v.selling_price)}`
              : '';
          const stockTag = `${formatStockQty(v.available_stock ?? 0)} ${v.default_unit || 'Pc'}`;
          return (
            <option key={v.id} value={v.id}>
              {(v.variant_size || v.name)} ({stockTag}
              {priceTag})
            </option>
          );
        })}
      </select>
    </div>
  );
};
