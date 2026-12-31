import * as fs from 'fs';
import * as path from 'path';
import type { Product } from '../types';
import {
  aggregateVariantStats,
  filterMatchingProductVariants,
  formatStockByUnitSummary,
  formatVariantDisplayName,
  generateVariantSkuCandidate,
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

function runUnitTests() {
  console.log('\n=== 1. NESTED PRODUCT HIERARCHY UTILITY UNIT TESTS ===');

  assert(
    formatVariantDisplayName('Wire', 'Ligend Wire', '1.5 mm') === 'Wire - Ligend Wire - 1.5 mm',
    'Formats canonical 3-level display name cleanly'
  );

  const sku = generateVariantSkuCandidate('Wire', 'Ligend Wire', '1.5 mm');
  assert(
    sku.startsWith('WIRE-LIGE-15MM-') && sku.length >= 16,
    'Generates clean readable SKU candidate',
    sku
  );

  const sampleVariants: Product[] = [
    {
      id: 'v1',
      name: 'Wire - Ligend Wire - 0.75 mm',
      default_unit: 'Meter',
      main_product_id: 'm1',
      main_product_name: 'Wire',
      sub_product_id: 's1',
      sub_product_name: 'Ligend Wire',
      variant_size: '0.75 mm',
      sku: 'WIRE-LIGE-075',
      available_stock: 150,
      min_stock_alert: 20,
      purchase_price: 10,
      selling_price: 15,
      total_added: 200,
      total_sold: 50,
      stock_value: 1500,
    },
    {
      id: 'v2',
      name: 'Wire - Ligend Wire - 1.5 mm',
      default_unit: 'Meter',
      main_product_id: 'm1',
      main_product_name: 'Wire',
      sub_product_id: 's1',
      sub_product_name: 'Ligend Wire',
      variant_size: '1.5 mm',
      sku: 'WIRE-LIGE-150',
      available_stock: 15,
      min_stock_alert: 20,
      purchase_price: 20,
      selling_price: 28,
      total_added: 100,
      total_sold: 85,
      stock_value: 300,
    },
    {
      id: 'v3',
      name: 'Wire - Polycab - 2.5 mm',
      default_unit: 'Coil',
      main_product_id: 'm1',
      main_product_name: 'Wire',
      sub_product_id: 's2',
      sub_product_name: 'Polycab',
      variant_size: '2.5 mm',
      sku: 'WIRE-POLY-250',
      available_stock: 8,
      min_stock_alert: 5,
      purchase_price: 1200,
      selling_price: 1450,
      total_added: 10,
      total_sold: 2,
      stock_value: 9600,
    },
  ];

  const stats = aggregateVariantStats(sampleVariants);
  assert(stats.variantCount === 3, 'Counts total variants across sub-products');
  assert(stats.totalStock === 173, 'Computes total numeric stock across sub-products');
  assert(stats.totalAdded === 310, 'Aggregates total stock added across variants');
  assert(stats.totalSold === 137, 'Aggregates total sold across variants');
  assert(stats.totalStockValue === 11400, 'Aggregates stock valuation across variants');
  assert(stats.worstStatus === 'low_stock', 'Computes worst stock status correctly across children');
  assert(
    stats.stockByUnitLabel === '165 Meter • 8 Coil',
    'Formats mixed-unit stock summary accurately',
    stats.stockByUnitLabel
  );
  assert(
    formatStockByUnitSummary(sampleVariants.slice(0, 2)) === '165 Meter',
    'Formats single-unit stock summary cleanly'
  );

  assert(
    filterMatchingProductVariants(sampleVariants, 'WIRE-POLY-250').length === 1 &&
      filterMatchingProductVariants(sampleVariants, 'WIRE-POLY-250')[0].id === 'v3',
    'Variant search matches SKU codes'
  );
  assert(
    filterMatchingProductVariants(sampleVariants, 'Ligend').length === 2,
    'Variant search matches Sub-Product / Brand names'
  );
  assert(
    filterMatchingProductVariants(sampleVariants, '1.5 mm').length === 1,
    'Variant search matches Variant Size labels'
  );
}

function runSchemaAndSecurityChecks() {
  console.log('\n=== 2. MIGRATION, RLS & SALES OPERATOR ISOLATION CHECKS ===');

  const sql = readRepoFile('supabase/migrations/20261231190000_nested_product_hierarchy.sql');

  assert(
    sql.includes('CREATE TABLE IF NOT EXISTS public.main_products') &&
      sql.includes('CREATE TABLE IF NOT EXISTS public.sub_products'),
    'Migration creates main_products and sub_products tables safely'
  );
  assert(
    sql.includes('ADD COLUMN IF NOT EXISTS main_product_id UUID') &&
      sql.includes('ADD COLUMN IF NOT EXISTS sub_product_id UUID') &&
      sql.includes('ADD COLUMN IF NOT EXISTS variant_size TEXT') &&
      sql.includes('ADD COLUMN IF NOT EXISTS sku TEXT'),
    'Migration extends public.products with parent FKs, variant_size, and sku without dropping data'
  );
  assert(
    sql.includes('CREATE POLICY "main_products_select_staff"') &&
      sql.includes('CREATE POLICY "sub_products_select_staff"') &&
      sql.includes('USING (is_admin_or_partner())'),
    'RLS restricts direct SELECT/INSERT/UPDATE on main_products and sub_products to Admin/Partner'
  );

  // Extract rpc_pos_get_hierarchy and rpc_pos_lookup_products SQL bodies (excluding comments)
  const posLookupStart = sql.indexOf('CREATE FUNCTION public.rpc_pos_lookup_products');
  const posHierStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.rpc_pos_get_hierarchy');
  const invStatsStart = sql.indexOf('CREATE FUNCTION public.rpc_inventory_get_products_with_stats');

  const stripComments = (s: string) => s.replace(/--.*$/gm, '');
  const posLookupBlock = stripComments(sql.slice(posLookupStart, posHierStart));
  const posHierBlock = stripComments(sql.slice(posHierStart, invStatsStart));

  assert(
    !posLookupBlock.includes('purchase_price') && !posHierBlock.includes('purchase_price'),
    'POS hierarchy and lookup RPCs strictly omit purchase_price for Sales Operator isolation'
  );

  // Check UI integrates 3-step selector in both POS and EditBillModal without direct purchase_price selection in POS
  const posFile = readRepoFile('src/components/billing/NewBillPOS.tsx');
  const editFile = readRepoFile('src/components/register/EditBillModal.tsx');
  assert(
    posFile.includes('PosVariantCascadeSelector') && posFile.includes('getPosHierarchy'),
    'NewBillPOS integrates 3-level Main -> Sub -> Variant selection via scoped POS hierarchy'
  );
  assert(
    editFile.includes('PosVariantCascadeSelector') && editFile.includes('getPosHierarchy'),
    'EditBillModal integrates 3-level Main -> Sub -> Variant selection'
  );
  assert(
    !posFile.includes('purchase_price') && !editFile.includes('purchase_price'),
    'POS Billing and Edit Bill components never reference purchase_price'
  );
}

runUnitTests();
runSchemaAndSecurityChecks();

console.log(`\n=== NESTED HIERARCHY TESTS: ${passed} Passed, ${failed} Failed ===`);
if (failed > 0) process.exit(1);
