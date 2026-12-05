import type { PersistedBillResult, ShopSettings } from '../types';
import { DEFAULT_BUSINESS_NAME } from '../types';
import { formatPaymentModeUpper } from './paymentModeUtils';
import { formatAdjustmentINR, resolveBillFinancials } from './billAdjustmentUtils';

/**
 * Validates and normalizes a 10-digit Indian mobile number.
 */
export function validateIndianPhone(input: string): {
  isValid: boolean;
  cleanPhone: string;
  formatted: string;
  error?: string;
} {
  if (!input || !input.trim()) {
    return { isValid: false, cleanPhone: '', formatted: '', error: 'Phone number is empty' };
  }

  let digits = input.replace(/\D/g, '');

  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  if (digits.length !== 10) {
    return {
      isValid: false,
      cleanPhone: digits,
      formatted: input,
      error: 'Please enter a valid 10-digit mobile number.',
    };
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      isValid: false,
      cleanPhone: digits,
      formatted: input,
      error: 'Indian mobile numbers must start with 6, 7, 8, or 9.',
    };
  }

  return {
    isValid: true,
    cleanPhone: digits,
    formatted: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
  };
}

/**
 * Encodes WhatsApp number into bill notes for zero-schema-change database persistence.
 */
export function encodeBillNotes(userNotes?: string | null, whatsappNumber?: string | null): string | null {
  const cleanNotes = (userNotes || '').trim();
  const validWA = whatsappNumber ? validateIndianPhone(whatsappNumber) : null;
  const cleanWA = validWA?.isValid ? validWA.cleanPhone : '';

  if (!cleanNotes && !cleanWA) return null;
  if (!cleanWA) return cleanNotes;
  if (!cleanNotes) return `[WA:${cleanWA}]`;
  return `${cleanNotes} [WA:${cleanWA}]`;
}

/**
 * Extracts a saved WhatsApp number from bill notes.
 */
export function extractWhatsAppNumberFromNotes(notes?: string | null): string | null {
  if (!notes) return null;
  const match = notes.match(/\[WA:([6-9]\d{9})\]/);
  if (match && match[1]) {
    return match[1];
  }
  return null;
}

/**
 * Cleans bill notes for display by removing the embedded WhatsApp tag.
 */
export function cleanDisplayNotes(notes?: string | null): string {
  if (!notes) return '';
  return notes.replace(/\[WA:[6-9]\d{9}\]/g, '').trim();
}

/**
 * Prepares professional, formatted WhatsApp text for bill sharing.
 */
export function formatWhatsAppMessage(
  bill: PersistedBillResult,
  shopSettings?: ShopSettings | null
): string {
  const shopName = shopSettings?.shop_name?.trim() || DEFAULT_BUSINESS_NAME;
  const shopPhone = shopSettings?.phone || '';
  const customerName = bill.customer?.name || 'Customer';
  const financials = resolveBillFinancials(bill);
  const subtotalText = financials.subtotal.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const totalAmount = financials.finalAmount.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const formattedDate = new Date(bill.created_at || Date.now()).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const paymentStatus =
    bill.payment_mode === 'udhaar'
      ? 'Credit (Balance Due)'
      : `Paid via ${formatPaymentModeUpper(bill.payment_mode)}`;

  const itemsList = bill.items
    .map(
      (item, idx) =>
        `${idx + 1}. *${item.product_name}* - ${item.quantity} ${item.unit} @ ₹${item.unit_price} = ₹${item.total_price.toLocaleString('en-IN')}`
    )
    .join('\n');

  const notesText = cleanDisplayNotes(bill.notes);

  return (
    `🧾 *BILL INVOICE: ${bill.bill_number}*\n` +
    `🏪 *${shopName}*\n` +
    (shopPhone ? `📞 Contact: ${shopPhone}\n` : '') +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📅 *Date:* ${formattedDate}\n` +
    `👤 *Customer:* ${customerName}\n` +
    `📊 *Status:* ${paymentStatus}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🛍️ *Purchased Items (${bill.items.length}):*\n` +
    `${itemsList}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    (financials.hasAdjustment
      ? `🧾 *Subtotal:* ₹${subtotalText}\n` +
        `🏷️ *Discount / Round-off:* ${formatAdjustmentINR(financials.adjustment)}\n`
      : '') +
    `💰 *${financials.hasAdjustment ? 'FINAL AMOUNT' : 'GRAND TOTAL'}: ₹${totalAmount}*\n` +
    (notesText ? `📝 *Note:* ${notesText}\n` : '') +
    `\nThank you for choosing ${shopName}! 🙏`
  );
}
