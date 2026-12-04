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
import { formatAdjustmentINR, resolveBillFinancials } from './billAdjustmentUtils';

export {
  validateIndianPhone,
  encodeBillNotes,
  extractWhatsAppNumberFromNotes,
  cleanDisplayNotes,
  formatWhatsAppMessage,
};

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
  const financials = resolveBillFinancials(bill);
  const baseHeight = financials.hasAdjustment ? 128 : 120;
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
  doc.text(formatPaymentModeUpper(bill.payment_mode), 75, y, { align: 'right' });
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

  if (financials.hasAdjustment) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('Subtotal:', 5, y);
    doc.text(`₹${financials.subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 75, y, {
      align: 'right',
    });
    y += 4;

    doc.text('Discount / Round-off:', 5, y);
    doc.text(formatAdjustmentINR(financials.adjustment), 75, y, {
      align: 'right',
    });
    y += 4.5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(financials.hasAdjustment ? 'FINAL AMOUNT:' : 'TOTAL AMOUNT:', 5, y);
  doc.text(`₹${financials.finalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, 75, y, {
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
