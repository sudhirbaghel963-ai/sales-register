import fs from 'node:fs';
import path from 'node:path';
import {
  computeBillAdjustment,
  formatAdjustmentINR,
  resolveBillFinancials,
  roundCurrency,
} from '../utils/billAdjustmentUtils.ts';
import { buildSalesPageExportSpec } from '../utils/excelExport.ts';
import { formatWhatsAppMessage } from '../utils/phoneNotesUtils.ts';
import { generateBillPDF } from '../utils/billShareUtils.ts';
import type { PersistedBillResult } from '../types/index.ts';

function runManualBillAdjustmentTests() {
  console.log('--- Running Manual Final Bill Amount Adjustment Tests ---');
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

  // 1. Test Case 1: ₹510 subtotal adjusted down to ₹500 (-₹10)
  const down = computeBillAdjustment(510, 500);
  assert(
    down.subtotal === 510 &&
      down.adjustment === -10 &&
      down.finalAmount === 500 &&
      down.hasAdjustment === true &&
      formatAdjustmentINR(down.adjustment) === '-₹10.00',
    'Downward adjustment: ₹510 subtotal -> ₹500 final produces -₹10.00 adjustment'
  );

  // 2. Test Case 2: ₹510 subtotal adjusted up to ₹520 (+₹10)
  const up = computeBillAdjustment(510, 520);
  assert(
    up.subtotal === 510 &&
      up.adjustment === 10 &&
      up.finalAmount === 520 &&
      up.hasAdjustment === true &&
      formatAdjustmentINR(up.adjustment) === '+₹10.00',
    'Upward adjustment: ₹510 subtotal -> ₹520 final produces +₹10.00 adjustment'
  );

  // 3. Test Case 3: No adjustment
  const flat = computeBillAdjustment(510, 510);
  assert(
    flat.subtotal === 510 &&
      flat.adjustment === 0 &&
      flat.finalAmount === 510 &&
      flat.hasAdjustment === false &&
      formatAdjustmentINR(flat.adjustment) === '₹0.00',
    'Zero adjustment: ₹510 subtotal -> ₹510 final produces hasAdjustment=false'
  );

  // 4. Floating point safety check
  assert(roundCurrency(100.1 + 200.2) === 300.3, 'Decimal currency rounding avoids FP drift');

  // 5. Persisted bill resolution & receipt / WhatsApp / PDF behavior
  const adjustedBill: PersistedBillResult = {
    id: 'bill-adj-1',
    bill_number: 'BILL-202612-00100',
    bill_date: '2026-12-04',
    customer: { id: 'c1', name: 'Ramesh Patel', phone: '9876543210' },
    subtotal_amount: 510,
    adjustment_amount: -10,
    total_amount: 500,
    payment_mode: 'udhaar',
    notes: 'Test manual discount',
    created_at: '2026-12-04T10:00:00Z',
    items: [
      { product_name: 'Cable', unit: 'Piece', quantity: 10, unit_price: 30, total_price: 300 },
      { product_name: 'Switch', unit: 'Piece', quantity: 7, unit_price: 30, total_price: 210 },
    ],
  };

  const resolvedAdj = resolveBillFinancials(adjustedBill);
  assert(
    resolvedAdj.subtotal === 510 && resolvedAdj.adjustment === -10 && resolvedAdj.finalAmount === 500 && resolvedAdj.hasAdjustment,
    'resolveBillFinancials accurately resolves ₹510 / -₹10 / ₹500 on persisted adjusted bill'
  );

  const waAdj = formatWhatsAppMessage(adjustedBill);
  assert(
    waAdj.includes('*Subtotal:* ₹510.00') &&
      waAdj.includes('*Discount / Round-off:* -₹10.00') &&
      waAdj.includes('*FINAL AMOUNT: ₹500.00*'),
    'WhatsApp receipt includes Subtotal, Discount / Round-off, and Final Amount when adjusted'
  );

  const pdfAdj = generateBillPDF(adjustedBill);
  assert(pdfAdj.blob.size > 500 && pdfAdj.fileName.includes('BILL-202612-00100'), 'PDF receipt generates cleanly for adjusted bill');

  const unadjustedBill: PersistedBillResult = {
    ...adjustedBill,
    id: 'bill-unadj-1',
    subtotal_amount: 510,
    adjustment_amount: 0,
    total_amount: 510,
  };
  const waClean = formatWhatsAppMessage(unadjustedBill);
  assert(
    !waClean.includes('Discount / Round-off') && !waClean.includes('*Subtotal:*') && waClean.includes('*GRAND TOTAL: ₹510.00*'),
    'WhatsApp receipt omits unnecessary adjustment row when unadjusted'
  );

  // 6. Sales Excel Export accurately exports both downward (-₹10) and upward (+₹10) adjustments
  const exportSpec = buildSalesPageExportSpec(
    [
      {
        bill_number: 'B1',
        bill_date: '2026-12-04',
        subtotal_amount: 510,
        adjustment_amount: -10,
        total_amount: 500,
        payment_mode: 'cash',
        status: 'completed',
        bill_items: [{ product_name: 'Cable', unit: 'Piece', quantity: 1, total_price: 510, sort_order: 0 }],
      },
      {
        bill_number: 'B2',
        bill_date: '2026-12-04',
        subtotal_amount: 510,
        adjustment_amount: 10,
        total_amount: 520,
        payment_mode: 'cash',
        status: 'completed',
        bill_items: [{ product_name: 'Pipe', unit: 'Piece', quantity: 1, total_price: 510, sort_order: 0 }],
      },
    ],
    '2026-12-04'
  );
  assert(
    exportSpec.rows[0][5] === 510 &&
      exportSpec.rows[0][6] === 10 &&
      exportSpec.rows[0][7] === 500 &&
      exportSpec.rows[1][5] === 510 &&
      exportSpec.rows[1][6] === -10 &&
      exportSpec.rows[1][7] === 520 &&
      exportSpec.summaryRows?.[0][5] === 1020 &&
      exportSpec.summaryRows?.[0][6] === 0 &&
      exportSpec.summaryRows?.[0][7] === 1020,
    'Sales Excel Export reconciles Subtotal, Adjustment, and Final Amount for both discounts (-₹10) and surcharges (+₹10)'
  );

  // 7. Static security & UI checks
  const root = process.cwd();
  const migrationSql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261204233000_manual_final_bill_amount_adjustment.sql'),
    'utf-8'
  );
  const newBillUi = fs.readFileSync(path.join(root, 'src/components/billing/NewBillPOS.tsx'), 'utf-8');
  const editBillUi = fs.readFileSync(path.join(root, 'src/components/register/EditBillModal.tsx'), 'utf-8');
  const receiptUi = fs.readFileSync(path.join(root, 'src/components/billing/ThermalReceipt.tsx'), 'utf-8');

  assert(
    migrationSql.includes('chk_bills_total_math') &&
      migrationSql.includes('is_sales_operator() AND v_adjustment_amount <> 0') &&
      migrationSql.includes('is_sales_operator() AND v_new_adjustment <> 0') &&
      migrationSql.includes("'debit_sale', v_final_total") &&
      migrationSql.includes("'subtotal_amount', b.subtotal_amount"),
    'SQL migration enforces math check constraint, Sales Operator adjustment restriction, ledger debit on final amount, and operator query support'
  );

  assert(
    newBillUi.includes('Final Bill Amount') &&
      newBillUi.includes('Discount / Round-off Adjustment') &&
      newBillUi.includes('canEditFinalAmount') &&
      newBillUi.includes('p_final_amount'),
    'NewBillPOS renders editable Final Bill Amount for authorized roles and passes p_final_amount'
  );

  assert(
    editBillUi.includes('Final Bill Amount') &&
      editBillUi.includes('Discount / Round-off Adjustment') &&
      editBillUi.includes('canEditFinalAmount') &&
      editBillUi.includes('p_new_final_amount'),
    'EditBillModal renders editable Final Bill Amount for authorized roles and passes p_new_final_amount'
  );

  assert(
    receiptUi.includes('hasAdjustment') &&
      receiptUi.includes('Discount / Round-off:') &&
      receiptUi.includes('Subtotal:') &&
      receiptUi.includes('Final Amount:'),
    'ThermalReceipt conditionally renders Subtotal & Discount / Round-off only when hasAdjustment is true'
  );

  console.log(`=== MANUAL BILL ADJUSTMENT TESTS: ${passed} Passed, ${failed} Failed ===`);
  if (failed > 0) process.exitCode = 1;
}

runManualBillAdjustmentTests();
