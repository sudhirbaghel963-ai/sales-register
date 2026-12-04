import { supabase } from '../lib/supabase';
import type { DatePreset } from './dateRangeUtils';
import { validateExportDateRange } from './dateRangeUtils';
import {
  buildBillsTransactionsExportSpec,
  buildCustomersPageExportSpec,
  buildDebtCollectionsExportSpec,
  buildOutstandingBalancesExportSpec,
  buildProductsPageExportSpec,
  buildSalesPageExportSpec,
  exportStructuredSpecToFile,
  fetchAllPaginated,
  round2,
} from './excelExport';

export { fetchAllPaginated };

export interface ExportResult {
  rowCount: number;
  filename: string;
  periodLabel: string;
}

function buildDateScopedFilename(prefix: string, slug: string): string {
  return `${prefix}_${slug}.xlsx`.replace(/[^A-Za-z0-9_.-]/g, '_');
}

/**
 * 1. SALES PAGE Export (Dashboard / Sales Overview)
 */
export async function runSalesPageExport(params: {
  preset: DatePreset;
  customStart?: string;
  customEnd?: string;
  activeTab?: 'all' | 'completed' | 'udhaar' | 'cancelled';
  searchQuery?: string;
}): Promise<ExportResult> {
  const range = validateExportDateRange(params.preset, params.customStart, params.customEnd);
  if (!range.ok) throw new Error(range.error);

  const bills = await fetchAllPaginated<any>((from, to) => {
    let q = supabase
      .from('bills')
      .select(
        `id, bill_number, bill_date, customer_id, subtotal_amount, adjustment_amount, total_amount, payment_mode, status, created_at,
         customer:customers(id, name, phone, address),
         created_by_profile:profiles!bills_created_by_fkey(full_name, username),
         bill_items(id, product_id, product_name, unit, quantity, unit_price, total_price, sort_order)`
      )
      .order('bill_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (range.startDate) q = q.gte('bill_date', range.startDate);
    if (range.endDate) q = q.lte('bill_date', range.endDate);
    if (params.activeTab === 'completed') q = q.eq('status', 'completed');
    else if (params.activeTab === 'cancelled') q = q.eq('status', 'cancelled');
    else if (params.activeTab === 'udhaar') q = q.eq('payment_mode', 'udhaar');

    return q;
  });

  const search = (params.searchQuery || '').trim().toLowerCase();
  const filtered = search
    ? bills.filter((b) => {
        const billNum = b.bill_number?.toLowerCase().includes(search);
        const cust = b.customer?.name?.toLowerCase().includes(search);
        const phone = b.customer?.phone?.toLowerCase().includes(search);
        const items = (b.bill_items || []).some((i: any) =>
          i.product_name?.toLowerCase().includes(search)
        );
        return billNum || cust || phone || items;
      })
    : bills;

  const spec = buildSalesPageExportSpec(filtered, range.displayLabel);
  const filename = buildDateScopedFilename('Sales_Records', range.slug);
  exportStructuredSpecToFile(spec, filename);

  return { rowCount: spec.rows.length, filename, periodLabel: range.displayLabel };
}

/**
 * 2. CUSTOMERS PAGE Export
 */
export async function runCustomersPageExport(params: {
  preset: DatePreset;
  customStart?: string;
  customEnd?: string;
  searchQuery?: string;
  sortBy?: 'name' | 'highest_purchases' | 'recent_purchase' | 'highest_debt';
}): Promise<ExportResult> {
  const range = validateExportDateRange(params.preset, params.customStart, params.customEnd);
  if (!range.ok) throw new Error(range.error);

  const [customers, balances, completedBills, ledgerEntries] = await Promise.all([
    fetchAllPaginated<any>((from, to) =>
      supabase
        .from('customers')
        .select('id, name, phone, address, is_active, created_at')
        .order('name', { ascending: true })
        .range(from, to)
    ),
    fetchAllPaginated<any>((from, to) =>
      supabase
        .from('customer_balances')
        .select('customer_id, outstanding_balance')
        .range(from, to)
    ),
    fetchAllPaginated<any>((from, to) => {
      let q = supabase
        .from('bills')
        .select('customer_id, total_amount, payment_mode, bill_date')
        .eq('status', 'completed')
        .not('customer_id', 'is', null)
        .range(from, to);
      if (range.startDate) q = q.gte('bill_date', range.startDate);
      if (range.endDate) q = q.lte('bill_date', range.endDate);
      return q;
    }),
    fetchAllPaginated<any>((from, to) => {
      let q = supabase
        .from('customer_ledger')
        .select('customer_id, entry_type, amount, entry_date')
        .in('entry_type', ['credit_payment', 'debit_reversal'])
        .range(from, to);
      if (range.startDate) q = q.gte('entry_date', range.startDate);
      if (range.endDate) q = q.lte('entry_date', range.endDate);
      return q;
    }),
  ]);

  const balanceMap = new Map<string, number>();
  balances.forEach((b: any) => balanceMap.set(b.customer_id, Number(b.outstanding_balance) || 0));

  const purchaseMap = new Map<
    string,
    { total: number; nonCreditPaid: number; lastDate: string | null }
  >();
  completedBills.forEach((b: any) => {
    if (!b.customer_id) return;
    const cur = purchaseMap.get(b.customer_id) || { total: 0, nonCreditPaid: 0, lastDate: null };
    const amt = Number(b.total_amount) || 0;
    cur.total = round2(cur.total + amt);
    if (b.payment_mode !== 'udhaar') {
      cur.nonCreditPaid = round2(cur.nonCreditPaid + amt);
    }
    if (!cur.lastDate || b.bill_date > cur.lastDate) cur.lastDate = b.bill_date;
    purchaseMap.set(b.customer_id, cur);
  });

  const collectionMap = new Map<string, number>();
  ledgerEntries.forEach((l: any) => {
    const prev = collectionMap.get(l.customer_id) || 0;
    const amt = Number(l.amount) || 0;
    const delta = l.entry_type === 'credit_payment' ? amt : -amt;
    collectionMap.set(l.customer_id, round2(prev + delta));
  });

  const q = (params.searchQuery || '').trim().toLowerCase();
  const rows = customers
    .map((c: any) => {
      const p = purchaseMap.get(c.id) || { total: 0, nonCreditPaid: 0, lastDate: null };
      const netCollections = collectionMap.get(c.id) || 0;
      const outstanding = balanceMap.get(c.id) || 0;
      const totalPayments = round2(p.nonCreditPaid + netCollections);

      return {
        id: c.id,
        name: c.name,
        phone: c.phone,
        address: c.address,
        total_purchases: p.total,
        total_received: totalPayments,
        outstanding_balance: outstanding,
        last_transaction_date: p.lastDate,
        created_at: c.created_at,
      };
    })
    .filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        Boolean(c.phone && c.phone.toLowerCase().includes(q)) ||
        Boolean(c.address && c.address.toLowerCase().includes(q))
      );
    });

  const sortBy = params.sortBy || 'name';
  rows.sort((a, b) => {
    if (sortBy === 'highest_purchases') return b.total_purchases - a.total_purchases;
    if (sortBy === 'highest_debt') return b.outstanding_balance - a.outstanding_balance;
    if (sortBy === 'recent_purchase') {
      return (b.last_transaction_date || '').localeCompare(a.last_transaction_date || '');
    }
    return a.name.localeCompare(b.name);
  });

  const spec = buildCustomersPageExportSpec(rows, range.displayLabel);
  const filename = buildDateScopedFilename('Customers_Directory', range.slug);
  exportStructuredSpecToFile(spec, filename);

  return { rowCount: spec.rows.length, filename, periodLabel: range.displayLabel };
}

/**
 * 3. OUTSTANDING BALANCES PAGE Export (Historically accurate Opening + Period + Closing)
 */
export async function runOutstandingBalancesPageExport(params: {
  preset: DatePreset;
  customStart?: string;
  customEnd?: string;
  searchQuery?: string;
  statusFilter?: 'all' | 'outstanding' | 'settled';
  sortBy?: 'highest_debt' | 'recent_activity' | 'name';
}): Promise<ExportResult> {
  const range = validateExportDateRange(params.preset, params.customStart, params.customEnd);
  if (!range.ok) throw new Error(range.error);

  const [customers, ledgerEntries] = await Promise.all([
    fetchAllPaginated<any>((from, to) =>
      supabase
        .from('customers')
        .select('id, name, phone, created_at')
        .order('name', { ascending: true })
        .range(from, to)
    ),
    fetchAllPaginated<any>((from, to) => {
      let q = supabase
        .from('customer_ledger')
        .select('customer_id, entry_type, amount, entry_date')
        .order('entry_date', { ascending: true })
        .order('created_at', { ascending: true })
        .range(from, to);
      if (range.endDate) q = q.lte('entry_date', range.endDate);
      return q;
    }),
  ]);

  const spec = buildOutstandingBalancesExportSpec({
    customers,
    ledgerEntries,
    startDate: range.startDate,
    endDate: range.endDate,
    searchQuery: params.searchQuery,
    statusFilter: params.statusFilter,
    sortBy: params.sortBy,
    periodLabel: range.displayLabel,
  });

  const filename = buildDateScopedFilename('Outstanding_Balances', range.slug);
  exportStructuredSpecToFile(spec, filename);

  return { rowCount: spec.rows.length, filename, periodLabel: range.displayLabel };
}

/**
 * 4. DEBT COLLECTIONS PAGE Export
 */
export async function runDebtCollectionsPageExport(params: {
  preset: DatePreset;
  customStart?: string;
  customEnd?: string;
  searchQuery?: string;
  paymentModeFilter?: string;
  statusFilter?: 'all' | 'active' | 'reversed';
}): Promise<ExportResult> {
  const range = validateExportDateRange(params.preset, params.customStart, params.customEnd);
  if (!range.ok) throw new Error(range.error);

  const [payments, reversals] = await Promise.all([
    fetchAllPaginated<any>((from, to) => {
      let q = supabase
        .from('customer_ledger')
        .select(
          `id, customer_id, amount, payment_mode, entry_date, notes, created_at,
           customer:customers(id, name, phone),
           recorded_by_profile:profiles!customer_ledger_recorded_by_fkey(full_name, username)`
        )
        .eq('entry_type', 'credit_payment')
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false })
        .range(from, to);
      if (range.startDate) q = q.gte('entry_date', range.startDate);
      if (range.endDate) q = q.lte('entry_date', range.endDate);
      if (params.paymentModeFilter && params.paymentModeFilter !== 'all') {
        q = q.eq('payment_mode', params.paymentModeFilter);
      }
      return q;
    }),
    fetchAllPaginated<any>((from, to) =>
      supabase
        .from('customer_ledger')
        .select('reference_ledger_id')
        .eq('entry_type', 'debit_reversal')
        .not('reference_ledger_id', 'is', null)
        .range(from, to)
    ),
  ]);

  const reversedIds = new Set<string>(reversals.map((r: any) => r.reference_ledger_id).filter(Boolean));
  const search = (params.searchQuery || '').trim().toLowerCase();

  const filtered = payments
    .map((p: any) => ({ ...p, is_reversed: reversedIds.has(p.id) }))
    .filter((c) => {
      if (params.statusFilter === 'active' && c.is_reversed) return false;
      if (params.statusFilter === 'reversed' && !c.is_reversed) return false;
      if (search) {
        const voucherId = `rec-${c.id.slice(0, 8)}`.toLowerCase();
        const matchName = c.customer?.name?.toLowerCase().includes(search);
        const matchPhone = c.customer?.phone?.includes(search);
        const matchNotes = c.notes?.toLowerCase().includes(search);
        const matchVoucher = voucherId.includes(search) || c.id.toLowerCase().includes(search);
        if (!matchName && !matchPhone && !matchNotes && !matchVoucher) return false;
      }
      return true;
    });

  const spec = buildDebtCollectionsExportSpec(filtered, range.displayLabel);
  const filename = buildDateScopedFilename('Debt_Collections', range.slug);
  exportStructuredSpecToFile(spec, filename);

  return { rowCount: spec.rows.length, filename, periodLabel: range.displayLabel };
}

/**
 * 5. PRODUCTS PAGE Export
 */
export async function runProductsPageExport(params: {
  preset: DatePreset;
  customStart?: string;
  customEnd?: string;
  searchQuery?: string;
  statusFilter?: string;
}): Promise<ExportResult> {
  const range = validateExportDateRange(params.preset, params.customStart, params.customEnd);
  if (!range.ok) throw new Error(range.error);

  const [catalogRes, completedBills] = await Promise.all([
    supabase.rpc('rpc_inventory_get_products_with_stats'),
    fetchAllPaginated<any>((from, to) => {
      let q = supabase
        .from('bills')
        .select('id, bill_items(bill_id, product_id, product_name, quantity, total_price)')
        .eq('status', 'completed')
        .range(from, to);
      if (range.startDate) q = q.gte('bill_date', range.startDate);
      if (range.endDate) q = q.lte('bill_date', range.endDate);
      return q;
    }),
  ]);

  if (catalogRes.error) throw catalogRes.error;
  const catalogProducts = (catalogRes.data as any[]) || [];

  const completedBillItems = completedBills.flatMap((b: any) =>
    Array.isArray(b.bill_items) ? b.bill_items : []
  );

  const spec = buildProductsPageExportSpec({
    catalogProducts,
    completedBillItems,
    searchQuery: params.searchQuery,
    statusFilter: params.statusFilter,
    periodLabel: range.displayLabel,
  });

  const filename = buildDateScopedFilename('Products_Inventory_Summary', range.slug);
  exportStructuredSpecToFile(spec, filename);

  return { rowCount: spec.rows.length, filename, periodLabel: range.displayLabel };
}

/**
 * 6. BILLS & TRANSACTIONS PAGE Export (Sales Register)
 */
export async function runBillsTransactionsPageExport(params: {
  preset: DatePreset;
  customStart?: string;
  customEnd?: string;
  searchQuery?: string;
  paymentModeFilter?: string;
  statusFilter?: string;
  creatorFilter?: string;
}): Promise<ExportResult> {
  const range = validateExportDateRange(params.preset, params.customStart, params.customEnd);
  if (!range.ok) throw new Error(range.error);

  const bills = await fetchAllPaginated<any>((from, to) => {
    let q = supabase
      .from('bills')
      .select(
        `id, bill_number, bill_date, customer_id, subtotal_amount, adjustment_amount, total_amount, payment_mode, status, created_by, created_at,
         customer:customers(id, name, phone, address),
         created_by_profile:profiles!bills_created_by_fkey(full_name, username),
         bill_items(id, product_name, unit, quantity, unit_price, total_price, sort_order)`
      )
      .order('bill_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (range.startDate) q = q.gte('bill_date', range.startDate);
    if (range.endDate) q = q.lte('bill_date', range.endDate);
    if (params.paymentModeFilter && params.paymentModeFilter !== 'all') {
      q = q.eq('payment_mode', params.paymentModeFilter);
    }
    if (params.statusFilter && params.statusFilter !== 'all') {
      q = q.eq('status', params.statusFilter);
    }
    if (params.creatorFilter && params.creatorFilter !== 'all') {
      q = q.eq('created_by', params.creatorFilter);
    }
    return q;
  });

  const search = (params.searchQuery || '').trim().toLowerCase();
  const filtered = search
    ? bills.filter((b) => {
        const billNumMatch = b.bill_number?.toLowerCase().includes(search);
        const custNameMatch = b.customer?.name?.toLowerCase().includes(search);
        const custPhoneMatch = b.customer?.phone?.toLowerCase().includes(search);
        const productMatch = (b.bill_items || []).some((item: any) =>
          item.product_name?.toLowerCase().includes(search)
        );
        return billNumMatch || custNameMatch || custPhoneMatch || productMatch;
      })
    : bills;

  const spec = buildBillsTransactionsExportSpec(filtered, range.displayLabel);
  const filename = buildDateScopedFilename('Bills_Transactions', range.slug);
  exportStructuredSpecToFile(spec, filename);

  return { rowCount: spec.rows.length, filename, periodLabel: range.displayLabel };
}
