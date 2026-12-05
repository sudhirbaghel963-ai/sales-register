import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { getProductsWithInventoryStats, subscribeCacheInvalidation } from '../../lib/appCache';
import type { Product, StockStatus } from '../../types';
import { ExportExcelControl } from '../common/ExportExcelControl';
import {
  formatStockQty,
  getProductStockStatus,
  getStockStatusMeta,
} from '../../utils/inventoryUtils';

const ProductModal = lazy(() =>
  import('./ProductModal').then((m) => ({ default: m.ProductModal }))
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
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Tabs & Filters
  const [activeSubTab, setActiveSubTab] = useState<'catalog' | 'movements'>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // Modals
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

      const data = await getProductsWithInventoryStats();
      setProducts(data);
    } catch (err: any) {
      console.error('Failed to load inventory products:', err);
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
      totalProducts: products.length,
      totalStockUnits: Math.round(totalStockUnits * 1000) / 1000,
      totalStockValue: Math.round(totalStockValue * 100) / 100,
      inStockCount,
      lowStockCount,
      outOfStockCount,
      negativeStockCount,
    };
  }, [products]);

  const alertCount = summary.lowStockCount + summary.outOfStockCount + summary.negativeStockCount;

  // Filtered Products
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (statusFilter !== 'all' && getProductStockStatus(p) !== statusFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          p.name.toLowerCase().includes(q) ||
          (p.default_unit && p.default_unit.toLowerCase().includes(q)) ||
          (p.barcode && p.barcode.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [products, searchQuery, statusFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter]);

  const totalPages = Math.ceil(filteredProducts.length / itemsPerPage) || 1;
  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredProducts.slice(start, start + itemsPerPage);
  }, [filteredProducts, currentPage, itemsPerPage]);

  return (
    <div className="space-y-4">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-border shadow-xs">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="material-symbols-outlined text-2xl text-primary">inventory_2</span>
            <h1 className="text-lg font-bold text-text-primary tracking-tight">
              Inventory &amp; Pricing Dashboard
            </h1>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200">
              {products.length} Products
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Live stock balances, inward additions, net units sold, purchase &amp; selling prices, stock valuation, and audit ledger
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
            onClick={() => {
              setProductToEdit(null);
              setIsProductModalOpen(true);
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
            {summary.totalProducts}
          </span>
          <span className="text-[10px] text-text-muted block mt-0.5">
            Stock value: {formatCurrencyINR(summary.totalStockValue)}
          </span>
        </button>

        <div className="bg-white border border-border rounded-xl p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted block">
            Total Stock Items
          </span>
          <span className="text-xl font-extrabold font-mono text-primary mt-1 block">
            {formatStockQty(summary.totalStockUnits)}
          </span>
          <span className="text-[10px] text-text-muted block mt-0.5">Combined unit balance</span>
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
                <span className="text-red-700 font-bold mr-2">
                  {summary.negativeStockCount} Negative
                </span>
              )}
              {summary.outOfStockCount > 0 && (
                <span className="text-orange-800 font-bold mr-2">
                  {summary.outOfStockCount} Out of Stock
                </span>
              )}
              {summary.lowStockCount > 0 && (
                <span className="text-amber-800 font-bold">
                  {summary.lowStockCount} Low Stock
                </span>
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

      {/* 4. Module Sub-Tabs (Catalog vs Immutable Movement History) */}
      <div className="flex items-center gap-2 border-b border-border pb-1">
        <button
          type="button"
          onClick={() => setActiveSubTab('catalog')}
          className={`px-3.5 py-2 text-xs font-bold rounded-lg flex items-center gap-1.5 transition ${
            activeSubTab === 'catalog'
              ? 'bg-primary text-white shadow-xs'
              : 'text-text-muted hover:text-text-primary hover:bg-white border border-transparent hover:border-border'
          }`}
        >
          <span className="material-symbols-outlined text-[16px]">inventory</span>
          <span>Inventory &amp; Pricing Table</span>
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

      {/* Error Notice */}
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
                placeholder="Search products by name, unit, or barcode..."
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

          {/* Detailed 9-Column Inventory Table / Mobile Cards */}
          <div className="vm-section-enter vm-stagger-3 bg-white border border-border rounded-xl shadow-xs overflow-hidden">
            {loading ? (
              <div className="py-16 text-center space-y-2">
                <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
                <p className="text-xs text-text-muted">Loading inventory &amp; pricing metrics...</p>
              </div>
            ) : paginatedProducts.length === 0 ? (
              <div className="py-16 text-center space-y-2 px-4">
                <span className="material-symbols-outlined text-4xl text-text-muted">inventory_2</span>
                <h3 className="text-sm font-bold text-text-primary">No products found</h3>
                <p className="text-xs text-text-muted max-w-xs mx-auto">
                  {searchQuery || statusFilter !== 'all'
                    ? 'No products matched your current filter or search.'
                    : 'Add products or receive stock to start tracking live inventory and pricing.'}
                </p>
                {(searchQuery || statusFilter !== 'all') && (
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
                )}
              </div>
            ) : (
              <>
                {/* Desktop 9-Column Table View */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-light-background border-b border-border text-[10px] text-text-muted font-bold tracking-wider uppercase">
                        <th className="py-3 px-3">Product Name</th>
                        <th className="py-3 px-3 text-right">Available Stock</th>
                        <th className="py-3 px-3 text-right">Total Stock Added</th>
                        <th className="py-3 px-3 text-right">Total Sold</th>
                        <th className="py-3 px-3 text-right">Purchase Price</th>
                        <th className="py-3 px-3 text-right">Selling Price</th>
                        <th className="py-3 px-3 text-right">Stock Value</th>
                        <th className="py-3 px-3">Stock Status</th>
                        <th className="py-3 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-xs">
                      {paginatedProducts.map((p) => {
                        const status = getProductStockStatus(p);
                        const meta = getStockStatusMeta(status);
                        const avail = Number(p.available_stock ?? 0);
                        const totalAdded = Number(p.total_added ?? 0);
                        const totalSold = Number(p.total_sold ?? 0);

                        return (
                          <tr
                            key={p.id}
                            className="hover:bg-zinc-50/80 transition cursor-pointer"
                            onClick={() => setDetailProduct(p)}
                          >
                            <td className="py-3 px-3">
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
                              <div className="text-[10px] text-text-muted mt-0.5 flex items-center gap-1.5">
                                <span>Min Alert: {formatStockQty(p.min_stock_alert ?? 0)} {p.default_unit || 'Piece'}</span>
                                {p.barcode && <span className="font-mono">• {p.barcode}</span>}
                              </div>
                            </td>
                            <td
                              className={`py-3 px-3 text-right font-mono font-extrabold whitespace-nowrap ${
                                avail < 0
                                  ? 'text-red-700'
                                  : avail === 0
                                  ? 'text-orange-700'
                                  : 'text-text-primary'
                              }`}
                            >
                              {formatStockQty(avail)}{' '}
                              <span className="text-[10px] font-sans font-semibold text-text-muted">
                                {p.default_unit || 'Piece'}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                              {formatStockQty(totalAdded)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-semibold text-blue-700 whitespace-nowrap">
                              {formatStockQty(totalSold)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono text-text-secondary whitespace-nowrap">
                              {formatCurrencyINR(p.purchase_price)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-bold text-text-primary whitespace-nowrap">
                              {formatCurrencyINR(p.selling_price)}
                            </td>
                            <td
                              className={`py-3 px-3 text-right font-mono font-semibold whitespace-nowrap ${
                                p.stock_value !== null && p.stock_value !== undefined && Number(p.stock_value) < 0
                                  ? 'text-red-700'
                                  : 'text-text-primary'
                              }`}
                            >
                              {formatCurrencyINR(p.stock_value)}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.badgeClass}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                                <span>{meta.label}</span>
                              </span>
                            </td>
                            <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setDetailProduct(p)}
                                  className="p-1.5 text-text-muted hover:text-primary hover:bg-zinc-100 rounded-md transition"
                                  title="View Product Details & History"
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
                                    setProductToEdit(p);
                                    setIsProductModalOpen(true);
                                  }}
                                  className="px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10 border border-border rounded-md transition"
                                  title="Edit Product & Prices"
                                >
                                  Edit
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile & Tablet Responsive Cards */}
                <div className="lg:hidden divide-y divide-border">
                  {paginatedProducts.map((p) => {
                    const status = getProductStockStatus(p);
                    const meta = getStockStatusMeta(status);
                    const avail = Number(p.available_stock ?? 0);
                    const totalAdded = Number(p.total_added ?? 0);
                    const totalSold = Number(p.total_sold ?? 0);

                    return (
                      <div key={p.id} className="p-3.5 space-y-2.5 hover:bg-zinc-50 transition">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailProduct(p)}
                            className="text-left"
                          >
                            <div className="font-bold text-sm text-primary hover:underline">
                              {p.name}
                            </div>
                            <div className="text-[11px] text-text-muted mt-0.5 font-mono">
                              Unit: {p.default_unit || 'Piece'} • Min: {formatStockQty(p.min_stock_alert ?? 0)}
                            </div>
                          </button>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${meta.badgeClass}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                            <span>{meta.label}</span>
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 bg-light-background p-2.5 rounded-lg border border-border text-[11px] font-mono">
                          <div>
                            <span className="text-[9px] font-sans uppercase text-text-muted block">Available</span>
                            <strong className={avail < 0 ? 'text-red-700' : 'text-text-primary'}>
                              {formatStockQty(avail)} {p.default_unit}
                            </strong>
                          </div>
                          <div>
                            <span className="text-[9px] font-sans uppercase text-text-muted block">Added / Sold</span>
                            <span className="text-emerald-700 font-bold">{formatStockQty(totalAdded)}</span>
                            <span className="text-text-muted mx-1">/</span>
                            <span className="text-blue-700 font-bold">{formatStockQty(totalSold)}</span>
                          </div>
                          <div className="text-right">
                            <span className="text-[9px] font-sans uppercase text-text-muted block">Stock Value</span>
                            <strong className="text-text-primary">{formatCurrencyINR(p.stock_value)}</strong>
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] font-mono text-text-secondary">
                          <span>Buy: {formatCurrencyINR(p.purchase_price)}</span>
                          <span className="font-bold text-text-primary">Sell: {formatCurrencyINR(p.selling_price)}</span>
                        </div>

                        <div className="flex items-center justify-end gap-1.5 pt-1 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setDetailProduct(p)}
                            className="px-2.5 py-1 text-[11px] font-semibold border border-border rounded-md text-text-primary"
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPreselectedProduct(p);
                              setIsStockInOpen(true);
                            }}
                            className="px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md"
                          >
                            + Stock
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPreselectedProduct(p);
                              setIsAdjustModalOpen(true);
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold text-purple-700 bg-purple-50 border border-purple-200 rounded-md"
                          >
                            Adjust
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setProductToEdit(p);
                              setIsProductModalOpen(true);
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold text-primary border border-border rounded-md"
                          >
                            Edit
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Pagination Controls */}
                {totalPages > 1 && (
                  <div className="p-3 border-t border-border bg-light-background flex items-center justify-between text-xs">
                    <span className="text-text-muted">
                      Showing {(currentPage - 1) * itemsPerPage + 1} to{' '}
                      {Math.min(currentPage * itemsPerPage, filteredProducts.length)} of{' '}
                      {filteredProducts.length} products
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                        disabled={currentPage === 1}
                        className="p-1 px-2.5 bg-white border border-border rounded text-text-primary disabled:opacity-40 hover:bg-zinc-50 transition"
                      >
                        Prev
                      </button>
                      <span className="px-2 font-semibold text-text-primary">
                        {currentPage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                        disabled={currentPage === totalPages}
                        className="p-1 px-2.5 bg-white border border-border rounded text-text-primary disabled:opacity-40 hover:bg-zinc-50 transition"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* Product Details Modal (History + Related Bills) */}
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
              setProductToEdit(prod);
              setIsProductModalOpen(true);
            }}
          />
        </Suspense>
      )}

      {/* Add / Edit Product Modal */}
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

      {/* Stock Inward Modal */}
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

      {/* Manual Stock Adjustment Modal */}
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
