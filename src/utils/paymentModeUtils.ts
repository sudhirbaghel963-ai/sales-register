/**
 * Formats internal database payment_mode enum values (e.g. 'udhaar', 'bank_transfer')
 * into clean English business terminology for UI, receipts, PDFs, and exports.
 * Keeps internal database values untouched.
 */

export function formatPaymentModeLabel(mode?: string | null): string {
  switch ((mode || '').toLowerCase()) {
    case 'cash':
      return 'Cash';
    case 'upi':
      return 'UPI';
    case 'card':
      return 'Card';
    case 'cheque':
      return 'Cheque';
    case 'bank_transfer':
      return 'Bank Transfer';
    case 'udhaar':
      return 'Credit';
    default:
      return mode ? mode.replace(/_/g, ' ') : 'Cash';
  }
}

export function formatPaymentModeUpper(mode?: string | null): string {
  return formatPaymentModeLabel(mode).toUpperCase();
}
