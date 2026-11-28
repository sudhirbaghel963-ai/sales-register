import React, { useState } from 'react';
import type { PersistedBillResult, ShopSettings } from '../../types';
import {
  validateIndianPhone,
  extractWhatsAppNumberFromNotes,
  cleanDisplayNotes,
  sendBillDirectToWhatsApp,
  shareBillPDF,
  downloadBillPDF,
} from '../../utils/billShareUtils';

interface ThermalReceiptProps {
  bill: PersistedBillResult;
  shopSettings?: ShopSettings | null;
  onClose: () => void;
  onNewBill: () => void;
}

export const ThermalReceipt: React.FC<ThermalReceiptProps> = ({
  bill,
  shopSettings,
  onClose,
  onNewBill,
}) => {
  const initialPhone =
    bill.whatsapp_number ||
    extractWhatsAppNumberFromNotes(bill.notes) ||
    bill.customer?.phone ||
    '';

  const [sharePhone, setSharePhone] = useState(
    initialPhone ? validateIndianPhone(initialPhone).cleanPhone || initialPhone : ''
  );
  const [showPhoneEdit, setShowPhoneEdit] = useState(!initialPhone);
  const [isSharing, setIsSharing] = useState(false);
  const [shareStatus, setShareStatus] = useState<{ type: 'success' | 'info' | 'error'; msg: string } | null>(null);

  const handlePrint = () => {
    window.print();
  };

  const handleSendBillDirect = () => {
    setShareStatus(null);
    let validCleanPhone: string | undefined = undefined;

    if (sharePhone && sharePhone.trim()) {
      const validation = validateIndianPhone(sharePhone);
      if (!validation.isValid) {
        setShareStatus({ type: 'error', msg: validation.error || 'Invalid 10-digit mobile number' });
        return;
      }
      validCleanPhone = validation.cleanPhone;
    }

    try {
      sendBillDirectToWhatsApp(bill, validCleanPhone, shopSettings);
      setShareStatus({
        type: 'success',
        msg: 'Redirecting directly to WhatsApp...',
      });
    } catch (err: any) {
      setShareStatus({ type: 'error', msg: err.message || 'Failed to redirect to WhatsApp' });
    }
  };

  const handleSharePDFDocument = async () => {
    setShareStatus(null);
    let validCleanPhone: string | undefined = undefined;

    if (sharePhone && sharePhone.trim()) {
      const validation = validateIndianPhone(sharePhone);
      if (validation.isValid) {
        validCleanPhone = validation.cleanPhone;
      }
    }

    setIsSharing(true);
    try {
      const result = await shareBillPDF(bill, validCleanPhone, shopSettings);
      if (result.success) {
        setShareStatus({
          type: 'success',
          msg: result.message || 'PDF attachment ready. Select WhatsApp and confirm sending.',
        });
      } else {
        setShareStatus({
          type: result.error?.includes('cancelled') ? 'info' : 'error',
          msg: result.error || 'Failed to share PDF document.',
        });
      }
    } catch (err: any) {
      setShareStatus({ type: 'error', msg: err.message || 'Share action failed' });
    } finally {
      setIsSharing(false);
    }
  };

  const shopName = shopSettings?.shop_name || 'Apex Trading Co.';
  const shopAddress = shopSettings?.address || '123 Market Road, Commercial Complex';
  const shopPhone = shopSettings?.phone || '+91 98765 43210';
  const shopGstin = shopSettings?.gstin;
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

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-border rounded-xl shadow-2xl max-w-sm w-full my-auto flex flex-col max-h-[92vh]">
        {/* Modal Controls (Hidden in Print) */}
        <div className="p-3 border-b border-border flex items-center justify-between bg-light-background rounded-t-xl print:hidden">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
            <span className="material-symbols-outlined text-[18px] text-success-dark">check_circle</span>
            <span>Bill Generated Successfully</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* 80mm Thermal Receipt Content */}
        <div id="thermal-receipt" className="p-6 overflow-y-auto text-black font-mono text-[12px] leading-tight select-text">
          {/* Shop Header */}
          <div className="text-center space-y-1 pb-3 border-b border-dashed border-zinc-400">
            <img
              src="/logo.png"
              alt="Logo"
              className="w-10 h-10 mx-auto rounded-lg object-cover mb-1.5"
            />
            <h2 className="text-base font-bold font-sans tracking-tight text-black uppercase">
              {shopName}
            </h2>
            {shopAddress && <p className="text-[11px] text-zinc-600">{shopAddress}</p>}
            {shopPhone && <p className="text-[11px] text-zinc-600">Ph: {shopPhone}</p>}
            {shopGstin && <p className="text-[11px] text-zinc-600 font-bold">GSTIN: {shopGstin}</p>}
          </div>

          {/* Bill Meta */}
          <div className="py-2.5 border-b border-dashed border-zinc-400 space-y-1 text-[11px]">
            <div className="flex justify-between">
              <span className="text-zinc-600">Invoice No:</span>
              <span className="font-bold text-black">{bill.bill_number}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-600">Date &amp; Time:</span>
              <span>{formattedDate} {formattedTime}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-600">Customer:</span>
              <span className="font-semibold text-black">
                {bill.customer ? bill.customer.name : 'Walk-in Customer'}
              </span>
            </div>
            {bill.customer?.phone && (
              <div className="flex justify-between">
                <span className="text-zinc-600">Phone:</span>
                <span>{bill.customer.phone}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-zinc-600">Payment Tender:</span>
              <span className="font-bold uppercase text-black">{bill.payment_mode}</span>
            </div>
          </div>

          {/* Line Items Table */}
          <div className="py-2.5 border-b border-dashed border-zinc-400">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-zinc-400 pb-1">
                  <th className="font-bold pb-1 text-left">Item</th>
                  <th className="font-bold pb-1 text-center">Qty</th>
                  <th className="font-bold pb-1 text-right">Rate</th>
                  <th className="font-bold pb-1 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {bill.items.map((item, idx) => (
                  <tr key={idx} className="align-top">
                    <td className="py-1 pr-1">
                      <div className="font-bold">{item.product_name}</div>
                      <div className="text-[10px] text-zinc-500">Unit: {item.unit}</div>
                    </td>
                    <td className="py-1 text-center font-bold">
                      {item.quantity}
                    </td>
                    <td className="py-1 text-right">
                      {item.unit_price.toFixed(2)}
                    </td>
                    <td className="py-1 text-right font-bold">
                      {item.total_price.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Grand Total */}
          <div className="py-3 border-b border-dashed border-zinc-400 space-y-1">
            <div className="flex justify-between text-sm font-bold pt-1">
              <span>GRAND TOTAL:</span>
              <span className="text-base font-extrabold font-sans">
                ₹{bill.total_amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex justify-between text-[11px] text-zinc-600">
              <span>Items Total Count:</span>
              <span>{bill.items.length} item(s)</span>
            </div>
            {cleanDisplayNotes(bill.notes) && (
              <div className="text-[10px] text-zinc-500 pt-1 italic">
                Note: {cleanDisplayNotes(bill.notes)}
              </div>
            )}
          </div>

          {/* Footer Message */}
          <div className="text-center pt-3 text-[11px] text-zinc-600 space-y-1">
            <p className="font-medium">{footerMessage}</p>
            <p className="text-[9px] text-zinc-400">Generated by Apex Ledger POS</p>
          </div>
        </div>

        {/* WhatsApp & PDF Sharing Section (Hidden in Print) */}
        <div className="p-3 bg-emerald-50/70 border-t border-emerald-100 space-y-2 print:hidden">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5 font-bold text-emerald-900">
              <span className="w-5 h-5 rounded-full bg-[#25D366] text-white flex items-center justify-center text-[12px] font-bold">
                📱
              </span>
              <span>Send Bill on WhatsApp</span>
            </div>
            {sharePhone && !showPhoneEdit && (
              <button
                type="button"
                onClick={() => setShowPhoneEdit(true)}
                className="text-[11px] text-emerald-700 hover:underline font-semibold"
              >
                Change (+91 {sharePhone})
              </button>
            )}
          </div>

          {showPhoneEdit ? (
            <div className="space-y-1.5">
              <div className="flex gap-1.5">
                <div className="flex items-center bg-white border border-emerald-300 rounded-lg px-2 flex-1 shadow-xs focus-within:ring-1 focus-within:ring-[#25D366]">
                  <span className="text-xs font-semibold text-zinc-500 mr-1 select-none">+91</span>
                  <input
                    type="tel"
                    maxLength={10}
                    value={sharePhone}
                    onChange={(e) => setSharePhone(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 10-digit mobile number"
                    className="w-full py-1.5 text-xs text-text-primary focus:outline-none font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSendBillDirect}
                  disabled={sharePhone.length > 0 && sharePhone.length !== 10}
                  className="px-4 py-1.5 bg-[#25D366] hover:bg-[#20bd5a] active:scale-[0.98] disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1 transition shrink-0"
                >
                  <span className="material-symbols-outlined text-[16px]">send</span>
                  <span>Send Bill</span>
                </button>
              </div>
              <div className="flex items-center justify-between pt-0.5">
                <button
                  type="button"
                  onClick={handleSharePDFDocument}
                  disabled={isSharing}
                  className="text-[11px] text-emerald-800 hover:underline flex items-center gap-1 font-medium"
                >
                  <span className="material-symbols-outlined text-[14px]">attach_file</span>
                  <span>{isSharing ? 'Sharing Document...' : 'Or share as PDF Document'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadBillPDF(bill, shopSettings)}
                  className="text-[11px] text-zinc-600 hover:underline flex items-center gap-1 font-medium"
                >
                  <span className="material-symbols-outlined text-[14px] text-danger">picture_as_pdf</span>
                  <span>Download PDF</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleSendBillDirect}
                  className="flex-1 py-2 px-3 bg-[#25D366] hover:bg-[#20bd5a] active:scale-[0.98] text-white text-xs font-bold rounded-lg shadow-sm flex items-center justify-center gap-1.5 transition"
                >
                  <span className="material-symbols-outlined text-[16px]">send</span>
                  <span>Send Bill {sharePhone ? `(+91 ${sharePhone})` : 'to WhatsApp'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadBillPDF(bill, shopSettings)}
                  title="Download PDF Bill Receipt"
                  className="px-3 py-2 bg-white hover:bg-zinc-100 text-zinc-700 border border-zinc-200 rounded-lg shadow-xs transition flex items-center justify-center gap-1 text-xs font-semibold"
                >
                  <span className="material-symbols-outlined text-[16px] text-danger">picture_as_pdf</span>
                  <span className="hidden sm:inline">PDF</span>
                </button>
              </div>
              <div className="flex items-center justify-start pt-0.5">
                <button
                  type="button"
                  onClick={handleSharePDFDocument}
                  disabled={isSharing}
                  className="text-[11px] text-emerald-800 hover:underline flex items-center gap-1 font-medium"
                >
                  <span className="material-symbols-outlined text-[14px]">attach_file</span>
                  <span>{isSharing ? 'Preparing...' : 'Share as PDF Document attachment instead'}</span>
                </button>
              </div>
            </div>
          )}

          {shareStatus && (
            <div
              className={`text-[11px] font-medium p-2 rounded-lg leading-relaxed ${
                shareStatus.type === 'error'
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : shareStatus.type === 'info'
                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                  : 'bg-emerald-100/70 text-emerald-800 border border-emerald-200'
              }`}
            >
              {shareStatus.msg}
            </div>
          )}
        </div>

        {/* Action Buttons (Hidden in Print) */}
        <div className="p-3 border-t border-border bg-light-background rounded-b-xl flex items-center gap-2 print:hidden">
          <button
            onClick={handlePrint}
            className="flex-1 py-2 px-3 bg-primary hover:bg-primary-hover active:scale-[0.98] text-white text-xs font-semibold rounded-lg shadow-sm flex items-center justify-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[16px]">print</span>
            Print 80mm Thermal
          </button>
          <button
            onClick={onNewBill}
            className="flex-1 py-2 px-3 bg-white hover:bg-zinc-100 text-text-primary text-xs font-semibold rounded-lg border border-border shadow-sm flex items-center justify-center gap-1.5 transition"
          >
            <span className="material-symbols-outlined text-[16px]">add</span>
            Create Next Bill
          </button>
        </div>
      </div>
    </div>
  );
};
