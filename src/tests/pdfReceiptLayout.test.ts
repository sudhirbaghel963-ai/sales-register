import * as fs from 'node:fs';
import * as path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { generateBillPDF } from '../utils/billShareUtils.ts';
import type { PersistedBillResult, ShopSettings } from '../types/index.ts';

function extractPdfStreamRaw(pdfBytes: Uint8Array): string {
  const raw = Buffer.from(pdfBytes).toString('latin1');
  const chunks: string[] = [raw];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(raw)) !== null) {
    const streamData = Buffer.from(match[1], 'latin1');
    try {
      const unzipped = gunzipSync(streamData).toString('latin1');
      chunks.push(unzipped);
    } catch {
      // Uncompressed stream already in raw
    }
  }
  return chunks.join('\n');
}

function runPdfLayoutTests() {
  console.log('--- Running PDF Receipt Layout & Unicode Rupee Verification ---');
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, label: string) {
    if (condition) {
      console.log(`[PASS] ${label}`);
      passed++;
    } else {
      console.error(`[FAIL] ${label}`);
      failed++;
    }
  }

  const shop: ShopSettings = {
    id: 1,
    shop_name: 'VINOMANGAL ELECTRICALS',
    address: 'shiv shakti nagar',
    phone: '866 891 1187',
    receipt_footer_message: 'Thank you for your business! Please visit again.',
    printer_paper_width: 80,
  };

  const bill1: PersistedBillResult = {
    id: 'pdf-1',
    bill_number: 'BILL-202612-00101',
    bill_date: '2026-12-04',
    customer: { id: 'c1', name: 'Walk-in Customer' },
    subtotal_amount: 510,
    adjustment_amount: -10,
    total_amount: 500,
    payment_mode: 'cash',
    created_at: '2026-12-04T17:10:00Z',
    items: [
      { product_name: 'Cable', unit: 'Piece', quantity: 10, unit_price: 51, total_price: 510 },
    ],
  };

  const bill2: PersistedBillResult = {
    id: 'pdf-2',
    bill_number: 'BILL-202612-00012',
    bill_date: '2026-12-04',
    customer: { id: 'c2', name: 'Walk-in Customer' },
    subtotal_amount: 17000,
    adjustment_amount: -1500,
    total_amount: 15500,
    payment_mode: 'cash',
    created_at: '2026-12-04T17:11:00Z',
    items: [
      { product_name: '1MM Pipe', unit: 'Piece', quantity: 70, unit_price: 100, total_price: 7000 },
      { product_name: 'Submersible Pump Starter Panel', unit: 'Piece', quantity: 1, unit_price: 10000, total_price: 10000 },
    ],
  };

  const bill3: PersistedBillResult = {
    id: 'pdf-3',
    bill_number: 'BILL-202612-00103',
    bill_date: '2026-12-04',
    customer: { id: 'c3', name: 'Shree Ganesh Infrastructure Pvt Ltd' },
    subtotal_amount: 170000,
    adjustment_amount: -1500,
    total_amount: 168500,
    payment_mode: 'udhaar',
    notes: 'Delivery to Phase 2 gate before 6 PM',
    created_at: '2026-12-04T17:12:00Z',
    items: [
      {
        product_name: 'Finolex Heavy Duty Flame Retardant PVC Cable 2.5 sqmm 90m Coil',
        unit: 'Coil',
        quantity: 20,
        unit_price: 2500,
        total_price: 50000,
      },
      {
        product_name: 'Standard Galvanized Steel Conduit Pipe 25mm Medium Gauge',
        unit: 'Meter',
        quantity: 1200,
        unit_price: 100,
        total_price: 120000,
      },
    ],
  };

  for (const [label, bill] of [
    ['₹510 -> ₹500 (-₹10)', bill1],
    ['₹17,000 -> ₹15,500 (-₹1,500)', bill2],
    ['Multi-item + Long Names + ₹1,70,000 -> ₹1,68,500', bill3],
  ] as const) {
    const { doc, blob, file } = generateBillPDF(bill, shop);
    const bytes = new Uint8Array(doc.output('arraybuffer'));
    const rawPdf = extractPdfStreamRaw(bytes);

    assert(file.type === 'application/pdf' && blob.size > 5000, `${label}: valid PDF generated (${blob.size} bytes)`);
    assert(
      Math.round(doc.internal.pageSize.getWidth()) === 105 && doc.internal.pageSize.getHeight() >= 135,
      `${label}: proper page dimensions (${doc.internal.pageSize.getWidth()}mm x ${doc.internal.pageSize.getHeight()}mm)`
    );
    assert(
      rawPdf.includes('DejaVuSans') && rawPdf.includes('Identity-H'),
      `${label}: embeds Identity-H DejaVuSans Unicode TTF font supporting U+20B9 (₹)`
    );
    assert(
      !rawPdf.includes('\\271'),
      `${label}: contains zero WinAnsi octal superscript ¹ (\\271) artifacts`
    );
  }

  const root = process.cwd();
  const shareCode = fs.readFileSync(path.join(root, 'src/utils/billShareUtils.ts'), 'utf-8');
  const fontsCode = fs.readFileSync(path.join(root, 'src/utils/pdfFonts.ts'), 'utf-8');

  assert(
    shareCode.includes("doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal')") &&
      shareCode.includes("doc.setFont('DejaVuSans',") &&
      shareCode.includes('doc.setCharSpace(0)') &&
      shareCode.includes('.replace(/\\u00B9/g,'),
    'billShareUtils registers DejaVuSans TrueType fonts and strips superscript ¹ artifacts'
  );
  assert(
    fontsCode.includes('DEJAVU_SANS_REGULAR_B64') &&
      fontsCode.includes('DEJAVU_SANS_BOLD_B64') &&
      fontsCode.includes('DEJAVU_SANS_OBLIQUE_B64'),
    'pdfFonts bundles subsetted DejaVuSans Regular, Bold, and Oblique base64 fonts'
  );

  console.log(`=== PDF RECEIPT LAYOUT TESTS: ${passed} Passed, ${failed} Failed ===`);
  if (failed > 0) process.exitCode = 1;
}

runPdfLayoutTests();
