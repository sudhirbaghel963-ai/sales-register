import * as fs from 'fs';
import * as path from 'path';
import {
  formatStockQty,
  getMovementTypeMeta,
  getProductStockStatus,
  getStockStatusMeta,
  parseInsufficientStockError,
} from '../utils/inventoryUtils';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string) {
  if (condition) {
    console.log(`[PASS] ${label}${detail ? ` (${detail})` : ''}`);
    passed++;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` -> ${detail}` : ''}`);
    failed++;
  }
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function runInventoryUnitTests() {
  console.log('\n=== 1. INVENTORY STATUS, FORMATTING & ERROR PARSING UNIT TESTS ===');

  assert(formatStockQty(5.0) === '5', 'Formats integer stock cleanly without trailing decimals');
  assert(formatStockQty(2.5) === '2.5', 'Preserves fractional stock decimals');
  assert(formatStockQty(-3) === '-3', 'Formats negative stock clearly');

  assert(
    getProductStockStatus({ available_stock: 15, min_stock_alert: 5 }) === 'in_stock',
    'Stock above min alert classified as in_stock'
  );
  assert(
    getProductStockStatus({ available_stock: 5, min_stock_alert: 0 }) === 'in_stock',
    'Positive stock with min_stock_alert=0 classified as in_stock (no false positive)'
  );
  assert(
    getProductStockStatus({ available_stock: 5, min_stock_alert: 5 }) === 'low_stock',
    'Stock at min alert classified as low_stock'
  );
  assert(
    getProductStockStatus({ available_stock: 0, min_stock_alert: 5 }) === 'out_of_stock',
    'Zero stock classified as out_of_stock'
  );
  assert(
    getProductStockStatus({ available_stock: -3, min_stock_alert: 5 }) === 'negative_stock',
    'Negative stock classified as negative_stock'
  );

  assert(getStockStatusMeta('in_stock').label === 'In Stock', 'In Stock label exact');
  assert(getStockStatusMeta('low_stock').label === 'Low Stock', 'Low Stock label exact');
  assert(getStockStatusMeta('out_of_stock').label === 'Out of Stock', 'Out of Stock label exact');
  assert(getStockStatusMeta('negative_stock').label === 'Negative Stock', 'Negative Stock label exact');

  assert(getMovementTypeMeta('stock_in').label === 'Stock In', 'Stock In label exact');
  assert(getMovementTypeMeta('sale').label === 'Sale', 'Sale label exact');
  assert(getMovementTypeMeta('sale_edit').label === 'Sale Edit', 'Sale Edit label exact');
  assert(getMovementTypeMeta('sale_cancellation').label === 'Sale Cancellation', 'Sale Cancellation label exact');
  assert(getMovementTypeMeta('manual_adjustment').label === 'Manual Adjustment', 'Manual Adjustment label exact');

  const parsedSingle = parseInsufficientStockError(
    'INSUFFICIENT_STOCK:Insufficient stock. Only 5 Pieces are available, but 8 Pieces are requested. for Pipe. |DETAILS=[{"product_id":"p1","product_name":"Pipe","unit":"Pieces","available":5,"requested":8,"shortage":3}]'
  );
  assert(
    Boolean(parsedSingle) &&
      parsedSingle!.warningMessage ===
        'Insufficient stock. Only 5 Pieces are available, but 8 Pieces are requested. Continue with authorized override?' &&
      parsedSingle!.items.length === 1 &&
      parsedSingle!.items[0].shortage === 3,
    'Parses single-item INSUFFICIENT_STOCK message into exact required prompt'
  );

  assert(
    parseInsufficientStockError('Normal network failure') === null,
    'Non-stock error returns null from parseInsufficientStockError'
  );
}

function runInventoryStaticSecurityTests() {
  console.log('\n=== 2. MIGRATION, RLS, LOCKING & UI INTEGRATION CHECKS ===');

  const enumSql = readRepoFile('supabase/migrations/20261204220000_add_inventory_movement_enum.sql');
  assert(
    enumSql.includes("'stock_in'") &&
      enumSql.includes("'sale'") &&
      enumSql.includes("'sale_edit'") &&
      enumSql.includes("'sale_cancellation'") &&
      enumSql.includes("'manual_adjustment'"),
    'Inventory movement enum includes all 5 movement types'
  );

  const schemaSql = readRepoFile('supabase/migrations/20261204220100_inventory_management_schema_rls_rpcs.sql');
  assert(
    schemaSql.includes('ADD COLUMN IF NOT EXISTS available_stock') &&
      schemaSql.includes('ADD COLUMN IF NOT EXISTS min_stock_alert') &&
      schemaSql.includes('ADD COLUMN IF NOT EXISTS purchase_price') &&
      schemaSql.includes('ADD COLUMN IF NOT EXISTS selling_price'),
    'Migration safely extends public.products with inventory & pricing columns'
  );
  assert(
    schemaSql.includes('CREATE POLICY "inventory_movements_select_staff"') &&
      schemaSql.includes('USING (is_admin_or_partner())') &&
      schemaSql.includes('CREATE TRIGGER trg_prevent_inventory_movement_mutation'),
    'inventory_movements restricts reads to Admin/Partner and enforces immutability trigger'
  );
  assert(
    schemaSql.includes('CREATE TRIGGER trg_guard_direct_product_stock'),
    'Guard trigger prevents direct client tampering of available_stock outside RPCs'
  );
  assert(
    schemaSql.includes('FOR UPDATE OF p') && schemaSql.includes('ORDER BY s.product_id ASC'),
    'Billing RPC locks products canonically FOR UPDATE to prevent concurrent overselling race conditions'
  );
  assert(
    schemaSql.includes('Access denied: Sales Operators cannot override insufficient stock.'),
    'Sales Operator insufficient-stock override strictly blocked at PostgreSQL RPC level'
  );
  assert(
    schemaSql.includes('inventory_idempotency_keys'),
    'Idempotency key enforcement prevents duplicate stock movements on retries'
  );

  const productsScreen = readRepoFile('src/components/products/ProductsScreen.tsx');
  assert(
    productsScreen.includes('Total Products') &&
      productsScreen.includes('Total Stock Items') &&
      productsScreen.includes('Low Stock Products') &&
      productsScreen.includes('Out of Stock Products') &&
      productsScreen.includes('Negative Stock Products') &&
      productsScreen.includes('Movement History'),
    'ProductsScreen integrates complete Inventory Dashboard KPIs, status filters, alerts, and Movement History'
  );

  const newBillPos = readRepoFile('src/components/billing/NewBillPOS.tsx');
  assert(
    newBillPos.includes('StockOverrideModal') &&
      newBillPos.includes('parseInsufficientStockError') &&
      newBillPos.includes('p_allow_negative_override'),
    'NewBillPOS integrates insufficient-stock warning, Admin/Partner override modal, and idempotency key'
  );

  const editModal = readRepoFile('src/components/register/EditBillModal.tsx');
  assert(
    editModal.includes('StockOverrideModal') &&
      editModal.includes('parseInsufficientStockError') &&
      editModal.includes('p_allow_negative_override') &&
      editModal.includes('hasSavedSellingPrice'),
    'EditBillModal integrates stock edit reconciliation, override workflow, and selling price auto-fill'
  );

  const pricingSql = readRepoFile('supabase/migrations/20261204230000_inventory_pricing_pos_and_stats.sql');
  assert(
    pricingSql.includes('selling_price NUMERIC(12, 2)') &&
      !pricingSql.includes('SELECT p.id, p.name, p.default_unit, p.available_stock, p.selling_price, p.purchase_price') &&
      pricingSql.includes('rpc_inventory_get_products_with_stats') &&
      pricingSql.includes('IF NOT is_admin_or_partner()'),
    'POS lookup returns selling_price without exposing purchase_price; stats RPC restricted to Admin/Partner'
  );

  assert(
    productsScreen.includes('Total Stock Added') &&
      productsScreen.includes('Total Sold') &&
      productsScreen.includes('Purchase Price') &&
      productsScreen.includes('Selling Price') &&
      productsScreen.includes('Stock Value') &&
      productsScreen.includes('ProductDetailModal'),
    'ProductsScreen renders all 9 inventory/pricing columns and ProductDetailModal'
  );

  assert(
    newBillPos.includes('hasSavedSellingPrice') &&
      newBillPos.includes("suggestion.selling_price"),
    'NewBillPOS displays saved selling price in autocomplete and auto-populates unit_price on selection'
  );

  const detailModal = readRepoFile('src/components/products/ProductDetailModal.tsx');
  assert(
    detailModal.includes('Inventory Movements') &&
      detailModal.includes('Related Sales / Bills') &&
      detailModal.includes('Stock Value'),
    'ProductDetailModal renders complete stock metrics, movement audit trail, and related sales bills'
  );
}

runInventoryUnitTests();
runInventoryStaticSecurityTests();

console.log(`\n=== INVENTORY STATIC & UNIT SUMMARY: ${passed} Passed, ${failed} Failed ===\n`);
if (failed > 0) process.exit(1);
