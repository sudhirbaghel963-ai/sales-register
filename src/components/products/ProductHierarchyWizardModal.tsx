import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { MainProduct, SupportedUnit } from '../../types';
import { SUPPORTED_UNITS } from '../../types';
import {
  createIdempotencyKey,
  generateVariantSkuCandidate,
} from '../../utils/inventoryUtils';
import { AnimatedModal } from '../common/Motion';

interface DraftVariant {
  localId: string;
  variant_size: string;
  sku: string;
  default_unit: SupportedUnit;
  purchase_price: string;
  selling_price: string;
  opening_stock: string;
  min_stock_alert: string;
  supplier_name: string;
}

interface DraftSubProduct {
  localId: string;
  name: string;
  bulkSizeInput: string;
  variants: DraftVariant[];
}

interface ProductHierarchyWizardModalProps {
  isOpen: boolean;
  existingMainProducts: MainProduct[];
  initialMainProduct?: MainProduct | null;
  onClose: () => void;
  onSuccess: () => void;
}

const createEmptyVariant = (
  mainName: string,
  subName: string,
  size = '',
  unit: SupportedUnit = 'Piece'
): DraftVariant => ({
  localId: `var-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  variant_size: size,
  sku: size ? generateVariantSkuCandidate(mainName, subName, size) : '',
  default_unit: unit,
  purchase_price: '',
  selling_price: '',
  opening_stock: '0',
  min_stock_alert: '0',
  supplier_name: '',
});

const createEmptySubProduct = (name = ''): DraftSubProduct => ({
  localId: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  name,
  bulkSizeInput: '',
  variants: [],
});

export const ProductHierarchyWizardModal: React.FC<ProductHierarchyWizardModalProps> = ({
  isOpen,
  existingMainProducts,
  initialMainProduct = null,
  onClose,
  onSuccess,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [mainMode, setMainMode] = useState<'new' | 'existing'>('new');
  const [selectedMainId, setSelectedMainId] = useState<string>('');
  const [mainName, setMainName] = useState('');
  const [mainDescription, setMainDescription] = useState('');
  const [subProducts, setSubProducts] = useState<DraftSubProduct[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    idempotencyKeyRef.current = null;
    setError(null);
    if (initialMainProduct) {
      setMainMode('existing');
      setSelectedMainId(initialMainProduct.id);
      setMainName(initialMainProduct.name);
      setMainDescription(initialMainProduct.description || '');
      setSubProducts([createEmptySubProduct('')]);
      setStep(2);
    } else {
      setMainMode('new');
      setSelectedMainId('');
      setMainName('');
      setMainDescription('');
      setSubProducts([createEmptySubProduct('')]);
      setStep(1);
    }
  }, [isOpen, initialMainProduct]);

  const effectiveMainName =
    mainMode === 'existing'
      ? existingMainProducts.find((m) => m.id === selectedMainId)?.name || mainName
      : mainName.trim();

  const handleAddSubProduct = () => {
    setSubProducts((prev) => [...prev, createEmptySubProduct('')]);
  };

  const handleRemoveSubProduct = (localId: string) => {
    if (subProducts.length <= 1) return;
    setSubProducts((prev) => prev.filter((s) => s.localId !== localId));
  };

  const handleUpdateSubName = (localId: string, value: string) => {
    setSubProducts((prev) =>
      prev.map((s) => (s.localId === localId ? { ...s, name: value } : s))
    );
  };

  const handleAddVariantRow = (subLocalId: string, size = '') => {
    setSubProducts((prev) =>
      prev.map((s) => {
        if (s.localId !== subLocalId) return s;
        const lastUnit =
          s.variants.length > 0
            ? s.variants[s.variants.length - 1].default_unit
            : 'Piece';
        return {
          ...s,
          variants: [
            ...s.variants,
            createEmptyVariant(effectiveMainName, s.name, size, lastUnit),
          ],
        };
      })
    );
  };

  const handleBulkAddSizes = (subLocalId: string) => {
    setSubProducts((prev) =>
      prev.map((s) => {
        if (s.localId !== subLocalId) return s;
        const rawTokens = s.bulkSizeInput
          .split(/[,;\n]+/)
          .map((t) => t.trim())
          .filter(Boolean);
        if (rawTokens.length === 0) return s;

        const nonEmptyExisting = s.variants.filter((v) => v.variant_size.trim() !== '');
        const existingLower = new Set(
          nonEmptyExisting.map((v) => v.variant_size.trim().toLowerCase())
        );
        const lastUnit =
          nonEmptyExisting.length > 0
            ? nonEmptyExisting[nonEmptyExisting.length - 1].default_unit
            : s.variants.length > 0
            ? s.variants[s.variants.length - 1].default_unit
            : 'Piece';

        const appended: DraftVariant[] = [];
        for (const token of rawTokens) {
          if (!existingLower.has(token.toLowerCase())) {
            existingLower.add(token.toLowerCase());
            appended.push(
              createEmptyVariant(effectiveMainName, s.name, token, lastUnit)
            );
          }
        }

        return {
          ...s,
          bulkSizeInput: '',
          variants: [...nonEmptyExisting, ...appended],
        };
      })
    );
  };

  const handleCopySizesFromPrevious = (targetSubId: string, sourceSubId: string) => {
    const source = subProducts.find((s) => s.localId === sourceSubId);
    if (!source || source.variants.length === 0) return;
    setSubProducts((prev) =>
      prev.map((s) => {
        if (s.localId !== targetSubId) return s;
        const nonEmptyExisting = s.variants.filter((v) => v.variant_size.trim() !== '');
        const existingLower = new Set(
          nonEmptyExisting.map((v) => v.variant_size.trim().toLowerCase())
        );
        const copied = source.variants
          .filter((v) => v.variant_size.trim() && !existingLower.has(v.variant_size.trim().toLowerCase()))
          .map((v) =>
            createEmptyVariant(
              effectiveMainName,
              s.name,
              v.variant_size.trim(),
              v.default_unit
            )
          );
        return { ...s, variants: [...nonEmptyExisting, ...copied] };
      })
    );
  };

  const handleRemoveVariant = (subLocalId: string, varLocalId: string) => {
    setSubProducts((prev) =>
      prev.map((s) =>
        s.localId === subLocalId
          ? { ...s, variants: s.variants.filter((v) => v.localId !== varLocalId) }
          : s
      )
    );
  };

  const handleUpdateVariantField = (
    subLocalId: string,
    varLocalId: string,
    field: keyof DraftVariant,
    value: string
  ) => {
    setSubProducts((prev) =>
      prev.map((s) => {
        if (s.localId !== subLocalId) return s;
        return {
          ...s,
          variants: s.variants.map((v) => {
            if (v.localId !== varLocalId) return v;
            const next = { ...v, [field]: value };
            if (field === 'variant_size' && !v.sku.trim() && value.trim()) {
              next.sku = generateVariantSkuCandidate(effectiveMainName, s.name, value);
            }
            return next;
          }),
        };
      })
    );
  };

  const applyUnitToSubProduct = (subLocalId: string, unit: SupportedUnit) => {
    setSubProducts((prev) =>
      prev.map((s) =>
        s.localId === subLocalId
          ? {
              ...s,
              variants: s.variants.map((v) => ({ ...v, default_unit: unit })),
            }
          : s
      )
    );
  };

  const validateStep = (targetStep: number): string | null => {
    if (targetStep >= 1) {
      if (mainMode === 'existing') {
        if (!selectedMainId) return 'Please select an existing Main Product.';
      } else {
        if (!mainName.trim()) return 'Step 1: Main Product name is required.';
        if (
          existingMainProducts.some(
            (m) => m.name.trim().toLowerCase() === mainName.trim().toLowerCase()
          )
        ) {
          return `Main Product "${mainName.trim()}" already exists. Switch to "Add to Existing Main Product" or use a different name.`;
        }
      }
    }

    if (targetStep >= 2) {
      if (subProducts.length === 0) return 'Add at least one Sub-Product / Brand.';
      const seenSubs = new Set<string>();
      for (const s of subProducts) {
        const clean = s.name.trim();
        if (!clean) return 'Step 2: Every Sub-Product / Brand row must have a name.';
        const lower = clean.toLowerCase();
        if (seenSubs.has(lower)) {
          return `Duplicate Sub-Product / Brand name "${clean}".`;
        }
        seenSubs.add(lower);
      }
    }

    if (targetStep >= 3) {
      for (const s of subProducts) {
        if (s.variants.length === 0) {
          return `Step 3: Add at least one Size / Variant under "${s.name.trim()}".`;
        }
        const seenSizes = new Set<string>();
        for (const v of s.variants) {
          const cleanSize = v.variant_size.trim();
          if (!cleanSize) {
            return `Every variant under "${s.name.trim()}" needs a size/label.`;
          }
          const lower = cleanSize.toLowerCase();
          if (seenSizes.has(lower)) {
            return `Duplicate size "${cleanSize}" under "${s.name.trim()}".`;
          }
          seenSizes.add(lower);
        }
      }
    }

    if (targetStep >= 4) {
      const seenSkus = new Set<string>();
      for (const s of subProducts) {
        for (const v of s.variants) {
          const label = `${s.name.trim()} -> ${v.variant_size.trim()}`;
          if (v.sku.trim()) {
            const skuLower = v.sku.trim().toLowerCase();
            if (seenSkus.has(skuLower)) {
              return `Duplicate SKU "${v.sku.trim()}" found in draft (${label}).`;
            }
            seenSkus.add(skuLower);
          }
          if (v.purchase_price.trim() !== '') {
            const pur = Number(v.purchase_price);
            if (!Number.isFinite(pur) || pur < 0) {
              return `Invalid purchase price for ${label}.`;
            }
          }
          if (v.selling_price.trim() !== '') {
            const sell = Number(v.selling_price);
            if (!Number.isFinite(sell) || sell < 0) {
              return `Invalid selling price for ${label}.`;
            }
          }
          const op = v.opening_stock.trim() === '' ? 0 : Number(v.opening_stock);
          if (!Number.isFinite(op) || op < 0) {
            return `Opening stock cannot be negative for ${label}.`;
          }
          const minAlert =
            v.min_stock_alert.trim() === '' ? 0 : Number(v.min_stock_alert);
          if (!Number.isFinite(minAlert) || minAlert < 0) {
            return `Min stock alert cannot be negative for ${label}.`;
          }
        }
      }
    }

    return null;
  };

  const handleNext = () => {
    const err = validateStep(step);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    if (step === 2) {
      // Ensure every sub-product has at least an empty variant row or keep existing
      setSubProducts((prev) =>
        prev.map((s) =>
          s.variants.length > 0
            ? s
            : { ...s, variants: [createEmptyVariant(effectiveMainName, s.name, '')] }
        )
      );
    }
    if (step < 4) {
      setStep((s) => (s + 1) as 1 | 2 | 3 | 4);
    }
  };

  const handleBack = () => {
    setError(null);
    if (step > 1) {
      setStep((s) => (s - 1) as 1 | 2 | 3 | 4);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateStep(4);
    if (err) {
      setError(err);
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = createIdempotencyKey('hier');
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const payloadSubs = subProducts.map((s) => ({
        name: s.name.trim(),
        variants: s.variants.map((v) => ({
          variant_size: v.variant_size.trim(),
          sku:
            v.sku.trim() ||
            generateVariantSkuCandidate(effectiveMainName, s.name, v.variant_size),
          default_unit: v.default_unit,
          purchase_price:
            v.purchase_price.trim() === ''
              ? null
              : Math.round(Number(v.purchase_price) * 100) / 100,
          selling_price:
            v.selling_price.trim() === ''
              ? null
              : Math.round(Number(v.selling_price) * 100) / 100,
          opening_stock:
            v.opening_stock.trim() === ''
              ? 0
              : Math.round(Number(v.opening_stock) * 1000) / 1000,
          min_stock_alert:
            v.min_stock_alert.trim() === ''
              ? 0
              : Math.round(Number(v.min_stock_alert) * 1000) / 1000,
          supplier_name: v.supplier_name.trim() || null,
        })),
      }));

      const { error: rpcErr } = await supabase.rpc(
        'rpc_inventory_create_product_hierarchy',
        {
          p_main_product_id: mainMode === 'existing' ? selectedMainId : null,
          p_main_name: mainMode === 'new' ? mainName.trim() : null,
          p_main_description: mainDescription.trim() || null,
          p_sub_products: payloadSubs,
          p_idempotency_key: idempotencyKeyRef.current,
        }
      );

      if (rpcErr) throw rpcErr;

      idempotencyKeyRef.current = null;
      emitCacheInvalidation('inventory_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Failed creating nested products:', err);
      setError(err.message || 'Failed to save product hierarchy.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalDraftVariants = subProducts.reduce((sum, s) => sum + s.variants.length, 0);

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isSubmitting}
      backdropClassName="bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-4xl w-full my-auto flex flex-col max-h-[92vh] overflow-hidden"
    >
      {(requestClose) => (
        <>
          {/* Modal Header */}
          <div className="p-4 border-b border-border bg-light-background flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-primary text-2xl">account_tree</span>
              <div>
                <h2 className="text-sm font-bold text-text-primary">
                  Add Product Hierarchy
                </h2>
                <p className="text-[11px] text-text-muted">
                  Main Product → Sub-Products / Brands → Sizes / Variants &amp; Stock
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="p-1.5 text-text-muted hover:text-text-primary rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

          {/* 4-Step Indicator */}
          <div className="px-4 py-2.5 border-b border-border bg-white flex items-center gap-1.5 overflow-x-auto text-[11px]">
            {[
              { id: 1, label: '1. Main Product' },
              { id: 2, label: '2. Sub-Products / Brands' },
              { id: 3, label: '3. Sizes / Variants' },
              { id: 4, label: `4. SKU, Pricing & Stock (${totalDraftVariants})` },
            ].map((s, idx) => (
              <React.Fragment key={s.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (s.id < step) {
                      setError(null);
                      setStep(s.id as 1 | 2 | 3 | 4);
                    }
                  }}
                  disabled={s.id > step}
                  className={`px-2.5 py-1 rounded-md font-semibold whitespace-nowrap transition ${
                    step === s.id
                      ? 'bg-primary text-white shadow-xs'
                      : s.id < step
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                      : 'bg-light-background text-text-muted border border-border'
                  }`}
                >
                  {s.label}
                </button>
                {idx < 3 && (
                  <span className="material-symbols-outlined text-[14px] text-text-muted shrink-0">
                    chevron_right
                  </span>
                )}
              </React.Fragment>
            ))}
          </div>

          {/* Body */}
          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
            {error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg flex items-center gap-2">
                <span className="material-symbols-outlined text-[17px] shrink-0">error</span>
                <span>{error}</span>
              </div>
            )}

            {/* STEP 1: Main Product */}
            {step === 1 && (
              <div className="space-y-4 max-w-xl mx-auto py-2">
                {existingMainProducts.length > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMainMode('new')}
                      className={`py-2 px-3 rounded-lg border font-bold text-xs transition ${
                        mainMode === 'new'
                          ? 'bg-primary/10 border-primary text-primary'
                          : 'bg-light-background border-border text-text-secondary'
                      }`}
                    >
                      New Main Product
                    </button>
                    <button
                      type="button"
                      onClick={() => setMainMode('existing')}
                      className={`py-2 px-3 rounded-lg border font-bold text-xs transition ${
                        mainMode === 'existing'
                          ? 'bg-primary/10 border-primary text-primary'
                          : 'bg-light-background border-border text-text-secondary'
                      }`}
                    >
                      Add to Existing Main Product
                    </button>
                  </div>
                )}

                {mainMode === 'existing' ? (
                  <div>
                    <label className="block font-bold text-text-primary mb-1">
                      Select Existing Main Product <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={selectedMainId}
                      onChange={(e) => setSelectedMainId(e.target.value)}
                      className="w-full px-3 py-2.5 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-semibold"
                    >
                      <option value="">Choose Main Product...</option>
                      {existingMainProducts.map((mp) => (
                        <option key={mp.id} value={mp.id}>
                          {mp.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block font-bold text-text-primary mb-1">
                        Main Product Name <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        autoFocus
                        value={mainName}
                        onChange={(e) => setMainName(e.target.value)}
                        placeholder="e.g. Wire, Switches, Ceiling Fans, PVC Pipe..."
                        className="w-full px-3 py-2.5 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary text-sm font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-text-primary mb-1">
                        Category / Notes (Optional)
                      </label>
                      <input
                        type="text"
                        value={mainDescription}
                        onChange={(e) => setMainDescription(e.target.value)}
                        placeholder="e.g. Copper house wiring & industrial cables"
                        className="w-full px-3 py-2 border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            {/* STEP 2: Sub-Products / Brands */}
            {step === 2 && (
              <div className="space-y-3 max-w-2xl mx-auto">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-sm text-text-primary">
                      Sub-Products / Brands under &ldquo;{effectiveMainName}&rdquo;
                    </h3>
                    <p className="text-[11px] text-text-muted">
                      Add one or more brands or sub-categories (e.g. Ligend Wire, Polycab, Standard)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddSubProduct}
                    className="px-3 py-1.5 bg-primary/10 hover:bg-primary/20 text-primary font-bold rounded-lg flex items-center gap-1 transition"
                  >
                    <span className="material-symbols-outlined text-[16px]">add_circle</span>
                    <span>Add Brand</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {subProducts.map((sub, idx) => (
                    <div
                      key={sub.localId}
                      className="flex items-center gap-2 p-2.5 rounded-lg border border-border bg-light-background"
                    >
                      <span className="w-6 h-6 rounded-md bg-white border border-border flex items-center justify-center font-mono font-bold text-[11px] text-text-muted shrink-0">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        autoFocus={idx === subProducts.length - 1}
                        value={sub.name}
                        onChange={(e) => handleUpdateSubName(sub.localId, e.target.value)}
                        placeholder="Sub-Product / Brand name (e.g. Ligend Wire, Polycab)"
                        className="flex-1 px-3 py-2 bg-white border border-border rounded-lg focus:ring-1 focus:ring-primary font-medium"
                      />
                      {subProducts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSubProduct(sub.localId)}
                          className="p-1.5 text-text-muted hover:text-red-600 rounded-lg transition"
                          title="Remove sub-product"
                        >
                          <span className="material-symbols-outlined text-[18px]">delete</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* STEP 3: Sizes / Variants per Sub-Product */}
            {step === 3 && (
              <div className="space-y-4">
                <div>
                  <h3 className="font-bold text-sm text-text-primary">
                    Sizes &amp; Variants for &ldquo;{effectiveMainName}&rdquo;
                  </h3>
                  <p className="text-[11px] text-text-muted">
                    Add sizes individually or paste comma-separated sizes (e.g. 0.75 mm, 1 mm, 1.5 mm, 2.5 mm, 4 mm).
                  </p>
                </div>

                {subProducts.map((sub, sIdx) => (
                  <div
                    key={sub.localId}
                    className="border border-border rounded-xl p-3.5 bg-light-background/70 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-border">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-bold text-[11px]">
                          Brand #{sIdx + 1}
                        </span>
                        <span className="font-bold text-sm text-text-primary">{sub.name}</span>
                        <span className="text-[11px] text-text-muted font-mono">
                          ({sub.variants.length} sizes)
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {sIdx > 0 && subProducts[0].variants.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              handleCopySizesFromPrevious(sub.localId, subProducts[0].localId)
                            }
                            className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-border rounded-md hover:bg-zinc-50 text-text-primary transition"
                          >
                            Copy sizes from {subProducts[0].name}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleAddVariantRow(sub.localId)}
                          className="px-2.5 py-1 text-[11px] font-bold bg-primary text-white rounded-md hover:bg-primary-hover flex items-center gap-1 transition"
                        >
                          <span className="material-symbols-outlined text-[15px]">add</span>
                          <span>Add Variant</span>
                        </button>
                      </div>
                    </div>

                    {/* Quick Comma-Separated Bulk Add */}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={sub.bulkSizeInput}
                        onChange={(e) =>
                          setSubProducts((prev) =>
                            prev.map((item) =>
                              item.localId === sub.localId
                                ? { ...item, bulkSizeInput: e.target.value }
                                : item
                            )
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleBulkAddSizes(sub.localId);
                          }
                        }}
                        placeholder="Quick bulk add sizes: 0.75 mm, 1 mm, 1.5 mm, 2.5 mm, 4 mm"
                        className="flex-1 px-3 py-1.5 bg-white border border-border rounded-lg text-xs focus:ring-1 focus:ring-primary"
                      />
                      <button
                        type="button"
                        onClick={() => handleBulkAddSizes(sub.localId)}
                        className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-900 text-white font-semibold rounded-lg text-xs transition shrink-0"
                      >
                        Add Sizes
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {sub.variants.map((v, vIdx) => (
                        <div
                          key={v.localId}
                          className="flex items-center gap-1.5 bg-white p-1.5 rounded-lg border border-border"
                        >
                          <span className="text-[10px] font-mono text-text-muted px-1">
                            #{vIdx + 1}
                          </span>
                          <input
                            type="text"
                            value={v.variant_size}
                            onChange={(e) =>
                              handleUpdateVariantField(
                                sub.localId,
                                v.localId,
                                'variant_size',
                                e.target.value
                              )
                            }
                            placeholder="Size (e.g. 1.5 mm)"
                            className="flex-1 px-2 py-1 text-xs border border-border rounded focus:ring-1 focus:ring-primary font-medium min-w-0"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveVariant(sub.localId, v.localId)}
                            className="p-1 text-text-muted hover:text-red-600 rounded transition shrink-0"
                            title="Remove size"
                          >
                            <span className="material-symbols-outlined text-[15px]">close</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* STEP 4: Variant SKU, Pricing, Unit & Opening Stock */}
            {step === 4 && (
              <div className="space-y-4">
                <div>
                  <h3 className="font-bold text-sm text-text-primary">
                    Variant Pricing, SKUs &amp; Opening Stock — &ldquo;{effectiveMainName}&rdquo;
                  </h3>
                  <p className="text-[11px] text-text-muted">
                    Set independent SKU, unit, purchase price, selling price, and opening stock for every final variant.
                  </p>
                </div>

                {subProducts.map((sub) => (
                  <div
                    key={sub.localId}
                    className="border border-border rounded-xl overflow-hidden bg-white"
                  >
                    <div className="px-3.5 py-2.5 bg-light-background border-b border-border flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-text-primary flex items-center gap-2">
                        <span className="material-symbols-outlined text-[17px] text-primary">
                          branding_watermark
                        </span>
                        <span>
                          {effectiveMainName} → {sub.name}
                        </span>
                        <span className="text-[11px] font-mono text-text-muted">
                          ({sub.variants.length} variants)
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="text-text-muted">Set unit for all:</span>
                        <select
                          defaultValue=""
                          onChange={(e) => {
                            if (e.target.value) {
                              applyUnitToSubProduct(
                                sub.localId,
                                e.target.value as SupportedUnit
                              );
                            }
                          }}
                          className="px-2 py-1 border border-border rounded bg-white text-[11px] font-medium"
                        >
                          <option value="">Choose...</option>
                          {SUPPORTED_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-zinc-50 border-b border-border text-[10px] font-bold uppercase tracking-wider text-text-muted">
                            <th className="py-2 px-2.5 min-w-[110px]">Size / Variant *</th>
                            <th className="py-2 px-2.5 min-w-[130px]">SKU / Code</th>
                            <th className="py-2 px-2.5 w-24">Unit *</th>
                            <th className="py-2 px-2.5 w-28">Buy Price (₹)</th>
                            <th className="py-2 px-2.5 w-28">Sell Price (₹)</th>
                            <th className="py-2 px-2.5 w-24">Open Stock</th>
                            <th className="py-2 px-2.5 w-24">Min Alert</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {sub.variants.map((v) => (
                            <tr key={v.localId} className="hover:bg-zinc-50/70">
                              <td className="p-2">
                                <input
                                  type="text"
                                  required
                                  value={v.variant_size}
                                  onChange={(e) =>
                                    handleUpdateVariantField(
                                      sub.localId,
                                      v.localId,
                                      'variant_size',
                                      e.target.value
                                    )
                                  }
                                  className="w-full px-2 py-1.5 border border-border rounded bg-white font-semibold"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={v.sku}
                                  onChange={(e) =>
                                    handleUpdateVariantField(
                                      sub.localId,
                                      v.localId,
                                      'sku',
                                      e.target.value
                                    )
                                  }
                                  placeholder="Auto if blank"
                                  className="w-full px-2 py-1.5 border border-border rounded bg-white font-mono text-[11px]"
                                />
                              </td>
                              <td className="p-2">
                                <select
                                  value={v.default_unit}
                                  onChange={(e) =>
                                    handleUpdateVariantField(
                                      sub.localId,
                                      v.localId,
                                      'default_unit',
                                      e.target.value
                                    )
                                  }
                                  className="w-full px-1.5 py-1.5 border border-border rounded bg-white"
                                >
                                  {SUPPORTED_UNITS.map((u) => (
                                    <option key={u} value={u}>
                                      {u}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={v.purchase_price}
                                  onChange={(e) =>
                                    handleUpdateVariantField(
                                      sub.localId,
                                      v.localId,
                                      'purchase_price',
                                      e.target.value
                                    )
                                  }
                                  placeholder="0.00"
                                  className="w-full px-2 py-1.5 border border-border rounded bg-white font-mono text-right"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={v.selling_price}
                                  onChange={(e) =>
                                    handleUpdateVariantField(
                                      sub.localId,
                                      v.localId,
                                      'selling_price',
                                      e.target.value
                                    )
                                  }
                                  placeholder="0.00"
                                  className="w-full px-2 py-1.5 border border-border rounded bg-white font-mono font-bold text-right"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  value={v.opening_stock}
                                  onChange={(e) =>
                                    handleUpdateVariantField(
                                      sub.localId,
                                      v.localId,
                                      'opening_stock',
                                      e.target.value
                                    )
                                  }
                                  className="w-full px-2 py-1.5 border border-border rounded bg-white font-mono text-right"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="number"
                                  step="0.001"
                                  min="0"
                                  value={v.min_stock_alert}
                                  onChange={(e) =>
                                    handleUpdateVariantField(
                                      sub.localId,
                                      v.localId,
                                      'min_stock_alert',
                                      e.target.value
                                    )
                                  }
                                  className="w-full px-2 py-1.5 border border-border rounded bg-white font-mono text-right"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </form>

          {/* Footer Navigation */}
          <div className="p-4 border-t border-border bg-light-background flex items-center justify-between gap-2">
            <div>
              {step > 1 && !(initialMainProduct && step === 2) && (
                <button
                  type="button"
                  onClick={handleBack}
                  disabled={isSubmitting}
                  className="px-3.5 py-2 border border-border bg-white hover:bg-zinc-50 text-text-primary font-semibold rounded-lg text-xs flex items-center gap-1 transition"
                >
                  <span className="material-symbols-outlined text-[16px]">arrow_back</span>
                  <span>Back</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={requestClose}
                disabled={isSubmitting}
                className="px-3.5 py-2 border border-border bg-white hover:bg-zinc-50 text-text-muted font-semibold rounded-lg text-xs transition"
              >
                Cancel
              </button>

              {step < 4 ? (
                <button
                  type="button"
                  onClick={handleNext}
                  className="px-4 py-2 bg-primary hover:bg-primary-hover text-white font-bold rounded-lg text-xs shadow-xs flex items-center gap-1 transition"
                >
                  <span>Next</span>
                  <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-lg text-xs shadow-xs flex items-center gap-1.5 transition"
                >
                  {isSubmitting ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                      <span>Saving Hierarchy...</span>
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[16px]">check_circle</span>
                      <span>Save All Variants ({totalDraftVariants})</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </AnimatedModal>
  );
};
