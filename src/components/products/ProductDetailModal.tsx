import React, { useState, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import type { InventoryMovement, Product } from '../../types';
import {
  formatStockQty,
  getMovementTypeMeta,
  getProductStockStatus,
  getStockStatusMeta,
} from '../../utils/inventoryUtils';
import { formatPaymentModeLabel } from '../../utils/paymentModeUtils';
import { AnimatedModal } from '../common/Motion';

interface ProductBillRow {
  id: string;
  quantity: number;
  unit: string;
  unit_price: number;
  total_price: number;
  bill: {
    id: string;
    bill_number: string;
    bill_date: string;
    status: string;
    payment_mode: string;
    created_at: string;
    customer?: {
      id: string;
      name: string;
    } | null;
  } | null;
}

interface ProductDetailModalProps {
  isOpen: boolean;
  product: Product;
  onClose: () => void;
  onAddStock: (product: Product) => void;
  onAdjustStock: (product: Product) => void;
  onEditProduct: (product: Product) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  isOpen,
  product,
  onClose,
  onAddStock,
  onAdjustStock,
  onEditProduct,
}) => {
  const [activeTab, setActiveTab] = useState<'movements' | 'bills'>('movements');
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [relatedBills, setRelatedBills] = useState<ProductBillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProductHistory = useCallback(async () => {
    if (!product?.id) return;
    try {
      setLoading(true);
      setError(null);

      const [movRes, billRes] = await Promise.all([
        supabase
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
            performed_by_profile:profiles!inventory_movements_performed_by_fkey(full_name, username)
          `)
          .eq('product_id', product.id)
          .order('created_at', { ascending: false })
          .limit(150),
        supabase
          .from('bill_items')
          .select(`
            id,
            quantity,
            unit,
            unit_price,
            total_price,
            bill:bills!inner(
              id,
              bill_number,
              bill_date,
              status,
              payment_mode,
              created_at,
              customer:customers(id, name)
            )
          `)
          .eq('product_id', product.id)
          .order('id', { ascending: false })
          .limit(100),
      ]);

      if (movRes.error) throw movRes.error;
      if (billRes.error) throw billRes.error;

      setMovements((movRes.data as unknown as InventoryMovement[]) || []);
      const billsList = ((billRes.data as unknown as ProductBillRow[]) || []).sort((a, b) =>
        String(b.bill?.created_at || '').localeCompare(String(a.bill?.created_at || ''))
      );
      setRelatedBills(billsList);
    } catch (err: any) {
      console.error('Failed loading product detail history:', err);
      setError(err.message || 'Failed to load product details.');
    } finally {
      setLoading(false);
    }
  }, [product?.id]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab('movements');
      loadProductHistory();
    }
  }, [isOpen, loadProductHistory]);

  const status = getProductStockStatus(product);
  const statusMeta = getStockStatusMeta(status);
  const avail = Number(product.available_stock ?? 0);
  const totalAdded = Number(product.total_added ?? 0);
  const totalSold = Number(product.total_sold ?? 0);
  const purchasePrice =
    product.purchase_price !== null && product.purchase_price !== undefined
      ? Number(product.purchase_price)
      : null;
  const sellingPrice =
    product.selling_price !== null && product.selling_price !== undefined
      ? Number(product.selling_price)
      : null;
  const stockValue =
    product.stock_value !== null && product.stock_value !== undefined
      ? Number(product.stock_value)
      : purchasePrice !== null
      ? Math.round(avail * purchasePrice * 100) / 100
      : null;

  const formatINR = (val: number | null) => {
    if (val === null || !Number.isFinite(val)) return '—';
    const sign = val < 0 ? '-' : '';
    return `${sign}₹${Math.abs(val).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      backdropClassName="bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-4xl w-full my-auto flex flex-col max-h-[92vh] overflow-hidden"
    >
      {(requestClose) => (
        <>
          {/* Header */}
        <div className="p-4 border-b border-border bg-cm-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="material-symbols-outlined text-primary text-xl">inventory_2</span>
              <h2 className="text-base font-bold text-text-primary">{product.name}</h2>
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${statusMeta.badgeClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                <span>{statusMeta.label}</span>
              </span>
            </div>
            <p className="text-[11px] text-text-muted mt-0.5">
              {product.main_product_name && product.sub_product_name && (
                <>
                  Hierarchy:{' '}
                  <strong className="text-text-primary">
                    {product.main_product_name} → {product.sub_product_name}
                    {product.variant_size ? ` → ${product.variant_size}` : ''}
                  </strong>{' '}
                  •{' '}
                </>
              )}
              Unit: <strong className="text-text-primary">{product.default_unit || 'Piece'}</strong> •
              Min Alert:{' '}
              <strong className="text-text-primary font-mono">
                {formatStockQty(product.min_stock_alert ?? 0)}
              </strong>
              {(product.sku || product.barcode) && (
                <>
                  {' '}
                  • SKU/Code:{' '}
                  <strong className="font-mono text-text-primary">
                    {product.sku || product.barcode}
                  </strong>
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                onClose();
                onAddStock(product);
              }}
              className="px-2.5 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition"
            >
              + Add Stock
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onAdjustStock(product);
              }}
              className="px-2.5 py-1.5 text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-lg transition"
            >
              Adjust
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditProduct(product);
              }}
              className="px-2.5 py-1.5 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={requestClose}
              className="p-1.5 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          {/* Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="p-3 rounded-lg border border-border bg-light-background">
              <span className="text-[10px] font-bold uppercase text-text-muted block">Available Stock</span>
              <span className={`text-base font-extrabold font-mono mt-0.5 block ${avail < 0 ? 'text-red-700' : 'text-text-primary'}`}>
                {formatStockQty(avail)} {product.default_unit}
              </span>
            </div>

            <div className="p-3 rounded-lg border border-border bg-light-background">
              <span className="text-[10px] font-bold uppercase text-text-muted block">Total Stock Added</span>
              <span className="text-base font-extrabold font-mono text-emerald-700 mt-0.5 block">
                +{formatStockQty(totalAdded)}
              </span>
            </div>

            <div className="p-3 rounded-lg border border-border bg-light-background">
              <span className="text-[10px] font-bold uppercase text-text-muted block">Net Total Sold</span>
              <span className="text-base font-extrabold font-mono text-blue-700 mt-0.5 block">
                {formatStockQty(totalSold)}
              </span>
            </div>

            <div className="p-3 rounded-lg border border-border bg-light-background">
              <span className="text-[10px] font-bold uppercase text-text-muted block">Purchase Price</span>
              <span className="text-base font-extrabold font-mono text-text-primary mt-0.5 block">
                {formatINR(purchasePrice)}
              </span>
            </div>

            <div className="p-3 rounded-lg border border-border bg-light-background">
              <span className="text-[10px] font-bold uppercase text-text-muted block">Selling Price</span>
              <span className="text-base font-extrabold font-mono text-primary mt-0.5 block">
                {formatINR(sellingPrice)}
              </span>
            </div>

            <div className="p-3 rounded-lg border border-border bg-light-background">
              <span className="text-[10px] font-bold uppercase text-text-muted block">Stock Value</span>
              <span className={`text-base font-extrabold font-mono mt-0.5 block ${stockValue !== null && stockValue < 0 ? 'text-red-700' : 'text-text-primary'}`}>
                {formatINR(stockValue)}
              </span>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg">{error}</div>
          )}

          {/* History Tabs */}
          <div className="flex items-center gap-2 border-b border-border pb-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('movements')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === 'movements'
                  ? 'bg-primary text-white'
                  : 'text-text-muted hover:text-text-primary bg-light-background'
              }`}
            >
              Inventory Movements ({movements.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bills')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                activeTab === 'bills'
                  ? 'bg-primary text-white'
                  : 'text-text-muted hover:text-text-primary bg-light-background'
              }`}
            >
              Related Sales / Bills ({relatedBills.length})
            </button>
          </div>

          {loading ? (
            <div className="py-12 text-center space-y-2">
              <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-text-muted">Loading product audit trail...</p>
            </div>
          ) : activeTab === 'movements' ? (
            movements.length === 0 ? (
              <div className="py-10 text-center text-text-muted">
                No inventory movements recorded for this product yet.
              </div>
            ) : (
              <div className="border border-border rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-light-background border-b border-border text-[10px] uppercase tracking-wider text-text-muted font-bold">
                      <th className="py-2.5 px-3">Date &amp; Time</th>
                      <th className="py-2.5 px-3">Type</th>
                      <th className="py-2.5 px-3 text-right">Added / Deducted</th>
                      <th className="py-2.5 px-3 text-right">Prev → New</th>
                      <th className="py-2.5 px-3">Bill #</th>
                      <th className="py-2.5 px-3">User &amp; Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-xs">
                    {movements.map((m) => {
                      const typeMeta = getMovementTypeMeta(m.movement_type);
                      return (
                        <tr key={m.id} className="hover:bg-zinc-50/70">
                          <td className="py-2.5 px-3 font-mono text-[11px] text-text-muted whitespace-nowrap">
                            {new Date(m.created_at).toLocaleString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                              timeZone: 'Asia/Kolkata',
                            })}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${typeMeta.badgeClass}`}>
                              {typeMeta.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                            {Number(m.quantity_added) > 0 ? (
                              <span className="text-emerald-700">+{formatStockQty(m.quantity_added)}</span>
                            ) : (
                              <span className="text-red-600">-{formatStockQty(m.quantity_deducted)}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                            {formatStockQty(m.previous_stock)} →{' '}
                            <strong className={Number(m.new_stock) < 0 ? 'text-red-700' : 'text-text-primary'}>
                              {formatStockQty(m.new_stock)}
                            </strong>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            {m.bill_number || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-[11px]">
                            <div className="font-semibold text-text-primary">
                              {m.performed_by_profile?.full_name || m.performed_by_profile?.username || 'Staff'}
                            </div>
                            {m.supplier_name && (
                              <div className="text-text-muted">Supplier: {m.supplier_name}</div>
                            )}
                            {m.reason_notes && <div className="text-text-muted">{m.reason_notes}</div>}
                            {m.is_override && (
                              <div className="text-amber-900 font-semibold mt-0.5">
                                Override: {m.override_reason || 'Authorized'}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : relatedBills.length === 0 ? (
            <div className="py-10 text-center text-text-muted">
              No sales bills recorded for this product yet.
            </div>
          ) : (
            <div className="border border-border rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-background border-b border-border text-[10px] uppercase tracking-wider text-text-muted font-bold">
                    <th className="py-2.5 px-3">Bill #</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Payment / Status</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Rate</th>
                    <th className="py-2.5 px-3 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {relatedBills.map((row) => {
                    const b = row.bill;
                    if (!b) return null;
                    const isCancelled = b.status === 'cancelled';
                    return (
                      <tr key={row.id} className={isCancelled ? 'bg-red-50/40 text-text-muted' : 'hover:bg-zinc-50/70'}>
                        <td className="py-2.5 px-3 font-mono font-bold text-text-primary whitespace-nowrap">
                          {b.bill_number}
                        </td>
                        <td className="py-2.5 px-3 font-mono whitespace-nowrap">{b.bill_date}</td>
                        <td className="py-2.5 px-3">{b.customer?.name || 'Walk-in Customer'}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="mr-1.5">{formatPaymentModeLabel(b.payment_mode as any)}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                              isCancelled ? 'bg-red-100 text-red-700' : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {b.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {formatStockQty(row.quantity)} {row.unit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          ₹{Number(row.unit_price).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-text-primary">
                          ₹{Number(row.total_price).toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        </>
      )}
    </AnimatedModal>
  );
};
