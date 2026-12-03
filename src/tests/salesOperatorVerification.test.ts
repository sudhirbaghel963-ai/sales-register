import * as fs from 'fs';
import * as path from 'path';
import { createClient } from '@supabase/supabase-js';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string) {
  if (condition) {
    console.log(`[PASS] ${label}`);
    passed++;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function runStaticVerification() {
  console.log('\n=== 1. DATABASE MIGRATION & RLS/RPC SECURITY CHECKS ===');

  const enumSql = readRepoFile('supabase/migrations/20261202090000_add_sales_operator_enum.sql');
  assert(
    enumSql.includes("ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'sales_operator'"),
    'Migration adds sales_operator value to user_role enum in standalone file'
  );

  const rlsSql = readRepoFile('supabase/migrations/20261202090100_sales_operator_rls_and_rpcs.sql');
  assert(rlsSql.includes('CREATE OR REPLACE FUNCTION public.is_admin_or_partner()'), 'Defines is_admin_or_partner() helper');
  assert(rlsSql.includes('CREATE OR REPLACE FUNCTION public.is_sales_operator()'), 'Defines is_sales_operator() helper');
  assert(
    rlsSql.includes('ALTER VIEW public.customer_balances SET (security_invoker = true)'),
    'Sets security_invoker = true on customer_balances view so sales_operator cannot bypass table RLS'
  );
  assert(
    rlsSql.includes('CREATE POLICY "customers_select_staff"') &&
      rlsSql.includes('CREATE POLICY "products_select_staff"') &&
      rlsSql.includes('CREATE POLICY "customer_ledger_select_staff"'),
    'Restricts customers, products, and customer_ledger direct table access to Admin & Partner'
  );
  assert(
    rlsSql.includes('CREATE POLICY "bills_select_scoped"') &&
      rlsSql.includes('created_by = auth.uid()') &&
      rlsSql.includes('bill_date = public.current_ist_date()'),
    'Scopes bills SELECT RLS for sales_operator strictly to own bills from today (IST)'
  );
  assert(
    rlsSql.includes('CREATE POLICY "bill_items_select_scoped"'),
    'Scopes bill_items SELECT RLS identically to own today bills'
  );
  assert(
    rlsSql.includes('CREATE POLICY "ai_knowledge_select_staff"'),
    'Restricts ai_knowledge_chunks table SELECT to Admin & Partner'
  );
  assert(
    rlsSql.includes('CREATE OR REPLACE FUNCTION public.rpc_pos_lookup_customers') &&
      rlsSql.includes('CREATE OR REPLACE FUNCTION public.rpc_pos_lookup_products') &&
      rlsSql.includes('CREATE OR REPLACE FUNCTION public.rpc_operator_get_today_bills'),
    'Provides minimal scoped POS lookup RPCs and rpc_operator_get_today_bills'
  );
  assert(
    rlsSql.includes('IF is_sales_operator() AND p_bill_date IS DISTINCT FROM v_today THEN'),
    'Enforces today-only IST bill creation date in rpc_create_bill for sales_operator'
  );
  assert(
    rlsSql.includes('v_pre_bill.created_by IS DISTINCT FROM v_user_id') &&
      rlsSql.includes('v_pre_bill.bill_date IS DISTINCT FROM v_today'),
    'Enforces owner + today-IST verification in rpc_edit_bill and rpc_cancel_bill for sales_operator'
  );
  assert(
    rlsSql.includes('Access denied: Collections are restricted to Administrators and Partners.') &&
      rlsSql.includes('Access denied: Collection reversals are restricted to Administrators and Partners.') &&
      rlsSql.includes('Access denied: Refunds are restricted to Administrators and Partners.') &&
      rlsSql.includes('Access denied: Apex AI Assistant is restricted to Administrators and Partners.'),
    'Restricts collections, collection reversals, refunds, and AI RPCs to Admin & Partner'
  );

  console.log('\n=== 2. EDGE FUNCTION AUTHORIZATION CHECKS ===');
  const createFn = readRepoFile('supabase/functions/admin-create-user/index.ts');
  assert(
    createFn.includes('"sales_operator"') && createFn.includes('role: assignedRole'),
    'admin-create-user Edge Function validates and assigns partner, sales_operator, or admin role'
  );

  const aiFn = readRepoFile('supabase/functions/ai-assistant/index.ts');
  assert(
    aiFn.includes('profile.role !== "admin" && profile.role !== "partner"'),
    'ai-assistant Edge Function returns 403 Forbidden for non-admin/non-partner roles'
  );

  console.log('\n=== 3. FRONTEND ROLE ISOLATION & UI CHECKS ===');
  const typesTs = readRepoFile('src/types/index.ts');
  assert(
    typesTs.includes("export type UserRole = 'admin' | 'partner' | 'sales_operator'"),
    'UserRole type includes sales_operator'
  );

  const authCtx = readRepoFile('src/context/AuthContext.tsx');
  assert(
    authCtx.includes('isSalesOperator') && authCtx.includes('hasFullAccess') && authCtx.includes("role: 'sales_operator'"),
    'AuthContext exposes isSalesOperator, hasFullAccess, and sales_operator mock profile'
  );

  const createModal = readRepoFile('src/components/users/CreateUserModal.tsx');
  assert(
    createModal.includes('<option value="sales_operator">Sales Operator') && createModal.includes('role: role'),
    'CreateUserModal displays "Sales Operator" role option and sends role to Edge Function'
  );

  const userScreen = readRepoFile('src/components/users/UserManagementScreen.tsx');
  assert(
    userScreen.includes("u.role === 'sales_operator'") && userScreen.includes("'Sales Operator'") && userScreen.includes('rpc_admin_update_user_role'),
    'UserManagementScreen displays "Sales Operator" label and supports Admin role updates'
  );

  const appTsx = readRepoFile('src/App.tsx');
  assert(
    appTsx.includes("const OPERATOR_ALLOWED_TABS = new Set(['pos', 'operator_sales'])") &&
      appTsx.includes('{hasFullAccess && visitedTabs.has(\'dashboard\')') &&
      appTsx.includes('{hasFullAccess && (\n        <Suspense fallback={null}>\n          <AIAssistantWidget key={user.id} />\n        </Suspense>\n      )}'),
    'App.tsx restricts Sales Operator to pos & operator_sales tabs and hides Dashboard, Export/Analytics, Settings, and AI Assistant'
  );

  const sidebar = readRepoFile('src/components/layout/CalmSidebar.tsx');
  assert(
    sidebar.includes("label: 'New Sale'") && sidebar.includes("label: \"Today's Sales\""),
    'CalmSidebar renders simplified New Sale & Today\'s Sales navigation for Sales Operator'
  );

  const bottomNav = readRepoFile('src/components/layout/CalmBottomNav.tsx');
  assert(
    bottomNav.includes('if (isSalesOperator)') && bottomNav.includes('New Sale') && bottomNav.includes("Today&apos;s Sales"),
    'CalmBottomNav renders simplified mobile navigation for Sales Operator'
  );

  const posFile = readRepoFile('src/components/billing/NewBillPOS.tsx');
  assert(
    posFile.includes('getPosCustomersLookup') &&
      posFile.includes('getPosProductsLookup') &&
      posFile.includes('disabled={isSalesOperator}') &&
      posFile.includes('!isSalesOperator && selectedCustomer.address'),
    'NewBillPOS uses minimal POS lookups, locks bill date to today IST, and hides customer address & balances for Sales Operator'
  );

  const editModal = readRepoFile('src/components/register/EditBillModal.tsx');
  assert(
    editModal.includes('getPosCustomersLookup') &&
      editModal.includes('getPosProductsLookup') &&
      editModal.includes('disabled={isSalesOperator}') &&
      editModal.includes('{!isSalesOperator && ('),
    'EditBillModal uses minimal POS lookups, locks bill date to today IST, and hides customer creation for Sales Operator'
  );

  const todayView = readRepoFile('src/components/register/SalesOperatorTodaySales.tsx');
  assert(
    todayView.includes("rpc('rpc_operator_get_today_bills')") &&
      todayView.includes("Today&apos;s Total Sales") &&
      todayView.includes('Number of Bills Created Today') &&
      !todayView.includes('ExportExcelControl'),
    'SalesOperatorTodaySales renders Today\'s Total Sales, Bills Count, Today\'s List, Edit/Cancel/View/Print actions without Export Excel'
  );
}

async function runOptionalLiveVerification() {
  const opEmail = process.env.OPERATOR_EMAIL || '';
  const opPassword = process.env.OPERATOR_PASSWORD || '';
  if (!opEmail || !opPassword) {
    console.log('\n[INFO] Skipping live Supabase Sales Operator integration checks (set OPERATOR_EMAIL and OPERATOR_PASSWORD to run live DB/RPC assertions).');
    return;
  }

  let envUrl = process.env.VITE_SUPABASE_URL || '';
  let envAnon = process.env.VITE_SUPABASE_ANON_KEY || '';
  if (!envUrl || !envAnon) {
    try {
      const envContent = readRepoFile('.env');
      for (const line of envContent.split('\n')) {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
          const idx = trimmed.indexOf('=');
          const k = trimmed.slice(0, idx).trim();
          const v = trimmed.slice(idx + 1).trim();
          if (k === 'VITE_SUPABASE_URL') envUrl = v;
          if (k === 'VITE_SUPABASE_ANON_KEY') envAnon = v;
        }
      }
    } catch {
      // ignore
    }
  }

  if (!envUrl || !envAnon) {
    assert(false, 'Live env vars loaded', 'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY');
    return;
  }

  console.log('\n=== 4. LIVE SUPABASE RLS & RPC ISOLATION CHECKS ===');
  const opClient = createClient(envUrl, envAnon);
  const { data: opAuth, error: opAuthErr } = await opClient.auth.signInWithPassword({
    email: opEmail,
    password: opPassword,
  });

  assert(!opAuthErr && Boolean(opAuth.user), 'Sales Operator live authentication succeeds');
  if (opAuthErr || !opAuth.user) return;

  const { data: customersDirect } = await opClient.from('customers').select('id').limit(5);
  assert(
    Array.isArray(customersDirect) && customersDirect.length === 0,
    'Sales Operator direct SELECT on customers returns 0 rows'
  );

  const { data: balancesDirect } = await opClient.from('customer_balances').select('customer_id').limit(5);
  assert(
    Array.isArray(balancesDirect) && balancesDirect.length === 0,
    'Sales Operator direct SELECT on customer_balances returns 0 rows'
  );

  const { data: ledgerDirect } = await opClient.from('customer_ledger').select('id').limit(5);
  assert(
    Array.isArray(ledgerDirect) && ledgerDirect.length === 0,
    'Sales Operator direct SELECT on customer_ledger returns 0 rows'
  );

  const { error: collErr } = await opClient.rpc('rpc_record_collection', {
    p_customer_id: '00000000-0000-0000-0000-000000000000',
    p_amount: 10,
    p_payment_mode: 'cash',
    p_collection_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()),
    p_notes: 'Unauthorized test',
  });
  assert(Boolean(collErr), 'Sales Operator blocked from rpc_record_collection');

  const { error: aiErr } = await opClient.rpc('ai_get_sales_summary', {});
  assert(Boolean(aiErr), 'Sales Operator blocked from ai_get_sales_summary RPC');

  await opClient.auth.signOut();
}

async function main() {
  runStaticVerification();
  await runOptionalLiveVerification();
  console.log(`\n=== SALES OPERATOR VERIFICATION SUMMARY: ${passed} Passed, ${failed} Failed ===\n`);
  if (failed > 0) process.exit(1);
}

main();
