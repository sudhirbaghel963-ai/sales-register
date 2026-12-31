import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { getCategoryCatalog, subscribeCacheInvalidation } from '../../lib/appCache';
import type { Category, Product, StockStatus, SubCategory } from '../../types';
import { ExportExcelControl } from '../common/ExportExcelControl';
import {
  aggregateCategoryStats,
  formatStockQty,
  getProductStockStatus,
  getStockStatusMeta,
} from '../../utils/inventoryUtils';
import type { DeleteCategoryTarget } from './HierarchyItemModals';

const ProductModal = lazy(() =>
  import('./ProductModal').then((m) => ({ default: m.ProductModal }))
);
const CategoryFormModal = lazy(() =>
  import('./HierarchyItemModals').then((m) => ({ default: m.CategoryFormModal }))
);
const SubCategoryFormModal = lazy(() =>
  import('./HierarchyItemModals').then((m) => ({ default: m.SubCategoryFormModal }))
);
const DeleteCategoryConfirmModal = lazy(() =>
  import('./HierarchyItemModals').then((m) => ({ default: m.DeleteCategoryConfirmModal }))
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
  const [categories, setCategories] = useState<Category[]>([]);
  const [subCategories, setSubCategories] = useState<SubCategory[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Tabs & Filters
  const [activeSubTab, setActiveSubTab] = useState<'catalog' | 'movements'>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<Set<string>>(() => new Set());
  const [expandedSubCategoryIds, setExpandedSubCategoryIds] = useState<Set<string>>(() => new Set());
  const [uncategorizedExpanded, setUncategorizedExpanded] = useState(true);

  // Modals State
  const [categoryModalState, setCategoryModalState] = useState<{
    open: boolean;
    category?: Category | null;
  }>({ open: false });
  const [subCategoryModalState, setSubCategoryModalState] = useState<{
    open: boolean;
    categoryId?: string;
    subCategory?: SubCategory | null;
  }>({ open: false });
  const [productModalState, setProductModalState] = useState<{
    open: boolean;
    initialCategoryId?: string | null;
    initialSubCategoryId?: string | null;
    productToEdit?: Product | null;
  }>({ open: false });
  const [deleteTarget, setDeleteTarget] = useState<DeleteCategoryTarget | null>(null);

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

      const data = await getCategoryCatalog();
      setCategories(data.categories);
      setSubCategories(data.sub_categories);
      setProducts(data.products);

      // Expand categories and sub-categories by default so hierarchy is clear immediately
      setExpandedCategoryIds((prev) => {
        const next = new Set(prev);
        data.categories.forEach((c) => next.add(c.id));
        return next;
      });
      setExpandedSubCategoryIds((prev) => {
        const next = new Set(prev);
        data.sub_categories.forEach((sc) => next.add(sc.id));
        return next;
      });
    } catch (err: any) {
      console.error('Failed to load category catalog:', err);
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

  // Inventory Summary Metrics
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
      totalCategories: categories.length,
      totalSubCategories: subCategories.length,
      totalProducts: products.length,
      totalStockUnits: Math.round(totalStockUnits * 1000) / 1000,
      totalStockValue: Math.round(totalStockValue * 100) / 100,
      inStockCount,
      lowStockCount,
      outOfStockCount,
      negativeStockCount,
    };
  }, [products, categories.length, subCategories.length]);

  const alertCount = summary.lowStockCount + summary.outOfStockCount + summary.negativeStockCount;

  const isFiltering = Boolean(
    searchQuery.trim() || statusFilter !== 'all' || categoryFilter !== 'all'
  );

  const matchesProductFilter = useCallback(
    (p: Product) => {
      if (statusFilter !== 'all' && getProductStockStatus(p) !== statusFilter) {
        return false;
      }
      if (categoryFilter === '__uncategorized__' && p.category_id) {
        return false;
      }
      if (
        categoryFilter !== 'all' &&
        categoryFilter !== '__uncategorized__' &&
        p.category_id !== categoryFilter
      ) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          p.name.toLowerCase().includes(q) ||
          Boolean(p.category_name && p.category_name.toLowerCase().includes(q)) ||
          Boolean(p.sub_category_name && p.sub_category_name.toLowerCase().includes(q)) ||
          Boolean(p.sku && p.sku.toLowerCase().includes(q)) ||
          Boolean(p.barcode && p.barcode.toLowerCase().includes(q)) ||
          Boolean(p.default_unit && p.default_unit.toLowerCase().includes(q))
        );
      }
      return true;
    },
    [searchQuery, statusFilter, categoryFilter]
  );

  // Build flexible Category -> (Optional Sub-Categories + Direct Products) tree
  const categoryTree = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return categories
      .filter((cat) => categoryFilter === 'all' || categoryFilter === cat.id)
      .map((cat) => {
        const categoryNameMatches =
          Boolean(q) && cat.name.toLowerCase().includes(q) && statusFilter === 'all';
        const childSubs = subCategories.filter((sc) => sc.category_id === cat.id);

        const mappedSubs = childSubs
          .map((sc) => {
            const subNameMatches =
              Boolean(q) && sc.name.toLowerCase().includes(q) && statusFilter === 'all';
            const allSubCategoryProducts = products.filter((p) => p.sub_category_id === sc.id);
            const visibleProducts =
              categoryNameMatches || subNameMatches
                ? allSubCategoryProducts
                : allSubCategoryProducts.filter(matchesProductFilter);

            const stats = aggregateCategoryStats(allSubCategoryProducts);
            return {
              subCategory: sc,
              allProducts: allSubCategoryProducts,
              visibleProducts,
              stats,
              matchesSearch: subNameMatches || visibleProducts.length > 0,
            };
          })
          .filter((entry) => (!searchQuery.trim() && statusFilter === 'all' ? true : entry.matchesSearch));

        const allDirectProducts = products.filter(
          (p) => p.category_id === cat.id && !p.sub_category_id
        );
        const visibleDirectProducts = categoryNameMatches
          ? allDirectProducts
          : allDirectProducts.filter(matchesProductFilter);

        const allCategoryProducts = products.filter((p) => p.category_id === cat.id);
        const categoryStats = aggregateCategoryStats(allCategoryProducts);

        const includeCategory =
          (!searchQuery.trim() && statusFilter === 'all') ||
          categoryNameMatches ||
          mappedSubs.length > 0 ||
          visibleDirectProducts.length > 0;

        if (!includeCategory) return null;

        return {
          category: cat,
          subCategories: mappedSubs,
          totalSubCount: childSubs.length,
          directProducts: visibleDirectProducts,
          totalDirectCount: allDirectProducts.length,
          stats: categoryStats,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [
    categories,
    subCategories,
    products,
    searchQuery,
    statusFilter,
    categoryFilter,
    matchesProductFilter,
  ]);

  const uncategorizedProducts = useMemo(() => {
    if (categoryFilter !== 'all' && categoryFilter !== '__uncategorized__') return [];
    return products.filter((p) => !p.category_id && matchesProductFilter(p));
  }, [products, categoryFilter, matchesProductFilter]);

  const uncategorizedStats = useMemo(
    () => aggregateCategoryStats(uncategorizedProducts),
    [uncategorizedProducts]
  );

  const toggleCategoryExpand = (id: string) => {
    setExpandedCategoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSubCategoryExpand = (id: string) => {
    setExpandedSubCategoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allExpanded =
    categoryTree.length > 0 && categoryTree.every((c) => expandedCategoryIds.has(c.category.id));

  const handleToggleExpandAll = () => {
    if (allExpanded) {
      setExpandedCategoryIds(new Set());
      setExpandedSubCategoryIds(new Set());
    } else {
      setExpandedCategoryIds(new Set(categoryTree.map((c) => c.category.id)));
      setExpandedSubCategoryIds(
        new Set(categoryTree.flatMap((c) => c.subCategories.map((s) => s.subCategory.id)))
      );
    }
  };

  const renderProductRowActions = (p: Product) => (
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
        onClick={() =>
          setProductModalState({
            open: true,
            productToEdit: p,
          })
        }
        className="px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10 border border-border rounded-md transition"
        title="Edit Product & Prices"
      >
        Edit
      </button>
      <button
        type="button"
        onClick={() =>
          setDeleteTarget({
            level: 'product',
            id: p.id,
            label: p.name,
            detail: 'This removes the product from active billing and inventory.',
          })
        }
        className="p-1.5 text-text-muted hover:text-red-600 hover:bg-red-50 rounded-md transition"
        title="Remove Product"
      >
        <span className="material-symbols-outlined text-[16px]">delete</span>
      </button>
    </div>
  );

  const renderProductTable = (items: Product[]) => (
    <>
      {/* Desktop Table */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-zinc-50 border-y border-border text-[10px] text-text-muted font-bold tracking-wider uppercase">
              <th className="py-2.5 px-3">Product Name</th>
              <th className="py-2.5 px-3">SKU / Code</th>
              <th className="py-2.5 px-3 text-right">Available Stock</th>
              <th className="py-2.5 px-3 text-right">Total Added</th>
              <th className="py-2.5 px-3 text-right">Total Sold</th>
              <th className="py-2.5 px-3 text-right">Purchase Price</th>
              <th className="py-2.5 px-3 text-right">Selling Price</th>
              <th className="py-2.5 px-3 text-right">Stock Value</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-xs">
            {items.map((p) => {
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
                      {p.name}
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
                    {renderProductRowActions(p)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="lg:hidden divide-y divide-border">
        {items.map((p) => {
          const st = getProductStockStatus(p);
          const meta = getStockStatusMeta(st);
          const avail = Number(p.available_stock ?? 0);

          return (
            <div key={p.id} className="p-3 space-y-2 bg-white">
              <div className="flex items-start justify-between gap-2">
                <button type="button" onClick={() => setDetailProduct(p)} className="text-left">
                  <div className="font-bold text-xs text-primary hover:underline">{p.name}</div>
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
                {renderProductRowActions(p)}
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
              Products &amp; Categories
            </h1>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200">
              {categories.length} {categories.length === 1 ? 'Category' : 'Categories'} • {products.length}{' '}
              {products.length === 1 ? 'Product' : 'Products'}
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Organize products by Category with optional Sub-Categories or add products directly under any Category
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ExportExcelControl
            title="Products & Inventory"
            description="Export sales metrics, category info, available stock, total added, net sold, prices, stock value & status"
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
            onClick={() => setCategoryModalState({ open: true, category: null })}
            className="py-2 px-3 bg-white hover:bg-zinc-50 text-text-primary border border-border text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[16px] text-primary">category</span>
            <span>+ Category</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setSubCategoryModalState({
                open: true,
                categoryId: categories[0]?.id,
                subCategory: null,
              })
            }
            className="py-2 px-3 bg-white hover:bg-zinc-50 text-text-primary border border-border text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[16px] text-primary">folder_open</span>
            <span>+ Sub-Category</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setProductModalState({
                open: true,
                initialCategoryId: categories[0]?.id || null,
                initialSubCategoryId: null,
                productToEdit: null,
              })
            }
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
            {summary.totalProducts}
          </span>
          <span className="text-[10px] text-text-muted block mt-0.5">
            {summary.totalCategories} categories • Value: {formatCurrencyINR(summary.totalStockValue)}
          </span>
        </button>

        <div className="bg-white border border-border rounded-xl p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted block">
            Total Stock Units
          </span>
          <span className="text-xl font-extrabold font-mono text-primary mt-1 block">
            {formatStockQty(summary.totalStockUnits)}
          </span>
          <span className="text-[10px] text-text-muted block mt-0.5">
            Across {summary.totalSubCategories} sub-categories &amp; direct items
          </span>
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
            <span className="material-symbols-outlined text-[16px]">category</span>
            <span>Category Catalog</span>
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

        {activeSubTab === 'catalog' && categoryTree.length > 0 && (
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
          {/* Search & Category / Status Filter Bar */}
          <div className="vm-section-enter vm-stagger-2 bg-white border border-border rounded-xl p-3.5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row gap-2 flex-1">
              <div className="relative flex-1">
                <span className="material-symbols-outlined absolute left-3 top-2.5 text-[18px] text-text-muted">
                  search
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search category, sub-category, product, SKU, or unit..."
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

              <select
                aria-label="Filter by Category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary font-semibold min-w-[165px]"
              >
                <option value="all">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
                {products.some((p) => !p.category_id) && (
                  <option value="__uncategorized__">Uncategorized Products</option>
                )}
              </select>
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

          {/* 5. Category -> Optional Sub-Category -> Product Tree */}
          <div className="vm-section-enter vm-stagger-3 space-y-3">
            {loading ? (
              <div className="bg-white border border-border rounded-xl py-16 text-center space-y-2 shadow-xs">
                <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs text-text-muted">Loading categories and products...</p>
              </div>
            ) : categoryTree.length === 0 && uncategorizedProducts.length === 0 ? (
              <div className="bg-white border border-border rounded-xl py-16 text-center space-y-2.5 px-4 shadow-xs">
                <span className="material-symbols-outlined text-4xl text-text-muted">category</span>
                <h3 className="text-sm font-bold text-text-primary">No matching categories or products found</h3>
                <p className="text-xs text-text-muted max-w-sm mx-auto">
                  {isFiltering
                    ? 'No categories, sub-categories, or products matched your current filter.'
                    : 'Click "+ Category" or "+ Add Product" to organize your catalog.'}
                </p>
                {isFiltering ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('all');
                      setCategoryFilter('all');
                    }}
                    className="mt-2 px-3 py-1.5 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition"
                  >
                    Clear Filters
                  </button>
                ) : (
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setCategoryModalState({ open: true, category: null })}
                      className="px-4 py-2 text-xs font-bold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition"
                    >
                      + Create Category
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setProductModalState({
                          open: true,
                          initialCategoryId: null,
                          initialSubCategoryId: null,
                          productToEdit: null,
                        })
                      }
                      className="px-4 py-2 text-xs font-bold text-white bg-primary hover:bg-primary-hover rounded-lg transition"
                    >
                      + Add Product
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {categoryTree.map(
                  ({
                    category,
                    subCategories: catSubs,
                    totalSubCount,
                    directProducts,
                    totalDirectCount,
                    stats,
                  }) => {
                    const isCatOpen = isFiltering || expandedCategoryIds.has(category.id);
                    const catStatusMeta = getStockStatusMeta(stats.worstStatus);

                    return (
                      <div
                        key={category.id}
                        className="bg-white border border-border rounded-xl shadow-xs overflow-hidden"
                      >
                        {/* CATEGORY HEADER */}
                        <div
                          onClick={() => toggleCategoryExpand(category.id)}
                          className="p-3.5 sm:px-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 cursor-pointer hover:bg-light-background/70 transition"
                        >
                          <div className="flex items-start sm:items-center gap-2.5">
                            <span className="material-symbols-outlined text-[20px] text-text-muted mt-0.5 sm:mt-0">
                              {isCatOpen ? 'expand_more' : 'chevron_right'}
                            </span>
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-extrabold text-text-primary">
                                  {category.name}
                                </span>
                                {totalSubCount > 0 && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200">
                                    {totalSubCount}{' '}
                                    {totalSubCount === 1 ? 'Sub-Category' : 'Sub-Categories'}
                                  </span>
                                )}
                                {totalDirectCount > 0 && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-purple-50 text-purple-800 border border-purple-200">
                                    {totalDirectCount} Direct
                                  </span>
                                )}
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 border border-zinc-200">
                                  {stats.productCount}{' '}
                                  {stats.productCount === 1 ? 'Product' : 'Products'}
                                </span>
                                {stats.productCount > 0 && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${catStatusMeta.badgeClass}`}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${catStatusMeta.dotClass}`} />
                                    <span>{catStatusMeta.label}</span>
                                  </span>
                                )}
                              </div>
                              {category.description && (
                                <p className="text-[11px] text-text-muted mt-0.5">{category.description}</p>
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
                                  setSubCategoryModalState({
                                    open: true,
                                    categoryId: category.id,
                                    subCategory: null,
                                  })
                                }
                                className="px-2.5 py-1 text-[11px] font-bold text-primary bg-primary/10 hover:bg-primary/20 rounded-md transition"
                              >
                                + Sub-Category
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setProductModalState({
                                    open: true,
                                    initialCategoryId: category.id,
                                    initialSubCategoryId: null,
                                    productToEdit: null,
                                  })
                                }
                                className="px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition"
                              >
                                + Direct Product
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCategoryModalState({ open: true, category })
                                }
                                className="px-2 py-1 text-[11px] font-semibold text-text-primary hover:bg-zinc-100 border border-border rounded-md transition"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    level: 'category',
                                    id: category.id,
                                    label: category.name,
                                    detail: `Includes ${totalSubCount} sub-category(ies) and ${stats.productCount} product(s).`,
                                  })
                                }
                                className="p-1.5 text-text-muted hover:text-red-600 hover:bg-red-50 rounded-md transition"
                                title="Remove Category"
                              >
                                <span className="material-symbols-outlined text-[16px]">delete</span>
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* EXPANDED CATEGORY BODY: SUB-CATEGORIES + DIRECT PRODUCTS */}
                        {isCatOpen && (
                          <div className="border-t border-border bg-light-background/60 p-3 sm:p-4 space-y-3">
                            {/* Empty category helper */}
                            {catSubs.length === 0 && directProducts.length === 0 && (
                              <div className="p-4 bg-white border border-dashed border-border rounded-lg text-center text-xs text-text-muted flex flex-col sm:flex-row items-center justify-center gap-3">
                                <span>No sub-categories or direct products inside {category.name} yet.</span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSubCategoryModalState({
                                        open: true,
                                        categoryId: category.id,
                                        subCategory: null,
                                      })
                                    }
                                    className="text-primary font-bold hover:underline"
                                  >
                                    + Add Sub-Category
                                  </button>
                                  <span>or</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setProductModalState({
                                        open: true,
                                        initialCategoryId: category.id,
                                        initialSubCategoryId: null,
                                        productToEdit: null,
                                      })
                                    }
                                    className="text-emerald-700 font-bold hover:underline"
                                  >
                                    + Add Direct Product
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Sub-Categories inside Category */}
                            {catSubs.map(({ subCategory, visibleProducts, stats: subStats }) => {
                              const isSubOpen =
                                isFiltering || expandedSubCategoryIds.has(subCategory.id);
                              const subStatusMeta = getStockStatusMeta(subStats.worstStatus);

                              return (
                                <div
                                  key={subCategory.id}
                                  className="bg-white border border-border rounded-lg overflow-hidden shadow-2xs"
                                >
                                  <div
                                    onClick={() => toggleSubCategoryExpand(subCategory.id)}
                                    className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer hover:bg-zinc-50/80 transition"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="material-symbols-outlined text-[18px] text-text-muted">
                                        {isSubOpen ? 'expand_more' : 'chevron_right'}
                                      </span>
                                      <span className="material-symbols-outlined text-[16px] text-primary">
                                        folder_open
                                      </span>
                                      <span className="font-bold text-xs text-text-primary">
                                        {subCategory.name}
                                      </span>
                                      <span className="text-[10px] font-mono text-text-muted px-1.5 py-0.5 bg-light-background border border-border rounded">
                                        {subStats.productCount}{' '}
                                        {subStats.productCount === 1 ? 'product' : 'products'}
                                      </span>
                                      {subStats.productCount > 0 && (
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
                                          setProductModalState({
                                            open: true,
                                            initialCategoryId: category.id,
                                            initialSubCategoryId: subCategory.id,
                                            productToEdit: null,
                                          })
                                        }
                                        className="px-2 py-1 text-[11px] font-bold text-primary bg-primary/10 hover:bg-primary/20 rounded-md transition"
                                      >
                                        + Add Product
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSubCategoryModalState({
                                            open: true,
                                            categoryId: category.id,
                                            subCategory,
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
                                            level: 'sub_category',
                                            id: subCategory.id,
                                            label: `${category.name} → ${subCategory.name}`,
                                            detail: `Includes ${subStats.productCount} product(s).`,
                                          })
                                        }
                                        className="p-1 text-text-muted hover:text-red-600 hover:bg-red-50 rounded-md transition"
                                        title="Remove Sub-Category"
                                      >
                                        <span className="material-symbols-outlined text-[15px]">delete</span>
                                      </button>
                                    </div>
                                  </div>

                                  {isSubOpen && (
                                    <div>
                                      {visibleProducts.length === 0 ? (
                                        <div className="p-3 border-t border-border text-center text-[11px] text-text-muted">
                                          No products in {subCategory.name}.{' '}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setProductModalState({
                                                open: true,
                                                initialCategoryId: category.id,
                                                initialSubCategoryId: subCategory.id,
                                                productToEdit: null,
                                              })
                                            }
                                            className="text-primary font-bold hover:underline"
                                          >
                                            + Add Product
                                          </button>
                                        </div>
                                      ) : (
                                        renderProductTable(visibleProducts)
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}

                            {/* Direct Products inside Category (No Sub-Category) */}
                            {directProducts.length > 0 && (
                              <div className="bg-white border border-border rounded-lg overflow-hidden shadow-2xs">
                                <div className="px-3 py-2 bg-zinc-50/80 border-b border-border flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 text-xs">
                                    <span className="material-symbols-outlined text-[16px] text-emerald-700">
                                      inventory
                                    </span>
                                    <span className="font-bold text-text-primary">
                                      {catSubs.length > 0
                                        ? `Direct Products in ${category.name}`
                                        : `Products in ${category.name}`}
                                    </span>
                                    <span className="text-[10px] font-mono text-text-muted px-1.5 py-0.5 bg-white border border-border rounded">
                                      {directProducts.length}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setProductModalState({
                                        open: true,
                                        initialCategoryId: category.id,
                                        initialSubCategoryId: null,
                                        productToEdit: null,
                                      })
                                    }
                                    className="px-2 py-0.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition"
                                  >
                                    + Direct Product
                                  </button>
                                </div>
                                {renderProductTable(directProducts)}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  }
                )}

                {/* Uncategorized Products Card (Legacy / Quick-POS Entries) */}
                {uncategorizedProducts.length > 0 && (
                  <div className="bg-white border border-border rounded-xl shadow-xs overflow-hidden">
                    <div
                      onClick={() => setUncategorizedExpanded((v) => !v)}
                      className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer hover:bg-light-background/70 transition"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="material-symbols-outlined text-[20px] text-text-muted">
                          {uncategorizedExpanded || isFiltering ? 'expand_more' : 'chevron_right'}
                        </span>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-extrabold text-text-primary">
                              Uncategorized Products
                            </span>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 border border-zinc-200">
                              {uncategorizedProducts.length}{' '}
                              {uncategorizedProducts.length === 1 ? 'Product' : 'Products'}
                            </span>
                          </div>
                          <p className="text-[11px] text-text-muted mt-0.5">
                            Existing uncategorized or quick-entry items (click Edit to assign a Category &amp; optional Sub-Category)
                          </p>
                        </div>
                      </div>

                      <div className="font-mono text-xs pl-7 sm:pl-0">
                        <span className="text-[10px] font-sans uppercase text-text-muted font-bold mr-2">
                          Combined Stock:
                        </span>
                        <strong className="text-text-primary">{uncategorizedStats.stockByUnitLabel}</strong>
                      </div>
                    </div>

                    {(uncategorizedExpanded || isFiltering) &&
                      renderProductTable(uncategorizedProducts)}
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
            onEditProduct={(prod) =>
              setProductModalState({ open: true, productToEdit: prod })
            }
          />
        </Suspense>
      )}

      {categoryModalState.open && (
        <Suspense fallback={null}>
          <CategoryFormModal
            isOpen={true}
            category={categoryModalState.category}
            onClose={() => setCategoryModalState({ open: false })}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}

      {subCategoryModalState.open && (
        <Suspense fallback={null}>
          <SubCategoryFormModal
            isOpen={true}
            categories={categories}
            initialCategoryId={subCategoryModalState.categoryId}
            subCategory={subCategoryModalState.subCategory}
            onClose={() => setSubCategoryModalState({ open: false })}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}

      {productModalState.open && (
        <Suspense fallback={null}>
          <ProductModal
            isOpen={true}
            categories={categories}
            subCategories={subCategories}
            initialCategoryId={productModalState.initialCategoryId}
            initialSubCategoryId={productModalState.initialSubCategoryId}
            productToEdit={productModalState.productToEdit}
            existingProducts={products}
            onClose={() => setProductModalState({ open: false })}
            onSuccess={loadProducts}
          />
        </Suspense>
      )}

      {deleteTarget && (
        <Suspense fallback={null}>
          <DeleteCategoryConfirmModal
            target={deleteTarget}
            onClose={() => setDeleteTarget(null)}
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
