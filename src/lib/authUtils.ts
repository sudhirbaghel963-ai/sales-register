// Synthetic email suffix for normal staff User ID mapping
export const USER_ID_DOMAIN = '@business.local';

// Primary Admin Email
export const ADMIN_PRIMARY_EMAIL = 'sudhirbaghel963@gmail.com';

/**
 * Normalizes an alphanumeric User ID or email to the authenticated Supabase Auth email.
 * Examples:
 * - 'admin' -> 'sudhirbaghel963@gmail.com'
 * - 'sudhirbaghel963@gmail.com' -> 'sudhirbaghel963@gmail.com'
 * - 'partner_rahul' -> 'partner_rahul@business.local'
 */
export function userIdToEmail(userId: string): string {
  const cleanId = userId.toLowerCase().trim();
  if (cleanId === 'admin') {
    return ADMIN_PRIMARY_EMAIL;
  }
  if (cleanId.includes('@')) {
    return cleanId;
  }
  return `${cleanId}${USER_ID_DOMAIN}`;
}

/**
 * Extracts the display User ID from an email.
 * Examples:
 * - 'sudhirbaghel963@gmail.com' -> 'admin'
 * - 'partner_rahul@business.local' -> 'partner_rahul'
 */
export function emailToUserId(email: string): string {
  const cleanEmail = email.toLowerCase().trim();
  if (cleanEmail === ADMIN_PRIMARY_EMAIL) {
    return 'admin';
  }
  if (cleanEmail.endsWith(USER_ID_DOMAIN)) {
    return cleanEmail.replace(USER_ID_DOMAIN, '');
  }
  return email;
}
