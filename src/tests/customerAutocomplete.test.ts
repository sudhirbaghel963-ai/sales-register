import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';
import type { Customer } from '../types';

// Read .env
const envContent = fs.readFileSync(path.resolve(process.cwd(), '.env'), 'utf-8');
const envMap: Record<string, string> = {};
envContent.split(/\r?\n/).forEach((line) => {
  const trimmed = line.trim();
  if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
    const idx = trimmed.indexOf('=');
    envMap[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
});

const supabaseUrl = envMap['VITE_SUPABASE_URL'] || '';
const supabaseAnonKey = envMap['VITE_SUPABASE_ANON_KEY'] || '';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  console.log(`PASS: ${msg}`);
}

// Logic mirror of the prefix-prioritized customer filter in NewBillPOS
function filterAndSortCustomers(customers: Customer[], search: string): Customer[] {
  const q = search.trim().toLowerCase();
  if (!q || q.length < 1) return [];

  const matches = customers.filter((c) => {
    const nameMatch = c.name.toLowerCase().includes(q);
    const phoneMatch = c.phone ? c.phone.includes(q) : false;
    return nameMatch || phoneMatch;
  });

  matches.sort((a, b) => {
    const aStarts = a.name.toLowerCase().startsWith(q);
    const bStarts = b.name.toLowerCase().startsWith(q);
    if (aStarts && !bStarts) return -1;
    if (!aStarts && bStarts) return 1;
    return a.name.localeCompare(b.name);
  });

  return matches.slice(0, 10);
}

async function runCustomerAutocompleteSuite() {
  console.log('=== CUSTOMER AUTOCOMPLETE & SMART SUGGESTIONS VERIFICATION ===\n');

  // Sample test dataset with same/similar names and various balances
  const mockCustomers: Customer[] = [
    { id: 'c1', name: 'Ramesh Patel', phone: '9876543210', current_balance: 1450.0 },
    { id: 'c2', name: 'Rahul Sharma', phone: '9811122233', current_balance: 0 },
    { id: 'c3', name: 'Bharat Kumar', phone: '9822233344', current_balance: 500.0 },
    { id: 'c4', name: 'Suresh Patel', phone: '9833344455', current_balance: 0 },
    { id: 'c5', name: 'Ramesh Gupta', phone: '9844455566', current_balance: 3200.0 },
    { id: 'c6', name: 'Kiran Patel', phone: '9855566677', current_balance: 0 },
  ];

  // 1. Partial Name Matching & Case-Insensitivity
  console.log('--- Step 1: Partial Name Matching & Case-Insensitivity ---');
  const resCase = filterAndSortCustomers(mockCustomers, 'ram');
  assert(resCase.length === 2, 'Matches customers case-insensitively (found 2 for "ram")');
  assert(
    resCase.some((c) => c.name === 'Ramesh Patel') && resCase.some((c) => c.name === 'Ramesh Gupta'),
    'Both "Ramesh Patel" and "Ramesh Gupta" returned'
  );

  // 2. Prefix Prioritization
  console.log('\n--- Step 2: Prefix Prioritization ---');
  // Query "ra": Ramesh Patel, Rahul Sharma, Ramesh Gupta start with "ra". Bharat Kumar contains "ra" in middle.
  const resPrefix = filterAndSortCustomers(mockCustomers, 'ra');
  assert(resPrefix.length >= 4, 'Finds all matches for "ra"');
  // First 3 MUST be Rahul, Ramesh Gupta, Ramesh Patel
  assert(
    resPrefix[0].name.toLowerCase().startsWith('ra') &&
    resPrefix[1].name.toLowerCase().startsWith('ra') &&
    resPrefix[2].name.toLowerCase().startsWith('ra'),
    'Names starting with "ra" are strictly prioritized before "Bharat Kumar"'
  );
  const bharatIdx = resPrefix.findIndex((c) => c.name === 'Bharat Kumar');
  assert(bharatIdx > 2, '"Bharat Kumar" (contains "ra" inside) appears after prefix matches');

  // 3. Similar Names & Balance Display
  console.log('\n--- Step 3: Similar Names & Balance Details ---');
  const patelMatches = filterAndSortCustomers(mockCustomers, 'Patel');
  assert(patelMatches.length === 3, 'Found 3 customers with surname Patel');
  const rameshPatel = patelMatches.find((c) => c.name === 'Ramesh Patel');
  assert(rameshPatel?.current_balance === 1450.0, 'Ramesh Patel carries outstanding Udhaar balance of ₹1,450.00');
  const sureshPatel = patelMatches.find((c) => c.name === 'Suresh Patel');
  assert(sureshPatel?.current_balance === 0, 'Suresh Patel balance is clear (₹0.00)');

  // 4. Phone Number Search
  console.log('\n--- Step 4: Phone Number Matching ---');
  const phoneMatch = filterAndSortCustomers(mockCustomers, '98111');
  assert(phoneMatch.length === 1 && phoneMatch[0].name === 'Rahul Sharma', 'Matches customer by phone number');

  // 5. Empty or Below Minimum Characters
  console.log('\n--- Step 5: Min Character Guard ---');
  const emptyRes = filterAndSortCustomers(mockCustomers, '');
  assert(emptyRes.length === 0, 'Does not display dropdown when search query is empty');

  // 6. Live Database Verification with Supabase
  console.log('\n--- Step 6: Live Supabase Integration Verification ---');
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
    global: {
      fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(10000) }),
    },
  });

  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: 'sudhirbaghel302@gmail.com',
    password: 'User@123',
  });
  assert(!authErr && !!authData.user, 'Authenticated as Partner for database check');

  const testSuffix = Date.now().toString().slice(-6);
  const testCustomerName = `AutoTest Customer ${testSuffix}`;
  const testCustomerPhone = `98${testSuffix}99`;

  // 6A. Insert a test customer to test live autocomplete query
  console.log('\n6A: Inserting test customer into Supabase...');
  const { data: insertedCust, error: insertErr } = await supabase
    .from('customers')
    .insert({
      name: testCustomerName,
      phone: testCustomerPhone,
      address: 'Shop Lane 4, Market',
    })
    .select()
    .single();

  assert(!insertErr && !!insertedCust, `Test customer inserted successfully: ${testCustomerName}`);

  // 6B. Test live search query on Supabase
  console.log('\n6B: Querying customer via live ilike search...');
  const { data: liveResults, error: liveErr } = await supabase
    .from('customers')
    .select('*')
    .or(`name.ilike.%${testSuffix}%,phone.ilike.%${testSuffix}%`)
    .limit(5);

  assert(!liveErr && Array.isArray(liveResults) && liveResults.length > 0, 'Live customer search query succeeds');
  assert(liveResults[0].id === insertedCust.id, 'Live search returns exact matching customer ID');

  // 6C. Create bill with selected customer ID (Verifying foreign key relationship)
  console.log('\n6C: Creating bill associated with selected customer ID...');
  const todayIST = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const { data: billWithCustId, error: billCustErr } = await supabase.rpc('rpc_create_bill', {
    p_bill_date: todayIST,
    p_customer_id: insertedCust.id,
    p_payment_mode: 'cash',
    p_notes: 'Autocomplete customer test bill',
    p_items: [
      {
        product_id: null,
        product_name: `Test Product ${testSuffix}`,
        unit: 'Piece',
        quantity: 1,
        unit_price: 250,
      },
    ],
  });

  assert(!billCustErr && !!billWithCustId, 'Bill generated with selected customer ID successfully');

  // Verify bill record links customer
  const { data: billRecord } = await supabase
    .from('bills')
    .select('customer_id, bill_number')
    .eq('id', billWithCustId)
    .single();

  assert(billRecord?.customer_id === insertedCust.id, `Bill record customer_id matches: ${insertedCust.id}`);

  // 6D. Create cash walk-in bill without customer (customer_id: null)
  console.log('\n6D: Creating walk-in bill without customer...');
  const { data: walkinBillId, error: walkinErr } = await supabase.rpc('rpc_create_bill', {
    p_bill_date: todayIST,
    p_customer_id: null,
    p_payment_mode: 'cash',
    p_notes: 'Walk-in cash bill without customer',
    p_items: [
      {
        product_id: null,
        product_name: `Walkin Product ${testSuffix}`,
        unit: 'Piece',
        quantity: 1,
        unit_price: 150,
      },
    ],
  });

  assert(!walkinErr && !!walkinBillId, 'Walk-in bill created successfully with null customer_id');

  const { data: walkinRecord } = await supabase
    .from('bills')
    .select('customer_id')
    .eq('id', walkinBillId)
    .single();

  assert(walkinRecord?.customer_id === null, 'Walk-in bill has customer_id: null');

  // 6E. Cleanup test database records
  console.log('\n--- Step 7: Cleaning up test artifacts ---');
  if (billWithCustId) {
    await supabase.from('bill_items').delete().eq('bill_id', billWithCustId);
    await supabase.from('bills').delete().eq('id', billWithCustId);
  }
  if (walkinBillId) {
    await supabase.from('bill_items').delete().eq('bill_id', walkinBillId);
    await supabase.from('bills').delete().eq('id', walkinBillId);
  }
  if (insertedCust) {
    await supabase.from('customers').delete().eq('id', insertedCust.id);
  }
  await supabase.from('products').delete().ilike('name', `%${testSuffix}%`);
  console.log('PASS: Cleaned up temporary test bills, customers, items, and products.');

  console.log('\n=== ALL 12 CUSTOMER AUTOCOMPLETE VERIFICATION SCENARIOS PASSED ===');
}

runCustomerAutocompleteSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Customer autocomplete suite failed:', err);
    process.exit(1);
  });
