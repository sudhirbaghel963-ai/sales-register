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

export async function runEndToEndVerification(adminPasswordInput?: string) {
  console.log('\n============================================================');
  console.log('   END-TO-END VERIFICATION: AUTH, PARTNER & PERSISTENCE');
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

  const adminClient = createClient(supabaseUrl, supabaseAnonKey);
  const partnerClient = createClient(supabaseUrl, supabaseAnonKey);

  const adminEmail = 'sudhirbaghel963@gmail.com';
  const adminPassword = adminPasswordInput || process.env.ADMIN_NEW_PASSWORD || '';
  const partnerEmail = 'sudhirbaghel302@gmail.com';
  const partnerPassword = process.env.PARTNER_PASSWORD || 'User@123';

  const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  // Track IDs for persistence across refresh
  let createdCustomerId = '';
  let createdProductId = '';
  let createdCashBillId = '';
  let createdUdhaarBillId = '';
  let createdCollectionBillId = '';

  try {
    // -------------------------------------------------------------
    // TEST 1: NEW ADMIN LOGIN & PROFILE PRESERVATION
    // -------------------------------------------------------------
    console.log('--- 1. Testing Admin Login & Profile Verification ---');
    if (adminPassword) {
      const { data: adminAuth, error: adminAuthErr } = await adminClient.auth.signInWithPassword({
        email: adminEmail,
        password: adminPassword,
      });

      assert(
        !adminAuthErr && !!adminAuth?.user,
        'Admin logs in successfully with new email and password',
        adminAuthErr ? adminAuthErr.message : `Logged in as: ${adminAuth.user.email}`
      );

      const expectedAdminUuid = 'd92835fb-67ad-4807-a3f9-b74171e39d00';
      assert(
        adminAuth?.user?.id === expectedAdminUuid,
        'Admin UUID remains strictly preserved',
        `Expected ${expectedAdminUuid}, got: ${adminAuth?.user?.id}`
      );

      const { data: adminProf, error: adminProfErr } = await adminClient
        .from('profiles')
        .select('*')
        .eq('id', expectedAdminUuid)
        .single();

      assert(
        !adminProfErr && adminProf?.role === 'admin' && adminProf?.is_active === true,
        'Admin profile retains admin role and active status',
        `Role: ${adminProf?.role}, Active: ${adminProf?.is_active}`
      );
    } else {
      console.log('[SKIP] Admin password not provided for headless run; testing partner suite.');
    }

    // -------------------------------------------------------------
    // TEST 2: PARTNER AUTHENTICATION
    // -------------------------------------------------------------
    console.log('\n--- 2. Testing Partner Authentication ---');
    const { data: partnerAuth, error: partnerAuthErr } = await partnerClient.auth.signInWithPassword({
      email: partnerEmail,
      password: partnerPassword,
    });

    assert(
      !partnerAuthErr && !!partnerAuth?.user,
      'Normal partner logs in successfully without schema error',
      partnerAuthErr ? partnerAuthErr.message : `Logged in user: ${partnerAuth.user.id}`
    );

    const partnerId = partnerAuth?.user?.id;

    const { data: partnerProf, error: partnerProfErr } = await partnerClient
      .from('profiles')
      .select('*')
      .eq('id', partnerId)
      .single();

    assert(
      !partnerProfErr && partnerProf?.role === 'partner' && partnerProf?.is_active === true,
      'Partner profile has role "partner" and active status',
      `Role: ${partnerProf?.role}, Active: ${partnerProf?.is_active}`
    );

    // -------------------------------------------------------------
    // TEST 3: CUSTOMER CREATION & EDIT AS PARTNER
    // -------------------------------------------------------------
    console.log('\n--- 3. Testing Customer Creation & Edit as Partner ---');
    const randPhone = '98' + Math.floor(10000000 + Math.random() * 90000000);
    const { data: newCust, error: custInsErr } = await partnerClient
      .from('customers')
      .insert({
        name: 'Sharma Electronics Partner Test',
        phone: randPhone,
        address: 'Sector 4, Industrial Area',
      })
      .select()
      .single();

    assert(
      !custInsErr && !!newCust?.id,
      'Partner creates new customer successfully',
      custInsErr ? custInsErr.message : `Created Customer ID: ${newCust?.id}`
    );
    createdCustomerId = newCust?.id;

    // Edit customer
    const { data: updatedCust, error: custUpdErr } = await partnerClient
      .from('customers')
      .update({ address: 'Sector 4, Updated Landmark' })
      .eq('id', createdCustomerId)
      .select()
      .single();

    assert(
      !custUpdErr && updatedCust?.address === 'Sector 4, Updated Landmark',
      'Partner updates existing customer successfully',
      custUpdErr ? custUpdErr.message : `Updated address: ${updatedCust?.address}`
    );

    // -------------------------------------------------------------
    // TEST 4: PRODUCT CREATION & EDIT AS PARTNER
    // -------------------------------------------------------------
    console.log('\n--- 4. Testing Product Creation & Edit as Partner ---');
    const prodName = '40W LED Panel ' + Date.now();
    const { data: newProd, error: prodInsErr } = await partnerClient
      .from('products')
      .insert({
        name: prodName,
        default_unit: 'Piece',
      })
      .select()
      .single();

    assert(
      !prodInsErr && !!newProd?.id,
      'Partner creates new product successfully',
      prodInsErr ? prodInsErr.message : `Created Product ID: ${newProd?.id}`
    );
    createdProductId = newProd?.id;

    // Edit product
    const { data: updatedProd, error: prodUpdErr } = await partnerClient
      .from('products')
      .update({ default_unit: 'Meter' })
      .eq('id', createdProductId)
      .select()
      .single();

    assert(
      !prodUpdErr && updatedProd?.default_unit === 'Meter',
      'Partner updates product default_unit successfully',
      prodUpdErr ? prodUpdErr.message : `Updated Unit: ${updatedProd?.default_unit}`
    );

    // -------------------------------------------------------------
    // TEST 5: BILLING AS PARTNER (CASH, UPI, UDHAAR)
    // -------------------------------------------------------------
    console.log('\n--- 5. Testing Billing Operations as Partner ---');

    // 5A: Cash Bill
    const { data: cashBillId, error: cashBillErr } = await partnerClient.rpc('rpc_create_bill', {
      p_bill_date: todayIST,
      p_customer_id: null,
      p_payment_mode: 'cash',
      p_notes: 'Partner Cash Bill Test',
      p_items: [
        { product_id: null, product_name: 'Cash Item A', unit: 'Piece', quantity: 2, unit_price: 500 },
      ],
    });

    assert(
      !cashBillErr && !!cashBillId,
      'Partner creates Cash bill via rpc_create_bill',
      cashBillErr ? cashBillErr.message : `Bill ID: ${cashBillId}`
    );
    createdCashBillId = cashBillId;

    // 5B: UPI Bill
    const { data: upiBillId, error: upiBillErr } = await partnerClient.rpc('rpc_create_bill', {
      p_bill_date: todayIST,
      p_customer_id: null,
      p_payment_mode: 'upi',
      p_notes: 'Partner UPI Bill Test',
      p_items: [
        { product_id: null, product_name: 'UPI Item B', unit: 'Piece', quantity: 1, unit_price: 750 },
      ],
    });

    assert(
      !upiBillErr && !!upiBillId,
      'Partner creates UPI bill via rpc_create_bill',
      upiBillErr ? upiBillErr.message : `Bill ID: ${upiBillId}`
    );

    // 5C: Udhaar Bill
    const { data: udhaarBillId, error: udhaarBillErr } = await partnerClient.rpc('rpc_create_bill', {
      p_bill_date: todayIST,
      p_customer_id: createdCustomerId,
      p_payment_mode: 'udhaar',
      p_notes: 'Partner Udhaar Bill Test',
      p_items: [
        { product_id: null, product_name: 'Udhaar Cable', unit: 'Meter', quantity: 10, unit_price: 100 },
      ],
    });

    assert(
      !udhaarBillErr && !!udhaarBillId,
      'Partner creates Udhaar bill with ledger debit via rpc_create_bill',
      udhaarBillErr ? udhaarBillErr.message : `Udhaar Bill ID: ${udhaarBillId}`
    );
    createdUdhaarBillId = udhaarBillId;

    // -------------------------------------------------------------
    // TEST 6: BILL SEARCH & CANCELLATION AS PARTNER
    // -------------------------------------------------------------
    console.log('\n--- 6. Testing Sales Register & Bill Cancellation as Partner ---');
    const { data: foundBills, error: searchErr } = await partnerClient
      .from('bills')
      .select('id, bill_number, total_amount, payment_mode, status')
      .eq('id', createdCashBillId);

    assert(
      !searchErr && foundBills?.length === 1,
      'Partner queries Sales Register and finds created cash bill',
      `Found bill: ${foundBills?.[0]?.bill_number}`
    );

    // Cancel Cash Bill
    const { data: cancelResult, error: cancelErr } = await partnerClient.rpc('rpc_cancel_bill', {
      p_bill_id: createdCashBillId,
      p_cancellation_reason: 'Partner Customer return test',
    });

    assert(
      !cancelErr,
      'Partner cancels bill via rpc_cancel_bill',
      cancelErr ? cancelErr.message : `Result: ${JSON.stringify(cancelResult)}`
    );

    // Verify cancellation audit log
    const { data: auditLog, error: auditErr } = await partnerClient
      .from('bill_audit_logs')
      .select('*')
      .eq('bill_id', createdCashBillId);

    assert(
      !auditErr && auditLog?.length === 1 && auditLog[0].action.toUpperCase() === 'CANCEL',
      'Bill cancellation audit log is persisted',
      `Audit reason: ${auditLog?.[0]?.reason}, action: ${auditLog?.[0]?.action}`
    );

    // -------------------------------------------------------------
    // TEST 7: KHATA COLLECTIONS & REVERSAL AS PARTNER
    // -------------------------------------------------------------
    console.log('\n--- 7. Testing Khata Collection & Reversal as Partner ---');

    // Record Partial Collection
    const { data: collId, error: collErr } = await partnerClient.rpc('rpc_record_collection', {
      p_customer_id: createdCustomerId,
      p_amount: 400,
      p_payment_mode: 'cash',
      p_collection_date: todayIST,
      p_notes: 'Partner partial payment 400',
    });

    assert(
      !collErr && !!collId,
      'Partner records partial Khata collection via rpc_record_collection',
      collErr ? collErr.message : `Collection Ledger ID: ${collId}`
    );

    // Record Reverse Collection
    const { data: revResult, error: revErr } = await partnerClient.rpc('rpc_reverse_collection', {
      p_target_ledger_id: collId,
      p_reversal_reason: 'Partner Cheque bounced or entered wrong',
    });

    assert(
      !revErr,
      'Partner reverses collection via rpc_reverse_collection',
      revErr ? revErr.message : `Reversal Result: ${JSON.stringify(revResult)}`
    );

    // -------------------------------------------------------------
    // TEST 8: SHOP SETTINGS UPDATE AS PARTNER
    // -------------------------------------------------------------
    console.log('\n--- 8. Testing Shared Shop Settings Update as Partner ---');
    const newFooterMsg = 'Test footer updated by partner on ' + Date.now();
    const { data: updatedSettings, error: settErr } = await partnerClient
      .from('shop_settings')
      .update({ receipt_footer_message: newFooterMsg })
      .eq('id', 1)
      .select()
      .single();

    assert(
      !settErr && updatedSettings?.receipt_footer_message === newFooterMsg,
      'Partner successfully updates shared shop settings',
      settErr ? settErr.message : `Footer: ${updatedSettings?.receipt_footer_message}`
    );

    // -------------------------------------------------------------
    // TEST 9: SIMULATE PAGE REFRESH & PERSISTENCE VERIFICATION
    // -------------------------------------------------------------
    console.log('\n--- 9. Testing Persistence Across Fresh Session (Simulated Page Refresh) ---');
    // Fresh client instance
    const freshClient = createClient(supabaseUrl, supabaseAnonKey);
    await freshClient.auth.signInWithPassword({
      email: partnerEmail,
      password: partnerPassword,
    });

    const { data: reloadedCust } = await freshClient
      .from('customers')
      .select('*')
      .eq('id', createdCustomerId)
      .single();

    assert(
      reloadedCust?.name === 'Sharma Electronics Partner Test',
      'Created customer persists across fresh session',
      `Persisted customer name: ${reloadedCust?.name}`
    );

    const { data: reloadedProd } = await freshClient
      .from('products')
      .select('*')
      .eq('id', createdProductId)
      .single();

    assert(
      reloadedProd?.name === prodName,
      'Created product persists across fresh session',
      `Persisted product: ${reloadedProd?.name}`
    );

    const { data: reloadedBill } = await freshClient
      .from('bills')
      .select('*')
      .eq('id', createdUdhaarBillId)
      .single();

    assert(
      reloadedBill?.payment_mode === 'udhaar' && Number(reloadedBill?.total_amount) === 1000,
      'Created Udhaar bill persists with correct amounts',
      `Bill: ${reloadedBill?.bill_number}, Amount: ₹${reloadedBill?.total_amount}`
    );

    const { data: reloadedSettings } = await freshClient
      .from('shop_settings')
      .select('*')
      .eq('id', 1)
      .single();

    assert(
      reloadedSettings?.receipt_footer_message === newFooterMsg,
      'Updated shop settings persist across fresh session',
      `Persisted footer: ${reloadedSettings?.receipt_footer_message}`
    );

    // -------------------------------------------------------------
    // TEST 10: USER MANAGEMENT ACCESS CONTROL (ADMIN-ONLY)
    // -------------------------------------------------------------
    console.log('\n--- 10. Testing Security Guard: User Management Blocked for Partner ---');
    // Attempt to update a profile as partner (should be rejected by RLS profiles_admin_update)
    const { error: illicitUpdateErr } = await partnerClient
      .from('profiles')
      .update({ role: 'admin' })
      .eq('id', partnerId);

    assert(
      !!illicitUpdateErr,
      'Partner is blocked from self-promoting to admin via profiles UPDATE RLS',
      illicitUpdateErr ? `Blocked: ${illicitUpdateErr.message}` : 'Unblocked (Security violation!)'
    );

  } catch (err: any) {
    console.error('Test execution caught unexpected exception:', err);
    failed++;
  }

  console.log('\n============================================================');
  console.log(`   TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('============================================================\n');

  return { passed, failed };
}

// Auto-run if executed directly via node
if (process.argv[1] && process.argv[1].endsWith('partnerEndToEndVerification.test.ts')) {
  runEndToEndVerification().then(({ failed }) => {
    if (failed > 0) process.exit(1);
  });
}
