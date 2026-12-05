import React from 'react';
import type { PersistedCollectionResult, ShopSettings } from '../../types';
import { DEFAULT_BUSINESS_NAME } from '../../types';
import { formatPaymentModeUpper } from '../../utils/paymentModeUtils';
import { AnimatedModal } from '../common/Motion';

interface CollectionReceiptModalProps {
  collection: PersistedCollectionResult;
  shopSettings?: ShopSettings | null;
  isOpen: boolean;
  onClose: () => void;
}

export const CollectionReceiptModal: React.FC<CollectionReceiptModalProps> = ({
  collection,
  shopSettings,
  isOpen,
  onClose,
}) => {
  const handlePrint = () => {
    window.print();
  };

  const shopName = (shopSettings?.shop_name?.trim() || DEFAULT_BUSINESS_NAME).toUpperCase();
  const shopAddress = shopSettings?.address || '123 Market Road, Commercial Complex';
  const shopPhone = shopSettings?.phone || '+91 98765 43210';
  const shopGstin = shopSettings?.gstin;
  const footerMessage = shopSettings?.receipt_footer_message || 'Thank you for your business!';

  const formattedDate = new Date(collection.created_at || Date.now()).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const formattedTime = new Date(collection.created_at || Date.now()).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const receiptNumber = `REC-${collection.id.slice(0, 8).toUpperCase()}`;

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-sm w-full my-auto flex flex-col max-h-[92vh]"
    >
      {(requestClose) => (
        <>
          {/* Controls (Hidden in Print) */}
          <div className="p-3 border-b border-border flex items-center justify-between bg-light-background rounded-t-xl print:hidden">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <span className="material-symbols-outlined text-[18px]">check_circle</span>
              <span>Payment Recorded Successfully</span>
            </div>
            <button
              onClick={requestClose}
              className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

        {/* 80mm Thermal Receipt Layout */}
        <div id="thermal-collection-receipt" className="p-6 overflow-y-auto text-black font-mono text-[12px] leading-tight select-text">
          {/* Shop Header */}
          <div className="text-center space-y-1 pb-3 border-b border-dashed border-zinc-400">
            <img
              src="/logo.png"
              alt={shopName}
              className="w-12 h-12 mx-auto rounded-lg object-contain bg-[#FEF6EB] border border-zinc-200 p-0.5 mb-1.5"
            />
            <h2 className="text-base font-bold font-sans tracking-tight text-black uppercase">
              {shopName}
            </h2>
            {shopAddress && <p className="text-[11px] text-zinc-600">{shopAddress}</p>}
            {shopPhone && <p className="text-[11px] text-zinc-600">Ph: {shopPhone}</p>}
            {shopGstin && <p className="text-[11px] text-zinc-600 font-bold">GSTIN: {shopGstin}</p>}
            <div className="pt-1.5">
              <span className="inline-block px-2 py-0.5 bg-zinc-200 text-black text-[10px] font-bold tracking-wider uppercase font-sans">
                Payment Collection Receipt
              </span>
            </div>
          </div>

          {/* Receipt Meta */}
          <div className="py-2.5 border-b border-dashed border-zinc-400 space-y-1 text-[11px]">
            <div className="flex justify-between">
              <span className="text-zinc-600">Receipt Voucher:</span>
              <span className="font-bold text-black">{receiptNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-600">Date &amp; Time:</span>
              <span>{formattedDate} {formattedTime}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-600">Customer:</span>
              <span className="font-semibold text-black">{collection.customer_name}</span>
            </div>
            {collection.customer_phone && (
              <div className="flex justify-between">
                <span className="text-zinc-600">Phone:</span>
                <span>{collection.customer_phone}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-zinc-600">Payment Tender:</span>
              <span className="font-bold uppercase text-black">{formatPaymentModeUpper(collection.payment_mode)}</span>
            </div>
            {collection.notes && (
              <div className="flex justify-between">
                <span className="text-zinc-600">Ref / Notes:</span>
                <span className="text-black italic">{collection.notes}</span>
              </div>
            )}
          </div>

          {/* Payment Breakdown */}
          <div className="py-3 border-b border-dashed border-zinc-400 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-600">Previous Outstanding:</span>
              <span className="font-bold">
                ₹{collection.previous_balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex justify-between text-sm font-bold pt-1 border-t border-dotted border-zinc-300">
              <span className="text-emerald-800">AMOUNT RECEIVED:</span>
              <span className="text-base font-extrabold font-sans text-emerald-800">
                ₹{collection.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex justify-between text-xs pt-1 border-t border-dotted border-zinc-300">
              <span className="text-zinc-600">Remaining Balance:</span>
              <span className="font-bold text-black">
                ₹{collection.remaining_balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          {/* Footer Message */}
          <div className="text-center pt-3 text-[11px] text-zinc-600 space-y-1">
            <p className="font-medium">{footerMessage}</p>
            <p className="text-[9px] text-zinc-400">Recorded by: {collection.recorded_by_name || 'Staff'}</p>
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
            Print 80mm Receipt
          </button>
          <button
            onClick={requestClose}
            className="px-4 py-2 bg-white hover:bg-zinc-100 text-text-primary text-xs font-semibold rounded-lg border border-border transition"
          >
            Done
          </button>
        </div>
        </>
      )}
    </AnimatedModal>
  );
};
