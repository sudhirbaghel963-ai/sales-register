import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { createClient } from '@supabase/supabase-js';
import {
  getDateRangeFromPreset,
  validateExportDateRange,
} from '../utils/dateRangeUtils.ts';
import {
  buildBillsTransactionsExportSpec,
  buildCustomersPageExportSpec,
  buildDebtCollectionsExportSpec,
  buildOutstandingBalancesExportSpec,
  buildProductsPageExportSpec,
  buildSalesPageExportSpec,
  buildStructuredWorksheet,
  fetchAllPaginated,
  writeWorkbookWithFrozenHeaders,
} from '../utils/excelExport.ts';

function loadEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf-8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

async function runPageExcelExportTests() {
  console.log('--- Running Per-Page Excel Export Verification Suite ---');
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, label: string) {
    if (condition) {
      console.log(`[PASS] ${label}`);
      passed++;
    } else {
      console.error(`[FAIL] ${label}`);
      failed++;
    }
  }

  // 1. Date Preset & Validation Checks
  for (const preset of ['today', 'yesterday', 'this_week', 'this_month', 'last_month', 'all_time'] as const) {
    const res = validateExportDateRange(preset);
    assert(res.ok, `Date preset "${preset}" resolves cleanly`);
  }
  const thisWeek = getDateRangeFromPreset('this_week');
  assert(
    Boolean(thisWeek.startDate && thisWeek.endDate && thisWeek.startDate <= thisWeek.endDate),
    `This Week range valid (${thisWeek.startDate} to ${thisWeek.endDate})`
  );
  assert(
    !validateExportDateRange('custom', '2026-12-10', '2026-12-01').ok,
    'Rejects From Date > To Date'
  );
  assert(
    !validateExportDateRange('custom', '2026-02-30', '2026-03-01').ok,
    'Rejects invalid calendar date 2026-02-30'
  );

  // 2. SALES PAGE Export Spec & Cancelled Exclusion
  const salesSpec = buildSalesPageExportSpec(
    [
      {
        bill_number: 'INV-2026-0001',
        bill_date: '2026-12-02',
        created_at: '2026-12-02T05:30:00Z',
        customer: { name: 'Ramesh Patel' },
        total_amount: 950,
        payment_mode: 'udhaar',
        status: 'completed',
        created_by_profile: { full_name: 'Sudhir' },
        bill_items: [
          { product_name: 'Copper Cable', unit: 'Coil', quantity: 1, total_price: 600, sort_order: 0 },
          { product_name: 'Switch', unit: 'Piece', quantity: 4, total_price: 400, sort_order: 1 },
        ],
      },
      {
        bill_number: 'INV-2026-0002',
        bill_date: '2026-12-02',
        created_at: '2026-12-02T06:00:00Z',
        customer: null,
        total_amount: 300,
        payment_mode: 'cash',
        status: 'cancelled',
        created_by_profile: { full_name: 'Rahul' },
        bill_items: [
          { product_name: 'Bulb', unit: 'Piece', quantity: 3, total_price: 300, sort_order: 0 },
        ],
      },
    ],
    '2026-12-02'
  );

  assert(salesSpec.headers.length === 12, 'Sales export has all 12 required columns');
  assert(
    salesSpec.rows[0][3] === 'Copper Cable, Switch' &&
      salesSpec.rows[0][4] === '1 Coil, 4 Piece' &&
      salesSpec.rows[0][5] === 1000 &&
      salesSpec.rows[0][6] === 50 &&
      salesSpec.rows[0][7] === 950 &&
      salesSpec.rows[0][8] === 'Credit' &&
      salesSpec.rows[0][9] === 'Balance Due' &&
      salesSpec.rows[0][10] === 'COMPLETED',
    'Sales export computes products, quantities, subtotal, discount, final amount, and Credit status'
  );
  assert(
    salesSpec.rows[1][2] === 'Walk-in Customer' &&
      salesSpec.rows[1][9] === 'Cancelled' &&
      salesSpec.rows[1][10] === 'CANCELLED' &&
      salesSpec.summaryRows?.[0][7] === 950,
    'Sales summary totals strictly exclude cancelled bill amount'
  );

  // 3. CUSTOMERS PAGE Export Spec
  const custSpec = buildCustomersPageExportSpec(
    [
      {
        name: 'Ramesh Patel',
        phone: '9876543210',
        address: 'Shop 5, Main Road',
        total_purchases: 5000,
        total_received: 3500,
        outstanding_balance: 1500,
        last_transaction_date: '2026-12-01',
        created_at: '2026-11-20T10:00:00Z',
      },
    ],
    'All Time'
  );
  assert(
    custSpec.headers.length === 8 &&
      custSpec.rows[0][3] === 5000 &&
      custSpec.rows[0][4] === 3500 &&
      custSpec.rows[0][5] === 1500 &&
      custSpec.summaryRows?.[0][5] === 1500,
    'Customers export includes all 8 columns and accurate totals'
  );

  // 4. OUTSTANDING BALANCES PAGE (Historical Opening/Closing + Reversals + Cancellation)
  const balSpec = buildOutstandingBalancesExportSpec({
    customers: [
      { id: 'c1', name: 'Ramesh Patel', phone: '9876543210' },
      { id: 'c2', name: 'Suresh Clear', phone: '9988776655' },
    ],
    ledgerEntries: [
      // Prior period (before 2026-12-01): +1500 - 500 = 1000 opening
      { customer_id: 'c1', entry_type: 'debit_sale', amount: 1500, entry_date: '2026-11-25' },
      { customer_id: 'c1', entry_type: 'credit_payment', amount: 500, entry_date: '2026-11-28' },
      // In-period (2026-12-01..2026-12-02): +800 sale, +300 cancelled sale (-300 reversal), -600 payment, +200 reversed payment
      { customer_id: 'c1', entry_type: 'debit_sale', amount: 800, entry_date: '2026-12-01' },
      { customer_id: 'c1', entry_type: 'debit_sale', amount: 300, entry_date: '2026-12-01' },
      { customer_id: 'c1', entry_type: 'credit_reversal', amount: 300, entry_date: '2026-12-01' },
      { customer_id: 'c1', entry_type: 'credit_payment', amount: 600, entry_date: '2026-12-02' },
      { customer_id: 'c1', entry_type: 'debit_reversal', amount: 200, entry_date: '2026-12-02' },
      // Future entry (must NOT leak into Dec 1-2 historical closing balance)
      { customer_id: 'c1', entry_type: 'debit_sale', amount: 9999, entry_date: '2026-12-05' },
      // Settled customer
      { customer_id: 'c2', entry_type: 'debit_sale', amount: 400, entry_date: '2026-12-01' },
      { customer_id: 'c2', entry_type: 'credit_payment', amount: 400, entry_date: '2026-12-02' },
    ],
    startDate: '2026-12-01',
    endDate: '2026-12-02',
    statusFilter: 'outstanding',
    periodLabel: '2026-12-01 to 2026-12-02',
  });

  assert(
    balSpec.rows.length === 1 &&
      balSpec.rows[0][0] === 'Ramesh Patel' &&
      balSpec.rows[0][1] === 1000 && // Opening
      balSpec.rows[0][2] === 1100 && // Period Credit
      balSpec.rows[0][3] === 600 && // Payments Received
      balSpec.rows[0][4] === -100 && // Adjustments/Reversals (+200 - 300)
      balSpec.rows[0][5] === 1400, // Closing (1000 + 1100 - 600 - 100)
    'Outstanding Balances accurately reconciles historical Opening, Credit, Payments, Reversals & Closing while filtering status'
  );

  // 5. DEBT COLLECTIONS PAGE
  const colSpec = buildDebtCollectionsExportSpec(
    [
      {
        entry_date: '2026-12-02',
        created_at: '2026-12-02T07:00:00Z',
        customer: { name: 'Ramesh Patel' },
        amount: 600,
        payment_mode: 'upi',
        notes: 'GPay ref 123',
        recorded_by_profile: { full_name: 'Sudhir' },
        is_reversed: false,
      },
      {
        entry_date: '2026-12-02',
        created_at: '2026-12-02T08:00:00Z',
        customer: { name: 'Ramesh Patel' },
        amount: 200,
        payment_mode: 'cash',
        notes: 'Duplicate entry',
        recorded_by_profile: { full_name: 'Sudhir' },
        is_reversed: true,
      },
    ],
    '2026-12-02'
  );
  assert(
    colSpec.headers.length === 7 &&
      colSpec.rows[0][6] === 'ACTIVE' &&
      colSpec.rows[1][6] === 'REVERSED' &&
      colSpec.summaryRows?.[0][2] === 600,
    'Debt Collections export marks reversed vouchers and excludes them from active total'
  );

  // 6. PRODUCTS PAGE (Sales Summary + Inventory & Pricing Columns)
  const prodSpec = buildProductsPageExportSpec({
    catalogProducts: [
      {
        id: 'p1',
        name: 'Copper Cable',
        default_unit: 'Coil',
        available_stock: 15,
        min_stock_alert: 5,
        purchase_price: 20,
        selling_price: 30,
        total_added: 50,
        total_sold: 35,
        stock_value: 300,
      },
      {
        id: 'p2',
        name: 'LED Bulb',
        default_unit: 'Piece',
        available_stock: 0,
        min_stock_alert: 5,
        purchase_price: 50,
        selling_price: 80,
        total_added: 10,
        total_sold: 10,
        stock_value: 0,
      },
    ],
    completedBillItems: [
      { bill_id: 'b1', product_id: 'p1', product_name: 'Copper Cable', quantity: 2, total_price: 1200 },
      { bill_id: 'b2', product_id: 'p1', product_name: 'Copper Cable', quantity: 3, total_price: 1800 },
    ],
    searchQuery: 'copper',
    statusFilter: 'in_stock',
    periodLabel: 'This Month',
  });
  assert(
    prodSpec.headers.length === 13 &&
      prodSpec.rows.length === 1 &&
      prodSpec.rows[0][0] === 'Copper Cable' &&
      prodSpec.rows[0][1] === 5 &&
      prodSpec.rows[0][2] === 3000 &&
      prodSpec.rows[0][3] === 2 &&
      prodSpec.rows[0][4] === 'Coil' &&
      prodSpec.rows[0][5] === 15 &&
      prodSpec.rows[0][6] === 50 &&
      prodSpec.rows[0][7] === 35 &&
      prodSpec.rows[0][8] === 20 &&
      prodSpec.rows[0][9] === 30 &&
      prodSpec.rows[0][10] === 300 &&
      prodSpec.rows[0][11] === 5 &&
      prodSpec.rows[0][12] === 'In Stock',
    'Products export aggregates quantities, value, distinct bill counts, inventory & pricing columns & respects filters'
  );

  // 7. BILLS & TRANSACTIONS PAGE + Empty Dataset + Large 2,500-row Pagination & XLSX XML Verification
  const emptySpec = buildBillsTransactionsExportSpec([], 'All Time');
  const emptyWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(emptyWb, buildStructuredWorksheet(emptySpec), emptySpec.sheetName);
  const emptyBytes = writeWorkbookWithFrozenHeaders(emptyWb);
  const parsedEmpty = XLSX.read(emptyBytes, { type: 'array' });
  assert(
    parsedEmpty.SheetNames[0] === 'Bills & Transactions' &&
      parsedEmpty.Sheets['Bills & Transactions'].A1.v === 'Bill Number',
    'Empty dataset generates valid .xlsx workbook with headers'
  );

  // Mock 2,500-row paginated fetch (500/page -> 5 full pages + final empty batch)
  const totalMockRows = 2500;
  const paginatedRows = await fetchAllPaginated<{ id: number }>(async (from, to) => {
    const slice: { id: number }[] = [];
    for (let idx = from; idx <= to && idx < totalMockRows; idx++) {
      slice.push({ id: idx });
    }
    return { data: slice, error: null };
  }, 500);
  assert(
    paginatedRows.length === 2500,
    `fetchAllPaginated fetches all 2,500 records without silent truncation (got ${paginatedRows.length})`
  );

  // Write & inspect large 2,500-row XLSX (with formula-injection string too)
  const largeBills = paginatedRows.map((r) => ({
    bill_number: `INV-2026-${String(r.id + 1).padStart(4, '0')}`,
    bill_date: '2026-12-02',
    customer: { name: r.id === 0 ? '=CMD|calc!A0' : `Customer ${r.id}` },
    total_amount: 100,
    payment_mode: 'upi',
    status: 'completed',
    created_by_profile: { full_name: 'Sudhir' },
    bill_items: [{ product_name: 'Switch', unit: 'Piece', quantity: 1, unit_price: 100, total_price: 100 }],
  }));
  const largeSpec = buildBillsTransactionsExportSpec(largeBills, '2026-12-02');
  const largeWb = XLSX.utils.book_new();
  const largeWs = buildStructuredWorksheet(largeSpec);
  XLSX.utils.book_append_sheet(largeWb, largeWs, largeSpec.sheetName);
  const largeBytes = writeWorkbookWithFrozenHeaders(largeWb);
  const readLargeWb = XLSX.read(largeBytes, { type: 'array', cellNF: true, cellStyles: true });
  const cfbLib = (XLSX as any).CFB || (XLSX as any).default?.CFB;
  const largeCfb = cfbLib.read(largeBytes, { type: 'array' });
  const sheet1Entry = cfbLib.find(largeCfb, '/xl/worksheets/sheet1.xml');
  const sheet1Xml = new TextDecoder().decode(new Uint8Array(sheet1Entry!.content as number[]));

  const readSheet = readLargeWb.Sheets['Bills & Transactions'];
  assert(readSheet.C2.v === "'=CMD|calc!A0", 'Large XLSX protects formula-injection strings');
  assert(readSheet.E2.z === '"₹"#,##0.00', 'Large XLSX preserves INR currency number format');
  assert(readSheet['!autofilter']?.ref === 'A1:I2501', 'Large XLSX includes Excel AutoFilter A1:I2501');
  assert(sheet1Xml.includes('state="frozen"') && sheet1Xml.includes('ySplit="1"'), 'Large XLSX freezes top header row');
  assert(largeSpec.summaryRows?.[0][4] === 250000, 'Large XLSX summary computes exact ₹2,50,000 total');

  // 8. Architectural & Security Checks (No Export Center nav, RLS check)
  const root = process.cwd();
  const sidebarCode = fs.readFileSync(path.join(root, 'src/components/layout/CalmSidebar.tsx'), 'utf-8');
  const appCode = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf-8');
  const serviceCode = fs.readFileSync(path.join(root, 'src/utils/excelExportService.ts'), 'utf-8');
  assert(
    !sidebarCode.includes('export_center') &&
      !appCode.includes('ExportCenter') &&
      !serviceCode.includes('SERVICE_ROLE'),
    'No separate Export Center added and zero service-role usage in export service'
  );

  for (const screenRel of [
    'src/components/dashboard/Dashboard.tsx',
    'src/components/register/SalesRegister.tsx',
    'src/components/customers/CustomersDirectoryScreen.tsx',
    'src/components/khata/UdhaarKhataScreen.tsx',
    'src/components/collections/CollectionsHistoryScreen.tsx',
    'src/components/products/ProductsScreen.tsx',
  ]) {
    const code = fs.readFileSync(path.join(root, screenRel), 'utf-8');
    assert(code.includes('ExportExcelControl'), `${screenRel} integrates ExportExcelControl`);
  }

  // 9. Live Supabase RLS Verification (Anon unauthenticated fetch must be blocked / 0 rows)
  loadEnv();
  const supabaseUrl = process.env.VITE_SUPABASE_URL || '';
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || '';
  if (supabaseUrl && supabaseAnonKey) {
    const anonClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: anonBills } = await anonClient.from('bills').select('id').limit(5);
    assert(
      !anonBills || anonBills.length === 0,
      'Live Supabase RLS blocks unauthenticated anon export queries (0 bills leaked)'
    );
  }

  console.log(`--- Results: ${passed} Passed, ${failed} Failed ---`);
  if (failed > 0) process.exitCode = 1;
}

runPageExcelExportTests().catch((err) => {
  console.error('Excel export verification failed:', err);
  process.exitCode = 1;
});
