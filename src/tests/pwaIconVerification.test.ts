import * as fs from 'fs';
import * as path from 'path';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`FAIL: ${msg}`);
    process.exit(1);
  }
  console.log(`PASS: ${msg}`);
}

async function runIconVerification() {
  console.log('=== PWA CUSTOM APP ICON VERIFICATION ===\n');

  const publicDir = path.resolve(process.cwd(), 'public');

  // 1. Verify Manifest
  console.log('--- Step 1: Validating PWA Manifest Configuration ---');
  const manifestPath = path.join(publicDir, 'manifest.json');
  assert(fs.existsSync(manifestPath), 'manifest.json exists');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  assert(
    manifest.name === 'Vinomangal Electricals — Sales Register & Digital Ledger',
    'Manifest uses updated Vinomangal Electricals app name'
  );
  assert(
    manifest.short_name === 'Vinomangal Electricals',
    'Manifest uses updated Vinomangal Electricals short name'
  );
  assert(manifest.theme_color === '#2563EB', 'Manifest preserves theme color (#2563EB)');
  assert(manifest.background_color === '#F8FAFC', 'Manifest preserves background color (#F8FAFC)');
  assert(manifest.display === 'standalone', 'Manifest preserves display: standalone');
  assert(manifest.start_url === '/', 'Manifest preserves start_url: /');
  assert(manifest.scope === '/', 'Manifest preserves scope: /');

  // Verify icons array
  assert(Array.isArray(manifest.icons) && manifest.icons.length === 4, 'Manifest has 4 configured icon entries');

  const standard192 = manifest.icons.find((i: any) => i.sizes === '192x192' && i.purpose === 'any');
  const maskable192 = manifest.icons.find((i: any) => i.sizes === '192x192' && i.purpose === 'maskable');
  const standard512 = manifest.icons.find((i: any) => i.sizes === '512x512' && i.purpose === 'any');
  const maskable512 = manifest.icons.find((i: any) => i.sizes === '512x512' && i.purpose === 'maskable');

  assert(!!standard192 && standard192.src === '/icon-192x192.png', '192x192 standard icon configured');
  assert(!!maskable192 && maskable192.src === '/icon-192x192-maskable.png', '192x192 maskable icon configured');
  assert(!!standard512 && standard512.src === '/icon-512x512.png', '512x512 standard icon configured');
  assert(!!maskable512 && maskable512.src === '/icon-512x512-maskable.png', '512x512 maskable icon configured');

  // 2. Verify Physical Icon Files on Disk
  console.log('\n--- Step 2: Validating Icon Files on Disk ---');
  const expectedFiles = [
    'icon-192x192.png',
    'icon-512x512.png',
    'icon-192x192-maskable.png',
    'icon-512x512-maskable.png',
    'apple-touch-icon.png',
    'favicon.png',
    'favicon.ico',
    'icon-192.png',
    'icon-512.png',
    'logo.png',
    'logo.jpg',
  ];

  for (const file of expectedFiles) {
    const filePath = path.join(publicDir, file);
    assert(fs.existsSync(filePath), `File exists on disk: ${file}`);
    const stat = fs.statSync(filePath);
    assert(stat.size > 500, `File is non-empty: ${file} (${stat.size} bytes)`);
  }

  // 3. Verify HTML & Meta Tags
  console.log('\n--- Step 3: Validating index.html Meta Tags ---');
  const indexPath = path.resolve(process.cwd(), 'index.html');
  const indexHtml = fs.readFileSync(indexPath, 'utf-8');

  assert(indexHtml.includes('href="/favicon.png"'), 'index.html references /favicon.png');
  assert(indexHtml.includes('href="/favicon.ico"'), 'index.html references /favicon.ico');
  assert(indexHtml.includes('href="/manifest.json"'), 'index.html references /manifest.json');
  assert(indexHtml.includes('href="/apple-touch-icon.png"'), 'index.html references /apple-touch-icon.png');
  assert(indexHtml.includes('content="#2563EB"'), 'index.html theme-color matches #2563EB');

  // 4. Verify Service Worker Cache Version & Asset List
  console.log('\n--- Step 4: Validating Service Worker Cache ---');
  const swPath = path.join(publicDir, 'sw.js');
  const swContent = fs.readFileSync(swPath, 'utf-8');

  assert(swContent.includes('sales-register-shell-v2'), 'Service worker cache bumped to v2');
  assert(swContent.includes('/icon-192x192.png'), 'sw.js caches /icon-192x192.png');
  assert(swContent.includes('/icon-512x512.png'), 'sw.js caches /icon-512x512.png');
  assert(swContent.includes('/icon-192x192-maskable.png'), 'sw.js caches /icon-192x192-maskable.png');
  assert(swContent.includes('/icon-512x512-maskable.png'), 'sw.js caches /icon-512x512-maskable.png');
  assert(swContent.includes('/apple-touch-icon.png'), 'sw.js caches /apple-touch-icon.png');
  assert(swContent.includes('/favicon.png'), 'sw.js caches /favicon.png');

  console.log('\n=== ALL PWA APP ICON VERIFICATION CHECKS PASSED ===');
}

runIconVerification()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Icon verification failed:', err);
    process.exit(1);
  });
