import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { subscribeCacheInvalidation } from '../../lib/appCache';
import type { InventoryMovement, InventoryMovementType, Product } from '../../types';
import { formatStockQty, getMovementTypeMeta } from '../../utils/inventoryUtils';

interface InventoryMovementsPanelProps {
  products: Product[];
  isActive?: boolean;
}

export const InventoryMovementsPanel: React.FC<InventoryMovementsPanelProps> = ({
  products,
  isActive = true,
}) => {
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [productFilter, setProductFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | InventoryMovementType>('all');
  const [overrideOnly, setOverrideOnly] = useState(false);

  const loadMovements = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const { data, error: fetchErr } = await supabase
        .from('inventory_movements')
        .select(`
          id,
          product_id,
          movement_type,
          quantity_added,
          quantity_deducted,
          previous_stock,
          new_stock,
          unit,
          purchase_price,
          supplier_name,
          movement_date,
          bill_id,
          bill_number,
          performed_by,
          reason_notes,
          is_override,
          override_reason,
          created_at,
          product:products!inventory_movements_product_id_fkey(id, name, default_unit),
          performed_by_profile:profiles!inventory_movements_performed_by_fkey(full_name, username)
        `)
        .order('created_at', { ascending: false })
        .limit(300);

      if (fetchErr) throw fetchErr;
      setMovements((data as unknown as InventoryMovement[]) || []);
    } catch (err: any) {
      console.error('Failed loading inventory movements:', err);
      setError(err.message || 'Failed to load inventory movement history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isActive) {
      loadMovements();
    }
  }, [isActive, loadMovements]);

  useEffect(() => {
    return subscribeCacheInvalidation((scopes) => {
      if (isActive && (scopes.has('inventory') || scopes.has('bills') || scopes.has('all'))) {
        loadMovements();
      }
    });
  }, [isActive, loadMovements]);

  const filteredMovements = useMemo(() => {
    return movements.filter((m) => {
      if (productFilter !== 'all' && m.product_id !== productFilter) return false;
      if (typeFilter !== 'all' && m.movement_type !== typeFilter) return false;
      if (overrideOnly && !m.is_override) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const prodMatch = m.product?.name?.toLowerCase().includes(q);
        const billMatch = m.bill_number?.toLowerCase().includes(q);
        const supplierMatch = m.supplier_name?.toLowerCase().includes(q);
        const notesMatch = m.reason_notes?.toLowerCase().includes(q);
        const overrideMatch = m.override_reason?.toLowerCase().includes(q);
        const userMatch =
          m.performed_by_profile?.full_name?.toLowerCase().includes(q) ||
          m.performed_by_profile?.username?.toLowerCase().includes(q);
        if (
          !prodMatch &&
          !billMatch &&
          !supplierMatch &&
          !notesMatch &&
          !overrideMatch &&
          !userMatch
        ) {
          return false;
        }
      }
      return true;
    });
  }, [movements, productFilter, typeFilter, overrideOnly, searchQuery]);

  return (
    <div className="space-y-3">
      {/* Filter Toolbar */}
      <div className="bg-white border border-border rounded-xl p-3.5 shadow-xs space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <span className="material-symbols-outlined absolute left-3 top-2.5 text-[17px] text-text-muted">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search product, bill #, supplier, reason..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
            />
          </div>

          <select
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
          >
            <option value="all">All Products</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | InventoryMovementType)}
            className="px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary"
          >
            <option value="all">All Movement Types</option>
            <option value="stock_in">Stock In</option>
            <option value="sale">Sale</option>
            <option value="sale_edit">Sale Edit</option>
            <option value="sale_cancellation">Sale Cancellation</option>
            <option value="manual_adjustment">Manual Adjustment</option>
          </select>

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs font-medium text-text-primary cursor-pointer select-none px-2.5 py-2 rounded-lg border border-border bg-light-background flex-1">
              <input
                type="checkbox"
                checked={overrideOnly}
                onChange={(e) => setOverrideOnly(e.target.checked)}
                className="rounded border-border text-amber-600 focus:ring-amber-500"
              />
              <span>Overrides Only</span>
            </label>
            <button
              type="button"
              onClick={loadMovements}
              disabled={loading}
              className="p-2 border border-border rounded-lg text-text-muted hover:text-text-primary hover:bg-zinc-100 transition"
              title="Refresh Movement History"
            >
              <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
                refresh
              </span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadMovements} className="underline font-bold">
            Retry
          </button>
        </div>
      )}

      {/* History List */}
      <div className="bg-white border border-border rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-14 text-center space-y-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs text-text-muted">Loading inventory movement history...</p>
          </div>
        ) : filteredMovements.length === 0 ? (
          <div className="py-14 text-center space-y-2 px-4">
            <span className="material-symbols-outlined text-4xl text-text-muted">history</span>
            <h3 className="text-sm font-bold text-text-primary">No inventory movements found</h3>
            <p className="text-xs text-text-muted max-w-sm mx-auto">
              Stock receipts, sales deductions, bill edits, cancellations, and manual adjustments will appear here automatically in an immutable audit log.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-background border-b border-border text-[10px] text-text-muted font-bold uppercase tracking-wider">
                    <th className="py-3 px-3">Date &amp; Time</th>
                    <th className="py-3 px-3">Product</th>
                    <th className="py-3 px-3">Movement Type</th>
                    <th className="py-3 px-3 text-right">Qty Added</th>
                    <th className="py-3 px-3 text-right">Qty Deducted</th>
                    <th className="py-3 px-3 text-right">Prev → New Stock</th>
                    <th className="py-3 px-3">Bill #</th>
                    <th className="py-3 px-3">Performed By</th>
                    <th className="py-3 px-3">Notes / Override</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {filteredMovements.map((m) => {
                    const typeMeta = getMovementTypeMeta(m.movement_type);
                    const ts = new Date(m.created_at).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'Asia/Kolkata',
                    });

                    return (
                      <tr key={m.id} className="hover:bg-zinc-50/70 transition align-top">
                        <td className="py-3 px-3 font-mono text-[11px] text-text-muted whitespace-nowrap">
                          {ts}
                        </td>
                        <td className="py-3 px-3 font-bold text-text-primary">
                          <div>{m.product?.name || 'Product'}</div>
                          <span className="text-[10px] font-normal text-text-muted">{m.unit}</span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${typeMeta.badgeClass}`}>
                            {typeMeta.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {Number(m.quantity_added) > 0 ? `+${formatStockQty(m.quantity_added)}` : '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-red-600 whitespace-nowrap">
                          {Number(m.quantity_deducted) > 0 ? `-${formatStockQty(m.quantity_deducted)}` : '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono whitespace-nowrap">
                          <span className="text-text-muted">{formatStockQty(m.previous_stock)}</span>
                          <span className="mx-1 text-text-muted">→</span>
                          <span
                            className={`font-bold ${
                              Number(m.new_stock) < 0 ? 'text-red-700' : 'text-text-primary'
                            }`}
                          >
                            {formatStockQty(m.new_stock)}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-text-primary whitespace-nowrap">
                          {m.bill_number || '—'}
                        </td>
                        <td className="py-3 px-3 text-text-secondary">
                          {m.performed_by_profile?.full_name || m.performed_by_profile?.username || 'Staff'}
                        </td>
                        <td className="py-3 px-3 text-[11px] text-text-secondary max-w-[240px]">
                          {m.supplier_name && (
                            <div className="font-semibold text-text-primary">Supplier: {m.supplier_name}</div>
                          )}
                          {m.reason_notes && <div>{m.reason_notes}</div>}
                          {m.is_override && (
                            <div className="mt-1 inline-flex items-start gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold">
                              <span className="material-symbols-outlined text-[13px] shrink-0">verified_user</span>
                              <span>Override: {m.override_reason || 'Authorized'}</span>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile / Tablet Cards */}
            <div className="lg:hidden divide-y divide-border">
              {filteredMovements.map((m) => {
                const typeMeta = getMovementTypeMeta(m.movement_type);
                const ts = new Date(m.created_at).toLocaleString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZone: 'Asia/Kolkata',
                });

                return (
                  <div key={m.id} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-text-primary">{m.product?.name || 'Product'}</div>
                        <div className="text-[11px] text-text-muted">
                          {ts} • {m.performed_by_profile?.full_name || m.performed_by_profile?.username || 'Staff'}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${typeMeta.badgeClass}`}>
                        {typeMeta.label}
                      </span>
                    </div>

                    <div className="flex items-center justify-between bg-light-background px-2.5 py-1.5 rounded-lg border border-border font-mono">
                      <div>
                        {Number(m.quantity_added) > 0 ? (
                          <span className="font-bold text-emerald-700">
                            +{formatStockQty(m.quantity_added)} {m.unit}
                          </span>
                        ) : (
                          <span className="font-bold text-red-600">
                            -{formatStockQty(m.quantity_deducted)} {m.unit}
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="text-text-muted">{formatStockQty(m.previous_stock)}</span>
                        <span className="mx-1 text-text-muted">→</span>
                        <span className={`font-bold ${Number(m.new_stock) < 0 ? 'text-red-700' : 'text-text-primary'}`}>
                          {formatStockQty(m.new_stock)} {m.unit}
                        </span>
                      </div>
                    </div>

                    {(m.bill_number || m.supplier_name || m.reason_notes || m.is_override) && (
                      <div className="text-[11px] text-text-secondary space-y-0.5">
                        {m.bill_number && <div className="font-mono">Bill: {m.bill_number}</div>}
                        {m.supplier_name && <div>Supplier: {m.supplier_name}</div>}
                        {m.reason_notes && <div>{m.reason_notes}</div>}
                        {m.is_override && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-semibold mt-1">
                            <span>Override: {m.override_reason || 'Authorized'}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
