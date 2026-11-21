// Synthetic email suffix for User ID mapping
export const USER_ID_DOMAIN = '@business.local';

/**
 * Normalizes an alphanumeric User ID to a synthetic Supabase Auth email.
 * Example: 'admin_sudhir' -> 'admin_sudhir@business.local'
 */
export function userIdToEmail(userId: string): string {
  const cleanId = userId.toLowerCase().trim();
  if (cleanId.includes('@')) {
    return cleanId;
  }
  return `${cleanId}${USER_ID_DOMAIN}`;
}

/**
 * Extracts the display User ID from a synthetic email.
 * Example: 'admin_sudhir@business.local' -> 'admin_sudhir'
 */
export function emailToUserId(email: string): string {
  if (email.endsWith(USER_ID_DOMAIN)) {
    return email.replace(USER_ID_DOMAIN, '');
  }
  return email;
}
