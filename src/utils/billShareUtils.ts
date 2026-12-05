import { jsPDF } from 'jspdf';
import type { PersistedBillResult, ShopSettings } from '../types';
import { DEFAULT_BUSINESS_NAME } from '../types';
import {
  validateIndianPhone,
  encodeBillNotes,
  extractWhatsAppNumberFromNotes,
  cleanDisplayNotes,
  formatWhatsAppMessage,
} from './phoneNotesUtils';
import { formatPaymentModeUpper } from './paymentModeUtils';
import { formatAdjustmentINR, resolveBillFinancials, roundCurrency } from './billAdjustmentUtils';
import {
  DEJAVU_SANS_REGULAR_B64,
  DEJAVU_SANS_BOLD_B64,
  DEJAVU_SANS_OBLIQUE_B64,
  RECEIPT_LOGO_PNG_DATA_URI,
} from './pdfFonts';

export {
  validateIndianPhone,
  encodeBillNotes,
  extractWhatsAppNumberFromNotes,
  cleanDisplayNotes,
  formatWhatsAppMessage,
};

function registerPdfFonts(doc: jsPDF): void {
  doc.addFileToVFS('DejaVuSans.ttf', DEJAVU_SANS_REGULAR_B64);
  doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');

  doc.addFileToVFS('DejaVuSans-Bold.ttf', DEJAVU_SANS_BOLD_B64);
  doc.addFont('DejaVuSans-Bold.ttf', 'DejaVuSans', 'bold');

  doc.addFileToVFS('DejaVuSans-Oblique.ttf', DEJAVU_SANS_OBLIQUE_B64);
  doc.addFont('DejaVuSans-Oblique.ttf', 'DejaVuSans', 'italic');
}

function formatPdfNumber(value: number): string {
  return roundCurrency(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatPdfCurrency(value: number): string {
  return `₹${formatPdfNumber(value)}`;
}

function formatPdfQuantity(quantity: number): string {
  const n = Number(quantity) || 0;
  return Number.isInteger(n)
    ? n.toLocaleString('en-IN')
    : n.toLocaleString('en-IN', { maximumFractionDigits: 3 });
}

/**
 * Normalizes punctuation and spaces to characters present in the embedded
 * DejaVuSans font subset, stripping any unsupported formatting characters.
 */
function sanitizePdfText(text: string): string {
  return String(text || '')
    .replace(/\u00A0/g, ' ')
    .replace(/\u00B9/g, '');
}

function renderReceiptIntoDoc(
  doc: jsPDF,
  bill: PersistedBillResult,
  shopSettings?: ShopSettings | null
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 6;
  const rightX = pageWidth - marginX;
  const contentWidth = rightX - marginX;
  const financials = resolveBillFinancials(bill);

  const shopName = sanitizePdfText(shopSettings?.shop_name?.trim() || DEFAULT_BUSINESS_NAME);
  const shopAddress = sanitizePdfText(shopSettings?.address || '123 Market Road, Commercial Complex');
  const shopPhone = sanitizePdfText(shopSettings?.phone || '+91 98765 43210');
  const shopGstin = sanitizePdfText(shopSettings?.gstin || '');
  const footerMessage = sanitizePdfText(
    shopSettings?.receipt_footer_message || 'Thank you for your business!'
  );

  const formattedDate = new Date(bill.created_at || Date.now()).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const formattedTime = new Date(bill.created_at || Date.now()).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  doc.setCharSpace(0);
  let y = 6.5;

  // --- Centered Storefront Logo (matching ThermalReceipt.tsx) ---
  try {
    const logoSize = 11;
    doc.addImage(
      RECEIPT_LOGO_PNG_DATA_URI,
      'PNG',
      (pageWidth - logoSize) / 2,
      y,
      logoSize,
      logoSize
    );
    y += logoSize + 4.2;
  } catch {
    // Proceed gracefully if image embedding fails
  }

  // --- Header ---
  doc.setTextColor(0, 0, 0);
  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(12);
  const titleLines = doc.splitTextToSize(shopName.toUpperCase(), contentWidth);
  doc.text(titleLines, pageWidth / 2, y, { align: 'center' });
  y += titleLines.length * 4.6 + 0.8;

  doc.setFont('DejaVuSans', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(82, 82, 91); // zinc-600
  if (shopAddress) {
    const addressLines = doc.splitTextToSize(shopAddress, contentWidth);
    doc.text(addressLines, pageWidth / 2, y, { align: 'center' });
    y += addressLines.length * 3.7;
  }
  if (shopPhone) {
    doc.text(`Ph: ${shopPhone}`, pageWidth / 2, y, { align: 'center' });
    y += 3.7;
  }
  if (shopGstin) {
    doc.setFont('DejaVuSans', 'bold');
    doc.text(`GSTIN: ${shopGstin}`, pageWidth / 2, y, { align: 'center' });
    y += 4.0;
  }
  y += 0.8;

  const drawDashedRule = (ruleY: number) => {
    doc.setDrawColor(161, 161, 170); // zinc-400
    doc.setLineWidth(0.22);
    doc.setLineDashPattern([1.1, 1.1], 0);
    doc.line(marginX, ruleY, rightX, ruleY);
  };

  drawDashedRule(y);
  y += 4.5;

  // --- Meta Section ---
  const drawMetaRow = (label: string, value: string, boldValue = false) => {
    doc.setFont('DejaVuSans', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(82, 82, 91);
    doc.text(label, marginX, y);

    doc.setFont('DejaVuSans', boldValue ? 'bold' : 'normal');
    doc.setTextColor(boldValue ? 0 : 24, boldValue ? 0 : 24, boldValue ? 0 : 27);
    const maxValWidth = contentWidth - 28;
    const valLines = doc.splitTextToSize(sanitizePdfText(value), maxValWidth);
    valLines.forEach((line: string, idx: number) => {
      doc.text(line, rightX, y + idx * 3.7, { align: 'right' });
    });
    y += Math.max(1, valLines.length) * 4.1;
  };

  drawMetaRow('Invoice No:', bill.bill_number, true);
  drawMetaRow('Date & Time:', `${formattedDate} ${formattedTime}`, false);
  drawMetaRow(
    'Customer:',
    bill.customer ? bill.customer.name : 'Walk-in Customer',
    true
  );

  const waNum =
    bill.whatsapp_number ||
    bill.customer?.phone ||
    extractWhatsAppNumberFromNotes(bill.notes);
  if (waNum) {
    drawMetaRow('Mobile / WA:', waNum, false);
  }

  drawMetaRow('Payment Tender:', formatPaymentModeUpper(bill.payment_mode), true);
  y += 1.2;

  // --- 4-Column Line Items Table (matching ThermalReceipt.tsx: Item | Qty | Rate | Amount with "Unit: ..." sub-line) ---
  // Usable width on 100mm page with 6mm margins = 88mm (x = 6..94):
  // Item (40mm: 6..46) | Qty centered (54) | Rate right (75) | Amount right (94)
  const colItemX = marginX;
  const colItemWidth = 40;
  const colQtyCenterX = marginX + 48;
  const colRateRightX = rightX - 19;
  const colAmountRightX = rightX;

  drawDashedRule(y);
  y += 4.0;

  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(0, 0, 0);
  doc.text('Item', colItemX, y);
  doc.text('Qty', colQtyCenterX, y, { align: 'center' });
  doc.text('Rate', colRateRightX, y, { align: 'right' });
  doc.text('Amount', colAmountRightX, y, { align: 'right' });
  y += 2.2;

  // Thin rule under table header
  doc.setDrawColor(161, 161, 170);
  doc.setLineDashPattern([], 0);
  doc.setLineWidth(0.22);
  doc.line(marginX, y, rightX, y);
  y += 4.0;

  // Items
  bill.items.forEach((item, idx) => {
    const cleanName = sanitizePdfText(item.product_name || 'Item');
    const cleanUnit = sanitizePdfText(item.unit || 'Piece');

    doc.setFont('DejaVuSans', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(0, 0, 0);
    const nameLines: string[] = doc.splitTextToSize(cleanName, colItemWidth);
    doc.text(nameLines, colItemX, y);

    doc.text(formatPdfQuantity(Number(item.quantity)), colQtyCenterX, y, { align: 'center' });

    doc.setFont('DejaVuSans', 'normal');
    doc.setTextColor(24, 24, 27);
    doc.text(formatPdfNumber(Number(item.unit_price)), colRateRightX, y, { align: 'right' });

    doc.setFont('DejaVuSans', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text(formatPdfNumber(Number(item.total_price)), colAmountRightX, y, { align: 'right' });

    // Unit sub-line directly beneath product name (exact ThermalReceipt style)
    const unitY = y + nameLines.length * 3.6 + 0.1;
    doc.setFont('DejaVuSans', 'normal');
    doc.setFontSize(7.0);
    doc.setTextColor(113, 113, 122); // zinc-500
    doc.text(`Unit: ${cleanUnit}`, colItemX, unitY);

    y = unitY + 2.6;

    // Subtle divider between items
    if (idx < bill.items.length - 1) {
      doc.setDrawColor(228, 228, 231); // zinc-200
      doc.setLineDashPattern([], 0);
      doc.setLineWidth(0.18);
      doc.line(marginX, y, rightX, y);
      y += 3.4;
    }
  });

  y += 1.0;
  drawDashedRule(y);
  y += 5.0;

  // --- Totals Section ---
  if (financials.hasAdjustment) {
    doc.setFont('DejaVuSans', 'normal');
    doc.setFontSize(8.0);
    doc.setTextColor(82, 82, 91);
    doc.text('Subtotal:', marginX, y);
    doc.setTextColor(24, 24, 27);
    doc.text(formatPdfCurrency(financials.subtotal), rightX, y, { align: 'right' });
    y += 4.3;

    doc.setTextColor(82, 82, 91);
    doc.text('Discount / Round-off:', marginX, y);
    doc.setFont('DejaVuSans', 'bold');
    doc.setTextColor(24, 24, 27);
    doc.text(formatAdjustmentINR(financials.adjustment), rightX, y, { align: 'right' });
    y += 5.0;
  }

  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(0, 0, 0);
  doc.text(financials.hasAdjustment ? 'FINAL AMOUNT:' : 'GRAND TOTAL:', marginX, y);
  doc.text(formatPdfCurrency(financials.finalAmount), rightX, y, { align: 'right' });
  y += 5.0;

  doc.setFont('DejaVuSans', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(82, 82, 91);
  doc.text('Items Total Count:', marginX, y);
  doc.text(`${bill.items.length} item(s)`, rightX, y, { align: 'right' });
  y += 4.0;

  const notesText = sanitizePdfText(cleanDisplayNotes(bill.notes));
  if (notesText) {
    doc.setFont('DejaVuSans', 'italic');
    doc.setFontSize(7.2);
    doc.setTextColor(113, 113, 122);
    const noteLines = doc.splitTextToSize(`Note: ${notesText}`, contentWidth);
    doc.text(noteLines, marginX, y);
    y += noteLines.length * 3.6 + 0.8;
  }

  // --- Footer ---
  y += 1.2;
  drawDashedRule(y);
  y += 4.8;

  doc.setFont('DejaVuSans', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(63, 63, 70);
  const footerLines = doc.splitTextToSize(footerMessage, contentWidth);
  doc.text(footerLines, pageWidth / 2, y, { align: 'center' });
  y += footerLines.length * 3.8 + 0.6;

  doc.setFontSize(6.8);
  doc.setTextColor(161, 161, 170);
  doc.text('Generated by Apex Ledger POS', pageWidth / 2, y, { align: 'center' });
  y += 3.5;

  return y;
}

/**
 * Generates a ThermalReceipt-styled PDF receipt using jsPDF with the storefront logo,
 * 4-column items + "Unit: ..." sub-line, and embedded DejaVuSans Unicode Rupee (₹) fonts.
 */
export function generateBillPDF(
  bill: PersistedBillResult,
  shopSettings?: ShopSettings | null
): { doc: jsPDF; blob: Blob; file: File; fileName: string } {
  const pageWidth = 100;

  // Two-pass layout: measure exact content height first so multi-line items/notes never clip
  const measureDoc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, 400],
  });
  registerPdfFonts(measureDoc);
  const requiredHeight = renderReceiptIntoDoc(measureDoc, bill, shopSettings);
  const finalHeight = Math.max(120, Math.ceil(requiredHeight + 4));

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, finalHeight],
  });
  registerPdfFonts(doc);
  renderReceiptIntoDoc(doc, bill, shopSettings);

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
