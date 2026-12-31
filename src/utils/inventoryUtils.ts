import type { InsufficientStockItem, InventoryMovementType, Product, StockStatus } from '../types';

export function formatStockQty(qty: number | string | null | undefined): string {
  const num = Number(qty ?? 0);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num * 1000) / 1000;
  return rounded.toLocaleString('en-IN', { maximumFractionDigits: 3 });
}

export function getProductStockStatus(
  product: Pick<Product, 'available_stock' | 'min_stock_alert'>
): StockStatus {
  const available = Number(product.available_stock ?? 0);
  const minAlert = Number(product.min_stock_alert ?? 0);

  if (available < 0) return 'negative_stock';
  if (available === 0) return 'out_of_stock';
  if (minAlert > 0 && available <= minAlert) return 'low_stock';
  return 'in_stock';
}

export function getStockStatusMeta(status: StockStatus): {
  label: string;
  badgeClass: string;
  dotClass: string;
} {
  switch (status) {
    case 'negative_stock':
      return {
        label: 'Negative Stock',
        badgeClass: 'bg-red-100 text-red-800 border border-red-300',
        dotClass: 'bg-red-600',
      };
    case 'out_of_stock':
      return {
        label: 'Out of Stock',
        badgeClass: 'bg-orange-100 text-orange-800 border border-orange-300',
        dotClass: 'bg-orange-600',
      };
    case 'low_stock':
      return {
        label: 'Low Stock',
        badgeClass: 'bg-amber-100 text-amber-900 border border-amber-300',
        dotClass: 'bg-amber-600',
      };
    case 'in_stock':
    default:
      return {
        label: 'In Stock',
        badgeClass: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
        dotClass: 'bg-emerald-600',
      };
  }
}

export function getMovementTypeMeta(type: InventoryMovementType): {
  label: string;
  badgeClass: string;
} {
  switch (type) {
    case 'stock_in':
      return {
        label: 'Stock In',
        badgeClass: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
      };
    case 'sale':
      return {
        label: 'Sale',
        badgeClass: 'bg-blue-50 text-blue-800 border border-blue-200',
      };
    case 'sale_edit':
      return {
        label: 'Sale Edit',
        badgeClass: 'bg-indigo-50 text-indigo-800 border border-indigo-200',
      };
    case 'sale_cancellation':
      return {
        label: 'Sale Cancellation',
        badgeClass: 'bg-amber-50 text-amber-900 border border-amber-200',
      };
    case 'manual_adjustment':
      return {
        label: 'Manual Adjustment',
        badgeClass: 'bg-purple-50 text-purple-800 border border-purple-200',
      };
  }
}

export function parseInsufficientStockError(errorMessage: string | undefined | null): {
  isInsufficientStock: boolean;
  items: InsufficientStockItem[];
  warningMessage: string;
} | null {
  if (!errorMessage || !errorMessage.includes('INSUFFICIENT_STOCK:')) {
    return null;
  }

  let parsedItems: InsufficientStockItem[] = [];
  const detailsIdx = errorMessage.indexOf('|DETAILS=');
  if (detailsIdx !== -1) {
    const jsonPart = errorMessage.slice(detailsIdx + '|DETAILS='.length).trim();
    try {
      const raw = JSON.parse(jsonPart);
      if (Array.isArray(raw)) {
        parsedItems = raw.map((r: any) => ({
          product_id: r.product_id || null,
          product_name: String(r.product_name || ''),
          unit: String(r.unit || 'Piece'),
          available: Number(r.available ?? 0),
          requested: Number(r.requested ?? 0),
          shortage: Number(r.shortage ?? 0),
        }));
      }
    } catch {
      // Fallback to plain message
    }
  }

  let warningMessage = '';
  if (parsedItems.length === 1) {
    const item = parsedItems[0];
    warningMessage = `Insufficient stock. Only ${formatStockQty(item.available)} ${item.unit} are available, but ${formatStockQty(item.requested)} ${item.unit} are requested. Continue with authorized override?`;
  } else if (parsedItems.length > 1) {
    warningMessage = `Insufficient stock for ${parsedItems.length} products in this bill. Continue with authorized override?`;
  } else {
    const cleanText = errorMessage
      .replace(/^.*INSUFFICIENT_STOCK:/, '')
      .replace(/\|DETAILS=.*$/, '')
      .trim();
    warningMessage = `${cleanText} Continue with authorized override?`;
  }

  return {
    isInsufficientStock: true,
    items: parsedItems,
    warningMessage,
  };
}

export function createIdempotencyKey(prefix = 'inv'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

export function formatProductCategoryPath(
  product: Pick<Product, 'category_name' | 'sub_category_name'>
): string {
  return [product.category_name?.trim(), product.sub_category_name?.trim()]
    .filter(Boolean)
    .join(' → ');
}

export function formatProductBillLabel(
  product: Pick<Product, 'name' | 'category_name' | 'sub_category_name'>
): string {
  if (product.sub_category_name && product.category_name) {
    return `${product.category_name.trim()} - ${product.sub_category_name.trim()} - ${product.name.trim()}`;
  }
  if (product.category_name) {
    return `${product.category_name.trim()} - ${product.name.trim()}`;
  }
  return product.name.trim();
}

export function generateProductSkuCandidate(
  productName: string,
  categoryName?: string,
  subCategoryName?: string
): string {
  const seg = (val: string | undefined, len: number) =>
    (val || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '')
      .slice(0, len);
  const parts = [seg(categoryName, 4), seg(subCategoryName, 4), seg(productName, 5)].filter(Boolean);
  const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `${parts.length > 0 ? parts.join('-') : 'SKU'}-${suffix}`;
}

export interface AggregatedCategoryStats {
  productCount: number;
  totalStock: number;
  totalAdded: number;
  totalSold: number;
  totalStockValue: number | null;
  stockByUnitLabel: string;
  worstStatus: StockStatus;
}

export function formatStockByUnitSummary(items: Product[]): string {
  if (items.length === 0) return '0';
  const unitMap = new Map<string, number>();
  for (const v of items) {
    const u = (v.default_unit || 'Piece').trim();
    unitMap.set(u, Math.round(((unitMap.get(u) || 0) + Number(v.available_stock ?? 0)) * 1000) / 1000);
  }
  const entries = Array.from(unitMap.entries());
  if (entries.length === 1) {
    return `${formatStockQty(entries[0][1])} ${entries[0][0]}`;
  }
  return entries.map(([u, q]) => `${formatStockQty(q)} ${u}`).join(' • ');
}

export function aggregateCategoryStats(items: Product[]): AggregatedCategoryStats {
  let totalStock = 0;
  let totalAdded = 0;
  let totalSold = 0;
  let totalStockValue = 0;
  let hasValuation = false;

  const priority: Record<StockStatus, number> = {
    in_stock: 0,
    low_stock: 1,
    out_of_stock: 2,
    negative_stock: 3,
  };
  let worstStatus: StockStatus = 'in_stock';

  for (const v of items) {
    totalStock += Number(v.available_stock ?? 0);
    totalAdded += Number(v.total_added ?? 0);
    totalSold += Number(v.total_sold ?? 0);

    if (v.stock_value !== null && v.stock_value !== undefined) {
      totalStockValue += Number(v.stock_value);
      hasValuation = true;
    } else if (v.purchase_price !== null && v.purchase_price !== undefined) {
      totalStockValue += Number(v.available_stock ?? 0) * Number(v.purchase_price);
      hasValuation = true;
    }

    const st = getProductStockStatus(v);
    if (priority[st] > priority[worstStatus]) {
      worstStatus = st;
    }
  }

  return {
    productCount: items.length,
    totalStock: Math.round(totalStock * 1000) / 1000,
    totalAdded: Math.round(totalAdded * 1000) / 1000,
    totalSold: Math.round(totalSold * 1000) / 1000,
    totalStockValue: hasValuation ? Math.round(totalStockValue * 100) / 100 : null,
    stockByUnitLabel: formatStockByUnitSummary(items),
    worstStatus,
  };
}

export function filterMatchingProducts(products: Product[], rawQuery: string): Product[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  return products.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      Boolean(p.category_name && p.category_name.toLowerCase().includes(q)) ||
      Boolean(p.sub_category_name && p.sub_category_name.toLowerCase().includes(q)) ||
      Boolean(p.sku && p.sku.toLowerCase().includes(q)) ||
      Boolean(p.barcode && p.barcode.toLowerCase().includes(q))
  );
}
