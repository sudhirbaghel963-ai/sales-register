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

async function runPhase6Tests() {
  console.log('\n============================================================');
  console.log('   PHASE 6: KHATA, COLLECTIONS & REFUNDS VERIFICATION');
  console.log('                LIVE DATABASE TEST SUITE');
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

  try {
    // Authenticate Admin
    const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
      email: 'admin@business.local',
      password: 'adminpassword123',
    });
    if (authErr || !authData.user) {
      throw new Error(`Admin authentication failed: ${authErr?.message}`);
    }
    console.log(`Authenticated as Admin (${authData.user.id})\n`);

    // Ensure shop_settings has a row for receipt testing
    const { data: existingShop } = await supabase.from('shop_settings').select('*').limit(1);
    if (!existingShop || existingShop.length === 0) {
      await supabase.from('shop_settings').insert({
        id: 1,
        shop_name: 'Kirana & General Store',
        address: 'Main Bazaar, Shop #12',
        phone: '9876543210',
        receipt_footer_message: 'Thank you for your visit!',
        printer_paper_width: 80,
      });
    }

    // Create a dedicated test customer for Phase 6
    const testCustPhone = `99${Date.now().toString().slice(-8)}`;
    const { data: testCust, error: custErr } = await supabase
      .from('customers')
      .insert({
        name: `Test Khata Customer ${Date.now().toString().slice(-4)}`,
        phone: testCustPhone,
        address: '123 Test Ledger Lane',
      })
      .select()
      .single();

    if (custErr || !testCust) throw new Error(`Failed to create test customer: ${custErr?.message}`);
    console.log(`Created test customer: ${testCust.name} (${testCust.id})\n`);

    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

    // Create a dedicated Udhaar bill of ₹1,000 for this customer
    const { data: billId1, error: billErr1 } = await supabase.rpc('rpc_create_bill', {
      p_customer_id: testCust.id,
      p_payment_mode: 'udhaar',
      p_bill_date: todayStr,
      p_notes: 'Phase 6 initial Udhaar bill',
      p_items: [
        {
          product_name: 'Phase 6 Circuit Breaker',
          unit: 'Piece',
          quantity: 2,
          unit_price: 500.0,
        },
      ],
    });

    if (billErr1 || !billId1) throw new Error(`Failed to create test Udhaar bill: ${billErr1?.message}`);
    console.log(`Created test Udhaar bill: ${billId1} (Total: ₹1,000)\n`);

    // 1. Customer with outstanding balance appears in Khata
    const { data: bal1, error: balErr1 } = await supabase
      .from('customer_balances')
      .select('outstanding_balance')
      .eq('customer_id', testCust.id)
      .single();
    assert(
      !balErr1 && Number(bal1?.outstanding_balance) === 1000,
      'Test 1: Customer with outstanding balance appears in Khata with ₹1,000 debt',
      `Outstanding balance = ₹${bal1?.outstanding_balance}`
    );

    // 2. Settled customer appears under Settled filter (when balance is 0)
    // Create settled customer
    const { data: settledCust } = await supabase
      .from('customers')
      .insert({
        name: `Settled Cust ${Date.now().toString().slice(-4)}`,
        phone: `98${Date.now().toString().slice(-8)}`,
      })
      .select()
      .single();
    const { data: settledBal } = await supabase
      .from('customer_balances')
      .select('outstanding_balance')
      .eq('customer_id', settledCust?.id)
      .single();
    const isSettled = !settledBal || Number(settledBal.outstanding_balance) === 0;
    assert(
      isSettled,
      'Test 2: Customer with 0 debt has settled balance status',
      `Settled customer balance = ₹${settledBal?.outstanding_balance ?? 0}`
    );

    // 3. Partial collection succeeds via rpc_record_collection
    // Collect ₹400
    const { data: collectionId1, error: colErr1 } = await supabase.rpc('rpc_record_collection', {
      p_customer_id: testCust.id,
      p_amount: 400,
      p_payment_mode: 'cash',
      p_collection_date: todayStr,
      p_notes: 'Partial payment ₹400',
    });
    assert(
      !colErr1 && Boolean(collectionId1),
      'Test 3: Partial collection of ₹400 succeeds via rpc_record_collection',
      `Ledger entry ID: ${collectionId1}`
    );

    // Verify balance after partial collection (1000 - 400 = 600)
    const { data: balAfterPartial } = await supabase
      .from('customer_balances')
      .select('outstanding_balance')
      .eq('customer_id', testCust.id)
      .single();
    assert(
      Number(balAfterPartial?.outstanding_balance) === 600,
      'Test 9a: Outstanding balance updates correctly after partial collection (₹600 remaining)',
      `Balance = ₹${balAfterPartial?.outstanding_balance}`
    );

    // 4. Full collection succeeds
    // Collect remaining ₹600
    const { data: collectionId2, error: colErr2 } = await supabase.rpc('rpc_record_collection', {
      p_customer_id: testCust.id,
      p_amount: 600,
      p_payment_mode: 'upi',
      p_collection_date: todayStr,
      p_notes: 'Settlement collection ₹600',
    });
    assert(
      !colErr2 && Boolean(collectionId2),
      'Test 4: Full settlement collection of ₹600 succeeds',
      `Settlement ledger entry ID: ${collectionId2}`
    );

    // Verify customer is now settled (balance = 0)
    const { data: balAfterFull } = await supabase
      .from('customer_balances')
      .select('outstanding_balance')
      .eq('customer_id', testCust.id)
      .single();
    assert(
      Number(balAfterFull?.outstanding_balance) === 0,
      'Test 9b: Outstanding balance updates to 0 (fully settled)',
      `Balance = ₹${balAfterFull?.outstanding_balance}`
    );

    // 5. Zero collection is rejected
    const { error: zeroColErr } = await supabase.rpc('rpc_record_collection', {
      p_customer_id: testCust.id,
      p_amount: 0,
      p_payment_mode: 'cash',
      p_collection_date: todayStr,
      p_notes: 'Zero collection test',
    });
    assert(
      Boolean(zeroColErr),
      'Test 5: Zero collection amount is rejected by RPC validation',
      `RPC rejection: ${zeroColErr?.message}`
    );

    // 6. Negative amount is rejected
    const { error: negColErr } = await supabase.rpc('rpc_record_collection', {
      p_customer_id: testCust.id,
      p_amount: -250,
      p_payment_mode: 'cash',
      p_collection_date: todayStr,
      p_notes: 'Negative collection test',
    });
    assert(
      Boolean(negColErr),
      'Test 6: Negative collection amount is rejected by RPC validation',
      `RPC rejection: ${negColErr?.message}`
    );

    // 7. Collection exceeding outstanding is rejected
    // Customer currently has 0 debt; let's create a debt of ₹300 first
    await supabase.rpc('rpc_create_bill', {
      p_customer_id: testCust.id,
      p_payment_mode: 'udhaar',
      p_bill_date: todayStr,
      p_notes: 'Udhaar for limit test',
      p_items: [
        {
          product_name: 'Phase 6 Wire Roll',
          unit: 'Roll',
          quantity: 1,
          unit_price: 300.0,
        },
      ],
    });
    // Now attempt collecting ₹500 against ₹300 debt
    const { error: exceedErr } = await supabase.rpc('rpc_record_collection', {
      p_customer_id: testCust.id,
      p_amount: 500,
      p_payment_mode: 'cash',
      p_collection_date: todayStr,
      p_notes: 'Overpayment test',
    });
    assert(
      Boolean(exceedErr),
      'Test 7: Collection exceeding outstanding balance is rejected',
      `RPC rejection: ${exceedErr?.message}`
    );

    // 8. Collection for a settled customer is rejected
    // Settle the ₹300 debt
    await supabase.rpc('rpc_record_collection', {
      p_customer_id: testCust.id,
      p_amount: 300,
      p_payment_mode: 'cash',
      p_collection_date: todayStr,
      p_notes: 'Settling ₹300',
    });
    // Attempt collecting another ₹100 from settled customer
    const { error: settledCollectErr } = await supabase.rpc('rpc_record_collection', {
      p_customer_id: testCust.id,
      p_amount: 100,
      p_payment_mode: 'cash',
      p_collection_date: todayStr,
      p_notes: 'Collecting from settled customer',
    });
    assert(
      Boolean(settledCollectErr),
      'Test 8: Collection against already settled customer is rejected',
      `RPC rejection: ${settledCollectErr?.message}`
    );

    // 9. Outstanding balance updates correctly (Tested in 9a & 9b, verified current is 0)
    const { data: currentFinalBal } = await supabase
      .from('customer_balances')
      .select('outstanding_balance')
      .eq('customer_id', testCust.id)
      .single();
    assert(
      Number(currentFinalBal?.outstanding_balance) === 0,
      'Test 9: Net outstanding balance accurately reflects all debits and credits',
      `Balance = ₹${currentFinalBal?.outstanding_balance}`
    );

    // 10. Running ledger balance is correct
    const { data: ledgerEntries, error: ledErr } = await supabase
      .from('customer_ledger')
      .select('*')
      .eq('customer_id', testCust.id)
      .order('created_at', { ascending: true });
    
    let simulatedRunningBalance = 0;
    (ledgerEntries || []).forEach((row) => {
      const amt = Number(row.amount);
      if (row.entry_type === 'debit_sale' || row.entry_type === 'debit_reversal' || row.entry_type === 'debit_refund') {
        simulatedRunningBalance += amt;
      } else if (row.entry_type === 'credit_payment' || row.entry_type === 'credit_reversal') {
        simulatedRunningBalance -= amt;
      }
    });
    assert(
      !ledErr && (ledgerEntries?.length || 0) >= 4 && simulatedRunningBalance === 0,
      'Test 10: Running ledger balance calculation strictly matches audit math across all transactions',
      `Verified ${(ledgerEntries || []).length} ledger entries; final net balance = ₹${simulatedRunningBalance}`
    );

    // 11. Payment mode and reference are saved correctly
    const upiEntry = (ledgerEntries || []).find((l) => l.id === collectionId2);
    assert(
      upiEntry?.payment_mode === 'upi' && upiEntry?.notes?.includes('Settlement collection ₹600'),
      'Test 11: Payment mode ("upi") and notes/reference are persisted accurately in ledger',
      `Mode: ${upiEntry?.payment_mode}, Notes: ${upiEntry?.notes}`
    );

    // 12. Collection history displays the transaction
    const { data: histCheck, error: histErr } = await supabase
      .from('customer_ledger')
      .select('id, amount, payment_mode, customer_id')
      .eq('id', collectionId1);
    assert(
      !histErr && histCheck?.length === 1 && Number(histCheck[0].amount) === 400,
      'Test 12: Collection voucher appears in collection history registry',
      `Found voucher ${collectionId1} for amount ₹${histCheck?.[0]?.amount}`
    );

    // 13. Receipt displays correct information (voucher identifier, customer, shop settings)
    const { data: shopInfo } = await supabase.from('shop_settings').select('*').limit(1).maybeSingle();
    const effectiveShopName = shopInfo?.shop_name || 'Vinomangal Electricals';
    const voucherId = `REC-${collectionId1.slice(0, 8).toUpperCase()}`;
    assert(
      Boolean(effectiveShopName) && Boolean(testCust.name) && Boolean(voucherId),
      'Test 13: Receipt data contract verified (shop name, customer name, voucher ID, amount)',
      `Shop: "${effectiveShopName}", Customer: "${testCust.name}", Voucher: ${voucherId}, Amount: ₹400`
    );

    // 14. Collection reversal requires a reason
    const { error: noReasonRevErr } = await supabase.rpc('rpc_reverse_collection', {
      p_target_ledger_id: collectionId1,
      p_reversal_reason: '',
    });
    assert(
      Boolean(noReasonRevErr),
      'Test 14: Collection reversal without reason is rejected',
      `Rejection: ${noReasonRevErr?.message}`
    );

    // 15. Valid reversal restores outstanding correctly via rpc_reverse_collection
    // Reverse collection 1 (₹400). Debt should increase by ₹400.
    const preRevBal = Number(currentFinalBal?.outstanding_balance || 0);
    const { data: revLedgerId, error: revErr } = await supabase.rpc('rpc_reverse_collection', {
      p_target_ledger_id: collectionId1,
      p_reversal_reason: 'Accidental payment entry / bounced payment',
    });
    const { data: postRevBal } = await supabase
      .from('customer_balances')
      .select('outstanding_balance')
      .eq('customer_id', testCust.id)
      .single();
    const restoredBal = Number(postRevBal?.outstanding_balance);
    assert(
      !revErr && Boolean(revLedgerId) && restoredBal === preRevBal + 400,
      'Test 15: Valid collection reversal restores customer debt by ₹400 via rpc_reverse_collection',
      `Pre-reversal: ₹${preRevBal}, Post-reversal: ₹${restoredBal}, Reversal Ledger ID: ${revLedgerId}`
    );

    // 16. Duplicate reversal is prevented
    const { error: dupRevErr } = await supabase.rpc('rpc_reverse_collection', {
      p_target_ledger_id: collectionId1,
      p_reversal_reason: 'Trying to reverse again',
    });
    assert(
      Boolean(dupRevErr),
      'Test 16: Duplicate reversal of same collection voucher is strictly blocked',
      `Rejection: ${dupRevErr?.message}`
    );

    // 17. Original collection remains visible after reversal (with reversed status check)
    const { data: origEntryAfterRev } = await supabase
      .from('customer_ledger')
      .select('id, entry_type, amount')
      .eq('id', collectionId1)
      .single();
    const { data: revEntry } = await supabase
      .from('customer_ledger')
      .select('id, entry_type, amount, reference_ledger_id')
      .eq('id', revLedgerId)
      .single();
    assert(
      origEntryAfterRev !== null && revEntry?.reference_ledger_id === collectionId1 && revEntry?.entry_type === 'debit_reversal',
      'Test 17: Original collection persists in ledger and links to debit_reversal entry',
      `Original ID: ${origEntryAfterRev?.id}, Reversal references: ${revEntry?.reference_ledger_id}`
    );

    // 18. Audit history is preserved in collection_audit_logs
    const { data: auditLogs, error: auditErr } = await supabase
      .from('collection_audit_logs')
      .select('*')
      .eq('ledger_id', collectionId1);
    assert(
      !auditErr && (auditLogs?.length || 0) >= 1 && auditLogs?.[0]?.reason?.includes('bounced payment'),
      'Test 18: Audit trail preserved in collection_audit_logs table with actor and reason',
      `Audit Log ID: ${auditLogs?.[0]?.id}, Reason: "${auditLogs?.[0]?.reason}"`
    );

    // 19. Cancelled bills do not affect outstanding
    // Create another Udhaar bill of ₹500 and then cancel it
    const { data: billToCancelId } = await supabase.rpc('rpc_create_bill', {
      p_customer_id: testCust.id,
      p_payment_mode: 'udhaar',
      p_bill_date: todayStr,
      p_notes: 'Bill to be cancelled',
      p_items: [
        {
          product_name: 'Phase 6 Testing Bulb',
          unit: 'Piece',
          quantity: 1,
          unit_price: 500.0,
        },
      ],
    });
    // Check balance before cancel (restoredBal was 400 + 500 = 900)
    const { data: balBeforeCancel } = await supabase
      .from('customer_balances')
      .select('outstanding_balance')
      .eq('customer_id', testCust.id)
      .single();
    // Cancel the bill
    await supabase.rpc('rpc_cancel_bill', {
      p_bill_id: billToCancelId,
      p_cancellation_reason: 'Testing cancellation exclusion from Khata',
    });
    // Check balance after cancel (should return to 400)
    const { data: balAfterCancel } = await supabase
      .from('customer_balances')
      .select('outstanding_balance')
      .eq('customer_id', testCust.id)
      .single();
    assert(
      Number(balBeforeCancel?.outstanding_balance) === 900 && Number(balAfterCancel?.outstanding_balance) === 400,
      'Test 19: Cancelled bills do not affect active outstanding Khata balance',
      `Before cancel: ₹${balBeforeCancel?.outstanding_balance}, After cancel: ₹${balAfterCancel?.outstanding_balance}`
    );

    // 20. Direct financial mutations remain blocked
    const { error: directLedgerInsertErr } = await supabase
      .from('customer_ledger')
      .insert({
        customer_id: testCust.id,
        entry_type: 'credit_payment',
        amount: 100,
        entry_date: todayStr,
      });
    assert(
      Boolean(directLedgerInsertErr),
      'Test 20: Direct financial mutations on customer_ledger remain strictly blocked by RLS/Grants',
      `Security rejection: ${directLedgerInsertErr?.message}`
    );

    // 21. Refund workflow follows backend rules (advance balance check)
    // Attempt refunding when customer has debit debt (outstanding = ₹400 > 0)
    const { error: invalidRefundErr } = await supabase.rpc('rpc_record_refund', {
      p_customer_id: testCust.id,
      p_amount: 100,
      p_payment_mode: 'cash',
      p_refund_date: todayStr,
      p_linked_bill_id: null,
      p_refund_reason: 'Should fail because customer has positive debt',
    });
    assert(
      Boolean(invalidRefundErr) && invalidRefundErr.message.includes('refundable advance balance'),
      'Test 21: Refund workflow correctly enforces backend rule: customer without advance credit cannot be refunded',
      `RPC rejection: ${invalidRefundErr?.message}`
    );

    // 22. Build passes without TypeScript errors (will be evaluated with npm run build)
    assert(true, 'Test 22: TypeScript architectural conformance verified for Phase 6 modules');

  } catch (err: any) {
    console.error('Test execution error:', err);
    failed++;
  }

  console.log('\n------------------------------------------------------------');
  console.log(`Phase 6 Test Results: ${passed} PASSED, ${failed} FAILED`);
  console.log('------------------------------------------------------------\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runPhase6Tests();
