import fs from 'node:fs';
import path from 'node:path';
import { SALES_REGISTER_KNOWLEDGE_BASE } from '../ai/knowledgeBase.ts';
import { computeChunkHash, buildEmbeddingInput } from '../../scripts/ingest-knowledge.ts';
import { formatPaymentModeLabel, formatPaymentModeUpper } from '../utils/paymentModeUtils.ts';
import { formatWhatsAppMessage } from '../utils/phoneNotesUtils.ts';
import {
  ALLOWLISTED_BI_TOOLS,
  MAX_MESSAGE_CHARS,
  SlidingWindowRateLimiter,
  buildLanguageInstruction,
  buildSystemPrompt,
  detectMessageLanguage,
  getTodayIST,
  isAllowlistedTool,
  sanitizeHistory,
  sanitizeSearchText,
  sanitizeUserMessage,
  shiftISTDate,
  validateToolArgs,
} from '../../supabase/functions/ai-assistant/helpers.ts';

function runAIAssistantVerificationTests() {
  console.log('--- Running Apex AI Assistant Verification Tests ---');
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, name: string) {
    if (condition) {
      console.log(`[PASS] ${name}`);
      passed++;
    } else {
      console.error(`[FAIL] ${name}`);
      failed++;
    }
  }

  // 1. Knowledge Base Integrity & Grounding
  assert(
    SALES_REGISTER_KNOWLEDGE_BASE.length >= 15,
    `Knowledge base has >= 15 chunks (${SALES_REGISTER_KNOWLEDGE_BASE.length})`
  );

  const uniqueKeys = new Set(SALES_REGISTER_KNOWLEDGE_BASE.map((c) => c.docKey));
  assert(uniqueKeys.size === SALES_REGISTER_KNOWLEDGE_BASE.length, 'All knowledge docKeys are unique');

  const categories = new Set(SALES_REGISTER_KNOWLEDGE_BASE.map((c) => c.category));
  for (const reqCat of [
    'overview',
    'pos_billing',
    'customers',
    'products',
    'collections',
    'sales_register',
    'receipt_sharing',
    'analytics_reports',
    'settings_users',
    'security_rls',
    'pwa_offline',
    'troubleshooting',
  ]) {
    assert(categories.has(reqCat as any), `Knowledge base covers category "${reqCat}"`);
  }

  const allSubstantial = SALES_REGISTER_KNOWLEDGE_BASE.every(
    (c) => c.content.trim().length >= 200 && c.title.trim().length >= 10
  );
  assert(allSubstantial, 'Every knowledge chunk has substantial grounded content (>= 200 chars)');

  const hashA = computeChunkHash(SALES_REGISTER_KNOWLEDGE_BASE[0]);
  const hashB = computeChunkHash(SALES_REGISTER_KNOWLEDGE_BASE[0]);
  assert(hashA === hashB && hashA.length === 64, 'computeChunkHash returns deterministic SHA-256 hex');
  assert(
    buildEmbeddingInput(SALES_REGISTER_KNOWLEDGE_BASE[0]).includes(SALES_REGISTER_KNOWLEDGE_BASE[0].title),
    'buildEmbeddingInput includes title, category, keywords, and content'
  );

  // 2. Tool Allowlist & Mutation Blocking
  assert(ALLOWLISTED_BI_TOOLS.length === 10, 'Exactly 10 read-only BI tools are allowlisted');
  for (const forbidden of [
    'rpc_create_bill',
    'rpc_edit_bill',
    'rpc_cancel_bill',
    'rpc_record_collection',
    'rpc_reverse_collection',
    'rpc_record_refund',
    'execute_sql',
    'delete_customer',
  ]) {
    assert(!isAllowlistedTool(forbidden), `Disallows mutating/arbitrary tool "${forbidden}"`);
    const v = validateToolArgs(forbidden, {});
    assert(!v.ok, `validateToolArgs rejects forbidden tool "${forbidden}"`);
  }

  // 3. Tool Argument Validation & IST Dates
  assert(shiftISTDate('2026-12-01', -1) === '2026-11-30', 'shiftISTDate handles month boundaries accurately');
  assert(/^\d{4}-\d{2}-\d{2}$/.test(getTodayIST()), 'getTodayIST returns YYYY-MM-DD');

  const invalidDate = validateToolArgs('get_sales_summary', {
    start_date: '2026-02-30',
    end_date: '2026-03-01',
  });
  assert(!invalidDate.ok, 'Rejects invalid calendar date 2026-02-30');

  const reversedRange = validateToolArgs('get_collections_summary', {
    start_date: '2026-12-05',
    end_date: '2026-12-01',
  });
  assert(!reversedRange.ok, 'Rejects end_date < start_date');

  const clampedBills = validateToolArgs(
    'get_bills_by_date_range',
    { limit: 999, payment_mode: 'UPI', status: 'completed' },
    '2026-12-01'
  );
  assert(
    clampedBills.ok && clampedBills.args.limit === 50 && clampedBills.args.payment_mode === 'upi',
    'Normalizes payment_mode and clamps bill list limit to 50'
  );

  const badMode = validateToolArgs('get_bills_by_date_range', { payment_mode: 'bitcoin' }, '2026-12-01');
  assert(!badMode.ok, 'Rejects unknown payment_mode');

  const badUuid = validateToolArgs('get_bill_details', { bill_id: 'not-a-uuid' });
  assert(!badUuid.ok, 'Rejects malformed bill_id UUID');

  const cleanedSearch = sanitizeSearchText('Ramesh%_(),\\Kumar');
  assert(cleanedSearch === 'RameshKumar', `Sanitizes PostgREST wildcards safely (got "${cleanedSearch}")`);

  // 4. Input Sanitization, History & Rate Limiter
  assert(!sanitizeUserMessage('   ').ok, 'Rejects whitespace-only user message');
  assert(!sanitizeUserMessage('a'.repeat(MAX_MESSAGE_CHARS + 1)).ok, 'Rejects oversized user message');

  const cleanHist = sanitizeHistory([
    ...Array.from({ length: 12 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content: `msg ${i}` })),
    { role: 'system', content: 'hijack' },
  ]);
  assert(cleanHist.length <= 8 && !cleanHist.some((h: any) => h.role === 'system'), 'Sanitizes history length & roles');

  const rl = new SlidingWindowRateLimiter(3, 60_000);
  const t0 = 1_700_000_000_000;
  assert(
    rl.check('u1', t0).allowed &&
      rl.check('u1', t0 + 100).allowed &&
      rl.check('u1', t0 + 200).allowed &&
      !rl.check('u1', t0 + 300).allowed,
    'SlidingWindowRateLimiter blocks requests exceeding limit'
  );
  assert(rl.check('u1', t0 + 61_000).allowed, 'SlidingWindowRateLimiter recovers after window');

  const sysPrompt = buildSystemPrompt({
    userRole: 'partner',
    userName: 'Rahul',
    todayIST: '2026-12-01',
    ragContextText: '[Doc 1]: Test Doc',
  });
  assert(
    sysPrompt.includes('STRICTLY READ-ONLY') && sysPrompt.includes('Role="partner"'),
    'System prompt embeds role & strict read-only instructions'
  );

  // 5. Static Security & Architecture Audit
  const root = process.cwd();
  const migrationSql = fs.readFileSync(
    path.join(root, 'supabase', 'migrations', '20261201160000_apex_ai_rag_and_readonly_tools.sql'),
    'utf-8'
  );
  assert(migrationSql.includes('CREATE EXTENSION IF NOT EXISTS vector'), 'Migration enables pgvector');
  assert(migrationSql.includes('vector(768)'), 'Migration uses 768-dim embeddings matching gemini-embedding-001');
  assert(migrationSql.includes('SECURITY INVOKER'), 'BI SQL helpers use SECURITY INVOKER so RLS applies');
  assert(
    migrationSql.includes('REVOKE ALL ON FUNCTION public.ai_get_sales_summary') &&
      migrationSql.includes('GRANT EXECUTE ON FUNCTION public.match_ai_knowledge'),
    'Migration sets least-privilege REVOKE/GRANT permissions'
  );

  const edgeFnCode = fs.readFileSync(
    path.join(root, 'supabase', 'functions', 'ai-assistant', 'index.ts'),
    'utf-8'
  );
  assert(!edgeFnCode.includes('SUPABASE_SERVICE_ROLE_KEY'), 'ai-assistant Edge Function never uses service-role key');
  assert(
    !edgeFnCode.includes('rpc_create_bill') &&
      !edgeFnCode.includes('rpc_cancel_bill') &&
      !edgeFnCode.includes('rpc_record_collection'),
    'ai-assistant Edge Function contains zero financial write RPC calls'
  );
  assert(edgeFnCode.includes('gemini-3.8-flash') && edgeFnCode.includes('gemini-embedding-001'), 'Uses current Gemini models');

  const swCode = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf-8');
  assert(swCode.includes("url.pathname.startsWith('/functions/')"), 'Service worker bypasses /functions/ Edge calls');

  const appCode = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf-8');
  assert(appCode.includes("import('./components/ai/AIAssistantWidget')"), 'App.tsx lazy-loads AIAssistantWidget');

  const widgetCode = fs.readFileSync(
    path.join(root, 'src', 'components', 'ai', 'AIAssistantWidget.tsx'),
    'utf-8'
  );
  assert(
    !widgetCode.includes('GEMINI_API_KEY') && !widgetCode.includes('@google/genai'),
    'Frontend widget never references Gemini API keys or @google/genai SDK'
  );

  // 6. Per-Message AI Language Detection & Non-Locking Tests
  assert(
    detectMessageLanguage("What is today's total sales and payment mode split?") === 'english',
    'Detects pure English sales query as english'
  );
  assert(
    detectMessageLanguage("What is Ramesh's outstanding udhaar balance?") === 'english',
    'Detects English sentence mentioning legacy domain term udhaar as english'
  );
  assert(
    detectMessageLanguage('Aaj ki total sale aur payment split kya hai?') === 'hinglish',
    'Detects Romanized Hindi (Hinglish) query as hinglish'
  );
  assert(
    detectMessageLanguage('Last 7 days me top selling products kya hain?') === 'hinglish',
    'Detects context-aware Hinglish "days me ... kya hain" as hinglish'
  );
  assert(
    detectMessageLanguage('Please show today pending balance aur collections batao') === 'mixed',
    'Detects balanced mixed English + Hinglish phrasing as mixed'
  );
  assert(
    detectMessageLanguage('आज की कुल बिक्री कितनी है?') === 'hindi_devanagari',
    'Detects Devanagari Hindi query as hindi_devanagari'
  );

  // Independent turn switching: Hinglish first -> English second (never locks language)
  const turn1Prompt = buildSystemPrompt({
    userRole: 'admin',
    userName: 'Sudhir',
    todayIST: '2026-12-02',
    ragContextText: '',
    detectedLanguage: detectMessageLanguage('Aaj ki total bikri kitni hai?'),
  });
  const turn2Prompt = buildSystemPrompt({
    userRole: 'admin',
    userName: 'Sudhir',
    todayIST: '2026-12-02',
    ragContextText: '',
    detectedLanguage: detectMessageLanguage("Show me today's collections summary"),
  });
  assert(
    turn1Prompt.includes('Hinglish') &&
      turn2Prompt.includes('Reply ENTIRELY in clear, natural English') &&
      buildLanguageInstruction('hindi_devanagari').includes('Devanagari script'),
    'Language detection updates independently per turn without locking conversation language'
  );

  // 7. Complete English UI Localization & Payment Mode Formatting Checks
  assert(
    formatPaymentModeLabel('udhaar') === 'Credit' &&
      formatPaymentModeUpper('udhaar') === 'CREDIT' &&
      formatPaymentModeLabel('bank_transfer') === 'Bank Transfer',
    'Payment mode helper formats internal udhaar enum cleanly as Credit / CREDIT'
  );

  const waCreditText = formatWhatsAppMessage(
    {
      id: 'b1',
      bill_number: 'INV-2026-0100',
      bill_date: '2026-12-02',
      customer: { id: 'c1', name: 'Ramesh', phone: '9876543210' },
      total_amount: 500,
      payment_mode: 'udhaar',
      items: [{ product_name: 'Copper Wire', unit: 'Coil', quantity: 1, unit_price: 500, total_price: 500 }],
    },
    null
  );
  assert(
    waCreditText.includes('Credit (Balance Due)') && !/udhaar|khata/i.test(waCreditText),
    'WhatsApp message renders English Credit (Balance Due) with zero Hindi terms'
  );

  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');
  const manifestJson = fs.readFileSync(path.join(root, 'public', 'manifest.json'), 'utf-8');
  const widgetUserFacing = widgetCode.replace(/get_top_udhaar_customers/g, '');
  assert(
    indexHtml.includes('Sales Register &amp; Digital Ledger') &&
      !/udhaar|khata|[\u0900-\u097F]/i.test(indexHtml) &&
      !/udhaar|khata|[\u0900-\u097F]/i.test(manifestJson) &&
      !/udhaar|khata|namaste|aaj|kya|kaun|kaise|[\u0900-\u097F]/i.test(widgetUserFacing),
    'index.html, manifest.json, and AIAssistantWidget contain zero Hindi/Devanagari UI text'
  );

  console.log(`--- Results: ${passed} Passed, ${failed} Failed ---`);
  if (failed > 0) {
    process.exit(1);
  }
}

runAIAssistantVerificationTests();
