import * as fs from 'node:fs';
import * as path from 'node:path';
import { generateBillPDF } from '../utils/billShareUtils.ts';
import { DEFAULT_BUSINESS_NAME, type PersistedBillResult } from '../types/index.ts';

function runBrandingAndStartupTests() {
  console.log('--- Running Complete Branding & Animated Startup Verification ---');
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

  const root = process.cwd();
  const publicDir = path.join(root, 'public');

  // 1. Business name constant & absence of old brand name
  assert(
    DEFAULT_BUSINESS_NAME === 'Vinomangal Electricals',
    'DEFAULT_BUSINESS_NAME equals Vinomangal Electricals'
  );

  // 2. Binary image signatures & removal of stale placeholder SVGs
  assert(
    !fs.existsSync(path.join(publicDir, 'favicon.svg')) &&
      !fs.existsSync(path.join(publicDir, 'icons.svg')),
    'Unused old placeholder SVGs (favicon.svg, icons.svg) removed from public/'
  );

  const pngFiles = [
    'logo.png',
    'favicon.png',
    'apple-touch-icon.png',
    'icon-192.png',
    'icon-192x192.png',
    'icon-192x192-maskable.png',
    'icon-512.png',
    'icon-512x512.png',
    'icon-512x512-maskable.png',
  ];
  for (const f of pngFiles) {
    const buf = fs.readFileSync(path.join(publicDir, f));
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    assert(isPng && buf.length > 1000, `${f} is valid optimized PNG (${buf.length} bytes)`);
  }

  const icoBuf = fs.readFileSync(path.join(publicDir, 'favicon.ico'));
  assert(icoBuf[0] === 0x00 && icoBuf[1] === 0x00 && icoBuf[2] === 0x01 && icoBuf[3] === 0x00, 'favicon.ico has valid ICO header');

  const jpgBuf = fs.readFileSync(path.join(publicDir, 'logo.jpg'));
  assert(jpgBuf[0] === 0xff && jpgBuf[1] === 0xd8, 'logo.jpg has valid JPEG header');

  // 3. StartupIntro architecture, reduced-motion, and single-run behavior
  const introCode = fs.readFileSync(path.join(root, 'src/components/common/StartupIntro.tsx'), 'utf-8');
  const indexCss = fs.readFileSync(path.join(root, 'src/index.css'), 'utf-8');
  const appCode = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf-8');
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf-8');

  assert(
    introCode.includes('let hasCompletedStartupIntro = false') &&
      introCode.includes('prefers-reduced-motion: reduce') &&
      introCode.includes('VINOMANGAL ELECTRICALS') &&
      introCode.includes('/logo.png') &&
      !introCode.includes('animate-spin') &&
      !introCode.includes('progress'),
    'StartupIntro enforces once-per-launch singleton, prefers-reduced-motion, clean logo & brand display without spinners'
  );
  assert(
    indexCss.includes('@keyframes vmIntroLogoEnter') &&
      indexCss.includes('scale(0.1)') &&
      indexCss.includes('scale(1)') &&
      indexCss.includes('1150ms cubic-bezier') &&
      indexCss.includes('450ms cubic-bezier') &&
      indexCss.includes('1050ms forwards') &&
      indexCss.includes('@keyframes vmIntroTitleEnter') &&
      indexCss.includes('@keyframes vmIntroGlowPulse') &&
      indexCss.includes('@media (prefers-reduced-motion: reduce)'),
    'index.css defines scale(0.1)->scale(1) spring zoom-in (1.15s), staggered 450ms title fade, glow pulse, and reduced-motion override'
  );
  assert(
    appCode.includes('<StartupIntro />') &&
      appCode.indexOf('<StartupIntro />') < appCode.indexOf('<MainApp />'),
    'StartupIntro mounts once at outermost App root outside tab navigation'
  );
  assert(
    indexHtml.includes('Vinomangal Electricals') && indexHtml.includes('href="/logo.png"'),
    'index.html includes Vinomangal Electricals title and preloads /logo.png'
  );

  // 4. PDF generation uses updated VINOMANGAL ELECTRICALS logo & title
  const sampleBill: PersistedBillResult = {
    id: 'brand-check-1',
    bill_number: 'BILL-202612-00015',
    bill_date: '2026-12-05',
    customer: null,
    subtotal_amount: 510,
    adjustment_amount: -10,
    total_amount: 500,
    payment_mode: 'cash',
    created_at: '2026-12-05T09:00:00Z',
    items: [{ product_name: '1MM Pipe', unit: 'Piece', quantity: 10, unit_price: 51, total_price: 510 }],
  };
  const { doc, blob } = generateBillPDF(sampleBill, null);
  assert(blob.size > 15000 && doc.internal.pageSize.getHeight() >= 120, `Branded PDF generated cleanly with new embedded logo (${blob.size} bytes)`);

  console.log(`=== BRANDING & STARTUP TESTS: ${passed} Passed, ${failed} Failed ===`);
  if (failed > 0) process.exitCode = 1;
}

runBrandingAndStartupTests();
