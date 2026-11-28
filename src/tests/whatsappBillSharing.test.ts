import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';
import {
  validateIndianPhone,
  encodeBillNotes,
  extractWhatsAppNumberFromNotes,
  formatWhatsAppMessage,
  generateBillPDF,
  shareBillPDF,
  shareBillViaWhatsApp,
  getWhatsAppUrl,
  sendBillDirectToWhatsApp,
} from '../utils/billShareUtils';
import type { PersistedBillResult, ShopSettings } from '../types';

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

async function runWhatsAppSharingSuite() {
  console.log('=== OPTIONAL WHATSAPP NUMBER & BILL SHARING VERIFICATION ===\n');

  // Test 1: Indian Mobile Number Validation Unit Tests
  console.log('--- Step 1: Validating Indian Mobile Number Formats ---');
  const valid1 = validateIndianPhone('9876543210');
  assert(valid1.isValid && valid1.cleanPhone === '9876543210', 'Accepts valid 10-digit number (9876543210)');

  const valid2 = validateIndianPhone('+91 98765 43210');
  assert(valid2.isValid && valid2.cleanPhone === '9876543210', 'Accepts +91 formatted input (+91 98765 43210)');

  const valid3 = validateIndianPhone('09876543210');
  assert(valid3.isValid && valid3.cleanPhone === '9876543210', 'Accepts 11-digit with leading 0');

  const invalid1 = validateIndianPhone('12345');
  assert(!invalid1.isValid, 'Rejects short numbers (<10 digits)');

  const invalid2 = validateIndianPhone('5123456789');
  assert(!invalid2.isValid, 'Rejects numbers not starting with 6, 7, 8, or 9');

  const emptyValid = validateIndianPhone('');
  assert(!emptyValid.isValid, 'Treats empty string as non-valid phone');

  // Test 2: Note Encoding & Extraction
  console.log('\n--- Step 2: Validating Note Encoding & Extraction ---');
  const encoded1 = encodeBillNotes('Urgent delivery', '9876543210');
  assert(encoded1 === 'Urgent delivery [WA:9876543210]', 'Encodes note with WhatsApp tag');

  const extracted1 = extractWhatsAppNumberFromNotes(encoded1);
  assert(extracted1 === '9876543210', 'Extracts WhatsApp number from encoded notes');

  const encoded2 = encodeBillNotes(null, '9876543210');
  assert(encoded2 === '[WA:9876543210]', 'Encodes standalone WhatsApp number without notes');
  assert(extractWhatsAppNumberFromNotes(encoded2) === '9876543210', 'Extracts standalone WhatsApp number');

  const encoded3 = encodeBillNotes('Regular order', null);
  assert(encoded3 === 'Regular order', 'Preserves regular note without WhatsApp tag');
  assert(extractWhatsAppNumberFromNotes(encoded3) === null, 'Returns null when no WhatsApp tag exists');

  // Test 3: Professional WhatsApp Message Content Formatting
  console.log('\n--- Step 3: Validating WhatsApp Message Formatting ---');
  const mockBill: PersistedBillResult = {
    id: 'test-uuid-001',
    bill_number: 'INV-2026-9999',
    bill_date: '2026-11-27',
    customer: { id: 'cust-1', name: 'Ramesh Patel', phone: '9876543210' },
    total_amount: 1450.0,
    payment_mode: 'cash',
    notes: 'Fragile items [WA:9876543210]',
    created_at: new Date().toISOString(),
    whatsapp_number: '9876543210',
    items: [
      { product_name: 'LED Bulb 9W', unit: 'Piece', quantity: 4, unit_price: 150, total_price: 600 },
      { product_name: 'Copper Wire 1.5mm', unit: 'Coil', quantity: 1, unit_price: 850, total_price: 850 },
    ],
  };

  const mockShop: ShopSettings = {
    id: 1,
    shop_name: 'Apex Trading Co.',
    phone: '+91 98765 43210',
    printer_paper_width: 80,
  };

  const waMessage = formatWhatsAppMessage(mockBill, mockShop);
  assert(waMessage.includes('BILL INVOICE: INV-2026-9999'), 'Message contains invoice number');
  assert(waMessage.includes('Apex Trading Co.'), 'Message contains shop name');
  assert(waMessage.includes('Ramesh Patel'), 'Message contains customer name');
  assert(waMessage.includes('GRAND TOTAL: ₹1,450.00'), 'Message contains formatted grand total');
  assert(waMessage.includes('LED Bulb 9W') && waMessage.includes('Copper Wire 1.5mm'), 'Message contains itemized lines');
  assert(!waMessage.includes('[WA:'), 'Cleans raw [WA: tag from user-visible note in message');

  // Test 4: PDF Receipt File Generation & Naming
  console.log('\n--- Step 4: Validating PDF Receipt Generation & File Properties ---');
  const { doc, blob, file, fileName } = generateBillPDF(mockBill, mockShop);
  assert(!!doc && !!blob && !!file, 'Generates valid jsPDF document, Blob, and File objects');
  assert(fileName === 'Bill_INV-2026-9999.pdf', `Formats proper PDF filename: Bill_[BillNumber].pdf (${fileName})`);
  assert(file.name === fileName, `File name matches expected document attachment name (${file.name})`);
  assert(file.type === 'application/pdf', `File type is valid PDF attachment MIME type (${file.type})`);
  assert(blob.size > 1000, `PDF size is valid (${blob.size} bytes)`);

  // Test 4B: Web Share API vs Desktop/Manual Document Attachment Workflow
  console.log('\n--- Step 4B: Validating Document Attachment Workflows ---');
  // 1) Test Desktop / Fallback mode (when navigator.canShare is undefined or false)
  const desktopResult = await shareBillPDF(mockBill, '9876543210', mockShop);
  assert(
    desktopResult.success && desktopResult.method === 'desktop_manual',
    'Executes desktop/manual attachment workflow with PDF download'
  );
  assert(
    desktopResult.message?.includes('Bill_INV-2026-9999.pdf') &&
      desktopResult.message?.includes('Document') &&
      !desktopResult.message?.includes('sent automatically'),
    'Desktop workflow provides clear instructions to attach PDF document in WhatsApp'
  );

  // 2) Test Mobile Web Share API mode (mocking navigator with canShare)
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let sharedPayload: any = null;
  const mockNavigator: any = {
    canShare: (data: any) => !!data?.files?.length,
    share: async (data: any) => {
      sharedPayload = data;
    },
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: mockNavigator,
    configurable: true,
    writable: true,
  });

  const mobileResult = await shareBillPDF(mockBill, '9876543210', mockShop);
  assert(
    mobileResult.success && mobileResult.method === 'web_share',
    'Mobile mode triggers Web Share API with document attachment'
  );
  assert(
    sharedPayload &&
      Array.isArray(sharedPayload.files) &&
      sharedPayload.files[0]?.name === 'Bill_INV-2026-9999.pdf' &&
      sharedPayload.files[0]?.type === 'application/pdf',
    'Mobile share sheet passes the actual PDF File object with application/pdf MIME type'
  );

  // 3) Test User Cancellation Handling (AbortError)
  mockNavigator.share = async () => {
    const abortErr: any = new Error('The user dismissed the share dialog.');
    abortErr.name = 'AbortError';
    throw abortErr;
  };

  const cancelResult = await shareBillPDF(mockBill, '9876543210', mockShop);
  assert(
    !cancelResult.success && cancelResult.error === 'Share was cancelled.',
    'Handles user dismiss/cancel of share sheet gracefully without throwing'
  );

  // Restore original navigator
  if (originalNavigator) {
    Object.defineProperty(globalThis, 'navigator', originalNavigator);
  } else {
    delete (globalThis as any).navigator;
  }

  // Test 4C: Direct WhatsApp Redirection
  console.log('\n--- Step 4C: Validating Direct WhatsApp Redirection ---');
  const directWaUrl = getWhatsAppUrl('9876543210', waMessage);
  assert(
    directWaUrl.startsWith('https://wa.me/919876543210?text='),
    `Direct WhatsApp URL targets wa.me with clean number: ${directWaUrl.slice(0, 45)}...`
  );
  assert(
    directWaUrl.includes(encodeURIComponent('INV-2026-9999')),
    'Direct WhatsApp URL encodes invoice number'
  );

  const directSendResult = sendBillDirectToWhatsApp(mockBill, '9876543210', mockShop);
  assert(
    directSendResult.success && directSendResult.waUrl.startsWith('https://wa.me/919876543210'),
    'sendBillDirectToWhatsApp executes immediate direct redirection'
  );

  // Test 5: Live Database Verification with Supabase
  console.log('\n--- Step 5: Live Database Verification ---');
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
    global: {
      fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(15000) }),
    },
  });

  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: 'sudhirbaghel302@gmail.com',
    password: 'User@123',
  });
  assert(!authErr && !!authData.user, 'Authenticated as Partner for database check');

  const testSuffix = Date.now().toString().slice(-6);
  const todayIST = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  // 5A. Generate Bill WITHOUT WhatsApp number (Optionality test)
  console.log('\n5A: Generating Bill WITHOUT WhatsApp Number...');
  const { data: billNoWA, error: billNoWAErr } = await supabase.rpc('rpc_create_bill', {
    p_bill_date: todayIST,
    p_customer_id: null,
    p_payment_mode: 'cash',
    p_notes: 'Standard walk-in bill without WhatsApp',
    p_items: [
      {
        product_id: null,
        product_name: `Item Without WA ${testSuffix}`,
        unit: 'Piece',
        quantity: 1,
        unit_price: 200,
      },
    ],
  });
  assert(!billNoWAErr && !!billNoWA, 'Bill generated successfully without WhatsApp number');

  // 5B. Generate Bill WITH WhatsApp number
  console.log('\n5B: Generating Bill WITH Optional WhatsApp Number...');
  const testWANumber = `98${testSuffix}01`;
  const encodedNotes = encodeBillNotes('Deliver by evening', testWANumber);

  const { data: billWithWA, error: billWithWAErr } = await supabase.rpc('rpc_create_bill', {
    p_bill_date: todayIST,
    p_customer_id: null,
    p_payment_mode: 'cash',
    p_notes: encodedNotes,
    p_items: [
      {
        product_id: null,
        product_name: `Item With WA ${testSuffix}`,
        unit: 'Piece',
        quantity: 2,
        unit_price: 350,
      },
    ],
  });
  assert(!billWithWAErr && !!billWithWA, 'Bill generated successfully with WhatsApp number encoded in notes');

  // Verify stored notes in database
  const { data: savedBillRecord } = await supabase
    .from('bills')
    .select('notes, total_amount, bill_number')
    .eq('id', billWithWA)
    .single();

  assert(
    savedBillRecord && extractWhatsAppNumberFromNotes(savedBillRecord.notes) === testWANumber,
    `Stored bill notes correctly preserve WhatsApp number: ${testWANumber}`
  );

  // 5C. Cleanup test bills
  console.log('\n--- Step 6: Cleaning up test artifacts ---');
  if (billNoWA) {
    await supabase.from('bill_items').delete().eq('bill_id', billNoWA);
    await supabase.from('bills').delete().eq('id', billNoWA);
  }
  if (billWithWA) {
    await supabase.from('bill_items').delete().eq('bill_id', billWithWA);
    await supabase.from('bills').delete().eq('id', billWithWA);
  }
  await supabase.from('products').delete().ilike('name', `%${testSuffix}%`);
  console.log('PASS: Cleaned up temporary test bills, items, and products.');

  console.log('\n=== ALL 8 VERIFICATION SCENARIOS PASSED (8/8 PASS) ===');
}

runWhatsAppSharingSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('WhatsApp suite failed:', err);
    process.exit(1);
  });
