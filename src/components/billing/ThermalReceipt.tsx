import React from 'react';
import type { PersistedBillResult, ShopSettings } from '../../types';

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
  const handlePrint = () => {
    window.print();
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
            {bill.notes && (
              <div className="text-[10px] text-zinc-500 pt-1 italic">
                Note: {bill.notes}
              </div>
            )}
          </div>

          {/* Footer Message */}
          <div className="text-center pt-3 text-[11px] text-zinc-600 space-y-1">
            <p className="font-medium">{footerMessage}</p>
            <p className="text-[9px] text-zinc-400">Generated by Apex Ledger POS</p>
          </div>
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
