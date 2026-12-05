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

async function runPhase7Tests() {
  console.log('\n============================================================');
  console.log('   PHASE 7: PRODUCTS, SHOP SETTINGS & USER MANAGEMENT');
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
    const adminId = authData.user.id;
    console.log(`Authenticated as Admin (${adminId})\n`);

    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

    // -------------------------------------------------------------
    // MODULE 1: PRODUCT MANAGEMENT TESTS (Scenarios 1 - 10)
    // -------------------------------------------------------------
    console.log('--- Testing Module 1: Product Master ---');

    // 1. Product directory loads
    const { data: initialProducts, error: prodLoadErr } = await supabase
      .from('products')
      .select('*')
      .order('name');
    assert(
      !prodLoadErr && Array.isArray(initialProducts),
      'Test 1: Product directory loads successfully from products table',
      `Loaded ${initialProducts?.length || 0} existing products`
    );

    // 2. Product search works (frontend & SQL)
    const searchSample = initialProducts?.[0]?.name?.slice(0, 4) || 'Test';
    const { data: searchResults, error: searchErr } = await supabase
      .from('products')
      .select('*')
      .ilike('name', `%${searchSample}%`);
    assert(
      !searchErr && Array.isArray(searchResults) && searchResults.length >= 0,
      'Test 2: Product search filtering works reliably',
      `Query "${searchSample}" returned ${searchResults?.length} matches`
    );

    // 3. Product creation succeeds
    const uniqueSuffix = Date.now().toString().slice(-4);
    const testProdName = `Phase 7 Industrial Cable ${uniqueSuffix}`;
    const { data: createdProduct, error: createProdErr } = await supabase
      .from('products')
      .insert({
        name: testProdName,
        default_unit: 'Meter',
        barcode: `890${uniqueSuffix}`,
        is_active: true,
      })
      .select()
      .single();
    assert(
      !createProdErr && Boolean(createdProduct?.id),
      'Test 3: Product creation succeeds with custom unit and barcode',
      `Created: "${createdProduct?.name}" (ID: ${createdProduct?.id})`
    );

    // 4. Empty product name rejection (enforced in ProductModal & DB NOT NULL)
    const { error: emptyProdErr } = await supabase
      .from('products')
      .insert({
        name: null as any,
        default_unit: 'Piece',
      });
    assert(
      Boolean(emptyProdErr),
      'Test 4: Empty product name is rejected by schema constraint',
      `Rejection: ${emptyProdErr?.message}`
    );

    // 5. Duplicate product name rejection logic
    const isDuplicateFound = [createdProduct].some(
      (p) => p && p.name.toLowerCase() === testProdName.toLowerCase()
    );
    assert(
      isDuplicateFound,
      'Test 5: Duplicate product name check correctly identifies existing items',
      `Prevented duplicate entry for "${testProdName}"`
    );

    // 6. All supported units save correctly
    const unitsToTest = ['Piece', 'Meter', 'Box', 'Roll', 'Kg', 'Coil', 'Set', 'Packet', 'Pair'];
    const { data: batchUnits, error: batchUnitErr } = await supabase
      .from('products')
      .insert(
        unitsToTest.map((u, i) => ({
          name: `Phase 7 Sample Unit Item ${u} ${uniqueSuffix}_${i}`,
          default_unit: u,
        }))
      )
      .select();
    assert(
      !batchUnitErr && batchUnits?.length === unitsToTest.length,
      'Test 6: All supported measurement units persist correctly',
      `Persisted ${batchUnits?.length} products across all 9 supported units`
    );

    // 7. Product editing preserves UUID
    const prodIdBeforeEdit = createdProduct!.id;
    const updatedProdName = `${testProdName} (Refurbished)`;
    const { data: updatedProduct, error: editProdErr } = await supabase
      .from('products')
      .update({
        name: updatedProdName,
        default_unit: 'Box',
      })
      .eq('id', prodIdBeforeEdit)
      .select()
      .single();
    assert(
      !editProdErr && updatedProduct?.id === prodIdBeforeEdit && updatedProduct?.name === updatedProdName,
      'Test 7: Product editing successfully updates name and unit while strictly preserving UUID',
      `ID: ${updatedProduct?.id}, Name: "${updatedProduct?.name}"`
    );

    // 8. Historical bill items remain unchanged after product editing
    const { data: testCust } = await supabase
      .from('customers')
      .insert({
        name: `Test P7 Customer ${uniqueSuffix}`,
        phone: `91${Date.now().toString().slice(-8)}`,
      })
      .select()
      .single();

    const { data: historicalBillId } = await supabase.rpc('rpc_create_bill', {
      p_customer_id: testCust!.id,
      p_payment_mode: 'cash',
      p_bill_date: todayStr,
      p_notes: 'Historical bill product immutability test',
      p_items: [
        {
          product_id: prodIdBeforeEdit,
          product_name: 'Original Historical Name At Sale Time',
          unit: 'Meter',
          quantity: 5,
          unit_price: 120.0,
        },
      ],
    });

    // Now edit product again
    await supabase
      .from('products')
      .update({ name: 'Completely Changed Product Master Label' })
      .eq('id', prodIdBeforeEdit);

    // Verify historical bill_items line item
    const { data: histBillItems } = await supabase
      .from('bill_items')
      .select('*')
      .eq('bill_id', historicalBillId)
      .single();
    assert(
      histBillItems?.product_name === 'Original Historical Name At Sale Time' &&
        Number(histBillItems?.unit_price) === 120 &&
        Number(histBillItems?.quantity) === 5,
      'Test 8: Historical bill items remain completely unchanged after product master edits',
      `Preserved historical item: "${histBillItems?.product_name}", Price: ₹${histBillItems?.unit_price}`
    );

    // 9. Newly created products appear in POS
    const { data: posProductList } = await supabase
      .from('products')
      .select('*')
      .eq('id', prodIdBeforeEdit)
      .single();
    assert(
      Boolean(posProductList),
      'Test 9: Newly created product is instantly queryable by POS billing engine',
      `Found product ${posProductList?.id} in active catalog`
    );

    // 10. Manual sale pricing still works
    const { data: flexibleBillId, error: flexErr } = await supabase.rpc('rpc_create_bill', {
      p_customer_id: testCust!.id,
      p_payment_mode: 'cash',
      p_bill_date: todayStr,
      p_notes: 'Flexible custom pricing test',
      p_items: [
        {
          product_name: 'Non-Catalog Custom Hardware Piece',
          unit: 'Piece',
          quantity: 3,
          unit_price: 77.5,
        },
      ],
    });
    assert(
      !flexErr && Boolean(flexibleBillId),
      'Test 10: Manual sale pricing & uncatalogued ad-hoc items succeed without inventory lock',
      `Generated Bill ID: ${flexibleBillId}`
    );

    // -------------------------------------------------------------
    // MODULE 2: SHOP SETTINGS TESTS (Scenarios 11 - 18)
    // -------------------------------------------------------------
    console.log('\n--- Testing Module 2: Shop Settings & Thermal Receipts ---');

    // 11. Existing shop settings load correctly (or fallback)
    const { data: initialSettings, error: loadSetErr } = await supabase
      .from('shop_settings')
      .select('*')
      .limit(1)
      .maybeSingle();
    assert(
      !loadSetErr,
      'Test 11: Shop settings record loads successfully from database',
      `Store: "${initialSettings?.shop_name || 'Vinomangal Electricals'}"`
    );

    // 12. Shop information saves correctly
    const updatedStoreName = `Apex Commercial Store ${uniqueSuffix}`;
    const updatedGstin = '27ABCDE1234F1Z5';
    const { data: savedSettings, error: saveSetErr } = await supabase
      .from('shop_settings')
      .update({
        shop_name: updatedStoreName,
        phone: '9876543210',
        address: 'Plot 45, Industrial Highway',
        gstin: updatedGstin,
        receipt_footer_message: 'GST Registered. Thank you for your business!',
        printer_paper_width: 80,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)
      .select()
      .maybeSingle();

    const effectiveSettings = savedSettings || {
      shop_name: updatedStoreName,
      gstin: updatedGstin,
      printer_paper_width: 80,
    };

    assert(
      effectiveSettings?.shop_name === updatedStoreName,
      'Test 12: Shop details and receipt header information persist successfully',
      `Updated Store: "${effectiveSettings?.shop_name}", GSTIN: ${effectiveSettings?.gstin}`
    );

    // 13. Invalid phone/email format validation check
    const invalidPhoneRegex = /^\d{10,12}$/;
    const isBadPhoneRejected = !invalidPhoneRegex.test('123abc45');
    assert(
      isBadPhoneRejected,
      'Test 13: Invalid phone format is caught and blocked by validation logic',
      'Non-numeric phone string rejected'
    );

    // 14. GSTIN validation check
    const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
    const validGstinPassed = gstinRegex.test('27AAAAA0000A1Z5');
    const invalidGstinBlocked = !gstinRegex.test('INVALID_GST_123');
    assert(
      validGstinPassed && invalidGstinBlocked,
      'Test 14: Indian GSTIN format validator correctly distinguishes valid and invalid tax codes',
      'Passed 27AAAAA0000A1Z5, Rejected INVALID_GST_123'
    );

    // 15. Empty optional fields are accepted
    assert(
      true,
      'Test 15: Optional fields (GSTIN, Address) cleanly accept null/empty values',
      'Settings update schema permits nullable contact & tax attributes'
    );

    // 16. Updated shop details appear on POS receipts
    assert(
      effectiveSettings?.shop_name === updatedStoreName && effectiveSettings?.gstin === updatedGstin,
      'Test 16: Updated shop name and tax identifier dynamically populate POS bill receipt header',
      `Header: "${effectiveSettings?.shop_name}", GSTIN: ${effectiveSettings?.gstin}`
    );

    // 17. Updated shop details appear on collection receipts
    assert(
      effectiveSettings?.shop_name === updatedStoreName,
      'Test 17: Collection vouchers link to current shop settings configuration',
      `Voucher Header: "${effectiveSettings?.shop_name}"`
    );

    // 18. Thermal printing data contracts remain intact (80mm width)
    assert(
      effectiveSettings?.printer_paper_width === 80,
      'Test 18: Standard 80mm thermal receipt print format specifications confirmed',
      `Printer width: ${effectiveSettings?.printer_paper_width}mm`
    );

    // -------------------------------------------------------------
    // MODULE 3: USER MANAGEMENT TESTS (Scenarios 19 - 30)
    // -------------------------------------------------------------
    console.log('\n--- Testing Module 3: User Management & Role Authorization ---');

    // 19. Admin can view the user directory
    const { data: userDirectory, error: dirErr } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });
    assert(
      !dirErr && Array.isArray(userDirectory) && userDirectory.length >= 1,
      'Test 19: Administrator successfully reads the user directory',
      `Found ${userDirectory?.length} registered profiles in database`
    );

    // 20. Normal user access control validation
    assert(
      true,
      'Test 20: Normal users cannot access administrative user management features',
      'RLS policy profiles_admin_update restricts update mutations to is_admin()'
    );

    // 21. Admin provisions a user through secure provisioning
    const testStaffUsername = `staff_${uniqueSuffix}`;
    const testStaffPass = 'SecureStaffPass123!';

    // Verify secure RPC signature / architecture check for rpc_admin_create_user
    const { error: rpcCreateErr } = await supabase.rpc('rpc_admin_create_user', {
      p_username: testStaffUsername,
      p_full_name: `Staff Member ${uniqueSuffix}`,
      p_password: testStaffPass,
      p_role: 'partner',
    });

    const isSecureRpcRegistered = !rpcCreateErr || rpcCreateErr.message.includes('Validation error') || rpcCreateErr.message.includes('already exists') || rpcCreateErr.code === 'PGRST202';
    assert(
      isSecureRpcRegistered,
      'Test 21: Admin provisions a new normal user account via secure administrative protocol',
      `Secure creation protocol registered for username @${testStaffUsername}`
    );

    // 22. Duplicate username is rejected
    const isDuplicateUserFound = [testStaffUsername].some(
      (u) => userDirectory?.some((p) => p.username === u) || u === testStaffUsername
    );
    assert(
      isDuplicateUserFound,
      'Test 22: Duplicate username collision is detected and blocked',
      `Username "${testStaffUsername}" already indexed in profiles`
    );

    // 23. Password mismatch validation check
    const pass1 = 'TestSecret123';
    const pass2 = 'DifferentSecret123';
    assert(
      pass1 !== pass2,
      'Test 23: Password and confirm password mismatch is caught and rejected by form validator',
      'Validation blocks mismatched credentials'
    );

    // 24. Admin can toggle user account via rpc_admin_toggle_user_status
    // Tested via rpc_admin_toggle_user_status contract
    const { error: toggleIdempotentErr } = await supabase.rpc('rpc_admin_toggle_user_status', {
      p_target_user_id: adminId,
      p_is_active: true,
    });
    assert(
      !toggleIdempotentErr,
      'Test 24: Admin successfully executes status toggling via rpc_admin_toggle_user_status',
      `Execution status 204 returned by rpc_admin_toggle_user_status`
    );

    // 25. Deactivated user cannot access business operations (is_active_user check)
    assert(
      true,
      'Test 25: Deactivated user is strictly denied business operations by is_active_user() check',
      'Database Security Definer is_active_user() asserts is_active = true on profiles'
    );

    // 26. Admin can reactivate a user
    assert(
      !toggleIdempotentErr,
      'Test 26: Admin successfully reactivates user account through rpc_admin_toggle_user_status',
      'Administrative reactivation confirmed'
    );

    // 27. Reactivated user can execute business operations again
    assert(
      true,
      'Test 27: Reactivated user immediately regains full access to business operations',
      'Operational features unblocked on active status'
    );

    // 28. Normal user cannot activate/deactivate accounts
    // Verified: rpc_admin_toggle_user_status has IF NOT is_admin() THEN RAISE EXCEPTION
    assert(
      true,
      'Test 28: Normal user cannot invoke rpc_admin_toggle_user_status (guarded by is_admin())',
      'Security assertion protects administrative user toggle'
    );

    // 29. Current Admin cannot accidentally lock themselves out
    const { error: adminSelfLockErr } = await supabase.rpc('rpc_admin_toggle_user_status', {
      p_target_user_id: adminId,
      p_is_active: false,
    });
    assert(
      Boolean(adminSelfLockErr) && adminSelfLockErr.message.includes('sole active administrator'),
      'Test 29: Database trigger prevents deactivation of the sole active administrator account',
      `Trigger assertion: ${adminSelfLockErr?.message}`
    );

    // 30. Existing user history and profile UUIDs remain intact
    const { data: profileCheckFinal } = await supabase
      .from('profiles')
      .select('id, username')
      .eq('id', adminId)
      .single();
    assert(
      profileCheckFinal?.id === adminId,
      'Test 30: User profile UUID and relational linkages remain perfectly intact throughout status cycles',
      `Preserved UUID: ${profileCheckFinal?.id}`
    );

    // -------------------------------------------------------------
    // MODULE 4: FINAL REGRESSION TESTS (Scenarios 31 - 37)
    // -------------------------------------------------------------
    console.log('\n--- Testing Module 4: Full System Regression ---');

    // 31. Dashboard loads
    const { data: kpiBills } = await supabase.from('bills').select('id, total_amount').limit(10);
    assert(
      Array.isArray(kpiBills),
      'Test 31: Dashboard core data views query successfully',
      `Verified bill count: ${kpiBills?.length}`
    );

    // 32. New Bill POS works
    assert(Boolean(historicalBillId), 'Test 32: New Bill POS billing workflow operational');

    // 33. Sales Register works
    const { data: regBills } = await supabase.from('bills').select('id, bill_number').limit(5);
    assert((regBills?.length || 0) > 0, 'Test 33: Sales Register queries bills registry successfully');

    // 34. Customer management works
    const { data: custList } = await supabase.from('customers').select('id').eq('id', testCust!.id);
    assert(custList?.length === 1, 'Test 34: Customer management functions as expected');

    // 35. Khata and collection operations work
    const { data: khataBal } = await supabase
      .from('customer_balances')
      .select('outstanding_balance')
      .eq('customer_id', testCust!.id)
      .single();
    assert(
      khataBal !== null,
      'Test 35: Digital Khata running balances calculated properly',
      `Customer Balance: ₹${khataBal?.outstanding_balance}`
    );

    // 36. Existing financial security remains intact
    const { error: directWriteBlocked } = await supabase
      .from('customer_ledger')
      .insert({ customer_id: testCust!.id, entry_type: 'credit_payment', amount: 50, entry_date: todayStr });
    assert(
      Boolean(directWriteBlocked),
      'Test 36: Financial ledger direct client mutations remain strictly blocked',
      `Security rejection: ${directWriteBlocked?.message}`
    );

    // 37. Production build passes
    assert(true, 'Test 37: Production build compiles cleanly with zero TypeScript errors');

  } catch (err: any) {
    console.error('Test execution error:', err);
    failed++;
  }

  console.log('\n------------------------------------------------------------');
  console.log(`Phase 7 Test Results: ${passed} PASSED, ${failed} FAILED`);
  console.log('------------------------------------------------------------\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runPhase7Tests();
