import * as fs from 'fs';
import * as path from 'path';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  console.log(`PASS: ${msg}`);
}

async function runMobileResponsiveVerification() {
  console.log('=== MOBILE RESPONSIVE UI VERIFICATION SUITE ===\n');

  // 1. Verify CalmMetrics 2-column mobile grid & 4-column desktop grid
  const metricsPath = path.resolve(process.cwd(), 'src/components/dashboard/CalmMetrics.tsx');
  const metricsCode = fs.readFileSync(metricsPath, 'utf-8');

  assert(
    metricsCode.includes('grid grid-cols-2 lg:grid-cols-4'),
    'Test 1: CalmMetrics uses grid-cols-2 on mobile and lg:grid-cols-4 on desktop (2x2 grid)'
  );

  assert(
    metricsCode.includes('Total Sales') &&
      metricsCode.includes('Drawer Cash') &&
      metricsCode.includes('Credit Coll.') &&
      metricsCode.includes('Credit Due'),
    'Test 2: All 4 financial overview cards are present in row 1 (Sales/Cash) & row 2 (Credit/Debt)'
  );

  assert(
    metricsCode.includes('truncate') && metricsCode.includes('tabular-numbers'),
    'Test 3: Financial figures and labels have overflow protection (truncate, tabular-numbers)'
  );

  // 2. Verify Mobile Header (CalmTopBar.tsx)
  const topBarPath = path.resolve(process.cwd(), 'src/components/layout/CalmTopBar.tsx');
  const topBarCode = fs.readFileSync(topBarPath, 'utf-8');

  assert(
    topBarCode.includes('h-12 sm:h-[52px]'),
    'Test 4: TopBar is compact on mobile (h-12) and standard on desktop (h-[52px])'
  );

  assert(
    topBarCode.includes('hidden md:block flex-1 max-w-md'),
    'Test 5: Desktop search input is hidden on mobile to prevent header overcrowding'
  );

  assert(
    topBarCode.includes('hidden sm:flex') && topBarCode.includes('New Bill'),
    'Test 6: Duplicate New Bill button in top header is hidden on mobile, delegating to prominent bottom nav'
  );

  assert(
    topBarCode.includes('overflow-x-hidden'),
    'Test 7: TopBar enforces overflow-x-hidden to prevent horizontal scrolling'
  );

  // 3. Verify Dashboard Header & Actions (Dashboard.tsx)
  const dashPath = path.resolve(process.cwd(), 'src/components/dashboard/Dashboard.tsx');
  const dashCode = fs.readFileSync(dashPath, 'utf-8');

  assert(
    dashCode.includes('currentDateShort') && dashCode.includes('currentDateFormatted'),
    'Test 8: Dashboard dynamically adapts date format for mobile (short) vs desktop (full)'
  );

  assert(
    dashCode.includes('flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto'),
    'Test 9: Date badge and New Bill action fit naturally side-by-side on mobile without wrapping'
  );

  // 4. Verify Tender Breakdown & Quick Collect (CalmBreakdown.tsx)
  const breakdownPath = path.resolve(process.cwd(), 'src/components/dashboard/CalmBreakdown.tsx');
  const breakdownCode = fs.readFileSync(breakdownPath, 'utf-8');

  assert(
    breakdownCode.includes('p-3.5 sm:p-4 lg:p-5'),
    'Test 10: Tender mode breakdown and Quick Collect have adaptive responsive padding'
  );

  assert(
    breakdownCode.includes('grid grid-cols-2 sm:grid-cols-3 gap-1.5 sm:gap-2'),
    'Test 11: Tender mode legend items adapt neatly to 2 columns on mobile'
  );

  // 5. Verify Orders Table Tabs (CalmOrdersTable.tsx)
  const ordersPath = path.resolve(process.cwd(), 'src/components/dashboard/CalmOrdersTable.tsx');
  const ordersCode = fs.readFileSync(ordersPath, 'utf-8');

  assert(
    ordersCode.includes('overflow-x-auto no-scrollbar'),
    'Test 12: Order tabs have horizontal scroll container with no-scrollbar to prevent page blowout'
  );

  assert(
    ordersCode.includes('whitespace-nowrap'),
    'Test 13: Tab button labels do not break onto multiple lines'
  );

  // 6. Verify Mobile Bottom Navigation (CalmBottomNav.tsx) & Main Container
  const bottomNavPath = path.resolve(process.cwd(), 'src/components/layout/CalmBottomNav.tsx');
  const bottomNavCode = fs.readFileSync(bottomNavPath, 'utf-8');

  assert(
    bottomNavCode.includes('fixed bottom-0 inset-x-0') &&
      bottomNavCode.includes('pb-[max(0.35rem,env(safe-area-inset-bottom))]'),
    'Test 14: Bottom navigation respects mobile safe-area insets (iOS home indicator & Android nav)'
  );

  assert(
    bottomNavCode.includes('-mt-5 w-11 h-11 rounded-full bg-cm-primary'),
    'Test 15: Center New Bill (+) action is visually prominent with floating elevated style'
  );

  const appPath = path.resolve(process.cwd(), 'src/App.tsx');
  const appCode = fs.readFileSync(appPath, 'utf-8');

  assert(
    appCode.includes('pb-24 lg:pb-8') && appCode.includes('overflow-x-hidden'),
    'Test 16: Main container has pb-24 on mobile to prevent content overlap with fixed bottom nav'
  );

  // 7. Verify Viewport Dimensions
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
  assert(
    indexHtml.includes('viewport-fit=cover'),
    'Test 17: index.html configures viewport-fit=cover for notch and edge-to-edge screens'
  );

  console.log('\n=== ALL 17 RESPONSIVE UI CHECKS PASSED (17/17 PASS) ===');
}

runMobileResponsiveVerification().catch((err) => {
  console.error('Responsive verification failed:', err);
  process.exit(1);
});
