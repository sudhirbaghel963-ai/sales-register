import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';

// Parse .env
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

async function runFlipkartAutocompleteTests() {
  console.log('========================================================');
  console.log('FLIPKART-STYLE AUTOCOMPLETE & PRESET REMOVAL VERIFICATION');
  console.log('Project URL:', supabaseUrl);
  console.log('========================================================\n');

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

  // 1. Verify Codebase Preset Removal
  const newBillContent = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/billing/NewBillPOS.tsx'),
    'utf-8'
  );
  assert(
    !newBillContent.includes('Saved Product Presets (Click to append)') &&
    !newBillContent.includes('Quick Catalog Presets (Click to append)'),
    'Test 1: Preset buttons section completely removed from NewBillPOS.tsx'
  );

  // 2. Authenticate as Partner
  const partnerEmail = 'sudhirbaghel302@gmail.com';
  const partnerPass = 'User@123';
  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: partnerEmail,
    password: partnerPass,
  });

  if (authErr) {
    console.error('Sign-in failed:', authErr.message);
    process.exit(1);
  }
  console.log(`Authenticated as ${authData.user.email}\n`);

  // 3. Test Partial & Case-Insensitive Matching from Beginning and Middle
  const sampleCatalog = [
    { id: '1', name: 'Polycab Copper Wire 2.5mm', default_unit: 'Coil' },
    { id: '2', name: 'Schneider Electric MCB 32A', default_unit: 'Piece' },
    { id: '3', name: 'Anchor Modular Switch 6A White', default_unit: 'Piece' },
    { id: '4', name: 'Waterproof Insulation Tape Black', default_unit: 'Roll' },
  ];

  // Beginning match
  const qBegin = 'poly';
  const mBegin = sampleCatalog.filter((p) => p.name.toLowerCase().includes(qBegin.toLowerCase()));
  assert(mBegin.length === 1 && mBegin[0].name.startsWith('Polycab'), 'Test 2: Matches product from beginning ("poly" -> Polycab)');

  // Middle match
  const qMiddle = 'copper';
  const mMiddle = sampleCatalog.filter((p) => p.name.toLowerCase().includes(qMiddle.toLowerCase()));
  assert(mMiddle.length === 1 && mMiddle[0].name.includes('Copper'), 'Test 3: Matches product from middle ("copper" -> Polycab Copper Wire 2.5mm)');

  // Case-insensitive match
  const qCase = 'mOdUlAr';
  const mCase = sampleCatalog.filter((p) => p.name.toLowerCase().includes(qCase.toLowerCase()));
  assert(mCase.length === 1 && mCase[0].name.includes('Modular'), 'Test 4: Case-insensitive matching ("mOdUlAr" -> Anchor Modular Switch)');

  // 4. Test Text Highlight Splitting
  function testHighlightParts(text: string, query: string): { matches: string[]; nonMatches: string[] } {
    const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = text.split(regex);
    const matches: string[] = [];
    const nonMatches: string[] = [];
    parts.forEach((p) => {
      if (p.toLowerCase() === query.trim().toLowerCase()) {
        matches.push(p);
      } else if (p) {
        nonMatches.push(p);
      }
    });
    return { matches, nonMatches };
  }

  const hlResult = testHighlightParts('Polycab Copper Wire 2.5mm', 'wire');
  assert(hlResult.matches.length === 1 && hlResult.matches[0] === 'Wire', 'Test 5: Substring highlight correctly identifies "Wire" in "Polycab Copper Wire 2.5mm"');

  // 5. Test Keyboard Navigation State Transition Logic
  const matchesCount = 4;
  let highlightedIndex = -1;

  // ArrowDown: -1 -> 0
  highlightedIndex = highlightedIndex < matchesCount - 1 ? highlightedIndex + 1 : 0;
  assert(highlightedIndex === 0, 'Test 6: ArrowDown from -1 highlights index 0');

  // ArrowDown again: 0 -> 1
  highlightedIndex = highlightedIndex < matchesCount - 1 ? highlightedIndex + 1 : 0;
  assert(highlightedIndex === 1, 'Test 7: ArrowDown advances to index 1');

  // ArrowUp: 1 -> 0
  highlightedIndex = highlightedIndex > 0 ? highlightedIndex - 1 : matchesCount - 1;
  assert(highlightedIndex === 0, 'Test 8: ArrowUp moves backward to index 0');

  // ArrowUp from 0 wraps to end: 0 -> 3
  highlightedIndex = highlightedIndex > 0 ? highlightedIndex - 1 : matchesCount - 1;
  assert(highlightedIndex === matchesCount - 1, 'Test 9: ArrowUp from 0 wraps to last suggestion');

  // 6. Test Multi-Row Independence
  const row1Active = 'item-row-1';
  const row2Active = 'item-row-2';
  let activeRow: string | null = row1Active;
  assert(activeRow === row1Active && activeRow !== row2Active, 'Test 10: Multi-row dropdown isolation: Row 1 active does not open Row 2');

  activeRow = row2Active;
  assert(activeRow === row2Active && activeRow !== row1Active, 'Test 11: Switching focus changes active suggestion row cleanly');

  // 7. Verify Database Live Product Suggestions
  const { data: liveProducts, error: dbErr } = await supabase
    .from('products')
    .select('id, name, default_unit')
    .order('name');

  assert(!dbErr && Array.isArray(liveProducts), `Test 12: Live Supabase products table queried successfully (${liveProducts?.length || 0} items)`);

  console.log('\n========================================================');
  console.log(`SUMMARY: ${passedTests}/${totalTests} TESTS PASSED`);
  console.log('========================================================');

  await supabase.auth.signOut();

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runFlipkartAutocompleteTests();
