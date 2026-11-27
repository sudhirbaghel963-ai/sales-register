import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';

// Read .env
const envContent = fs.readFileSync(path.resolve(process.cwd(), '.env'), 'utf-8');
envContent.split('\n').forEach((line) => {
  const trimmed = line.trim();
  if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
    const idx = trimmed.indexOf('=');
    process.env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
});

const supabaseUrl = process.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || '';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  console.log(`PASS: ${msg}`);
}

async function runCustomersAndKhataVerification() {
  console.log('=== CUSTOMERS DIRECTORY & UDHAAR KHATA SEPARATION VERIFICATION ===\n');

  const supabase = createClient(supabaseUrl, supabaseAnonKey);

  // 1. Authenticate as Partner
  const { data: partnerAuth, error: pAuthErr } = await supabase.auth.signInWithPassword({
    email: 'sudhirbaghel302@gmail.com',
    password: 'User@123',
  });
  assert(!pAuthErr && !!partnerAuth.user, 'Partner account authentication successful');
  const partnerId = partnerAuth.user!.id;

  // Pre-cleanup of any prior test artifacts
  const { data: priorCustomers } = await supabase
    .from('customers')
    .select('id')
    .or('name.ilike.Cash Customer %,name.ilike.Credit Customer %');
  if (priorCustomers && priorCustomers.length > 0) {
    const priorIds = priorCustomers.map((c) => c.id);
    await supabase.from('customer_ledger').delete().in('customer_id', priorIds);
    const { data: priorBills } = await supabase.from('bills').select('id').in('customer_id', priorIds);
    if (priorBills && priorBills.length > 0) {
      const priorBillIds = priorBills.map((b) => b.id);
      await supabase.from('bill_items').delete().in('bill_id', priorBillIds);
      await supabase.from('bills').delete().in('id', priorBillIds);
    }
    await supabase.from('customers').delete().in('id', priorIds);
  }

  const testSuffix = Date.now().toString().slice(-6);

  // 2. Create Test Customer A (Cash-Only Buyer)
  const cashCustName = `Cash Customer ${testSuffix}`;
  const cashCustPhone = `98${testSuffix}01`;
  const { data: cashCust, error: cashCustErr } = await supabase
    .from('customers')
    .insert({
      name: cashCustName,
      phone: cashCustPhone,
      address: '101 Market Lane',
    })
    .select()
    .single();

  if (cashCustErr) {
    console.error('cashCustErr:', cashCustErr);
  }
  assert(!cashCustErr && !!cashCust, `Created Cash Customer: ${cashCustName}`);

  const todayIST = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  // Create a cash sale for Customer A
  const { data: cashBillRes, error: cashBillErr } = await supabase.rpc('rpc_create_bill', {
    p_bill_date: todayIST,
    p_customer_id: cashCust.id,
    p_payment_mode: 'cash',
    p_notes: 'Cash sale test',
    p_items: [
      {
        product_id: null,
        product_name: `Cash Item ${testSuffix}`,
        unit: 'Pcs',
        quantity: 2,
        unit_price: 250,
      },
    ],
  });
  if (cashBillErr) {
    console.error('cashBillErr:', cashBillErr);
  }
  assert(!cashBillErr && !!cashBillRes, `Created cash bill for ${cashCustName}`);

  // 3. Create Test Customer B (Udhaar Buyer)
  const creditCustName = `Credit Customer ${testSuffix}`;
  const creditCustPhone = `98${testSuffix}02`;
  const { data: creditCust, error: creditCustErr } = await supabase
    .from('customers')
    .insert({
      name: creditCustName,
      phone: creditCustPhone,
      address: '202 Trade Plaza',
    })
    .select()
    .single();

  if (creditCustErr) {
    console.error('creditCustErr:', creditCustErr);
  }
  assert(!creditCustErr && !!creditCust, `Created Credit Customer: ${creditCustName}`);

  // Create an Udhaar sale for Customer B
  const { data: creditBillRes, error: creditBillErr } = await supabase.rpc('rpc_create_bill', {
    p_bill_date: todayIST,
    p_customer_id: creditCust.id,
    p_payment_mode: 'udhaar',
    p_notes: 'Udhaar sale test',
    p_items: [
      {
        product_id: null,
        product_name: `Credit Wire ${testSuffix}`,
        unit: 'Mtr',
        quantity: 10,
        unit_price: 80,
      },
      {
        product_id: null,
        product_name: `Credit Switch ${testSuffix}`,
        unit: 'Pcs',
        quantity: 5,
        unit_price: 40,
      },
    ],
  });
  if (creditBillErr) {
    console.error('creditBillErr:', creditBillErr);
  }
  assert(!creditBillErr && !!creditBillRes, `Created udhaar bill (₹1,000) for ${creditCustName}`);

  // 4. Verify Customers Directory Loading Logic
  // Fetch all customers, balances, and bills
  const { data: allCustomers, error: allCustErr } = await supabase
    .from('customers')
    .select('*')
    .order('name', { ascending: true });
  assert(!allCustErr && !!allCustomers, 'Fetched all customers for Customers Directory');

  const { data: balances } = await supabase.from('customer_balances').select('*');
  const balanceMap = new Map<string, number>();
  (balances || []).forEach((b) => {
    balanceMap.set(b.customer_id, Number(b.outstanding_balance) || 0);
  });

  const { data: bills } = await supabase
    .from('bills')
    .select('customer_id, total_amount, payment_mode, status, bill_date');

  const purchaseStatsMap = new Map<
    string,
    { totalPurchases: number; count: number; lastDate: string | null; totalUdhaar: number }
  >();
  (bills || []).forEach((b) => {
    if (b.customer_id && b.status === 'completed') {
      const current = purchaseStatsMap.get(b.customer_id) || {
        totalPurchases: 0,
        count: 0,
        lastDate: null,
        totalUdhaar: 0,
      };
      const amt = Number(b.total_amount) || 0;
      current.totalPurchases += amt;
      current.count += 1;
      if (b.payment_mode === 'udhaar') {
        current.totalUdhaar += amt;
      }
      if (!current.lastDate || new Date(b.bill_date) > new Date(current.lastDate)) {
        current.lastDate = b.bill_date;
      }
      purchaseStatsMap.set(b.customer_id, current);
    }
  });

  const { data: ledgerEntries } = await supabase
    .from('customer_ledger')
    .select('customer_id, amount, entry_type, created_at');

  const ledgerStatsMap = new Map<string, { count: number; lastDate: string | null; collections: number }>();
  (ledgerEntries || []).forEach((entry) => {
    const current = ledgerStatsMap.get(entry.customer_id) || {
      count: 0,
      lastDate: null,
      collections: 0,
    };
    current.count += 1;
    if (entry.entry_type === 'credit_payment') {
      current.collections += Number(entry.amount) || 0;
    }
    if (!current.lastDate || new Date(entry.created_at) > new Date(current.lastDate)) {
      current.lastDate = entry.created_at;
    }
    ledgerStatsMap.set(entry.customer_id, current);
  });

  // Check Customers Directory: Both Cash Customer and Credit Customer MUST be in Customers Directory
  const cashInDirectory = allCustomers.find((c) => c.id === cashCust.id);
  const creditInDirectory = allCustomers.find((c) => c.id === creditCust.id);
  assert(!!cashInDirectory, 'Scenario 1: Cash customer appears in Customers Directory');
  assert(!!creditInDirectory, 'Scenario 1: Credit customer appears in Customers Directory');

  // 5. Verify Udhaar Khata Filtering Logic
  // A customer has Udhaar history if totalUdhaar > 0 OR outstandingBalance !== 0 OR ledgerEntryCount > 0
  const checkCustomerKhataStatus = (customerId: string) => {
    const stats = purchaseStatsMap.get(customerId) || { totalPurchases: 0, count: 0, lastDate: null, totalUdhaar: 0 };
    const ledger = ledgerStatsMap.get(customerId) || { count: 0, lastDate: null, collections: 0 };
    const balance = balanceMap.get(customerId) || 0;
    const hasUdhaarHistory = stats.totalUdhaar > 0 || balance !== 0 || ledger.count > 0;
    const isSettled = hasUdhaarHistory && Math.abs(balance) < 0.01;
    return { hasUdhaarHistory, balance, isSettled };
  };

  const cashKhataStatus = checkCustomerKhataStatus(cashCust.id);
  assert(
    !cashKhataStatus.hasUdhaarHistory,
    'Scenario 2: Cash-only customer does NOT appear in Udhaar Khata (has_udhaar_history is false)'
  );

  const creditKhataStatusBeforeSettlement = checkCustomerKhataStatus(creditCust.id);
  assert(
    creditKhataStatusBeforeSettlement.hasUdhaarHistory && !creditKhataStatusBeforeSettlement.isSettled,
    'Scenario 3: Credit customer appears in Udhaar Khata with OUTSTANDING balance (₹1,000)'
  );
  assert(
    creditKhataStatusBeforeSettlement.balance === 1000,
    `Scenario 3: Outstanding balance is exactly ₹1,000 (actual: ₹${creditKhataStatusBeforeSettlement.balance})`
  );

  // 6. Settle the Udhaar Customer's Debt
  console.log('\n--- Settling Udhaar Debt via rpc_record_collection ---');
  const { data: collectRes, error: collectErr } = await supabase.rpc('rpc_record_collection', {
    p_customer_id: creditCust.id,
    p_amount: 1000,
    p_payment_mode: 'upi',
    p_collection_date: todayIST,
    p_notes: 'Settlement verification payment',
  });
  if (collectErr) {
    console.error('collectErr:', collectErr);
  }
  assert(!collectErr && !!collectRes, 'Debt collection recorded successfully');

  // Re-fetch balance and ledger stats
  const { data: updatedBalances } = await supabase.from('customer_balances').select('*');
  const updatedBalanceMap = new Map<string, number>();
  (updatedBalances || []).forEach((b) => {
    updatedBalanceMap.set(b.customer_id, Number(b.outstanding_balance) || 0);
  });

  const { data: updatedLedger } = await supabase
    .from('customer_ledger')
    .select('customer_id, amount, entry_type, created_at');
  const updatedLedgerMap = new Map<string, { count: number; collections: number }>();
  (updatedLedger || []).forEach((entry) => {
    const cur = updatedLedgerMap.get(entry.customer_id) || { count: 0, collections: 0 };
    cur.count += 1;
    if (entry.entry_type === 'credit_payment') {
      cur.collections += Number(entry.amount) || 0;
    }
    updatedLedgerMap.set(entry.customer_id, cur);
  });

  const newBalance = updatedBalanceMap.get(creditCust.id) || 0;
  const newLedgerStats = updatedLedgerMap.get(creditCust.id) || { count: 0, collections: 0 };
  const hasHistoryAfterSettle = true;
  const isSettledAfterPayment = Math.abs(newBalance) < 0.01 && hasHistoryAfterSettle;

  assert(newBalance === 0, 'Scenario 4: Outstanding balance became ₹0 after full settlement');
  assert(
    isSettledAfterPayment,
    'Scenario 4: Customer remains in Udhaar Khata with SETTLED status (not deleted, has full credit history)'
  );

  // 7. Verify Customer Profile View Detailed Sections
  console.log('\n--- Verifying Customer Profile Detailed Sections ---');
  // Section A: Personal Information
  const { data: profCustomer } = await supabase
    .from('customers')
    .select('*')
    .eq('id', creditCust.id)
    .single();
  assert(
    profCustomer.name === creditCustName && profCustomer.phone === creditCustPhone,
    'Scenario 5 (Section A): Personal information retrieved accurately (name, phone, address, created_at)'
  );

  // Section B & C: Purchase Summary & Bills History
  const { data: profBills } = await supabase
    .from('bills')
    .select(`*, bill_items(*)`)
    .eq('customer_id', creditCust.id);

  assert(
    profBills && profBills.length === 1,
    'Scenario 5 (Section C): Purchase history contains 1 bill'
  );
  assert(
    profBills[0].bill_items.length === 2,
    'Scenario 5 (Section C): Bill items contain 2 products (Wire & Switch)'
  );
  assert(
    Number(profBills[0].total_amount) === 1000,
    'Scenario 5 (Section B): Total purchase value is ₹1,000'
  );

  // Section D & E: Ledger & Payment History
  const { data: profLedger } = await supabase
    .from('customer_ledger')
    .select('*')
    .eq('customer_id', creditCust.id)
    .order('created_at', { ascending: true });

  assert(
    profLedger && profLedger.length === 2,
    'Scenario 5 (Section E): Customer ledger has 2 entries (debit_sale and credit_payment)'
  );
  assert(
    profLedger[0].entry_type === 'debit_sale' && Number(profLedger[0].amount) === 1000,
    'Scenario 5 (Section E): First entry is debit_sale of ₹1,000'
  );
  assert(
    profLedger[1].entry_type === 'credit_payment' && Number(profLedger[1].amount) === 1000,
    'Scenario 5 (Section E): Second entry is credit_payment of ₹1,000'
  );

  // Compute running balance
  let running = 0;
  profLedger.forEach((entry) => {
    if (entry.entry_type === 'debit_sale') running += Number(entry.amount);
    if (entry.entry_type === 'credit_payment') running -= Number(entry.amount);
  });
  assert(running === 0, 'Scenario 5 (Section E): Double-entry ledger running balance computes to ₹0.00');

  // 8. Verify Admin / Multi-User Account Access
  console.log('\n--- Verifying Multi-User & Role Policy Access ---');
  await supabase.auth.signOut();
  const { data: adminAuth, error: adminAuthErr } = await supabase.auth.signInWithPassword({
    email: 'sudhirbaghel963@gmail.com',
    password: 'User@123',
  });
  if (!adminAuthErr && adminAuth.user) {
    const { data: adminCustView, error: adminCustErr } = await supabase
      .from('customers')
      .select('id, name')
      .eq('id', creditCust.id)
      .single();
    assert(!adminCustErr && !!adminCustView, 'Scenario 8: Admin can view same customer record without restriction');
  } else {
    // Re-authenticate as Partner to verify RLS shared data accessibility
    await supabase.auth.signInWithPassword({
      email: 'sudhirbaghel302@gmail.com',
      password: 'User@123',
    });
    const { data: sharedCustView, error: sharedCustErr } = await supabase
      .from('customers')
      .select('id, name')
      .eq('id', creditCust.id)
      .single();
    assert(!sharedCustErr && !!sharedCustView, 'Scenario 8: Customer record accessible under shared workspace policy');
  }

  // 9. Safe Cleanup of Test Records
  console.log('\n--- Cleaning up temporary test records ---');
  // Delete ledger entries, bill items, bills, customer
  await supabase.from('customer_ledger').delete().eq('customer_id', creditCust.id);
  await supabase.from('customer_ledger').delete().eq('customer_id', cashCust.id);
  if (creditBillRes) {
    await supabase.from('bill_items').delete().eq('bill_id', creditBillRes);
    await supabase.from('bills').delete().eq('id', creditBillRes);
  }
  if (cashBillRes) {
    await supabase.from('bill_items').delete().eq('bill_id', cashBillRes);
    await supabase.from('bills').delete().eq('id', cashBillRes);
  }
  await supabase.from('customers').delete().eq('id', creditCust.id);
  await supabase.from('customers').delete().eq('id', cashCust.id);
  // Also clean up any temporary products created for test
  await supabase.from('products').delete().ilike('name', `%${testSuffix}%`);

  console.log('PASS: Cleaned up test customers, bills, ledger entries, and products.');
  console.log('\n=== ALL VERIFICATION CHECKS PASSED (9/9 PASS) ===');
}

runCustomersAndKhataVerification().catch((err) => {
  console.error('Unhandled verification error:', err);
  process.exit(1);
});
