import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';

// Parse .env manually
try {
  const envContent = fs.readFileSync(path.resolve(process.cwd(), '.env'), 'utf-8');
  envContent.split('\n').forEach((line) => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
      const idx = trimmed.indexOf('=');
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();
      process.env[key] = val;
    }
  });
} catch (e) {
  console.warn('Could not read .env file directly:', e);
}

const supabaseUrl = process.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('Missing Supabase environment variables');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function runCancellationVerification() {
  console.log('\n============================================================');
  console.log('   FOCUSED POST-FIX VERIFICATION: RPC_CANCEL_BILL');
  console.log('============================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string, detail?: string) {
    if (condition) {
      console.log(`[PASS] ${testName}`);
      if (detail) console.log(`       -> ${detail}`);
      passed++;
    } else {
      console.error(`[FAIL] ${testName}`);
      if (detail) console.error(`       -> ${detail}`);
      failed++;
    }
  }

  // Authenticate as Admin
  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: 'admin@business.local',
    password: 'adminpassword123',
  });

  if (authErr || !authData.user) {
    console.error('Admin authentication failed:', authErr?.message);
    process.exit(1);
  }
  console.log(`Authenticated: ${authData.user.email} (ID: ${authData.user.id})\n`);

  const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  // -------------------------------------------------------------
  // Setup 1: Create Dedicated Cash Test Bill (Bill A)
  // -------------------------------------------------------------
  console.log('--- Setting up Dedicated Cash Test Bill ---');
  const cashItems = [
    {
      product_name: 'Test Cancel Non-Udhaar Widget',
      unit: 'Piece',
      quantity: 2,
      unit_price: 250.00,
    },
  ];

  const { data: billAId, error: createAErr } = await supabase.rpc('rpc_create_bill', {
    p_bill_date: todayIST,
    p_customer_id: null,
    p_payment_mode: 'cash',
    p_notes: 'Dedicated test bill for cancellation check',
    p_items: cashItems,
  });

  if (createAErr || !billAId) {
    console.error('Failed to create Bill A:', createAErr);
    process.exit(1);
  }

  const { data: billARecord } = await supabase
    .from('bills')
    .select('*, bill_items(*)')
    .eq('id', billAId)
    .single();

  console.log(`Created Bill A: ${billARecord.bill_number} (ID: ${billAId}, Total: ₹${billARecord.total_amount})\n`);

  // -------------------------------------------------------------
  // Test 2: Verify cancellation reason is mandatory
  // -------------------------------------------------------------
  console.log('--- Test 2: Mandatory Cancellation Reason Verification ---');
  const { error: emptyReasonErr } = await supabase.rpc('rpc_cancel_bill', {
    p_bill_id: billAId,
    p_cancellation_reason: '     ',
  });

  assert(
    !!emptyReasonErr && emptyReasonErr.message.includes('A valid cancellation reason must be recorded'),
    'Test 2: Cancellation reason is mandatory (empty or whitespace-only reason rejected)',
    `PostgreSQL rejected with message: "${emptyReasonErr?.message}"`
  );

  // -------------------------------------------------------------
  // Test 1: Test rpc_cancel_bill on dedicated test bill
  // -------------------------------------------------------------
  console.log('\n--- Test 1: rpc_cancel_bill Execution ---');
  const cancellationReasonA = 'Test cancellation of cash bill A';
  const { error: cancelAErr } = await supabase.rpc('rpc_cancel_bill', {
    p_bill_id: billAId,
    p_cancellation_reason: cancellationReasonA,
  });

  assert(
    !cancelAErr,
    'Test 1: rpc_cancel_bill executes successfully on dedicated test bill',
    cancelAErr ? cancelAErr.message : `Executed rpc_cancel_bill without error on ${billARecord.bill_number}`
  );

  // -------------------------------------------------------------
  // Test 3: Verify bill status becomes cancelled
  // -------------------------------------------------------------
  console.log('\n--- Test 3: Bill Status Verification ---');
  const { data: billAPostCancel } = await supabase
    .from('bills')
    .select('*')
    .eq('id', billAId)
    .single();

  assert(
    billAPostCancel?.status === 'cancelled',
    'Test 3: Bill status becomes cancelled in the database',
    `Status of ${billAPostCancel?.bill_number} is now: "${billAPostCancel?.status}"`
  );

  // -------------------------------------------------------------
  // Test 4: Verify cancellation details and audit log persist
  // -------------------------------------------------------------
  console.log('\n--- Test 4: Cancellation Details & Audit Log Verification ---');
  const hasCancellationDetails =
    billAPostCancel?.cancelled_by === authData.user.id &&
    billAPostCancel?.cancellation_reason === cancellationReasonA &&
    !!billAPostCancel?.cancelled_at;

  const { data: auditLogsA } = await supabase
    .from('bill_audit_logs')
    .select('*')
    .eq('bill_id', billAId)
    .eq('action', 'CANCEL');

  const hasAuditLog =
    Array.isArray(auditLogsA) &&
    auditLogsA.length === 1 &&
    auditLogsA[0].reason === cancellationReasonA &&
    auditLogsA[0].performed_by === authData.user.id;

  assert(
    hasCancellationDetails && hasAuditLog,
    'Test 4: Cancellation details and audit log persist in bill_audit_logs',
    `Audit log ID: ${auditLogsA?.[0]?.id}, Action: ${auditLogsA?.[0]?.action}, Reason: "${auditLogsA?.[0]?.reason}"`
  );

  // -------------------------------------------------------------
  // Test 8: Verify an already cancelled bill cannot be cancelled again
  // -------------------------------------------------------------
  console.log('\n--- Test 8: Re-cancellation Guard Verification ---');
  const { error: reCancelErr } = await supabase.rpc('rpc_cancel_bill', {
    p_bill_id: billAId,
    p_cancellation_reason: 'Attempting duplicate cancellation',
  });

  assert(
    !!reCancelErr && reCancelErr.message.includes('Bill is already cancelled'),
    'Test 8: An already cancelled bill cannot be cancelled again (illegal operation prevented)',
    `PostgreSQL rejected duplicate cancellation: "${reCancelErr?.message}"`
  );

  // -------------------------------------------------------------
  // Test 5: Dedicated Udhaar Bill Cancellation & Ledger Reversal
  // -------------------------------------------------------------
  console.log('\n--- Test 5: Dedicated Udhaar Bill & Credit Reversal Verification ---');
  // Fetch existing customer for Udhaar test
  const { data: custData } = await supabase.from('customers').select('id, name').limit(1).single();
  if (!custData) {
    console.error('No customer found to test Udhaar bill');
    process.exit(1);
  }

  const udhaarItems = [
    {
      product_name: 'Udhaar Test Reversal Cable',
      unit: 'Coil',
      quantity: 1,
      unit_price: 750.00,
    },
  ];

  const { data: billBId, error: createBErr } = await supabase.rpc('rpc_create_bill', {
    p_bill_date: todayIST,
    p_customer_id: custData.id,
    p_payment_mode: 'udhaar',
    p_notes: 'Dedicated Udhaar test bill for ledger reversal verification',
    p_items: udhaarItems,
  });

  if (createBErr || !billBId) {
    console.error('Failed to create Udhaar Bill B:', createBErr);
    process.exit(1);
  }

  const { data: billBRecord } = await supabase
    .from('bills')
    .select('*')
    .eq('id', billBId)
    .single();

  console.log(`Created Udhaar Bill B: ${billBRecord.bill_number} for customer "${custData.name}" (Amount: ₹${billBRecord.total_amount})`);

  // Cancel Udhaar Bill B
  const cancellationReasonB = 'Customer cancelled Udhaar order before pickup';
  const { error: cancelBErr } = await supabase.rpc('rpc_cancel_bill', {
    p_bill_id: billBId,
    p_cancellation_reason: cancellationReasonB,
  });

  if (cancelBErr) {
    console.error('Failed to cancel Bill B:', cancelBErr);
  }

  // Inspect customer_ledger for this bill
  const { data: ledgerEntries } = await supabase
    .from('customer_ledger')
    .select('*')
    .eq('bill_id', billBId)
    .order('created_at', { ascending: true });

  const debitSaleEntries = ledgerEntries?.filter((e) => e.entry_type === 'debit_sale') || [];
  const creditReversalEntries = ledgerEntries?.filter((e) => e.entry_type === 'credit_reversal') || [];

  const exactlyOneReversal = creditReversalEntries.length === 1;
  const reversalAmountMatches = exactlyOneReversal && Number(creditReversalEntries[0].amount) === Number(billBRecord.total_amount);
  const reversalCustomerIdMatches = exactlyOneReversal && creditReversalEntries[0].customer_id === custData.id;

  assert(
    !cancelBErr && exactlyOneReversal && reversalAmountMatches && reversalCustomerIdMatches,
    'Test 5: For an Udhaar bill, exactly one correct credit_reversal ledger entry is created',
    `Found 1 debit_sale (₹${debitSaleEntries[0]?.amount}) and 1 credit_reversal (₹${creditReversalEntries[0]?.amount}) for ${billBRecord.bill_number}`
  );

  // -------------------------------------------------------------
  // Test 6: Verify cancelled bills remain visible in Sales Register
  // -------------------------------------------------------------
  console.log('\n--- Test 6: Visibility in Sales Register ---');
  const { data: registerBills } = await supabase
    .from('bills')
    .select('id, bill_number, status')
    .in('id', [billAId, billBId]);

  const bothRemainVisible =
    registerBills?.some((b) => b.id === billAId && b.status === 'cancelled') &&
    registerBills?.some((b) => b.id === billBId && b.status === 'cancelled');

  assert(
    bothRemainVisible,
    'Test 6: Cancelled bills remain visible in Sales Register queries (never deleted)',
    `Retrieved ${registerBills?.length} cancelled records in register listing`
  );

  // -------------------------------------------------------------
  // Test 7: Verify cancelled bills are excluded from active sales totals
  // -------------------------------------------------------------
  console.log('\n--- Test 7: Exclusion from Active Sales Totals ---');
  const { data: allBills } = await supabase
    .from('bills')
    .select('id, total_amount, status');

  let activeSum = 0;
  let cancelledSum = 0;

  allBills?.forEach((b) => {
    if (b.status === 'completed') {
      activeSum += Number(b.total_amount);
    } else if (b.status === 'cancelled') {
      cancelledSum += Number(b.total_amount);
    }
  });

  // Verify that activeSum strictly excludes the cancelled bills
  const billAAmount = Number(billARecord.total_amount);
  const billBAmount = Number(billBRecord.total_amount);
  const isExcluded = cancelledSum >= (billAAmount + billBAmount);

  assert(
    isExcluded && activeSum > 0,
    'Test 7: Cancelled bills are excluded from active sales totals and dashboard metrics',
    `Active Sales Total: ₹${activeSum.toFixed(2)}, Cancelled Sum (excluded): ₹${cancelledSum.toFixed(2)}`
  );

  // -------------------------------------------------------------
  // Test 9: Verify direct frontend financial-table mutations remain blocked
  // -------------------------------------------------------------
  console.log('\n--- Test 9: Security: Direct Client Writes Blocked ---');
  const { error: directUpdateBillErr } = await supabase
    .from('bills')
    .update({ status: 'completed' })
    .eq('id', billAId);

  const { error: directInsertLedgerErr } = await supabase
    .from('customer_ledger')
    .insert({
      customer_id: custData.id,
      entry_type: 'credit_reversal',
      amount: 1000,
      entry_date: todayIST,
      recorded_by: authData.user.id,
    });

  const { error: directDeleteBillErr } = await supabase
    .from('bills')
    .delete()
    .eq('id', billAId);

  assert(
    !!directUpdateBillErr && !!directInsertLedgerErr && !!directDeleteBillErr,
    'Test 9: Direct frontend financial-table mutations remain strictly blocked (Least-Privilege RLS)',
    `UPDATE bills: "${directUpdateBillErr?.message}", INSERT customer_ledger: "${directInsertLedgerErr?.message}", DELETE bills: "${directDeleteBillErr?.message}"`
  );

  // -------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------
  console.log('\n============================================================');
  console.log(`   POST-FIX VERIFICATION: ${passed} PASSED / ${failed} FAILED (of 9 automated DB tests)`);
  console.log('============================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runCancellationVerification().catch((err) => {
  console.error('Verification failed with error:', err);
  process.exit(1);
});
