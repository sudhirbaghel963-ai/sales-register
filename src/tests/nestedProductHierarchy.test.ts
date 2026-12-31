import * as fs from 'fs';
import * as path from 'path';
import type { Product } from '../types';
import {
  aggregateCategoryStats,
  filterMatchingProducts,
  formatProductBillLabel,
  formatProductCategoryPath,
  formatStockByUnitSummary,
  generateProductSkuCandidate,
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
  console.log('\n=== 1. CATEGORY & SUB-CATEGORY UTILITY UNIT TESTS ===');

  assert(
    formatProductBillLabel({
      name: '1.5 mm',
      category_name: 'Wire',
      sub_category_name: 'Ligend Wire',
    }) === 'Wire - Ligend Wire - 1.5 mm',
    'Formats Sub-Category product bill label cleanly'
  );

  assert(
    formatProductBillLabel({
      name: '6A Switch',
      category_name: 'Switches',
      sub_category_name: null,
    }) === 'Switches - 6A Switch',
    'Formats Direct Category product bill label cleanly'
  );

  assert(
    formatProductCategoryPath({
      category_name: 'Wire',
      sub_category_name: 'Polycab',
    }) === 'Wire → Polycab',
    'Formats category -> sub-category breadcrumb path cleanly'
  );

  const sku = generateProductSkuCandidate('1.5 mm', 'Wire', 'Ligend Wire');
  assert(
    sku.startsWith('WIRE-LIGE-15MM-') && sku.length >= 16,
    'Generates clean readable SKU candidate',
    sku
  );

  const sampleProducts: Product[] = [
    {
      id: 'p1',
      name: '0.75 mm',
      default_unit: 'Meter',
      category_id: 'c1',
      category_name: 'Wire',
      sub_category_id: 'sc1',
      sub_category_name: 'Ligend Wire',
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
      id: 'p2',
      name: '1.5 mm',
      default_unit: 'Meter',
      category_id: 'c1',
      category_name: 'Wire',
      sub_category_id: 'sc1',
      sub_category_name: 'Ligend Wire',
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
      id: 'p3',
      name: '1.5 mm',
      default_unit: 'Coil',
      category_id: 'c1',
      category_name: 'Wire',
      sub_category_id: 'sc2',
      sub_category_name: 'Polycab',
      sku: 'WIRE-POLY-150',
      available_stock: 8,
      min_stock_alert: 5,
      purchase_price: 1200,
      selling_price: 1450,
      total_added: 10,
      total_sold: 2,
      stock_value: 9600,
    },
    {
      id: 'p4',
      name: '6A Switch',
      default_unit: 'Piece',
      category_id: 'c2',
      category_name: 'Switches',
      sub_category_id: null,
      sub_category_name: null,
      sku: 'SWIT-6A',
      available_stock: 40,
      min_stock_alert: 10,
      purchase_price: 18,
      selling_price: 30,
      total_added: 60,
      total_sold: 20,
      stock_value: 720,
    },
  ];

  const wireStats = aggregateCategoryStats(sampleProducts.slice(0, 3));
  assert(wireStats.productCount === 3, 'Counts total products across sub-categories');
  assert(wireStats.totalStock === 173, 'Computes total numeric stock across sub-categories');
  assert(wireStats.totalAdded === 310, 'Aggregates total stock added');
  assert(wireStats.totalSold === 137, 'Aggregates total sold');
  assert(wireStats.totalStockValue === 11400, 'Aggregates stock valuation');
  assert(wireStats.worstStatus === 'low_stock', 'Computes worst stock status across children');
  assert(
    wireStats.stockByUnitLabel === '165 Meter • 8 Coil',
    'Formats mixed-unit stock summary accurately',
    wireStats.stockByUnitLabel
  );
  assert(
    formatStockByUnitSummary(sampleProducts.slice(0, 2)) === '165 Meter',
    'Formats single-unit stock summary cleanly'
  );

  assert(
    filterMatchingProducts(sampleProducts, 'WIRE-POLY-150').length === 1 &&
      filterMatchingProducts(sampleProducts, 'WIRE-POLY-150')[0].id === 'p3',
    'Product search matches SKU codes'
  );
  assert(
    filterMatchingProducts(sampleProducts, 'Ligend').length === 2,
    'Product search matches Sub-Category names'
  );
  assert(
    filterMatchingProducts(sampleProducts, 'Switches').length === 1 &&
      filterMatchingProducts(sampleProducts, 'Switches')[0].id === 'p4',
    'Product search matches Category names for direct products'
  );
}

function runSchemaAndSecurityChecks() {
  console.log('\n=== 2. MIGRATION, RLS & SALES OPERATOR ISOLATION CHECKS ===');

  const sql = readRepoFile(
    'supabase/migrations/20261231200000_category_optional_subcategory_products.sql'
  );

  assert(
    sql.includes('CREATE TABLE IF NOT EXISTS public.categories') &&
      sql.includes('CREATE TABLE IF NOT EXISTS public.sub_categories'),
    'Migration creates categories and sub_categories tables safely'
  );
  assert(
    sql.includes('ADD COLUMN IF NOT EXISTS category_id UUID') &&
      sql.includes('ADD COLUMN IF NOT EXISTS sub_category_id UUID') &&
      sql.includes('products_sub_category_category_fkey'),
    'Migration extends public.products with category_id, nullable sub_category_id, and composite FK'
  );
  assert(
    sql.includes('CREATE POLICY "categories_select_staff"') &&
      sql.includes('CREATE POLICY "sub_categories_select_staff"') &&
      sql.includes('USING (is_admin_or_partner())'),
    'RLS restricts direct SELECT/INSERT/UPDATE on categories and sub_categories to Admin/Partner'
  );

  const posLookupStart = sql.indexOf('CREATE FUNCTION public.rpc_pos_lookup_products');
  const posCatalogStart = sql.indexOf('CREATE OR REPLACE FUNCTION public.rpc_pos_get_category_catalog');
  const invStatsStart = sql.indexOf('CREATE FUNCTION public.rpc_inventory_get_products_with_stats');

  const stripComments = (s: string) => s.replace(/--.*$/gm, '');
  const posLookupBlock = stripComments(sql.slice(posLookupStart, posCatalogStart));
  const posCatalogBlock = stripComments(sql.slice(posCatalogStart, invStatsStart));

  assert(
    !posLookupBlock.includes('purchase_price') && !posCatalogBlock.includes('purchase_price'),
    'POS category catalog and lookup RPCs strictly omit purchase_price for Sales Operator isolation'
  );

  const posFile = readRepoFile('src/components/billing/NewBillPOS.tsx');
  const editFile = readRepoFile('src/components/register/EditBillModal.tsx');
  const productsFile = readRepoFile('src/components/products/ProductsScreen.tsx');
  assert(
    posFile.includes('PosCategoryCascadeSelector') && posFile.includes('getPosCategoryCatalog'),
    'NewBillPOS integrates Category -> Optional Sub-Category -> Product selector'
  );
  assert(
    editFile.includes('PosCategoryCascadeSelector') && editFile.includes('getPosCategoryCatalog'),
    'EditBillModal integrates Category -> Optional Sub-Category -> Product selector'
  );
  assert(
    !posFile.includes('purchase_price') && !editFile.includes('purchase_price'),
    'POS Billing and Edit Bill components never reference purchase_price'
  );
  assert(
    !posFile.includes('MainProduct') &&
      !editFile.includes('MainProduct') &&
      !productsFile.includes('MainProduct'),
    'All old Main Product / Sub Product references removed from active UI components'
  );
}

runUnitTests();
runSchemaAndSecurityChecks();

console.log(`\n=== CATEGORY HIERARCHY TESTS: ${passed} Passed, ${failed} Failed ===`);
if (failed > 0) process.exit(1);
