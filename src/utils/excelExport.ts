import * as XLSX from 'xlsx';
import { formatPaymentModeLabel, formatPaymentModeUpper } from './paymentModeUtils';
import { getProductStockStatus, getStockStatusMeta } from './inventoryUtils';

/**
 * Sanitizes cell values to prevent CSV / Spreadsheet formula injection.
 * Prepends a single quote if string begins with =, +, -, @, \t, or \r.
 */
export function sanitizeCellValue(val: any): any {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^[=+\-@\t\r]/.test(trimmed)) {
      return `'${trimmed}`;
    }
    return trimmed;
  }
  return val;
}

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function formatCurrencyINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatISTDateTime(isoOrDate?: string | null, fallbackDate?: string | null): string {
  if (!isoOrDate && !fallbackDate) return '—';
  try {
    if (isoOrDate && isoOrDate.includes('T')) {
      const d = new Date(isoOrDate);
      if (!Number.isNaN(d.getTime())) {
        return new Intl.DateTimeFormat('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
          timeZone: 'Asia/Kolkata',
        }).format(d);
      }
    }
    const raw = fallbackDate || isoOrDate || '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return new Intl.DateTimeFormat('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
      }).format(new Date(`${raw}T00:00:00+05:30`));
    }
    return raw || '—';
  } catch {
    return fallbackDate || isoOrDate || '—';
  }
}

export function formatISTDateOnly(dateOrIso?: string | null): string {
  if (!dateOrIso) return '—';
  try {
    const dt = /^\d{4}-\d{2}-\d{2}$/.test(dateOrIso)
      ? new Date(`${dateOrIso}T00:00:00+05:30`)
      : new Date(dateOrIso);
    if (Number.isNaN(dt.getTime())) return dateOrIso;
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(dt);
  } catch {
    return dateOrIso;
  }
}

const INR_NUM_FMT = '"₹"#,##0.00';

export interface StructuredSheetSpec {
  sheetName: string;
  headers: string[];
  rows: (string | number)[][];
  currencyCols?: number[]; // 0-indexed column indices
  integerCols?: number[]; // 0-indexed column indices
  quantityCols?: number[]; // 0-indexed column indices
  summaryRows?: (string | number)[][];
  minWidths?: Record<number, number>;
}

/**
 * Builds an XLSX worksheet with:
 * - Formula injection sanitization
 * - AutoFilter over header + data rows
 * - INR number formatting & readable column widths
 * - Summary totals cleanly appended below data rows
 */
export function buildStructuredWorksheet(spec: StructuredSheetSpec): XLSX.WorkSheet {
  const safeRows = spec.rows.map((row) => row.map((cell) => sanitizeCellValue(cell)));
  const safeHeaders = spec.headers.map((h) => sanitizeCellValue(h));

  const dataGrid = [safeHeaders, ...safeRows];
  const ws = XLSX.utils.aoa_to_sheet(dataGrid);

  const lastColLetter = XLSX.utils.encode_col(Math.max(0, spec.headers.length - 1));
  const dataLastRow = Math.max(1, dataGrid.length);
  ws['!autofilter'] = { ref: `A1:${lastColLetter}${dataLastRow}` };

  const currencySet = new Set(spec.currencyCols || []);
  const integerSet = new Set(spec.integerCols || []);
  const quantitySet = new Set(spec.quantityCols || []);

  // Format data rows
  for (let r = 1; r < dataGrid.length; r++) {
    for (let c = 0; c < spec.headers.length; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (!cell || typeof cell.v !== 'number') continue;
      if (currencySet.has(c)) cell.z = INR_NUM_FMT;
      else if (integerSet.has(c)) cell.z = '#,##0';
      else if (quantitySet.has(c)) cell.z = '#,##0.###';
    }
  }

  // Append summary section below blank separator row (keeps AutoFilter clean on data rows only)
  if (spec.summaryRows && spec.summaryRows.length > 0) {
    const startSummaryRow = dataGrid.length + 1;
    const safeSummary = spec.summaryRows.map((row) => row.map((cell) => sanitizeCellValue(cell)));
    XLSX.utils.sheet_add_aoa(ws, [[], ...safeSummary], { origin: { r: dataGrid.length, c: 0 } });

    for (let i = 0; i < safeSummary.length; i++) {
      const r = startSummaryRow + i;
      for (let c = 0; c < safeSummary[i].length; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = ws[addr];
        if (!cell || typeof cell.v !== 'number') continue;
        if (currencySet.has(c)) cell.z = INR_NUM_FMT;
        else if (integerSet.has(c)) cell.z = '#,##0';
        else if (quantitySet.has(c)) cell.z = '#,##0.###';
      }
    }
  }

  // Calculate readable column widths
  const allRowsForWidth = [safeHeaders, ...safeRows, ...(spec.summaryRows || [])];
  ws['!cols'] = spec.headers.map((header, colIdx) => {
    let maxLen = String(header).length + 4;
    for (const row of allRowsForWidth) {
      const val = row[colIdx];
      if (val === undefined || val === null) continue;
      const len = typeof val === 'number' && currencySet.has(colIdx)
        ? formatCurrencyINR(val).length + 2
        : String(val).length + 2;
      if (len > maxLen) maxLen = len;
    }
    const minW = spec.minWidths?.[colIdx] ?? 12;
    return { wch: Math.min(48, Math.max(minW, maxLen)) };
  });

  return ws;
}

function getXlsxCfb() {
  const xlsxNs: Record<string, any> = XLSX;
  const fallbackKey = 'default';
  const cfb = xlsxNs['CFB'] || xlsxNs[fallbackKey]?.['CFB'];
  if (!cfb) {
    throw new Error('SheetJS CFB utility is unavailable in this runtime.');
  }
  return cfb;
}

/**
 * Generates .xlsx binary bytes with frozen top header row (<pane ySplit="1" state="frozen"/>)
 * injected cleanly into each worksheet inside the OOXML zip archive.
 */
export function writeWorkbookWithFrozenHeaders(workbook: XLSX.WorkBook): Uint8Array {
  const rawOut = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
  const rawBytes = rawOut instanceof ArrayBuffer ? new Uint8Array(rawOut) : new Uint8Array(rawOut as any);
  const cfbLib = getXlsxCfb();
  const cfb = cfbLib.read(rawBytes, { type: 'array' });

  const sheetCount = workbook.SheetNames.length;
  for (let i = 1; i <= sheetCount; i++) {
    const entry = cfbLib.find(cfb, `/xl/worksheets/sheet${i}.xml`);
    if (!entry || !entry.content) continue;
    const xml = new TextDecoder().decode(new Uint8Array(entry.content as number[]));
    if (xml.includes('<sheetView workbookViewId="0"/>')) {
      const patched = xml.replace(
        '<sheetView workbookViewId="0"/>',
        '<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>'
      );
      const encoded = new TextEncoder().encode(patched);
      entry.content = Array.from(encoded) as any;
      entry.size = encoded.length;
    }
  }

  const out = cfbLib.write(cfb, { type: 'array', fileType: 'zip', compression: true });
  return out instanceof ArrayBuffer ? new Uint8Array(out) : new Uint8Array(out as any);
}

export function triggerWorkbookDownload(workbook: XLSX.WorkBook, filename: string): void {
  const bytes = writeWorkbookWithFrozenHeaders(workbook);
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Paginated fetcher so large datasets (>1,000 rows) export completely
 * without silent PostgREST truncation, while respecting RLS.
 */
export async function fetchAllPaginated<T>(
  buildPageQuery: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 500
): Promise<T[]> {
  const all: T[] = [];
  let from = 0;

  while (true) {
    const to = from + pageSize - 1;
    const { data, error } = await buildPageQuery(from, to);
    if (error) {
      throw new Error(error.message || 'Failed to fetch records for Excel export.');
    }
    const batch = data || [];
    all.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return all;
}

// ============================================================================
// PURE MODULE EXPORT SPEC BUILDERS (6 PAGES)
// ============================================================================

export function getBillPaymentStatusLabel(bill: { payment_mode: string; status: string }): string {
  if (bill.status === 'cancelled') return 'Cancelled';
  if (bill.payment_mode === 'udhaar') return 'Balance Due';
  return 'Paid';
}

/**
 * 1. SALES PAGE Export Spec
 */
export function buildSalesPageExportSpec(bills: any[], periodLabel: string): StructuredSheetSpec {
  const headers = [
    'Bill Number',
    'Date & Time',
    'Customer',
    'Products',
    'Quantities',
    'Subtotal (₹)',
    'Discount (₹)',
    'Final Amount (₹)',
    'Payment Mode',
    'Payment Status',
    'Bill Status',
    'Created By',
  ];

  let completedCount = 0;
  let cancelledCount = 0;
  let completedSubtotal = 0;
  let completedDiscount = 0;
  let completedFinal = 0;

  const rows = bills.map((b) => {
    const items = Array.isArray(b.bill_items) ? b.bill_items : [];
    const sortedItems = [...items].sort((a, x) => (a.sort_order ?? 0) - (x.sort_order ?? 0));
    const productsText =
      sortedItems.map((i) => i.product_name).filter(Boolean).join(', ') || '—';
    const quantitiesText =
      sortedItems
        .map((i) => `${Number(i.quantity) || 0} ${i.unit || 'Piece'}`)
        .join(', ') || '—';

    const finalAmount = round2(Number(b.total_amount) || 0);
    const computedSubtotal =
      sortedItems.length > 0
        ? round2(sortedItems.reduce((sum, i) => sum + (Number(i.total_price) || 0), 0))
        : finalAmount;
    const subtotal =
      b.subtotal_amount !== null && b.subtotal_amount !== undefined
        ? round2(Number(b.subtotal_amount))
        : computedSubtotal;
    const discount =
      b.adjustment_amount !== null && b.adjustment_amount !== undefined
        ? round2(-Number(b.adjustment_amount))
        : round2(subtotal - finalAmount);

    if (b.status === 'completed') {
      completedCount += 1;
      completedSubtotal = round2(completedSubtotal + subtotal);
      completedDiscount = round2(completedDiscount + discount);
      completedFinal = round2(completedFinal + finalAmount);
    } else if (b.status === 'cancelled') {
      cancelledCount += 1;
    }

    return [
      b.bill_number || '—',
      formatISTDateTime(b.created_at, b.bill_date),
      b.customer?.name || b.customer_name || 'Walk-in Customer',
      productsText,
      quantitiesText,
      subtotal,
      discount,
      finalAmount,
      formatPaymentModeLabel(b.payment_mode),
      getBillPaymentStatusLabel(b),
      String(b.status || 'completed').toUpperCase(),
      b.created_by_profile?.full_name || b.created_by_profile?.username || b.created_by_name || 'Staff',
    ];
  });

  const summaryRows: (string | number)[][] = [
    ['SUMMARY', `Period: ${periodLabel}`, `Total Records: ${bills.length}`, `Completed: ${completedCount}`, `Cancelled: ${cancelledCount}`, completedSubtotal, completedDiscount, completedFinal, '', 'Completed Sales Totals Only', '', ''],
  ];

  return {
    sheetName: 'Sales Records',
    headers,
    rows,
    currencyCols: [5, 6, 7],
    summaryRows,
    minWidths: { 0: 16, 1: 22, 2: 22, 3: 28, 4: 22, 5: 15, 6: 14, 7: 16, 8: 16, 9: 14, 10: 13, 11: 18 },
  };
}

/**
 * 2. CUSTOMERS PAGE Export Spec
 */
export function buildCustomersPageExportSpec(
  customers: Array<{
    name: string;
    phone?: string | null;
    address?: string | null;
    total_purchases: number;
    total_received: number;
    outstanding_balance: number;
    last_transaction_date?: string | null;
    created_at?: string | null;
  }>,
  periodLabel: string
): StructuredSheetSpec {
  const headers = [
    'Customer Name',
    'Phone',
    'Address',
    'Total Purchases (₹)',
    'Total Payments (₹)',
    'Current Outstanding Balance (₹)',
    'Last Purchase Date',
    'Customer Created Date',
  ];

  let totalPurchases = 0;
  let totalPayments = 0;
  let totalOutstanding = 0;

  const rows = customers.map((c) => {
    const purchases = round2(Number(c.total_purchases) || 0);
    const payments = round2(Number(c.total_received) || 0);
    const outstanding = round2(Number(c.outstanding_balance) || 0);
    totalPurchases = round2(totalPurchases + purchases);
    totalPayments = round2(totalPayments + payments);
    totalOutstanding = round2(totalOutstanding + outstanding);

    return [
      c.name || '—',
      c.phone || '—',
      c.address || '—',
      purchases,
      payments,
      outstanding,
      formatISTDateOnly(c.last_transaction_date),
      formatISTDateOnly(c.created_at),
    ];
  });

  const summaryRows: (string | number)[][] = [
    ['SUMMARY', `Period: ${periodLabel}`, `Customers: ${customers.length}`, totalPurchases, totalPayments, totalOutstanding, '', ''],
  ];

  return {
    sheetName: 'Customers',
    headers,
    rows,
    currencyCols: [3, 4, 5],
    summaryRows,
    minWidths: { 0: 24, 1: 15, 2: 26, 3: 18, 4: 18, 5: 26, 6: 18, 7: 20 },
  };
}

/**
 * Computes signed ledger delta identical to PostgreSQL customer_balances view.
 */
export function getLedgerEntryDelta(entryType: string, amount: number): number {
  const amt = Number(amount) || 0;
  switch (entryType) {
    case 'debit_sale':
    case 'debit_reversal':
    case 'debit_refund':
      return amt;
    case 'credit_payment':
    case 'credit_reversal':
      return -amt;
    default:
      return 0;
  }
}

export interface OutstandingLedgerRowInput {
  id: string;
  name: string;
  phone?: string | null;
  created_at?: string | null;
  live_outstanding_balance?: number;
}

export interface LedgerHistoryItem {
  customer_id: string;
  entry_type: string;
  amount: number;
  entry_date: string;
}

/**
 * 3. OUTSTANDING BALANCES PAGE Export Spec (Historically accurate Opening + Period + Closing)
 */
export function buildOutstandingBalancesExportSpec(params: {
  customers: OutstandingLedgerRowInput[];
  ledgerEntries: LedgerHistoryItem[];
  startDate: string | null;
  endDate: string | null;
  searchQuery?: string;
  statusFilter?: 'all' | 'outstanding' | 'settled';
  sortBy?: 'highest_debt' | 'recent_activity' | 'name';
  periodLabel: string;
}): StructuredSheetSpec {
  const {
    customers,
    ledgerEntries,
    startDate,
    endDate,
    searchQuery = '',
    statusFilter = 'all',
    sortBy = 'highest_debt',
    periodLabel,
  } = params;

  const statsMap = new Map<
    string,
    {
      openingBalance: number;
      periodCredit: number;
      paymentsReceived: number;
      adjustmentsReversals: number;
      closingBalance: number;
      hasActivity: boolean;
      lastDate: string;
    }
  >();

  for (const entry of ledgerEntries) {
    const cid = entry.customer_id;
    const entryDate = entry.entry_date || '';
    if (endDate && entryDate > endDate) continue;

    let cur = statsMap.get(cid);
    if (!cur) {
      cur = {
        openingBalance: 0,
        periodCredit: 0,
        paymentsReceived: 0,
        adjustmentsReversals: 0,
        closingBalance: 0,
        hasActivity: false,
        lastDate: '',
      };
      statsMap.set(cid, cur);
    }

    cur.hasActivity = true;
    if (entryDate > cur.lastDate) cur.lastDate = entryDate;

    const amt = Number(entry.amount) || 0;
    const delta = getLedgerEntryDelta(entry.entry_type, amt);

    if (startDate && entryDate < startDate) {
      cur.openingBalance = round2(cur.openingBalance + delta);
    } else {
      if (entry.entry_type === 'debit_sale') {
        cur.periodCredit = round2(cur.periodCredit + amt);
      } else if (entry.entry_type === 'credit_payment') {
        cur.paymentsReceived = round2(cur.paymentsReceived + amt);
      } else if (entry.entry_type === 'debit_reversal' || entry.entry_type === 'debit_refund') {
        cur.adjustmentsReversals = round2(cur.adjustmentsReversals + amt);
      } else if (entry.entry_type === 'credit_reversal') {
        cur.adjustmentsReversals = round2(cur.adjustmentsReversals - amt);
      }
    }
  }

  // Finalize closing balances & filter
  const q = searchQuery.trim().toLowerCase();
  const computedRows = customers
    .map((c) => {
      const s = statsMap.get(c.id);
      if (!s) return null;
      const closingBalance = round2(
        s.openingBalance + s.periodCredit - s.paymentsReceived + s.adjustmentsReversals
      );
      return {
        ...c,
        openingBalance: s.openingBalance,
        periodCredit: s.periodCredit,
        paymentsReceived: s.paymentsReceived,
        adjustmentsReversals: s.adjustmentsReversals,
        closingBalance,
        lastDate: s.lastDate || c.created_at || '',
      };
    })
    .filter((row): row is NonNullable<typeof row> => {
      if (!row) return false;
      if (q) {
        const matchName = row.name.toLowerCase().includes(q);
        const matchPhone = row.phone?.toLowerCase().includes(q);
        if (!matchName && !matchPhone) return false;
      }
      if (statusFilter === 'outstanding' && row.closingBalance <= 0.005) return false;
      if (statusFilter === 'settled' && row.closingBalance > 0.005) return false;
      return true;
    });

  computedRows.sort((a, b) => {
    if (sortBy === 'highest_debt') return b.closingBalance - a.closingBalance;
    if (sortBy === 'recent_activity') return b.lastDate.localeCompare(a.lastDate);
    return a.name.localeCompare(b.name);
  });

  let sumOpening = 0;
  let sumCredit = 0;
  let sumPayments = 0;
  let sumAdjustments = 0;
  let sumClosing = 0;

  const rows = computedRows.map((r) => {
    sumOpening = round2(sumOpening + r.openingBalance);
    sumCredit = round2(sumCredit + r.periodCredit);
    sumPayments = round2(sumPayments + r.paymentsReceived);
    sumAdjustments = round2(sumAdjustments + r.adjustmentsReversals);
    sumClosing = round2(sumClosing + r.closingBalance);
    return [
      r.name,
      r.openingBalance,
      r.periodCredit,
      r.paymentsReceived,
      r.adjustmentsReversals,
      r.closingBalance,
    ];
  });

  const headers = [
    'Customer Name',
    'Opening Balance (₹)',
    'Period Credit (₹)',
    'Payments Received (₹)',
    'Adjustments / Reversals (₹)',
    'Closing Outstanding Balance (₹)',
  ];

  const summaryRows: (string | number)[][] = [
    [`TOTAL (${periodLabel} • ${computedRows.length} accounts)`, sumOpening, sumCredit, sumPayments, sumAdjustments, sumClosing],
  ];

  return {
    sheetName: 'Outstanding Balances',
    headers,
    rows,
    currencyCols: [1, 2, 3, 4, 5],
    summaryRows,
    minWidths: { 0: 26, 1: 20, 2: 18, 3: 21, 4: 24, 5: 28 },
  };
}

/**
 * 4. DEBT COLLECTIONS PAGE Export Spec
 */
export function buildDebtCollectionsExportSpec(
  collections: any[],
  periodLabel: string
): StructuredSheetSpec {
  const headers = [
    'Collection Date & Time',
    'Customer Name',
    'Amount (₹)',
    'Payment Mode',
    'Reference / Notes',
    'Created By',
    'Collection Status',
  ];

  let activeTotal = 0;
  let reversedTotal = 0;
  let activeCount = 0;

  const rows = collections.map((col) => {
    const isReversed = Boolean(col.is_reversed || col.entry_type === 'debit_reversal');
    const amount = round2(Number(col.amount) || 0);
    if (isReversed) {
      reversedTotal = round2(reversedTotal + amount);
    } else {
      activeTotal = round2(activeTotal + amount);
      activeCount += 1;
    }

    return [
      formatISTDateTime(col.created_at, col.entry_date),
      col.customer?.name || col.customer_name || 'Customer',
      amount,
      formatPaymentModeLabel(col.payment_mode),
      col.notes || '—',
      col.recorded_by_profile?.full_name || col.recorded_by_profile?.username || 'Staff',
      isReversed ? 'REVERSED' : 'ACTIVE',
    ];
  });

  const summaryRows: (string | number)[][] = [
    [
      'SUMMARY',
      `Period: ${periodLabel} (${collections.length} vouchers, ${activeCount} active)`,
      activeTotal,
      '',
      `Reversed Total: ${formatCurrencyINR(reversedTotal)}`,
      '',
      'Active Total Shown',
    ],
  ];

  return {
    sheetName: 'Debt Collections',
    headers,
    rows,
    currencyCols: [2],
    summaryRows,
    minWidths: { 0: 22, 1: 24, 2: 16, 3: 16, 4: 28, 5: 18, 6: 16 },
  };
}

/**
 * 5. PRODUCTS PAGE Export Spec
 */
export function buildProductsPageExportSpec(params: {
  catalogProducts: Array<{
    id: string;
    name: string;
    default_unit?: string;
    available_stock?: number;
    min_stock_alert?: number;
    purchase_price?: number | null;
    selling_price?: number | null;
    total_added?: number;
    total_sold?: number;
    stock_value?: number | null;
  }>;
  completedBillItems: Array<{
    bill_id: string;
    product_id?: string | null;
    product_name: string;
    quantity: number;
    total_price: number;
  }>;
  searchQuery?: string;
  statusFilter?: string;
  periodLabel: string;
}): StructuredSheetSpec {
  const {
    catalogProducts,
    completedBillItems,
    searchQuery = '',
    statusFilter = 'all',
    periodLabel,
  } = params;

  const aggMap = new Map<
    string,
    {
      name: string;
      qty: number;
      value: number;
      billIds: Set<string>;
      unit?: string;
      availableStock: number;
      minStockAlert: number;
      totalAdded: number;
      totalSold: number;
      purchasePrice: number | null;
      sellingPrice: number | null;
      stockValue: number | null;
      statusCode: ReturnType<typeof getProductStockStatus>;
      statusLabel: string;
    }
  >();

  // Seed catalog items first keyed by canonical product ID so shared leaf names
  // across different categories/sub-categories never collapse into one row
  const catalogById = new Map<string, string>();
  for (const p of catalogProducts as Array<any>) {
    const label = [p.category_name, p.sub_category_name, p.name]
      .filter((part) => typeof part === 'string' && part.trim().length > 0)
      .map((part) => part.trim())
      .join(' - ') || p.name.trim();
    const key = p.id ? `id:${p.id}` : `name:${label.toLowerCase()}`;
    if (p.id) catalogById.set(p.id, key);
    if (!aggMap.has(key)) {
      const avail = Number(p.available_stock ?? 0);
      const minAlert = Number(p.min_stock_alert ?? 0);
      const purPrice =
        p.purchase_price !== null && p.purchase_price !== undefined
          ? Number(p.purchase_price)
          : null;
      const sellPrice =
        p.selling_price !== null && p.selling_price !== undefined
          ? Number(p.selling_price)
          : null;
      const stVal =
        p.stock_value !== null && p.stock_value !== undefined
          ? Number(p.stock_value)
          : purPrice !== null
          ? round2(avail * purPrice)
          : null;
      const stCode = getProductStockStatus({ available_stock: avail, min_stock_alert: minAlert });
      aggMap.set(key, {
        name: label,
        qty: 0,
        value: 0,
        billIds: new Set(),
        unit: p.default_unit || 'Piece',
        availableStock: avail,
        minStockAlert: minAlert,
        totalAdded: Number(p.total_added ?? 0),
        totalSold: Number(p.total_sold ?? 0),
        purchasePrice: purPrice,
        sellingPrice: sellPrice,
        stockValue: stVal,
        statusCode: stCode,
        statusLabel: getStockStatusMeta(stCode).label,
      });
    }
  }

  for (const item of completedBillItems) {
    const idKey = item.product_id ? catalogById.get(item.product_id) : undefined;
    const normKey = idKey || `name:${item.product_name.trim().toLowerCase()}`;
    let cur = aggMap.get(normKey);
    if (!cur) {
      cur = {
        name: item.product_name.trim(),
        qty: 0,
        value: 0,
        billIds: new Set(),
        unit: 'Piece',
        availableStock: 0,
        minStockAlert: 0,
        totalAdded: 0,
        totalSold: 0,
        purchasePrice: null,
        sellingPrice: null,
        stockValue: null,
        statusCode: 'out_of_stock',
        statusLabel: 'Out of Stock',
      };
      aggMap.set(normKey, cur);
    }
    cur.qty = round2(cur.qty + (Number(item.quantity) || 0));
    cur.value = round2(cur.value + (Number(item.total_price) || 0));
    if (item.bill_id) cur.billIds.add(item.bill_id);
  }

  const q = searchQuery.trim().toLowerCase();
  const list = Array.from(aggMap.values()).filter((p) => {
    if (statusFilter && statusFilter !== 'all' && p.statusCode !== statusFilter) {
      return false;
    }
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      (p.unit && p.unit.toLowerCase().includes(q))
    );
  });

  list.sort((a, b) => b.value - a.value || b.qty - a.qty || a.name.localeCompare(b.name));

  let totalQty = 0;
  let totalValue = 0;
  let totalBillRefs = 0;
  let totalAvailStock = 0;
  let totalAddedSum = 0;
  let totalNetSoldSum = 0;
  let totalStockValuation = 0;

  const rows = list.map((p) => {
    const billCount = p.billIds.size;
    totalQty = round2(totalQty + p.qty);
    totalValue = round2(totalValue + p.value);
    totalBillRefs += billCount;
    totalAvailStock = round2(totalAvailStock + p.availableStock);
    totalAddedSum = round2(totalAddedSum + p.totalAdded);
    totalNetSoldSum = round2(totalNetSoldSum + p.totalSold);
    if (p.stockValue !== null) {
      totalStockValuation = round2(totalStockValuation + p.stockValue);
    }
    return [
      p.name,
      p.qty,
      p.value,
      billCount,
      p.unit || 'Piece',
      p.availableStock,
      p.totalAdded,
      p.totalSold,
      p.purchasePrice ?? '',
      p.sellingPrice ?? '',
      p.stockValue ?? '',
      p.minStockAlert,
      p.statusLabel,
    ];
  });

  const headers = [
    'Product Name',
    'Total Quantity Sold',
    'Total Sales Value (₹)',
    'Number of Bills',
    'Unit',
    'Available Stock',
    'Total Stock Added',
    'Net Inventory Sold',
    'Purchase Price (₹)',
    'Selling Price (₹)',
    'Stock Value (₹)',
    'Min Stock Level',
    'Stock Status',
  ];

  const summaryRows: (string | number)[][] = [
    [
      `SUMMARY (${periodLabel} • ${list.length} products)`,
      totalQty,
      totalValue,
      totalBillRefs,
      '',
      totalAvailStock,
      totalAddedSum,
      totalNetSoldSum,
      '',
      '',
      totalStockValuation,
      '',
      '',
    ],
  ];

  return {
    sheetName: 'Products Summary',
    headers,
    rows,
    quantityCols: [1, 5, 6, 7, 11],
    currencyCols: [2, 8, 9, 10],
    integerCols: [3],
    summaryRows,
    minWidths: {
      0: 30,
      1: 18,
      2: 20,
      3: 15,
      4: 12,
      5: 16,
      6: 17,
      7: 17,
      8: 18,
      9: 18,
      10: 18,
      11: 15,
      12: 16,
    },
  };
}

/**
 * 6. BILLS & TRANSACTIONS PAGE Export Spec (Sales Register)
 */
export function buildBillsTransactionsExportSpec(
  bills: any[],
  periodLabel: string
): StructuredSheetSpec {
  const headers = [
    'Bill Number',
    'Date',
    'Customer',
    'Item Details',
    'Total Amount (₹)',
    'Payment Mode',
    'Payment Status',
    'Bill Status',
    'Created By',
  ];

  let completedTotal = 0;
  let cancelledTotal = 0;
  let completedCount = 0;
  let cancelledCount = 0;

  const rows = bills.map((b) => {
    const items = Array.isArray(b.bill_items) ? b.bill_items : [];
    const sortedItems = [...items].sort((a, x) => (a.sort_order ?? 0) - (x.sort_order ?? 0));
    const itemDetails =
      sortedItems
        .map(
          (i) =>
            `${i.product_name} (${Number(i.quantity) || 0} ${i.unit || 'Piece'} @ ${formatCurrencyINR(Number(i.unit_price) || 0)} = ${formatCurrencyINR(Number(i.total_price) || 0)})`
        )
        .join('; ') || '—';

    const amount = round2(Number(b.total_amount) || 0);
    if (b.status === 'completed') {
      completedTotal = round2(completedTotal + amount);
      completedCount += 1;
    } else if (b.status === 'cancelled') {
      cancelledTotal = round2(cancelledTotal + amount);
      cancelledCount += 1;
    }

    return [
      b.bill_number || '—',
      formatISTDateOnly(b.bill_date),
      b.customer?.name || 'Walk-in Customer',
      itemDetails,
      amount,
      formatPaymentModeLabel(b.payment_mode),
      getBillPaymentStatusLabel(b),
      String(b.status || 'completed').toUpperCase(),
      b.created_by_profile?.full_name || b.created_by_profile?.username || 'Staff',
    ];
  });

  const summaryRows: (string | number)[][] = [
    [
      'SUMMARY',
      periodLabel,
      `Bills: ${bills.length} (Active: ${completedCount}, Cancelled: ${cancelledCount})`,
      `Cancelled Total: ${formatCurrencyINR(cancelledTotal)}`,
      completedTotal,
      '',
      'Completed Revenue Total',
      '',
      '',
    ],
  ];

  return {
    sheetName: 'Bills & Transactions',
    headers,
    rows,
    currencyCols: [4],
    summaryRows,
    minWidths: { 0: 16, 1: 14, 2: 22, 3: 42, 4: 18, 5: 15, 6: 14, 7: 13, 8: 18 },
  };
}

export function exportStructuredSpecToFile(spec: StructuredSheetSpec, filename: string): void {
  const wb = XLSX.utils.book_new();
  const ws = buildStructuredWorksheet(spec);
  XLSX.utils.book_append_sheet(wb, ws, spec.sheetName);
  triggerWorkbookDownload(wb, filename);
}

// ============================================================================
// EXISTING REPORTS SCREEN EXPORTS (PRESERVED WITH ENHANCED STYLING)
// ============================================================================

/**
 * Export Sales Report to XLSX
 */
export function exportSalesReportToExcel(bills: any[], filename = 'Sales_Report.xlsx') {
  const spec = buildBillsTransactionsExportSpec(bills, 'Filtered Report');
  spec.sheetName = 'Sales';
  exportStructuredSpecToFile(spec, filename);
}

/**
 * Export Credit Ledger Report to XLSX
 */
export function exportUdhaarReportToExcel(customers: any[], filename = 'Credit_Ledger_Report.xlsx') {
  const headers = [
    'Customer Name',
    'Phone',
    'Total Credit (₹)',
    'Total Collected (₹)',
    'Outstanding Balance (₹)',
    'Last Transaction Date',
  ];

  const rows = customers.map((c) => [
    c.name,
    c.phone || '—',
    Number(c.total_udhaar) || 0,
    Number(c.total_received) || 0,
    Number(c.outstanding_balance) || 0,
    c.last_transaction_date || '—',
  ]);

  exportStructuredSpecToFile(
    {
      sheetName: 'Credit Ledger',
      headers,
      rows,
      currencyCols: [2, 3, 4],
    },
    filename
  );
}

/**
 * Export Collection Report to XLSX
 */
export function exportCollectionReportToExcel(collections: any[], filename = 'Collection_Report.xlsx') {
  const spec = buildDebtCollectionsExportSpec(collections, 'Filtered Report');
  spec.sheetName = 'Collections';
  exportStructuredSpecToFile(spec, filename);
}

/**
 * Export Product Sales Report to XLSX
 */
export function exportProductSalesReportToExcel(products: any[], filename = 'Product_Sales_Report.xlsx') {
  const headers = [
    'Product Name',
    'Unit',
    'Quantity Sold',
    'Bill Count',
    'Total Sales (₹)',
  ];

  const rows = products.map((p) => [
    p.product_name,
    p.unit,
    Number(p.quantity_sold) || 0,
    Number(p.bill_count) || 0,
    Number(p.total_sales) || 0,
  ]);

  exportStructuredSpecToFile(
    {
      sheetName: 'Product Sales',
      headers,
      rows,
      quantityCols: [2],
      integerCols: [3],
      currencyCols: [4],
    },
    filename
  );
}

/**
 * Export Complete Master Multi-Sheet Workbook
 * Contains all 5 worksheets: Sales, Summary, Credit Ledger, Collections, Product Sales
 */
export function exportCompleteWorkbook(
  data: {
    bills: any[];
    summary: {
      period: string;
      totalCompletedSales: number;
      billCount: number;
      averageBillValue: number;
      paymentModeTotals: { mode: string; amount: number; count: number }[];
      grossCollections: number;
      reversedCollections: number;
      netCollections: number;
      outstandingUdhaar: number;
    };
    customers: any[];
    collections: any[];
    productSales: any[];
  },
  filename = 'Complete_Business_Report.xlsx'
) {
  const workbook = XLSX.utils.book_new();

  // Sheet 1: Sales
  const salesSpec = buildBillsTransactionsExportSpec(data.bills, data.summary.period);
  salesSpec.sheetName = 'Sales';
  XLSX.utils.book_append_sheet(workbook, buildStructuredWorksheet(salesSpec), 'Sales');

  // Sheet 2: Summary
  const summaryAoa: any[][] = [
    ['Sales Register & Digital Ledger — Executive Summary'],
    ['Report Period', sanitizeCellValue(data.summary.period)],
    ['Generated At', new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
    [],
    ['Key Metric', 'Value'],
    ['Total Completed Sales (₹)', Number(data.summary.totalCompletedSales) || 0],
    ['Total Completed Bills', Number(data.summary.billCount) || 0],
    ['Average Bill Value (₹)', Number(data.summary.averageBillValue) || 0],
    ['Total Outstanding Balance (₹)', Number(data.summary.outstandingUdhaar) || 0],
    [],
    ['Collection Performance', 'Value (₹)'],
    ['Gross Collections', Number(data.summary.grossCollections) || 0],
    ['Reversed Collections', Number(data.summary.reversedCollections) || 0],
    ['Net Collections Received', Number(data.summary.netCollections) || 0],
    [],
    ['Sales Tender Breakdown', 'Amount (₹)', 'Bill Count'],
  ];

  data.summary.paymentModeTotals.forEach((pm) => {
    summaryAoa.push([formatPaymentModeUpper(pm.mode), pm.amount, pm.count]);
  });

  const summaryWs = XLSX.utils.aoa_to_sheet(summaryAoa);
  summaryWs['!cols'] = [{ wch: 32 }, { wch: 22 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(workbook, summaryWs, 'Summary');

  // Sheet 3: Credit Ledger
  const creditWs = buildStructuredWorksheet({
    sheetName: 'Credit Ledger',
    headers: [
      'Customer Name',
      'Phone',
      'Total Credit (₹)',
      'Total Collected (₹)',
      'Outstanding Balance (₹)',
      'Last Transaction Date',
    ],
    rows: data.customers.map((c) => [
      c.name,
      c.phone || '—',
      Number(c.total_udhaar) || 0,
      Number(c.total_received) || 0,
      Number(c.outstanding_balance) || 0,
      c.last_transaction_date || '—',
    ]),
    currencyCols: [2, 3, 4],
  });
  XLSX.utils.book_append_sheet(workbook, creditWs, 'Credit Ledger');

  // Sheet 4: Collections
  const colSpec = buildDebtCollectionsExportSpec(data.collections, data.summary.period);
  colSpec.sheetName = 'Collections';
  XLSX.utils.book_append_sheet(workbook, buildStructuredWorksheet(colSpec), 'Collections');

  // Sheet 5: Product Sales
  const prodWs = buildStructuredWorksheet({
    sheetName: 'Product Sales',
    headers: ['Product Name', 'Unit', 'Quantity Sold', 'Bill Count', 'Total Sales (₹)'],
    rows: data.productSales.map((p) => [
      p.product_name,
      p.unit,
      Number(p.quantity_sold) || 0,
      Number(p.bill_count) || 0,
      Number(p.total_sales) || 0,
    ]),
    quantityCols: [2],
    integerCols: [3],
    currencyCols: [4],
  });
  XLSX.utils.book_append_sheet(workbook, prodWs, 'Product Sales');

  triggerWorkbookDownload(workbook, filename);
}
