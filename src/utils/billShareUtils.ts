import { jsPDF } from 'jspdf';
import type { PersistedBillResult, ShopSettings } from '../types';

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

  // Strip all non-digit characters
  let digits = input.replace(/\D/g, '');

  // Strip leading 91 if 12 digits
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    // Strip leading 0 if 11 digits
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
  const shopName = shopSettings?.shop_name || 'Apex Trading Co.';
  const shopPhone = shopSettings?.phone || '';
  const customerName = bill.customer?.name || 'Customer';
  const totalAmount = bill.total_amount.toLocaleString('en-IN', {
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
      ? 'Udhaar (Credit Due)'
      : `Paid via ${bill.payment_mode.toUpperCase()}`;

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
    `💰 *GRAND TOTAL: ₹${totalAmount}*\n` +
    (notesText ? `📝 *Note:* ${notesText}\n` : '') +
    `\nThank you for choosing ${shopName}! 🙏`
  );
}

/**
 * Generates an 80mm PDF receipt using jsPDF.
 */
export function generateBillPDF(
  bill: PersistedBillResult,
  shopSettings?: ShopSettings | null
): { doc: jsPDF; blob: Blob; file: File; fileName: string } {
  const shopName = shopSettings?.shop_name || 'Apex Trading Co.';
  const shopAddress = shopSettings?.address || '123 Market Road, Commercial Complex';
  const shopPhone = shopSettings?.phone || '+91 98765 43210';
  const shopGstin = shopSettings?.gstin || '';
  const footerMessage = shopSettings?.receipt_footer_message || 'Thank you for your business!';

  const formattedDate = new Date(bill.created_at || Date.now()).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const formattedTime = new Date(bill.created_at || Date.now()).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  // Calculate dynamic page height for 80mm thermal/receipt format
  const baseHeight = 120;
  const itemsHeight = bill.items.length * 8;
  const totalHeight = Math.max(140, baseHeight + itemsHeight);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [80, totalHeight],
  });

  const pageWidth = 80;
  let y = 8;

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(shopName.toUpperCase(), pageWidth / 2, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  if (shopAddress) {
    const addressLines = doc.splitTextToSize(shopAddress, 70);
    doc.text(addressLines, pageWidth / 2, y, { align: 'center' });
    y += addressLines.length * 3.5;
  }
  if (shopPhone) {
    doc.text(`Ph: ${shopPhone}`, pageWidth / 2, y, { align: 'center' });
    y += 3.5;
  }
  if (shopGstin) {
    doc.setFont('helvetica', 'bold');
    doc.text(`GSTIN: ${shopGstin}`, pageWidth / 2, y, { align: 'center' });
    y += 4;
  }

  // Dashed separator
  doc.setLineWidth(0.2);
  doc.setLineDashPattern([1, 1], 0);
  doc.line(5, y, 75, y);
  y += 4;

  // Meta Section
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text('Invoice No:', 5, y);
  doc.setFont('helvetica', 'bold');
  doc.text(bill.bill_number, 75, y, { align: 'right' });
  y += 4;

  doc.setFont('helvetica', 'normal');
  doc.text('Date & Time:', 5, y);
  doc.text(`${formattedDate} ${formattedTime}`, 75, y, { align: 'right' });
  y += 4;

  doc.text('Customer:', 5, y);
  doc.setFont('helvetica', 'bold');
  doc.text(bill.customer ? bill.customer.name : 'Walk-in Customer', 75, y, { align: 'right' });
  y += 4;

  const waNum = bill.whatsapp_number || bill.customer?.phone || extractWhatsAppNumberFromNotes(bill.notes);
  if (waNum) {
    doc.setFont('helvetica', 'normal');
    doc.text('Mobile / WA:', 5, y);
    doc.text(waNum, 75, y, { align: 'right' });
    y += 4;
  }

  doc.setFont('helvetica', 'normal');
  doc.text('Payment Tender:', 5, y);
  doc.setFont('helvetica', 'bold');
  doc.text(bill.payment_mode.toUpperCase(), 75, y, { align: 'right' });
  y += 5;

  // Items Table Header
  doc.line(5, y, 75, y);
  y += 3.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('Item', 5, y);
  doc.text('Qty', 42, y, { align: 'center' });
  doc.text('Rate', 56, y, { align: 'right' });
  doc.text('Amount', 75, y, { align: 'right' });
  y += 2.5;
  doc.line(5, y, 75, y);
  y += 4;

  // Items
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  bill.items.forEach((item) => {
    // Truncate long item names
    let name = item.product_name;
    if (name.length > 20) name = name.slice(0, 19) + '…';

    doc.text(name, 5, y);
    doc.text(`${item.quantity} ${item.unit}`, 42, y, { align: 'center' });
    doc.text(`₹${Number(item.unit_price).toFixed(2)}`, 56, y, { align: 'right' });
    doc.text(`₹${Number(item.total_price).toFixed(2)}`, 75, y, { align: 'right' });
    y += 4.5;
  });

  // Total Section
  y += 1;
  doc.line(5, y, 75, y);
  y += 4.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('TOTAL AMOUNT:', 5, y);
  doc.text(`₹${bill.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 75, y, {
    align: 'right',
  });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Items Count: ${bill.items.length}`, 5, y);
  y += 4;

  const notesText = cleanDisplayNotes(bill.notes);
  if (notesText) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7);
    doc.text(`Note: ${notesText}`, 5, y);
    y += 4;
  }

  // Footer
  y += 2;
  doc.line(5, y, 75, y);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(footerMessage, pageWidth / 2, y, { align: 'center' });
  y += 3.5;
  doc.setFontSize(6.5);
  doc.text('Generated by Apex Ledger POS', pageWidth / 2, y, { align: 'center' });

  const fileName = `Bill_${bill.bill_number.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], fileName, { type: 'application/pdf' });

  return { doc, blob, file, fileName };
}

/**
 * Downloads the generated PDF receipt directly.
 */
export function downloadBillPDF(bill: PersistedBillResult, shopSettings?: ShopSettings | null): void {
  const { doc, fileName } = generateBillPDF(bill, shopSettings);
  doc.save(fileName);
}

/**
 * Constructs the direct WhatsApp URL for a clean 10-digit Indian phone (or universal send URL if no phone)
 * with the pre-filled invoice message.
 */
export function getWhatsAppUrl(cleanPhone?: string, message?: string): string {
  const encodedText = message ? encodeURIComponent(message) : '';
  if (cleanPhone && cleanPhone.trim()) {
    return `https://wa.me/91${cleanPhone.trim()}${encodedText ? `?text=${encodedText}` : ''}`;
  }
  return `https://api.whatsapp.com/send${encodedText ? `?text=${encodedText}` : ''}`;
}

/**
 * Directly redirects or opens WhatsApp with the prefilled invoice message.
 * - On mobile devices (Android/iOS): window.location.href directly triggers the OS deep-link into WhatsApp.
 * - On desktop browsers: window.open opens WhatsApp Web or WhatsApp Desktop in a new tab without closing the POS register.
 */
export function redirectToWhatsApp(cleanPhone?: string, message?: string): string {
  const waUrl = getWhatsAppUrl(cleanPhone, message);

  if (typeof window !== 'undefined') {
    const isMobile =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

    if (isMobile) {
      window.location.href = waUrl;
    } else {
      window.open(waUrl, '_blank', 'noopener,noreferrer');
    }
  }

  return waUrl;
}

/**
 * Directly redirects to WhatsApp with formatted bill invoice details.
 * Immediate, synchronous execution guarantees instant redirection with zero popup blocker interference.
 */
export function sendBillDirectToWhatsApp(
  bill: PersistedBillResult,
  targetPhone?: string,
  shopSettings?: ShopSettings | null
): { success: boolean; waUrl: string } {
  let cleanPhone = '';
  if (targetPhone && targetPhone.trim()) {
    const val = validateIndianPhone(targetPhone);
    if (val.isValid) {
      cleanPhone = val.cleanPhone;
    }
  }

  const message = formatWhatsAppMessage(bill, shopSettings);
  const waUrl = redirectToWhatsApp(cleanPhone, message);

  return { success: true, waUrl };
}

/**
 * Shares the actual bill PDF document file:
 * - On mobile devices (Android PWA, iOS): Uses Web Share API with navigator.canShare({ files })
 *   and navigator.share({ files: [file] }) so the native Android share sheet opens with the PDF
 *   attachment ready to select WhatsApp and send as a Document.
 * - On desktop or unsupported browsers: Downloads Bill_[BillNumber].pdf directly and opens WhatsApp
 *   for manual document attachment (📎 > Document).
 */
export async function shareBillPDF(
  bill: PersistedBillResult,
  targetPhone?: string,
  shopSettings?: ShopSettings | null
): Promise<{
  success: boolean;
  method: 'web_share' | 'desktop_manual';
  fileName: string;
  message?: string;
  error?: string;
}> {
  const { file, fileName } = generateBillPDF(bill, shopSettings);

  // 1. Mobile devices (Android PWA, iOS) supporting Web Share API with files
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: `Bill ${bill.bill_number}`,
        files: [file],
      });
      return {
        success: true,
        method: 'web_share',
        fileName,
        message: 'Share sheet opened. Select WhatsApp and confirm sending the PDF document.',
      };
    } catch (err: any) {
      if (err.name === 'AbortError') {
        return {
          success: false,
          method: 'web_share',
          fileName,
          error: 'Share was cancelled.',
        };
      }
      console.warn('Native file share failed, falling back to manual attachment workflow:', err);
    }
  }

  // 2. Desktop or unsupported browsers: Automatically download PDF receipt
  try {
    downloadBillPDF(bill, shopSettings);
  } catch (downloadErr) {
    console.warn('PDF download failed:', downloadErr);
  }

  // If a valid phone number is provided, open WhatsApp Web/chat for manual attachment
  let cleanPhone = '';
  if (targetPhone && targetPhone.trim()) {
    const val = validateIndianPhone(targetPhone);
    if (val.isValid) {
      cleanPhone = val.cleanPhone;
    }
  }

  if (cleanPhone && typeof window !== 'undefined') {
    const waUrl = `https://web.whatsapp.com/send/?phone=91${cleanPhone}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  }

  return {
    success: true,
    method: 'desktop_manual',
    fileName,
    message: cleanPhone
      ? `PDF downloaded (${fileName}). In WhatsApp, click 📎 (Attach) > Document and send the downloaded PDF.`
      : `PDF downloaded (${fileName}). Open WhatsApp, click 📎 (Attach) > Document and send the downloaded PDF.`,
  };
}

/**
 * Backward-compatible wrapper for sharing bill as a PDF document.
 */
export async function shareBillViaWhatsApp(
  bill: PersistedBillResult,
  targetPhone?: string,
  shopSettings?: ShopSettings | null
): Promise<{
  success: boolean;
  method: 'web_share' | 'desktop_manual';
  fileName: string;
  message?: string;
  error?: string;
}> {
  return shareBillPDF(bill, targetPhone, shopSettings);
}
