import { supabase } from './supabase';
import type { Category, CategoryCatalog, Customer, Product, ShopSettings, SubCategory } from '../types';

export type CacheScope = 'bills' | 'ledger' | 'customers' | 'products' | 'inventory' | 'settings' | 'all';
export type CacheInvalidationReason =
  | 'bill_mutated'
  | 'collection_mutated'
  | 'customer_mutated'
  | 'product_mutated'
  | 'inventory_mutated'
  | 'settings_mutated'
  | 'auth_changed';

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const SETTINGS_TTL_MS = 5 * 60 * 1000;
const PRODUCTS_TTL_MS = 2 * 60 * 1000;
const CUSTOMERS_TTL_MS = 60 * 1000;
const ANALYTICS_TTL_MS = 60 * 1000;

let settingsCache: CacheEntry<ShopSettings | null> | null = null;
let settingsInflight: Promise<ShopSettings | null> | null = null;

let productsCache: CacheEntry<Product[]> | null = null;
let productsInflight: Promise<Product[]> | null = null;

let posCategoryCache: CacheEntry<CategoryCatalog> | null = null;
let posCategoryInflight: Promise<CategoryCatalog> | null = null;

let customersBalCache: CacheEntry<Customer[]> | null = null;
let customersBalInflight: Promise<Customer[]> | null = null;

export interface AnalyticsSnapshot {
  bills: any[];
  ledgerEntries: any[];
  balances: any[];
  customers: any[];
  billItems: any[];
}

let analyticsCache: CacheEntry<AnalyticsSnapshot> | null = null;
let analyticsInflight: Promise<AnalyticsSnapshot> | null = null;

type Listener = (scopes: Set<CacheScope>) => void;
const listeners = new Set<Listener>();

export function subscribeCacheInvalidation(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function clearAllAppCaches(): void {
  settingsCache = null;
  settingsInflight = null;
  productsCache = null;
  productsInflight = null;
  posCategoryCache = null;
  posCategoryInflight = null;
  customersBalCache = null;
  customersBalInflight = null;
  analyticsCache = null;
  analyticsInflight = null;
}

export function emitCacheInvalidation(reason: CacheInvalidationReason): void {
  const scopes = new Set<CacheScope>();

  switch (reason) {
    case 'bill_mutated':
      customersBalCache = null;
      analyticsCache = null;
      productsCache = null;
      posCategoryCache = null;
      scopes.add('bills');
      scopes.add('ledger');
      scopes.add('customers');
      scopes.add('products');
      scopes.add('inventory');
      break;
    case 'collection_mutated':
      customersBalCache = null;
      analyticsCache = null;
      scopes.add('ledger');
      scopes.add('customers');
      break;
    case 'customer_mutated':
      customersBalCache = null;
      analyticsCache = null;
      scopes.add('customers');
      break;
    case 'product_mutated':
    case 'inventory_mutated':
      productsCache = null;
      posCategoryCache = null;
      scopes.add('products');
      scopes.add('inventory');
      break;
    case 'settings_mutated':
      settingsCache = null;
      scopes.add('settings');
      break;
    case 'auth_changed':
      clearAllAppCaches();
      scopes.add('all');
      break;
  }

  listeners.forEach((fn) => {
    try {
      fn(scopes);
    } catch (err) {
      console.warn('Cache invalidation listener error:', err);
    }
  });
}

function isFresh<T>(entry: CacheEntry<T> | null, ttlMs: number): entry is CacheEntry<T> {
  return entry !== null && Date.now() - entry.timestamp < ttlMs;
}

/**
 * Shared Shop Settings loader (deduplicated + cached).
 */
export async function getShopSettings(forceRefresh = false): Promise<ShopSettings | null> {
  if (!forceRefresh && isFresh(settingsCache, SETTINGS_TTL_MS)) {
    return settingsCache.data;
  }
  if (!forceRefresh && settingsInflight) {
    return settingsInflight;
  }

  settingsInflight = (async () => {
    try {
      const { data, error } = await supabase
        .from('shop_settings')
        .select('id, shop_name, address, phone, gstin, receipt_footer_message, printer_paper_width, updated_at')
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      const result = (data as ShopSettings | null) ?? null;
      settingsCache = { data: result, timestamp: Date.now() };
      return result;
    } finally {
      settingsInflight = null;
    }
  })();

  return settingsInflight;
}

/**
 * Shared Products Catalog loader (deduplicated + cached).
 */
export async function getProductsCatalog(forceRefresh = false): Promise<Product[]> {
  if (!forceRefresh && isFresh(productsCache, PRODUCTS_TTL_MS)) {
    return productsCache.data;
  }
  if (!forceRefresh && productsInflight) {
    return productsInflight;
  }

  productsInflight = (async () => {
    try {
      const { data, error } = await supabase
        .from('products')
        .select(
          'id, name, default_unit, barcode, sku, category_id, sub_category_id, available_stock, min_stock_alert, purchase_price, selling_price, is_active, created_at, updated_at, category:categories(name), sub_category:sub_categories(name)'
        )
        .eq('is_active', true)
        .order('name');

      if (error) throw error;
      const result: Product[] = (data || []).map((p: any) => ({
        ...p,
        sku: p.sku ?? p.barcode ?? null,
        category_id: p.category_id ?? null,
        category_name: p.category?.name ?? null,
        sub_category_id: p.sub_category_id ?? null,
        sub_category_name: p.sub_category?.name ?? null,
        available_stock: Number(p.available_stock ?? 0),
        min_stock_alert: Number(p.min_stock_alert ?? 0),
        purchase_price: p.purchase_price !== null && p.purchase_price !== undefined ? Number(p.purchase_price) : null,
        selling_price: p.selling_price !== null && p.selling_price !== undefined ? Number(p.selling_price) : null,
      }));
      productsCache = { data: result, timestamp: Date.now() };
      return result;
    } finally {
      productsInflight = null;
    }
  })();

  return productsInflight;
}

/**
 * Shared Customers + Current Udhaar Balances loader (parallel + deduplicated).
 */
export async function getCustomersWithBalances(forceRefresh = false): Promise<Customer[]> {
  if (!forceRefresh && isFresh(customersBalCache, CUSTOMERS_TTL_MS)) {
    return customersBalCache.data;
  }
  if (!forceRefresh && customersBalInflight) {
    return customersBalInflight;
  }

  customersBalInflight = (async () => {
    try {
      const [custRes, balRes] = await Promise.all([
        supabase
          .from('customers')
          .select('id, name, phone, address, is_active, created_at')
          .order('name'),
        supabase.from('customer_balances').select('customer_id, outstanding_balance'),
      ]);

      if (custRes.error) throw custRes.error;

      const balanceMap = new Map<string, number>();
      (balRes.data || []).forEach((b: any) => {
        balanceMap.set(b.customer_id, Number(b.outstanding_balance) || 0);
      });

      const enriched: Customer[] = (custRes.data || []).map((c: any) => ({
        ...c,
        current_balance: balanceMap.get(c.id) || 0,
      }));

      customersBalCache = { data: enriched, timestamp: Date.now() };
      return enriched;
    } finally {
      customersBalInflight = null;
    }
  })();

  return customersBalInflight;
}

/**
 * Minimal POS Customer Lookup via scoped RPC (id, name, phone only — no balances/addresses).
 * Used for Sales Operator POS billing and bill editing without granting table SELECT on customers.
 */
export async function getPosCustomersLookup(query = '', limit = 50): Promise<Customer[]> {
  const { data, error } = await supabase.rpc('rpc_pos_lookup_customers', {
    p_query: query.trim(),
    p_limit: limit,
  });

  if (error) throw error;
  return ((data as Array<{ id: string; name: string; phone?: string | null }>) || []).map((c) => ({
    id: c.id,
    name: c.name,
    phone: c.phone ?? null,
  }));
}

/**
 * Minimal POS Product Lookup via scoped RPC (id, category metadata, name, default_unit, available_stock, selling_price).
 * Strictly omits purchase_price, supplier info, min_stock_alert, and movement history.
 */
export async function getPosProductsLookup(query = '', limit = 200): Promise<Product[]> {
  const { data, error } = await supabase.rpc('rpc_pos_lookup_products', {
    p_query: query.trim(),
    p_limit: limit,
  });

  if (error) throw error;
  return (
    (data as Array<{
      id: string;
      name: string;
      default_unit: string;
      available_stock?: number;
      selling_price?: number | null;
      category_id?: string | null;
      category_name?: string | null;
      sub_category_id?: string | null;
      sub_category_name?: string | null;
      sku?: string | null;
    }>) || []
  ).map((p) => ({
    id: p.id,
    name: p.name,
    default_unit: p.default_unit || 'Piece',
    category_id: p.category_id ?? null,
    category_name: p.category_name ?? null,
    sub_category_id: p.sub_category_id ?? null,
    sub_category_name: p.sub_category_name ?? null,
    sku: p.sku ?? null,
    available_stock: Number(p.available_stock ?? 0),
    selling_price:
      p.selling_price !== null && p.selling_price !== undefined
        ? Number(p.selling_price)
        : null,
  }));
}

/**
 * Full Category -> Optional Sub-Category -> Product catalog for POS & Bill Editing.
 * Active items only; omits purchase_price and stock_value.
 */
export async function getPosCategoryCatalog(forceRefresh = false): Promise<CategoryCatalog> {
  if (!forceRefresh && isFresh(posCategoryCache, PRODUCTS_TTL_MS)) {
    return posCategoryCache.data;
  }
  if (!forceRefresh && posCategoryInflight) {
    return posCategoryInflight;
  }

  posCategoryInflight = (async () => {
    try {
      const { data, error } = await supabase.rpc('rpc_pos_get_category_catalog');
      if (error) throw error;
      const raw = (data as any) || {};
      const result: CategoryCatalog = {
        categories: (raw.categories || []) as Category[],
        sub_categories: (raw.sub_categories || []) as SubCategory[],
        products: ((raw.products || []) as any[]).map((p) => ({
          ...p,
          available_stock: Number(p.available_stock ?? 0),
          selling_price:
            p.selling_price !== null && p.selling_price !== undefined
              ? Number(p.selling_price)
              : null,
        })),
      };
      posCategoryCache = { data: result, timestamp: Date.now() };
      return result;
    } finally {
      posCategoryInflight = null;
    }
  })();

  return posCategoryInflight;
}

/**
 * Authoritative Inventory & Pricing Dashboard loader (Admin & Partner only).
 * Computes total_added, net total_sold, available_stock, and stock_value via RPC.
 */
export async function getProductsWithInventoryStats(): Promise<Product[]> {
  const { data, error } = await supabase.rpc('rpc_inventory_get_products_with_stats');
  if (error) throw error;

  return ((data as any[]) || []).map((p) => ({
    id: p.id,
    name: p.name,
    default_unit: p.default_unit || 'Piece',
    barcode: p.barcode ?? null,
    sku: p.sku ?? p.barcode ?? null,
    category_id: p.category_id ?? null,
    category_name: p.category_name ?? null,
    sub_category_id: p.sub_category_id ?? null,
    sub_category_name: p.sub_category_name ?? null,
    available_stock: Number(p.available_stock ?? 0),
    min_stock_alert: Number(p.min_stock_alert ?? 0),
    purchase_price:
      p.purchase_price !== null && p.purchase_price !== undefined
        ? Number(p.purchase_price)
        : null,
    selling_price:
      p.selling_price !== null && p.selling_price !== undefined
        ? Number(p.selling_price)
        : null,
    total_added: Number(p.total_added ?? 0),
    total_sold: Number(p.total_sold ?? 0),
    stock_value:
      p.stock_value !== null && p.stock_value !== undefined
        ? Number(p.stock_value)
        : null,
    is_active: Boolean(p.is_active),
    created_at: p.created_at,
    updated_at: p.updated_at,
  }));
}

/**
 * Authoritative Category -> Optional Sub-Category -> Product Catalog loader (Admin & Partner only).
 */
export async function getCategoryCatalog(): Promise<CategoryCatalog> {
  const { data, error } = await supabase.rpc('rpc_inventory_get_category_catalog');
  if (error) throw error;

  const raw = (data as any) || {};
  return {
    categories: (raw.categories || []) as Category[],
    sub_categories: (raw.sub_categories || []) as SubCategory[],
    products: ((raw.products || []) as any[]).map((p) => ({
      ...p,
      default_unit: p.default_unit || 'Piece',
      barcode: p.barcode ?? null,
      sku: p.sku ?? p.barcode ?? null,
      category_id: p.category_id ?? null,
      category_name: p.category_name ?? null,
      sub_category_id: p.sub_category_id ?? null,
      sub_category_name: p.sub_category_name ?? null,
      available_stock: Number(p.available_stock ?? 0),
      min_stock_alert: Number(p.min_stock_alert ?? 0),
      purchase_price:
        p.purchase_price !== null && p.purchase_price !== undefined
          ? Number(p.purchase_price)
          : null,
      selling_price:
        p.selling_price !== null && p.selling_price !== undefined
          ? Number(p.selling_price)
          : null,
      total_added: Number(p.total_added ?? 0),
      total_sold: Number(p.total_sold ?? 0),
      stock_value:
        p.stock_value !== null && p.stock_value !== undefined
          ? Number(p.stock_value)
          : null,
      is_active: Boolean(p.is_active),
      created_at: p.created_at,
      updated_at: p.updated_at,
    })),
  };
}

/**
 * Shared Analytics & Reports snapshot loader.
 * Runs 4 independent queries in parallel and eliminates duplicate bill_items fetch.
 */
export async function getAnalyticsSnapshot(forceRefresh = false): Promise<AnalyticsSnapshot> {
  if (!forceRefresh && isFresh(analyticsCache, ANALYTICS_TTL_MS)) {
    return analyticsCache.data;
  }
  if (!forceRefresh && analyticsInflight) {
    return analyticsInflight;
  }

  analyticsInflight = (async () => {
    try {
      const [bRes, lRes, balRes, cRes] = await Promise.all([
        supabase
          .from('bills')
          .select(
            'id, bill_number, bill_date, customer_id, total_amount, payment_mode, status, created_at, notes, created_by, customer:customers(id, name, phone, address), bill_items(id, product_name, unit, quantity, unit_price, total_price), created_by_profile:profiles!created_by(full_name)'
          )
          .order('bill_date', { ascending: false }),
        supabase
          .from('customer_ledger')
          .select(
            'id, customer_id, bill_id, entry_type, amount, payment_mode, entry_date, notes, created_at, customer:customers(id, name, phone), recorded_by_profile:profiles!recorded_by(full_name)'
          )
          .order('entry_date', { ascending: false }),
        supabase.from('customer_balances').select('customer_id, name, phone, outstanding_balance'),
        supabase.from('customers').select('id, name, phone, address, created_at').order('name'),
      ]);

      if (bRes.error) throw bRes.error;
      if (lRes.error) throw lRes.error;
      if (balRes.error) throw balRes.error;
      if (cRes.error) throw cRes.error;

      const bills = bRes.data || [];
      const billItems = bills.flatMap((b: any) =>
        (b.bill_items || []).map((bi: any) => ({
          ...bi,
          bill: { status: b.status, bill_date: b.bill_date },
        }))
      );

      const snapshot: AnalyticsSnapshot = {
        bills,
        ledgerEntries: lRes.data || [],
        balances: balRes.data || [],
        customers: cRes.data || [],
        billItems,
      };

      analyticsCache = { data: snapshot, timestamp: Date.now() };
      return snapshot;
    } finally {
      analyticsInflight = null;
    }
  })();

  return analyticsInflight;
}
