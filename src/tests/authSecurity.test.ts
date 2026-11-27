import { userIdToEmail, emailToUserId } from '../lib/authUtils.ts';

export function runAuthUnitTests(): { total: number; passed: number; failed: number } {
  console.log('--- Running Phase 2 Auth & Security Unit Tests ---');
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`[PASS] ${testName}`);
      passed++;
    } else {
      console.error(`[FAIL] ${testName}`);
      failed++;
    }
  }

  // 1. User ID normalization to synthetic domain
  assert(
    userIdToEmail('admin') === 'sudhirbaghel963@gmail.com',
    'Maps "admin" to "sudhirbaghel963@gmail.com"'
  );
  assert(
    userIdToEmail('Partner_Rahul ') === 'partner_rahul@business.local',
    'Normalizes casing and trims whitespace for User ID'
  );
  assert(
    userIdToEmail('custom@external.com') === 'custom@external.com',
    'Preserves standard email format if explicitly passed'
  );

  // 2. Email extraction to User ID
  assert(
    emailToUserId('partner_rahul@business.local') === 'partner_rahul',
    'Extracts raw User ID from synthetic email'
  );

  // 3. Username format validation (alphanumeric 3-30 chars)
  const usernameRegex = /^[a-z0-9_]{3,30}$/;
  assert(usernameRegex.test('admin_sudhir'), 'Valid username with underscore accepted');
  assert(usernameRegex.test('partner1'), 'Valid alphanumeric username accepted');
  assert(!usernameRegex.test('ab'), 'Short username (<3 chars) rejected');
  assert(!usernameRegex.test('user@bad'), 'Special characters rejected in username');

  console.log(`--- Test Results: ${passed} Passed, ${failed} Failed ---`);
  return { total: passed + failed, passed, failed };
}

runAuthUnitTests();
