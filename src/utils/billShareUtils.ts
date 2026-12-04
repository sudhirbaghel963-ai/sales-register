import { jsPDF } from 'jspdf';
import type { PersistedBillResult, ShopSettings } from '../types';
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

  const shopName = sanitizePdfText(shopSettings?.shop_name || 'Apex Trading Co.');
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
  let y = 9;

  // --- Header ---
  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(12);
  const titleLines = doc.splitTextToSize(shopName.toUpperCase(), contentWidth);
  doc.text(titleLines, pageWidth / 2, y, { align: 'center' });
  y += titleLines.length * 4.8;

  doc.setFont('DejaVuSans', 'normal');
  doc.setFontSize(8);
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
    y += 4.2;
  }

  // Dashed separator
  doc.setDrawColor(120);
  doc.setLineWidth(0.25);
  doc.setLineDashPattern([1.2, 1.2], 0);
  doc.line(marginX, y, rightX, y);
  y += 4.5;

  // --- Meta Section ---
  const drawMetaRow = (label: string, value: string, boldValue = false) => {
    doc.setFont('DejaVuSans', 'normal');
    doc.setFontSize(7.5);
    doc.text(label, marginX, y);

    doc.setFont('DejaVuSans', boldValue ? 'bold' : 'normal');
    const maxValWidth = contentWidth - 29;
    const valLines = doc.splitTextToSize(sanitizePdfText(value), maxValWidth);
    valLines.forEach((line: string, idx: number) => {
      doc.text(line, rightX, y + idx * 3.7, { align: 'right' });
    });
    y += Math.max(1, valLines.length) * 3.9;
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
  y += 1.5;

  // --- 5-Column Line Items Table ---
  // Page width 105mm (6mm margins => 93mm content: 6..99):
  // Item (30mm: 6..36) | Qty (11mm right: 49) | Unit (11mm left: 51..62) | Rate (15mm right: 78) | Amount (21mm right: 99)
  const colItemX = marginX;
  const colItemWidth = 30;
  const colQtyRightX = marginX + 43;
  const colUnitX = marginX + 45;
  const colUnitWidth = 11;
  const colRateRightX = rightX - 21;
  const colAmountRightX = rightX;

  doc.line(marginX, y, rightX, y);
  y += 3.8;
  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(7.2);
  doc.text('Item', colItemX, y);
  doc.text('Qty', colQtyRightX, y, { align: 'right' });
  doc.text('Unit', colUnitX, y);
  doc.text('Rate', colRateRightX, y, { align: 'right' });
  doc.text('Amount', colAmountRightX, y, { align: 'right' });
  y += 2.5;
  doc.line(marginX, y, rightX, y);
  y += 4;

  // Items
  doc.setFontSize(7.2);
  bill.items.forEach((item) => {
    const cleanName = sanitizePdfText(item.product_name || 'Item');
    const cleanUnit = sanitizePdfText(item.unit || 'Piece');

    doc.setFont('DejaVuSans', 'normal');
    const nameLines: string[] = doc.splitTextToSize(cleanName, colItemWidth);
    const unitLines: string[] = doc.splitTextToSize(cleanUnit, colUnitWidth);

    doc.text(nameLines, colItemX, y);
    doc.text(formatPdfQuantity(Number(item.quantity)), colQtyRightX, y, { align: 'right' });
    doc.text(unitLines[0] || cleanUnit, colUnitX, y);
    doc.text(`₹${formatPdfNumber(Number(item.unit_price))}`, colRateRightX, y, { align: 'right' });
    doc.setFont('DejaVuSans', 'bold');
    doc.text(`₹${formatPdfNumber(Number(item.total_price))}`, colAmountRightX, y, { align: 'right' });
    doc.setFont('DejaVuSans', 'normal');

    const lineCount = Math.max(1, nameLines.length);
    y += lineCount * 3.6 + 1.1;
  });

  // --- Totals Section ---
  y += 1;
  doc.line(marginX, y, rightX, y);
  y += 4.8;

  if (financials.hasAdjustment) {
    doc.setFont('DejaVuSans', 'normal');
    doc.setFontSize(8);
    doc.text('Subtotal:', marginX, y);
    doc.text(formatPdfCurrency(financials.subtotal), rightX, y, { align: 'right' });
    y += 4.3;

    doc.text('Discount / Round-off:', marginX, y);
    doc.text(formatAdjustmentINR(financials.adjustment), rightX, y, { align: 'right' });
    y += 4.8;
  }

  doc.setFont('DejaVuSans', 'bold');
  doc.setFontSize(9.5);
  doc.text(financials.hasAdjustment ? 'FINAL AMOUNT:' : 'TOTAL AMOUNT:', marginX, y);
  doc.text(formatPdfCurrency(financials.finalAmount), rightX, y, { align: 'right' });
  y += 5.2;

  doc.setFont('DejaVuSans', 'normal');
  doc.setFontSize(7.5);
  doc.text(`Items Count: ${bill.items.length}`, marginX, y);
  y += 4.2;

  const notesText = sanitizePdfText(cleanDisplayNotes(bill.notes));
  if (notesText) {
    doc.setFont('DejaVuSans', 'italic');
    doc.setFontSize(7.2);
    const noteLines = doc.splitTextToSize(`Note: ${notesText}`, contentWidth);
    doc.text(noteLines, marginX, y);
    y += noteLines.length * 3.6 + 1;
  }

  // --- Footer ---
  y += 1.5;
  doc.line(marginX, y, rightX, y);
  y += 4.5;

  doc.setFont('DejaVuSans', 'normal');
  doc.setFontSize(7.5);
  const footerLines = doc.splitTextToSize(footerMessage, contentWidth);
  doc.text(footerLines, pageWidth / 2, y, { align: 'center' });
  y += footerLines.length * 3.7 + 0.5;

  doc.setFontSize(6.8);
  doc.text('Generated by Apex Ledger POS', pageWidth / 2, y, { align: 'center' });
  y += 4;

  return y;
}

/**
 * Generates an accurately measured, cleanly aligned PDF receipt using jsPDF
 * with embedded DejaVuSans Unicode TTF fonts supporting the Indian Rupee (₹) glyph.
 */
export function generateBillPDF(
  bill: PersistedBillResult,
  shopSettings?: ShopSettings | null
): { doc: jsPDF; blob: Blob; file: File; fileName: string } {
  const pageWidth = 105;

  // Two-pass layout: measure exact content height first so multi-line items/notes never clip
  const measureDoc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, 400],
  });
  registerPdfFonts(measureDoc);
  const requiredHeight = renderReceiptIntoDoc(measureDoc, bill, shopSettings);
  const finalHeight = Math.max(135, Math.ceil(requiredHeight + 5));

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
