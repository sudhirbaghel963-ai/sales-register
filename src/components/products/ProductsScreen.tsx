import React, { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { getProductsCatalog, subscribeCacheInvalidation } from '../../lib/appCache';
import type { Product } from '../../types';
import { ExportExcelControl } from '../common/ExportExcelControl';

const ProductModal = lazy(() =>
  import('./ProductModal').then((m) => ({ default: m.ProductModal }))
);

interface ProductsScreenProps {
  isActive?: boolean;
}

export const ProductsScreen: React.FC<ProductsScreenProps> = ({ isActive = true }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Search & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  // Modals
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const needsRefreshRef = useRef(false);

  const loadProducts = useCallback(async (force = false) => {
    try {
      setLoading(true);
      setError(null);
      needsRefreshRef.current = false;

      const data = await getProductsCatalog(force);
      const sorted = [...data].sort((a, b) =>
        String(b.created_at || '').localeCompare(String(a.created_at || ''))
      );
      setProducts(sorted);
    } catch (err: any) {
      console.error('Failed to load products:', err);
      setError(err.message || 'Failed to load products.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();

    const unsub = subscribeCacheInvalidation((scopes) => {
      if (scopes.has('products') || scopes.has('bills') || scopes.has('all')) {
        if (isActiveRef.current) {
          loadProducts(false);
        } else {
          needsRefreshRef.current = true;
        }
      }
    });

    return unsub;
  }, [loadProducts]);

  useEffect(() => {
    if (isActive && needsRefreshRef.current) {
      loadProducts(false);
    }
  }, [isActive, loadProducts]);

  // Format Date Added helper
  const formatDateAdded = (dateStr?: string) => {
    if (!dateStr) return '—';
    try {
      return new Intl.DateTimeFormat('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      }).format(new Date(dateStr));
    } catch {
      return '—';
    }
  };

  // Filter products by search query
  const filteredProducts = useMemo(() => {
    if (!searchQuery.trim()) return products;
    const q = searchQuery.toLowerCase().trim();
    return products.filter((p) => {
      return (
        p.name.toLowerCase().includes(q) ||
        (p.default_unit && p.default_unit.toLowerCase().includes(q))
      );
    });
  }, [products, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery]);

  const totalPages = Math.ceil(filteredProducts.length / itemsPerPage) || 1;
  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredProducts.slice(start, start + itemsPerPage);
  }, [filteredProducts, currentPage, itemsPerPage]);

  return (
    <div className="space-y-4">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-border shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-2xl text-primary">inventory_2</span>
            <h1 className="text-lg font-bold text-text-primary tracking-tight">
              Products
            </h1>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200">
              {products.length} Products
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Product library automatically saved from previous sales bills
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <ExportExcelControl
            title="Products"
            description="Export product quantities sold, sales value & bill counts"
            defaultPreset="this_month"
            compactMobile
            activeFilterSummary={searchQuery.trim() ? `Search: "${searchQuery.trim()}"` : undefined}
            onExport={async ({ preset, customStart, customEnd }) => {
              const svc = await import('../../utils/excelExportService');
              return svc.runProductsPageExport({
                preset,
                customStart,
                customEnd,
                searchQuery,
              });
            }}
          />

          <button
            type="button"
            onClick={() => loadProducts(true)}
            disabled={loading}
            className="p-2 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg border border-border transition flex items-center justify-center"
            title="Refresh products list"
          >
            <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setProductToEdit(null);
              setIsModalOpen(true);
            }}
            className="py-2 px-3.5 bg-primary hover:bg-primary-hover active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            <span>Add Product</span>
          </button>
        </div>
      </div>

      {/* 2. Search & Info Bar */}
      <div className="bg-white border border-border rounded-xl p-3.5 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative flex-1 w-full sm:w-auto">
          <span className="material-symbols-outlined absolute left-3 top-2.5 text-[18px] text-text-muted">
            search
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search products by name or unit..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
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

        <div className="text-xs text-text-muted self-end sm:self-auto shrink-0 flex items-center gap-1">
          <span className="material-symbols-outlined text-[16px] text-primary">auto_awesome</span>
          <span>Auto-cataloged from sales register</span>
        </div>
      </div>

      {/* Error Notice */}
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">error</span>
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => loadProducts(true)} className="underline font-bold hover:text-red-900">
            Retry
          </button>
        </div>
      )}

      {/* 3. Product Catalog Table / Mobile Cards */}
      <div className="bg-white border border-border rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center space-y-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs text-text-muted">Loading product library...</p>
          </div>
        ) : paginatedProducts.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <span className="material-symbols-outlined text-4xl text-text-muted">inventory_2</span>
            <h3 className="text-sm font-bold text-text-primary">No products found</h3>
            <p className="text-xs text-text-muted max-w-xs mx-auto">
              {searchQuery
                ? 'No products matched your search. Try a different keyword.'
                : 'No products in library yet. Products will be automatically saved here as you create sales bills.'}
            </p>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-2 px-3 py-1.5 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition"
              >
                Clear Search
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-background border-b border-border text-[11px] text-text-muted font-bold tracking-wider uppercase">
                    <th className="py-3 px-4">Product Name</th>
                    <th className="py-3 px-4">Unit</th>
                    <th className="py-3 px-4">Date Added</th>
                    <th className="py-3 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {paginatedProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-zinc-50/80 transition">
                      <td className="py-3 px-4 font-bold text-text-primary">
                        {p.name}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200">
                          {p.default_unit || 'Piece'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-text-muted font-mono text-[11px]">
                        {formatDateAdded(p.created_at)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            setProductToEdit(p);
                            setIsModalOpen(true);
                          }}
                          className="px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/10 rounded-lg transition inline-flex items-center gap-1"
                          title="Edit Product"
                        >
                          <span className="material-symbols-outlined text-[15px]">edit</span>
                          <span>Edit</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card View */}
            <div className="md:hidden divide-y divide-border">
              {paginatedProducts.map((p) => (
                <div key={p.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-zinc-50 transition">
                  <div className="space-y-1">
                    <div className="font-bold text-sm text-text-primary">{p.name}</div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-semibold px-2 py-0.5 bg-zinc-100 text-zinc-700 rounded-full border border-zinc-200">
                        {p.default_unit || 'Piece'}
                      </span>
                      <span className="text-[11px] text-text-muted">
                        Added: {formatDateAdded(p.created_at)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setProductToEdit(p);
                      setIsModalOpen(true);
                    }}
                    className="p-2 text-primary hover:bg-primary/10 rounded-lg transition flex items-center justify-center border border-border"
                    title="Edit Product"
                  >
                    <span className="material-symbols-outlined text-[18px]">edit</span>
                  </button>
                </div>
              ))}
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

      {/* Add / Edit Product Modal */}
      {isModalOpen && (
        <Suspense fallback={null}>
          <ProductModal
            isOpen={true}
            productToEdit={productToEdit}
            existingProducts={products}
            onClose={() => {
              setIsModalOpen(false);
              setProductToEdit(null);
            }}
            onSuccess={() => loadProducts(true)}
          />
        </Suspense>
      )}
    </div>
  );
};
