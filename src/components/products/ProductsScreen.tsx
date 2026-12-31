import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { getHierarchyCatalog, subscribeCacheInvalidation } from '../../lib/appCache';
import type { MainProduct, Product, StockStatus, SubProduct } from '../../types';
import { ExportExcelControl } from '../common/ExportExcelControl';
import {
  aggregateVariantStats,
  formatStockQty,
  getProductStockStatus,
  getStockStatusMeta,
} from '../../utils/inventoryUtils';
import type { DeleteTarget } from './HierarchyItemModals';

const ProductModal = lazy(() =>
  import('./ProductModal').then((m) => ({ default: m.ProductModal }))
);
const ProductHierarchyWizardModal = lazy(() =>
  import('./ProductHierarchyWizardModal').then((m) => ({ default: m.ProductHierarchyWizardModal }))
);
const MainProductFormModal = lazy(() =>
  import('./HierarchyItemModals').then((m) => ({ default: m.MainProductFormModal }))
);
const SubProductFormModal = lazy(() =>
  import('./HierarchyItemModals').then((m) => ({ default: m.SubProductFormModal }))
);
const VariantFormModal = lazy(() =>
  import('./HierarchyItemModals').then((m) => ({ default: m.VariantFormModal }))
);
const DeleteHierarchyConfirmModal = lazy(() =>
  import('./HierarchyItemModals').then((m) => ({ default: m.DeleteHierarchyConfirmModal }))
);
const StockInwardModal = lazy(() =>
  import('./StockInwardModal').then((m) => ({ default: m.StockInwardModal }))
);
const StockAdjustmentModal = lazy(() =>
  import('./StockAdjustmentModal').then((m) => ({ default: m.StockAdjustmentModal }))
);
const InventoryMovementsPanel = lazy(() =>
  import('./InventoryMovementsPanel').then((m) => ({ default: m.InventoryMovementsPanel }))
);
const ProductDetailModal = lazy(() =>
  import('./ProductDetailModal').then((m) => ({ default: m.ProductDetailModal }))
);

interface ProductsScreenProps {
  isActive?: boolean;
}

const formatCurrencyINR = (val: number | null | undefined) => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  const num = Number(val);
  const sign = num < 0 ? '-' : '';
  return `${sign}₹${Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export const ProductsScreen: React.FC<ProductsScreenProps> = ({ isActive = true }) => {
  const [mainProducts, setMainProducts] = useState<MainProduct[]>([]);
  const [subProducts, setSubProducts] = useState<SubProduct[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Tabs & Filters
  const [activeSubTab, setActiveSubTab] = useState<'catalog' | 'movements'>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('all');
  const [expandedMainIds, setExpandedMainIds] = useState<Set<string>>(() => new Set());
  const [expandedSubIds, setExpandedSubIds] = useState<Set<string>>(() => new Set());
  const [standaloneExpanded, setStandaloneExpanded] = useState(true);

  // Modals State
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [wizardInitialMain, setWizardInitialMain] = useState<MainProduct | null>(null);
  const [mainModalState, setMainModalState] = useState<{
    open: boolean;
    mainProduct?: MainProduct | null;
  }>({ open: false });
  const [subModalState, setSubModalState] = useState<{
    open: boolean;
    mainProductId?: string;
    subProduct?: SubProduct | null;
  }>({ open: false });
  const [variantModalState, setVariantModalState] = useState<{
    open: boolean;
    mainProductId?: string;
    subProductId?: string;
    variant?: Product | null;
  }>({ open: false });
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  // Legacy single-item edit modal for unassigned standalone products
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);

  const [isStockInOpen, setIsStockInOpen] = useState(false);
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false);
  const [preselectedProduct, setPreselectedProduct] = useState<Product | null>(null);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const needsRefreshRef = useRef(false);

  const loadProducts = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      needsRefreshRef.current = false;

      const data = await getHierarchyCatalog();
      setMainProducts(data.main_products);
      setSubProducts(data.sub_products);
      setProducts(data.variants);
      // Auto-expand Main Products & Sub-Products so hierarchy and sub-products are immediately visible
      setExpandedMainIds((prev) => {
        const next = new Set(prev);
        data.main_products.forEach((m) => next.add(m.id));
        return next;
      });
      setExpandedSubIds((prev) => {
        const next = new Set(prev);
        data.sub_products.forEach((s) => next.add(s.id));
        return next;
      });
    } catch (err: any) {
      console.error('Failed to load nested product hierarchy:', err);
      setError(err.message || 'Failed to load products.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();

    const unsub = subscribeCacheInvalidation((scopes) => {
      if (scopes.has('products') || scopes.has('inventory') || scopes.has('bills') || scopes.has('all')) {
        if (isActiveRef.current) {
          loadProducts();
        } else {
          needsRefreshRef.current = true;
        }
      }
    });

    return unsub;
  }, [loadProducts]);

  useEffect(() => {
    if (isActive && needsRefreshRef.current) {
      loadProducts();
    }
  }, [isActive, loadProducts]);

  // Inventory Summary Metrics across all final variants / standalone products
  const summary = useMemo(() => {
    let totalStockUnits = 0;
    let totalStockValue = 0;
    let inStockCount = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let negativeStockCount = 0;

    products.forEach((p) => {
      const stock = Number(p.available_stock ?? 0);
      totalStockUnits += stock;
      if (p.stock_value !== null && p.stock_value !== undefined) {
        totalStockValue += Number(p.stock_value);
      }
      const status = getProductStockStatus(p);
      if (status === 'negative_stock') negativeStockCount++;
      else if (status === 'out_of_stock') outOfStockCount++;
      else if (status === 'low_stock') lowStockCount++;
      else inStockCount++;
    });

    return {
      totalMainProducts: mainProducts.length,
      totalVariants: products.length,
      totalStockUnits: Math.round(totalStockUnits * 1000) / 1000,
      totalStockValue: Math.round(totalStockValue * 100) / 100,
      inStockCount,
      lowStockCount,
      outOfStockCount,
      negativeStockCount,
    };
  }, [products, mainProducts.length]);

  const alertCount = summary.lowStockCount + summary.outOfStockCount + summary.negativeStockCount;

  const isFiltering = Boolean(searchQuery.trim() || statusFilter !== 'all');

  const matchesVariantFilter = useCallback(
    (p: Product) => {
      if (statusFilter !== 'all' && getProductStockStatus(p) !== statusFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          p.name.toLowerCase().includes(q) ||
          Boolean(p.main_product_name && p.main_product_name.toLowerCase().includes(q)) ||
          Boolean(p.sub_product_name && p.sub_product_name.toLowerCase().includes(q)) ||
          Boolean(p.variant_size && p.variant_size.toLowerCase().includes(q)) ||
          Boolean(p.sku && p.sku.toLowerCase().includes(q)) ||
          Boolean(p.barcode && p.barcode.toLowerCase().includes(q)) ||
          Boolean(p.default_unit && p.default_unit.toLowerCase().includes(q))
        );
      }
      return true;
    },
    [searchQuery, statusFilter]
  );

  // Build hierarchical tree structure with aggregated stocks & filter awareness
  const hierarchyTree = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return mainProducts
      .map((mp) => {
        const mainNameMatches = Boolean(q) && mp.name.toLowerCase().includes(q) && statusFilter === 'all';
        const childSubs = subProducts.filter((sp) => sp.main_product_id === mp.id);

        const mappedSubs = childSubs
          .map((sp) => {
            const subNameMatches = Boolean(q) && sp.name.toLowerCase().includes(q) && statusFilter === 'all';
            const allSubVariants = products.filter((v) => v.sub_product_id === sp.id);
            const visibleVariants =
              mainNameMatches || subNameMatches
                ? allSubVariants
                : allSubVariants.filter(matchesVariantFilter);

            const stats = aggregateVariantStats(allSubVariants);
            return {
              sub: sp,
              allVariants: allSubVariants,
              visibleVariants,
              stats,
              matchesSearch: subNameMatches || visibleVariants.length > 0,
            };
          })
          .filter((entry) => (!isFiltering ? true : entry.matchesSearch));

        const allMainVariants = products.filter((v) => v.main_product_id === mp.id);
        const mainStats = aggregateVariantStats(allMainVariants);

        const includeMain = !isFiltering || mainNameMatches || mappedSubs.length > 0;
        if (!includeMain) return null;

        return {
          main: mp,
          subs: mappedSubs,
          totalSubCount: childSubs.length,
          stats: mainStats,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [mainProducts, subProducts, products, searchQuery, statusFilter, isFiltering, matchesVariantFilter]);

  const standaloneProducts = useMemo(() => {
    return products.filter((p) => !p.main_product_id && matchesVariantFilter(p));
  }, [products, matchesVariantFilter]);

  const standaloneStats = useMemo(
    () => aggregateVariantStats(standaloneProducts),
    [standaloneProducts]
  );

  const toggleMainExpand = (id: string) => {
    setExpandedMainIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSubExpand = (id: string) => {
    setExpandedSubIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allExpanded =
    hierarchyTree.length > 0 && hierarchyTree.every((m) => expandedMainIds.has(m.main.id));

  const handleToggleExpandAll = () => {
    if (allExpanded) {
      setExpandedMainIds(new Set());
      setExpandedSubIds(new Set());
    } else {
      setExpandedMainIds(new Set(hierarchyTree.map((m) => m.main.id)));
      setExpandedSubIds(new Set(hierarchyTree.flatMap((m) => m.subs.map((s) => s.sub.id))));
    }
  };

  const renderVariantRowActions = (p: Product) => (
    <div className="flex items-center justify-end gap-1 whitespace-nowrap">
      <button
        type="button"
        onClick={() => setDetailProduct(p)}
        className="p-1.5 text-text-muted hover:text-primary hover:bg-zinc-100 rounded-md transition"
        title="View Details & History"
      >
        <span className="material-symbols-outlined text-[16px]">visibility</span>
      </button>
      <button
        type="button"
        onClick={() => {
          setPreselectedProduct(p);
          setIsStockInOpen(true);
        }}
        className="px-2 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition"
        title="Add Stock"
      >
        + Stock
      </button>
      <button
        type="button"
        onClick={() => {
          setPreselectedProduct(p);
          setIsAdjustModalOpen(true);
        }}
        className="px-2 py-1 text-[11px] font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-md transition"
        title="Adjust Stock"
      >
        Adjust
      </button>
      <button
        type="button"
        onClick={() => {
          if (p.main_product_id && p.sub_product_id) {
            setVariantModalState({ open: true, variant: p });
          } else {
            setProductToEdit(p);
            setIsProductModalOpen(true);
          }
        }}
        className="px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10 border border-border rounded-md transition"
        title="Edit Variant & Prices"
      >
        Edit
      </button>
      <button
        type="button"
        onClick={() =>
          setDeleteTarget({
            level: 'variant',
            id: p.id,
            label: p.name,
            detail: 'This removes the variant from active billing and inventory.',
          })
        }
        className="p-1.5 text-text-muted hover:text-red-600 hover:bg-red-50 rounded-md transition"
        title="Remove Variant"
      >
        <span className="material-symbols-outlined text-[16px]">delete</span>
      </button>
    </div>
  );

  const renderVariantTable = (variants: Product[], isStandalone = false) => (
    <>
      {/* Desktop Table */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-zinc-50 border-y border-border text-[10px] text-text-muted font-bold tracking-wider uppercase">
              <th className="py-2.5 px-3">{isStandalone ? 'Product Name' : 'Size / Variant'}</th>
              <th className="py-2.5 px-3">SKU / Code</th>
              <th className="py-2.5 px-3 text-right">Available Stock</th>
              <th className="py-2.5 px-3 text-right">Total Stock Added</th>
              <th className="py-2.5 px-3 text-right">Total Sold</th>
              <th className="py-2.5 px-3 text-right">Purchase Price</th>
              <th className="py-2.5 px-3 text-right">Selling Price</th>
              <th className="py-2.5 px-3 text-right">Stock Value</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-xs">
            {variants.map((p) => {
              const st = getProductStockStatus(p);
              const meta = getStockStatusMeta(st);
              const avail = Number(p.available_stock ?? 0);
              const totalAdded = Number(p.total_added ?? 0);
              const totalSold = Number(p.total_sold ?? 0);

              return (
                <tr
                  key={p.id}
                  onClick={() => setDetailProduct(p)}
                  className="hover:bg-zinc-50/80 transition cursor-pointer"
                >
                  <td className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailProduct(p);
                      }}
                      className="font-bold text-primary hover:underline text-left"
                    >
                      {isStandalone ? p.name : p.variant_size || p.name}
                    </button>
                    <div className="text-[10px] text-text-muted">
                      Min Alert: {formatStockQty(p.min_stock_alert ?? 0)} {p.default_unit || 'Piece'}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-text-secondary">
                    {p.sku || p.barcode || '—'}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono font-extrabold whitespace-nowrap ${
                      avail < 0 ? 'text-red-700' : avail === 0 ? 'text-orange-700' : 'text-text-primary'
                    }`}
                  >
                    {formatStockQty(avail)}{' '}
                    <span className="text-[10px] font-sans font-semibold text-text-muted">
                      {p.default_unit || 'Piece'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                    {formatStockQty(totalAdded)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {formatStockQty(totalSold)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-text-secondary whitespace-nowrap">
                    {formatCurrencyINR(p.purchase_price)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-text-primary whitespace-nowrap">
                    {formatCurrencyINR(p.selling_price)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono font-semibold whitespace-nowrap ${
                      p.stock_value !== null && p.stock_value !== undefined && Number(p.stock_value) < 0
                        ? 'text-red-700'
                        : 'text-text-primary'
                    }`}
                  >
                    {formatCurrencyINR(p.stock_value)}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.badgeClass}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                      <span>{meta.label}</span>
                    </span>
                  </td>
                  <td className="py-2.5 px-3" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      {isStandalone && mainProducts.length > 0 && subProducts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setVariantModalState({ open: true, variant: p })}
                          className="px-2 py-1 text-[10px] font-semibold text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-md transition"
                          title="Assign into Main / Sub Hierarchy"
                        >
                          Organize
                        </button>
                      )}
                      {renderVariantRowActions(p)}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="lg:hidden divide-y divide-border">
        {variants.map((p) => {
          const st = getProductStockStatus(p);
          const meta = getStockStatusMeta(st);
          const avail = Number(p.available_stock ?? 0);

          return (
            <div key={p.id} className="p-3 space-y-2 bg-white">
              <div className="flex items-start justify-between gap-2">
                <button type="button" onClick={() => setDetailProduct(p)} className="text-left">
                  <div className="font-bold text-xs text-primary hover:underline">
                    {isStandalone ? p.name : p.variant_size || p.name}
                  </div>
                  <div className="text-[10px] font-mono text-text-muted">
                    {p.sku || p.barcode || 'No SKU'} • Unit: {p.default_unit || 'Piece'}
                  </div>
                </button>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${meta.badgeClass}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                  <span>{meta.label}</span>
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 bg-light-background p-2 rounded-lg border border-border text-[11px] font-mono">
                <div>
                  <span className="text-[9px] font-sans uppercase text-text-muted block">Stock</span>
                  <strong className={avail < 0 ? 'text-red-700' : 'text-text-primary'}>
                    {formatStockQty(avail)} {p.default_unit}
                  </strong>
                </div>
                <div>
                  <span className="text-[9px] font-sans uppercase text-text-muted block">Buy / Sell</span>
                  <span>{formatCurrencyINR(p.purchase_price)}</span>
                  <span className="mx-0.5">/</span>
                  <strong className="text-primary">{formatCurrencyINR(p.selling_price)}</strong>
                </div>
                <div className="text-right">
                  <span className="text-[9px] font-sans uppercase text-text-muted block">Value</span>
                  <strong>{formatCurrencyINR(p.stock_value)}</strong>
                </div>
              </div>

              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                {renderVariantRowActions(p)}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );

  return (
    <div className="space-y-4">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-border shadow-xs">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="material-symbols-outlined text-2xl text-primary">inventory_2</span>
            <h1 className="text-lg font-bold text-text-primary tracking-tight">
              Products &amp; Inventory Hierarchy
            </h1>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200">
              {mainProducts.length} Main • {products.length} Variants
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            3-level product catalog (Main Product → Sub-Product / Brand → Size / Variant) with independent SKUs, pricing, and live stock totals
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ExportExcelControl
            title="Products & Inventory"
            description="Export sales metrics, available stock, total added, net sold, prices, stock value & status"
            defaultPreset="this_month"
            compactMobile
            activeFilterSummary={
              [
                statusFilter !== 'all' ? `Status: ${getStockStatusMeta(statusFilter).label}` : '',
                searchQuery.trim() ? `Search: "${searchQuery.trim()}"` : '',
              ]
                .filter(Boolean)
                .join(' • ') || undefined
            }
            onExport={async ({ preset, customStart, customEnd }) => {
              const svc = await import('../../utils/excelExportService');
              return svc.runProductsPageExport({
                preset,
                customStart,
                customEnd,
                searchQuery,
                statusFilter,
              });
            }}
          />

          <button
            type="button"
            onClick={loadProducts}
            disabled={loading}
            className="p-2 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg border border-border transition flex items-center justify-center"
            title="Refresh inventory"
          >
            <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPreselectedProduct(null);
              setIsAdjustModalOpen(true);
            }}
            disabled={products.length === 0}
            className="py-2 px-3 bg-white hover:bg-zinc-50 disabled:opacity-40 text-text-primary border border-border text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[17px] text-purple-700">tune</span>
            <span>Adjust Stock</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPreselectedProduct(null);
              setIsStockInOpen(true);
            }}
            disabled={products.length === 0}
            className="py-2 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[17px]">add_shopping_cart</span>
            <span>Add Stock</span>
          </button>

          <button
            type="button"
            onClick={() => setMainModalState({ open: true, mainProduct: null })}
            className="py-2 px-3 bg-white hover:bg-zinc-50 text-text-primary border border-border text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[16px] text-primary">category</span>
            <span>+ Main Product</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setSubModalState({
                open: true,
                mainProductId: mainProducts[0]?.id,
                subProduct: null,
              })
            }
            className="py-2 px-3 bg-white hover:bg-zinc-50 text-text-primary border border-border text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[16px] text-primary">branding_watermark</span>
            <span>+ Sub-Product</span>
          </button>

          {subProducts.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setVariantModalState({
                  open: true,
                  mainProductId: mainProducts[0]?.id,
                  subProductId: subProducts[0]?.id,
                  variant: null,
                })
              }
              className="py-2 px-3 bg-white hover:bg-zinc-50 text-text-primary border border-border text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
            >
              <span className="material-symbols-outlined text-[16px] text-primary">straighten</span>
              <span>+ Variant / Size</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setWizardInitialMain(null);
              setIsWizardOpen(true);
            }}
            className="py-2 px-3.5 bg-primary hover:bg-primary-hover active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            <span>Add Product</span>
          </button>
        </div>
      </div>

      {/* 2. Inventory Dashboard KPI Cards */}
      <div className="vm-section-enter vm-stagger-1 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setActiveSubTab('catalog');
            setStatusFilter('all');
          }}
          className={`vm-card-hover text-left bg-white border rounded-xl p-3.5 shadow-xs transition hover:border-primary/40 ${
            statusFilter === 'all' && activeSubTab === 'catalog'
              ? 'border-primary ring-1 ring-primary/20'
              : 'border-border'
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted block">
            Total Products
          </span>
          <span className="text-xl font-extrabold font-mono text-text-primary mt-1 block">
            {summary.totalVariants}
          </span>
          <span className="text-[10px] text-text-muted block mt-0.5">
            {summary.totalMainProducts} main • Value: {formatCurrencyINR(summary.totalStockValue)}
          </span>
        </button>

        <div className="bg-white border border-border rounded-xl p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted block">
            Total Stock Items
          </span>
          <span className="text-xl font-extrabold font-mono text-primary mt-1 block">
            {formatStockQty(summary.totalStockUnits)}
          </span>
          <span className="text-[10px] text-text-muted block mt-0.5">Across all sub-products</span>
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveSubTab('catalog');
            setStatusFilter(statusFilter === 'low_stock' ? 'all' : 'low_stock');
          }}
          className={`text-left bg-white border rounded-xl p-3.5 shadow-xs transition hover:border-amber-400 ${
            statusFilter === 'low_stock'
              ? 'border-amber-500 ring-1 ring-amber-300 bg-amber-50/40'
              : 'border-border'
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">
            Low Stock Products
          </span>
          <span className="text-xl font-extrabold font-mono text-amber-700 mt-1 block">
            {summary.lowStockCount}
          </span>
          <span className="text-[10px] text-text-muted block mt-0.5">At or below min level</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSubTab('catalog');
            setStatusFilter(statusFilter === 'out_of_stock' ? 'all' : 'out_of_stock');
          }}
          className={`text-left bg-white border rounded-xl p-3.5 shadow-xs transition hover:border-orange-400 ${
            statusFilter === 'out_of_stock'
              ? 'border-orange-500 ring-1 ring-orange-300 bg-orange-50/40'
              : 'border-border'
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-orange-800 block">
            Out of Stock Products
          </span>
          <span className="text-xl font-extrabold font-mono text-orange-700 mt-1 block">
            {summary.outOfStockCount}
          </span>
          <span className="text-[10px] text-text-muted block mt-0.5">Zero units available</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSubTab('catalog');
            setStatusFilter(statusFilter === 'negative_stock' ? 'all' : 'negative_stock');
          }}
          className={`col-span-2 sm:col-span-1 text-left bg-white border rounded-xl p-3.5 shadow-xs transition hover:border-red-400 ${
            statusFilter === 'negative_stock'
              ? 'border-red-500 ring-1 ring-red-300 bg-red-50/40'
              : 'border-border'
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-red-700 block">
            Negative Stock Products
          </span>
          <span className="text-xl font-extrabold font-mono text-red-700 mt-1 block">
            {summary.negativeStockCount}
          </span>
          <span className="text-[10px] text-text-muted block mt-0.5">Override deficits</span>
        </button>
      </div>

      {/* 3. Active Stock Alert Banner */}
      {alertCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900">
            <span className="material-symbols-outlined text-[19px] text-amber-600 shrink-0">
              notifications_active
            </span>
            <span>
              <strong>Stock Alerts:</strong>{' '}
              {summary.negativeStockCount > 0 && (
                <span className="text-red-700 font-bold mr-2">{summary.negativeStockCount} Negative</span>
              )}
              {summary.outOfStockCount > 0 && (
                <span className="text-orange-800 font-bold mr-2">{summary.outOfStockCount} Out of Stock</span>
              )}
              {summary.lowStockCount > 0 && (
                <span className="text-amber-800 font-bold">{summary.lowStockCount} Low Stock</span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {summary.negativeStockCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveSubTab('catalog');
                  setStatusFilter('negative_stock');
                }}
                className="px-2.5 py-1 rounded-md bg-red-100 text-red-800 font-semibold border border-red-200 hover:bg-red-200 transition"
              >
                View Negative
              </button>
            )}
            {summary.outOfStockCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveSubTab('catalog');
                  setStatusFilter('out_of_stock');
                }}
                className="px-2.5 py-1 rounded-md bg-orange-100 text-orange-800 font-semibold border border-orange-200 hover:bg-orange-200 transition"
              >
                View Out of Stock
              </button>
            )}
            {summary.lowStockCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveSubTab('catalog');
                  setStatusFilter('low_stock');
                }}
                className="px-2.5 py-1 rounded-md bg-amber-100 text-amber-900 font-semibold border border-amber-300 hover:bg-amber-200 transition"
              >
                View Low Stock
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4. Sub-Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-border pb-1 flex-wrap">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSubTab('catalog')}
            className={`px-3.5 py-2 text-xs font-bold rounded-lg flex items-center gap-1.5 transition ${
              activeSubTab === 'catalog'
                ? 'bg-primary text-white shadow-xs'
                : 'text-text-muted hover:text-text-primary hover:bg-white border border-transparent hover:border-border'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">account_tree</span>
            <span>Product Catalog Hierarchy</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('movements')}
            className={`px-3.5 py-2 text-xs font-bold rounded-lg flex items-center gap-1.5 transition ${
              activeSubTab === 'movements'
                ? 'bg-primary text-white shadow-xs'
                : 'text-text-muted hover:text-text-primary hover:bg-white border border-transparent hover:border-border'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">history</span>
            <span>Movement History</span>
          </button>
        </div>

        {activeSubTab === 'catalog' && hierarchyTree.length > 0 && (
          <button
            type="button"
            onClick={handleToggleExpandAll}
            className="px-3 py-1.5 text-[11px] font-semibold border border-border bg-white hover:bg-zinc-50 rounded-lg text-text-secondary flex items-center gap-1 transition"
          >
            <span className="material-symbols-outlined text-[15px]">
              {allExpanded ? 'unfold_less' : 'unfold_more'}
            </span>
            <span>{allExpanded ? 'Collapse All' : 'Expand All'}</span>
          </button>
        )}
      </div>

      {/* Error Banner */}
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">error</span>
            <span>{error}</span>
          </div>
          <button type="button" onClick={loadProducts} className="underline font-bold hover:text-red-900">
            Retry
          </button>
        </div>
      )}

      {activeSubTab === 'movements' ? (
        <Suspense
          fallback={
            <div className="bg-white border border-border rounded-xl p-10 text-center text-xs text-text-muted">
              Loading movement history...
            </div>
          }
        >
          <InventoryMovementsPanel products={products} isActive={isActive && activeSubTab === 'movements'} />
        </Suspense>
      ) : (
        <>
          {/* Search & Status Filter Bar */}
          <div className="vm-section-enter vm-stagger-2 bg-white border border-border rounded-xl p-3.5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1">
              <span className="material-symbols-outlined absolute left-3 top-2.5 text-[18px] text-text-muted">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search main product, brand, size, SKU, or unit..."
                className="w-full pl-9 pr-8 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-2.5 text-text-muted hover:text-text-primary"
                >
                  <span className="material-symbols-outlined text-[16px]">close</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: `All (${products.length})` },
                  { id: 'in_stock', label: `In Stock (${summary.inStockCount})` },
                  { id: 'low_stock', label: `Low Stock (${summary.lowStockCount})` },
                  { id: 'out_of_stock', label: `Out of Stock (${summary.outOfStockCount})` },
                  { id: 'negative_stock', label: `Negative (${summary.negativeStockCount})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition ${
                    statusFilter === pill.id
                      ? 'bg-zinc-900 text-white border-zinc-900'
                      : 'bg-white text-text-muted border-border hover:bg-zinc-50'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {/* 5. Nested 3-Level Product Tree */}
          <div className="vm-section-enter vm-stagger-3 space-y-3">
            {loading ? (
              <div className="bg-white border border-border rounded-xl py-16 text-center space-y-2 shadow-xs">
                <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs text-text-muted">Loading nested product hierarchy...</p>
              </div>
            ) : hierarchyTree.length === 0 && standaloneProducts.length === 0 ? (
              <div className="bg-white border border-border rounded-xl py-16 text-center space-y-2.5 px-4 shadow-xs">
                <span className="material-symbols-outlined text-4xl text-text-muted">account_tree</span>
                <h3 className="text-sm font-bold text-text-primary">No matching products found</h3>
                <p className="text-xs text-text-muted max-w-sm mx-auto">
                  {isFiltering
                    ? 'No main products, brands, or sizes matched your current filter.'
                    : 'Click "Add Product" to create your first Main Product → Brand → Variant hierarchy.'}
                </p>
                {isFiltering ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('all');
                    }}
                    className="mt-2 px-3 py-1.5 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition"
                  >
                    Clear Filters
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setWizardInitialMain(null);
                      setIsWizardOpen(true);
                    }}
                    className="mt-2 px-4 py-2 text-xs font-bold text-white bg-primary hover:bg-primary-hover rounded-lg transition"
                  >
                    + Add Product Hierarchy
                  </button>
                )}
              </div>
            ) : (
              <>
                {hierarchyTree.map(({ main, subs, stats }) => {
                  const isMainOpen = isFiltering || expandedMainIds.has(main.id);
                  const mainStatusMeta = getStockStatusMeta(stats.worstStatus);

                  return (
                    <div
                      key={main.id}
                      className="bg-white border border-border rounded-xl shadow-xs overflow-hidden"
                    >
                      {/* LEVEL 1: Main Product Row */}
                      <div
                        onClick={() => toggleMainExpand(main.id)}
                        className="p-3.5 sm:px-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 cursor-pointer hover:bg-light-background/70 transition"
                      >
                        <div className="flex items-start sm:items-center gap-2.5">
                          <span className="material-symbols-outlined text-[20px] text-text-muted mt-0.5 sm:mt-0 transition-transform">
                            {isMainOpen ? 'expand_more' : 'chevron_right'}
                          </span>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-extrabold text-text-primary">
                                {main.name}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200">
                                {subs.length} {subs.length === 1 ? 'Sub-Product' : 'Sub-Products'}
                              </span>
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 border border-zinc-200">
                                {stats.variantCount} {stats.variantCount === 1 ? 'Variant' : 'Variants'}
                              </span>
                              {stats.variantCount > 0 && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${mainStatusMeta.badgeClass}`}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${mainStatusMeta.dotClass}`} />
                                  <span>{mainStatusMeta.label}</span>
                                </span>
                              )}
                            </div>
                            {main.description && (
                              <p className="text-[11px] text-text-muted mt-0.5">{main.description}</p>
                            )}
                          </div>
                        </div>

                        <div
                          className="flex flex-wrap items-center justify-between lg:justify-end gap-3 text-xs pl-7 lg:pl-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center gap-4 font-mono">
                            <div>
                              <span className="block text-[9px] font-sans uppercase text-text-muted font-bold">
                                Total Stock
                              </span>
                              <strong className="text-text-primary font-extrabold">
                                {stats.stockByUnitLabel}
                              </strong>
                            </div>
                            {stats.totalStockValue !== null && (
                              <div>
                                <span className="block text-[9px] font-sans uppercase text-text-muted font-bold">
                                  Stock Value
                                </span>
                                <strong className="text-text-primary">
                                  {formatCurrencyINR(stats.totalStockValue)}
                                </strong>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() =>
                                setSubModalState({
                                  open: true,
                                  mainProductId: main.id,
                                  subProduct: null,
                                })
                              }
                              className="px-2.5 py-1 text-[11px] font-bold text-primary bg-primary/10 hover:bg-primary/20 rounded-md transition"
                            >
                              + Brand
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setWizardInitialMain(main);
                                setIsWizardOpen(true);
                              }}
                              className="px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition"
                              title="Add brand + multiple variants wizard"
                            >
                              + Multi-Variant
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setMainModalState({ open: true, mainProduct: main })
                              }
                              className="px-2 py-1 text-[11px] font-semibold text-text-primary hover:bg-zinc-100 border border-border rounded-md transition"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  level: 'main',
                                  id: main.id,
                                  label: main.name,
                                  detail: `Includes ${subs.length} sub-product(s) and ${stats.variantCount} variant(s).`,
                                })
                              }
                              className="p-1.5 text-text-muted hover:text-red-600 hover:bg-red-50 rounded-md transition"
                              title="Remove Main Product"
                            >
                              <span className="material-symbols-outlined text-[16px]">delete</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* LEVEL 2: Sub-Products under Expanded Main Product */}
                      {isMainOpen && (
                        <div className="border-t border-border bg-light-background/60 p-3 sm:p-4 space-y-2.5">
                          {subs.length === 0 ? (
                            <div className="p-4 bg-white border border-dashed border-border rounded-lg text-center text-xs text-text-muted flex flex-col sm:flex-row items-center justify-center gap-2">
                              <span>No sub-products / brands added under {main.name} yet.</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSubModalState({
                                    open: true,
                                    mainProductId: main.id,
                                    subProduct: null,
                                  })
                                }
                                className="text-primary font-bold hover:underline"
                              >
                                + Add First Brand / Sub-Product
                              </button>
                            </div>
                          ) : (
                            subs.map(({ sub, visibleVariants, stats: subStats }) => {
                              const isSubOpen = isFiltering || expandedSubIds.has(sub.id);
                              const subStatusMeta = getStockStatusMeta(subStats.worstStatus);

                              return (
                                <div
                                  key={sub.id}
                                  className="bg-white border border-border rounded-lg overflow-hidden shadow-2xs"
                                >
                                  <div
                                    onClick={() => toggleSubExpand(sub.id)}
                                    className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer hover:bg-zinc-50/80 transition"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="material-symbols-outlined text-[18px] text-text-muted">
                                        {isSubOpen ? 'expand_more' : 'chevron_right'}
                                      </span>
                                      <span className="material-symbols-outlined text-[16px] text-primary">
                                        branding_watermark
                                      </span>
                                      <span className="font-bold text-xs text-text-primary">
                                        {sub.name}
                                      </span>
                                      <span className="text-[10px] font-mono text-text-muted px-1.5 py-0.5 bg-light-background border border-border rounded">
                                        {subStats.variantCount} sizes
                                      </span>
                                      {subStats.variantCount > 0 && (
                                        <span
                                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${subStatusMeta.badgeClass}`}
                                        >
                                          <span className={`w-1.5 h-1.5 rounded-full ${subStatusMeta.dotClass}`} />
                                          <span>{subStats.stockByUnitLabel}</span>
                                        </span>
                                      )}
                                    </div>

                                    <div
                                      className="flex items-center gap-1.5 flex-wrap pl-6 sm:pl-0"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setVariantModalState({
                                            open: true,
                                            mainProductId: main.id,
                                            subProductId: sub.id,
                                            variant: null,
                                          })
                                        }
                                        className="px-2 py-1 text-[11px] font-bold text-primary bg-primary/10 hover:bg-primary/20 rounded-md transition"
                                      >
                                        + Size / Variant
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSubModalState({
                                            open: true,
                                            mainProductId: main.id,
                                            subProduct: sub,
                                          })
                                        }
                                        className="px-2 py-1 text-[11px] font-semibold text-text-primary hover:bg-zinc-100 border border-border rounded-md transition"
                                      >
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDeleteTarget({
                                            level: 'sub',
                                            id: sub.id,
                                            label: `${main.name} → ${sub.name}`,
                                            detail: `Includes ${subStats.variantCount} variant(s).`,
                                          })
                                        }
                                        className="p-1 text-text-muted hover:text-red-600 hover:bg-red-50 rounded-md transition"
                                        title="Remove Sub-Product"
                                      >
                                        <span className="material-symbols-outlined text-[15px]">delete</span>
                                      </button>
                                    </div>
                                  </div>

                                  {/* LEVEL 3: Variants / Sizes */}
                                  {isSubOpen && (
                                    <div>
                                      {visibleVariants.length === 0 ? (
                                        <div className="p-3 border-t border-border text-center text-[11px] text-text-muted">
                                          No variants in {sub.name}.{' '}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setVariantModalState({
                                                open: true,
                                                mainProductId: main.id,
                                                subProductId: sub.id,
                                                variant: null,
                                              })
                                            }
                                            className="text-primary font-bold hover:underline"
                                          >
                                            + Add Variant Size
                                          </button>
                                        </div>
                                      ) : (
                                        renderVariantTable(visibleVariants, false)
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Standalone / Legacy Direct Items Card */}
                {standaloneProducts.length > 0 && (
                  <div className="bg-white border border-border rounded-xl shadow-xs overflow-hidden">
                    <div
                      onClick={() => setStandaloneExpanded((v) => !v)}
                      className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer hover:bg-light-background/70 transition"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="material-symbols-outlined text-[20px] text-text-muted">
                          {standaloneExpanded || isFiltering ? 'expand_more' : 'chevron_right'}
                        </span>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-extrabold text-text-primary">
                              Direct / Standalone Products
                            </span>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 border border-zinc-200">
                              {standaloneProducts.length}{' '}
                              {standaloneProducts.length === 1 ? 'Item' : 'Items'}
                            </span>
                          </div>
                          <p className="text-[11px] text-text-muted mt-0.5">
                            Existing single items or custom billed items (click &ldquo;Organize&rdquo; to place under a Main Product &amp; Brand)
                          </p>
                        </div>
                      </div>

                      <div className="font-mono text-xs pl-7 sm:pl-0">
                        <span className="text-[10px] font-sans uppercase text-text-muted font-bold mr-2">
                          Combined Stock:
                        </span>
                        <strong className="text-text-primary">{standaloneStats.stockByUnitLabel}</strong>
                      </div>
                    </div>

                    {(standaloneExpanded || isFiltering) &&
                      renderVariantTable(standaloneProducts, true)}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* Modals */}
      {detailProduct && (
        <Suspense fallback={null}>
          <ProductDetailModal
            isOpen={true}
            product={detailProduct}
            onClose={() => setDetailProduct(null)}
            onAddStock={(prod) => {
              setPreselectedProduct(prod);
              setIsStockInOpen(true);
            }}
            onAdjustStock={(prod) => {
              setPreselectedProduct(prod);
              setIsAdjustModalOpen(true);
            }}
            onEditProduct={(prod) => {
              if (prod.main_product_id && prod.sub_product_id) {
                setVariantModalState({ open: true, variant: prod });
              } else {
                setProductToEdit(prod);
                setIsProductModalOpen(true);
              }
            }}
          />
        </Suspense>
      )}

      {isWizardOpen && (
        <Suspense fallback={null}>
          <ProductHierarchyWizardModal
            isOpen={true}
            existingMainProducts={mainProducts}
            initialMainProduct={wizardInitialMain}
            onClose={() => {
              setIsWizardOpen(false);
              setWizardInitialMain(null);
            }}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}

      {mainModalState.open && (
        <Suspense fallback={null}>
          <MainProductFormModal
            isOpen={true}
            mainProduct={mainModalState.mainProduct}
            onClose={() => setMainModalState({ open: false })}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}

      {subModalState.open && (
        <Suspense fallback={null}>
          <SubProductFormModal
            isOpen={true}
            mainProducts={mainProducts}
            initialMainProductId={subModalState.mainProductId}
            subProduct={subModalState.subProduct}
            onClose={() => setSubModalState({ open: false })}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}

      {variantModalState.open && (
        <Suspense fallback={null}>
          <VariantFormModal
            isOpen={true}
            mainProducts={mainProducts}
            subProducts={subProducts}
            initialMainProductId={variantModalState.mainProductId}
            initialSubProductId={variantModalState.subProductId}
            variantToEdit={variantModalState.variant}
            onClose={() => setVariantModalState({ open: false })}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}

      {deleteTarget && (
        <Suspense fallback={null}>
          <DeleteHierarchyConfirmModal
            target={deleteTarget}
            onClose={() => setDeleteTarget(null)}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}

      {isProductModalOpen && (
        <Suspense fallback={null}>
          <ProductModal
            isOpen={true}
            productToEdit={productToEdit}
            existingProducts={products}
            onClose={() => {
              setIsProductModalOpen(false);
              setProductToEdit(null);
            }}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}

      {isStockInOpen && (
        <Suspense fallback={null}>
          <StockInwardModal
            isOpen={true}
            products={products}
            preselectedProduct={preselectedProduct}
            onClose={() => {
              setIsStockInOpen(false);
              setPreselectedProduct(null);
            }}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}

      {isAdjustModalOpen && (
        <Suspense fallback={null}>
          <StockAdjustmentModal
            isOpen={true}
            products={products}
            preselectedProduct={preselectedProduct}
            onClose={() => {
              setIsAdjustModalOpen(false);
              setPreselectedProduct(null);
            }}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}
    </div>
  );
};
