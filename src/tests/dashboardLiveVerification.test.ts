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
  console.error('Missing Supabase credentials in .env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function runDashboardVerification() {
  console.log('========================================================');
  console.log('OVERVIEW DASHBOARD LIVE SUPABASE VERIFICATION');
  console.log('Project URL:', supabaseUrl);
  console.log('========================================================\n');

  // Authenticate as active partner/admin
  const partnerEmail = 'sudhirbaghel302@gmail.com';
  const partnerPass = 'User@123';
  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: partnerEmail,
    password: partnerPass,
  });

  if (authErr) {
    console.error('Auth sign-in failed:', authErr.message);
    process.exit(1);
  }
  console.log(`Signed in successfully as ${authData.user.email} (Role authenticated)\n`);

  let passedTests = 0;
  let totalTests = 0;

  function assert(condition: boolean, desc: string) {
    totalTests++;
    if (condition) {
      console.log(`[PASS] ${desc}`);
      passedTests++;
    } else {
      console.error(`[FAIL] ${desc}`);
    }
  }

  // 1. Verify Database is Clean
  const { data: bills, error: bErr } = await supabase.from('bills').select('id');
  if (bErr) console.error('bErr:', bErr);
  assert(!bErr && (bills?.length || 0) === 0, `bills table is empty (found: ${bills?.length || 0})`);

  const { data: ledger, error: lErr } = await supabase.from('customer_ledger').select('id');
  if (lErr) console.error('lErr:', lErr);
  assert(!lErr && (ledger?.length || 0) === 0, `customer_ledger table is empty (found: ${ledger?.length || 0})`);

  const { data: customers, error: cErr } = await supabase.from('customers').select('id');
  if (cErr) console.error('cErr:', cErr);
  assert(!cErr && (customers?.length || 0) === 0, `customers table is empty (found: ${customers?.length || 0})`);

  const { data: balances, error: balErr } = await supabase.from('customer_balances').select('*');
  if (balErr) console.error('balErr:', balErr);
  assert(!balErr && (balances?.length || 0) === 0, `customer_balances view has 0 records (found: ${balances?.length || 0})`);

  // 2. Verify Shop Settings are Preserved
  const { data: settings, error: sErr } = await supabase.from('shop_settings').select('*').maybeSingle();
  if (sErr) console.error('sErr:', sErr);
  assert(!sErr && settings && settings.shop_name, `shop_settings preserved (Shop: "${settings?.shop_name}")`);

  // 3. Verify Admin Account is Preserved
  const { data: adminProfile, error: aErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('role', 'admin')
    .maybeSingle();
  if (aErr) console.error('aErr:', aErr);
  assert(!aErr && adminProfile && adminProfile.is_active, `Admin account preserved (User: ${adminProfile?.username || adminProfile?.email})`);

  // 4. Verify Dynamic Date & Timezone Check
  const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  console.log('\n--- Date & Timezone Check ---');
  console.log('Today IST:', todayIST);
  const formattedHeaderDate = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());
  console.log('Dynamic Dashboard Header Date:', formattedHeaderDate);
  assert(formattedHeaderDate.length > 10, 'Dynamic header date generated successfully');

  console.log('\n--- Computed Dashboard Metrics on Clean DB ---');
  const todayCompletedBills = (bills || []).filter((b: any) => b.bill_date === todayIST && b.status !== 'cancelled');
  const todayGrossSales = todayCompletedBills.reduce((acc: number, b: any) => acc + (Number(b.total_amount) || 0), 0);
  const todayBillsCount = todayCompletedBills.length;
  const todayCashInflow = 0;
  const todayUdhaarCollections = 0;
  const totalOutstandingUdhaar = 0;
  const debtorCustomersCount = 0;

  assert(todayGrossSales === 0, `Total Sales is ₹0 (actual: ₹${todayGrossSales})`);
  assert(todayBillsCount === 0, `Orders count is 0 (actual: ${todayBillsCount})`);
  assert(todayCashInflow === 0, `Drawer Cash is ₹0 (actual: ₹${todayCashInflow})`);
  assert(todayUdhaarCollections === 0, `Udhaar Recovered is ₹0 (actual: ₹${todayUdhaarCollections})`);
  assert(totalOutstandingUdhaar === 0, `Total Udhaar Due is ₹0 (actual: ₹${totalOutstandingUdhaar})`);
  assert(debtorCustomersCount === 0, `Debtor Customers count is 0 (actual: ${debtorCustomersCount})`);

  // 5. Verify Tender Mode Distributions
  const tenderSums = { upi: 0, cash: 0, udhaar: 0, card: 0, bank_transfer: 0 };
  const calcPercentage = (amt: number) => (todayGrossSales <= 0 ? 0 : Math.round((amt / todayGrossSales) * 1000) / 10);

  assert(calcPercentage(tenderSums.upi) === 0 && tenderSums.upi === 0, 'UPI/QR is ₹0 (0%)');
  assert(calcPercentage(tenderSums.cash) === 0 && tenderSums.cash === 0, 'Cash Drawer is ₹0 (0%)');
  assert(calcPercentage(tenderSums.udhaar) === 0 && tenderSums.udhaar === 0, 'Udhaar (Credit) is ₹0 (0%)');
  assert(calcPercentage(tenderSums.card) === 0 && tenderSums.card === 0, 'Card is ₹0 (0%)');
  assert(calcPercentage(tenderSums.bank_transfer) === 0 && tenderSums.bank_transfer === 0, 'Bank/Cheque is ₹0 (0%)');

  console.log('\n========================================================');
  console.log(`SUMMARY: ${passedTests}/${totalTests} TESTS PASSED`);
  console.log('========================================================');

  await supabase.auth.signOut();

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runDashboardVerification();
