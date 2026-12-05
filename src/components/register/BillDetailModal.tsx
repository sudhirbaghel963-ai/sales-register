import React, { useState, useEffect, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import type { BillWithDetails, BillAuditLog, ShopSettings } from '../../types';
import { formatPaymentModeLabel } from '../../utils/paymentModeUtils';
import { formatAdjustmentINR, resolveBillFinancials } from '../../utils/billAdjustmentUtils';
import { AnimatedModal } from '../common/Motion';

const ThermalReceipt = lazy(() =>
  import('../billing/ThermalReceipt').then((m) => ({ default: m.ThermalReceipt }))
);

interface BillDetailModalProps {
  bill: BillWithDetails;
  isOpen: boolean;
  onClose: () => void;
  onEditClick: (bill: BillWithDetails) => void;
  onCancelClick: (bill: BillWithDetails) => void;
  onCustomerClick?: (customerId: string) => void;
  shopSettings?: ShopSettings | null;
}

export const BillDetailModal: React.FC<BillDetailModalProps> = ({
  bill,
  isOpen,
  onClose,
  onEditClick,
  onCancelClick,
  onCustomerClick,
  shopSettings,
}) => {
  const { isSalesOperator } = useAuth();
  const [showThermalReceipt, setShowThermalReceipt] = useState(false);
  const [auditLogs, setAuditLogs] = useState<BillAuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);

  useEffect(() => {
    if (isOpen && bill.id && !isSalesOperator) {
      const fetchAuditLogs = async () => {
        try {
          setLoadingAudit(true);
          const { data, error } = await supabase
            .from('bill_audit_logs')
            .select('*, performed_by_profile:profiles!bill_audit_logs_performed_by_fkey(full_name, username)')
            .eq('bill_id', bill.id)
            .order('created_at', { ascending: false });

          if (!error && data) {
            setAuditLogs(data);
          }
        } catch (err) {
          console.warn('Audit logs load failed:', err);
        } finally {
          setLoadingAudit(false);
        }
      };

      fetchAuditLogs();
    }
  }, [isOpen, bill.id, isSalesOperator]);

  const isCancelled = bill.status === 'cancelled';

  // Format date and time
  const formattedDate = new Date(bill.bill_date || bill.created_at).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const formattedTime = new Date(bill.created_at).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <>
      <AnimatedModal
        isOpen={isOpen}
        onClose={onClose}
        zIndexClass="z-40"
        backdropClassName="bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto print:hidden"
        panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-2xl w-full my-auto flex flex-col max-h-[92vh] overflow-hidden"
      >
        {(requestClose) => (
          <>
            {/* Header */}
          <div className="p-4 border-b border-border bg-cm-surface flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-[22px] text-text-muted">receipt_long</span>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-text-primary font-mono">{bill.bill_number}</h3>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                      isCancelled
                        ? 'bg-red-100 text-red-700 border border-red-200'
                        : bill.payment_mode === 'udhaar'
                        ? 'bg-amber-100 text-amber-800 border border-amber-200'
                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    {isCancelled ? 'CANCELLED' : bill.payment_mode === 'udhaar' ? 'CREDIT' : 'PAID'}
                  </span>
                </div>
                <p className="text-[11px] text-text-muted">
                  Billed on {formattedDate} at {formattedTime} • By{' '}
                  <span className="font-medium text-text-primary">
                    {bill.created_by_profile?.full_name || bill.created_by_profile?.username || 'Cashier'}
                  </span>
                </p>
              </div>
            </div>

            <button
              onClick={requestClose}
              className="p-1.5 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          {/* Modal Scrollable Body */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
            {/* Cancelled Banner if applicable */}
            {isCancelled && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-red-800 space-y-1">
                <div className="flex items-center gap-2 font-bold text-xs">
                  <span className="material-symbols-outlined text-[18px] text-red-600">cancel</span>
                  <span>Invoice Cancelled</span>
                </div>
                <div className="text-[11px] text-red-700 pl-6 space-y-0.5">
                  <p>
                    <span className="font-semibold">Reason:</span> {bill.cancellation_reason || 'No reason specified'}
                  </p>
                  <p>
                    <span className="font-semibold">Cancelled by:</span>{' '}
                    {bill.cancelled_by_profile?.full_name || bill.cancelled_by_profile?.username || 'Staff'} on{' '}
                    {bill.cancelled_at
                      ? new Date(bill.cancelled_at).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : 'Unknown'}
                  </p>
                </div>
              </div>
            )}

            {/* Bill Meta Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-light-background p-3.5 rounded-lg border border-border">
              {/* Customer Box */}
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Customer Details</span>
                {bill.customer ? (
                  onCustomerClick && !isSalesOperator ? (
                    <button
                      type="button"
                      onClick={() => onCustomerClick(bill.customer!.id)}
                      className="font-bold text-sm text-primary hover:underline text-left block"
                    >
                      {bill.customer.name} →
                    </button>
                  ) : (
                    <p className="font-bold text-sm text-text-primary">{bill.customer.name}</p>
                  )
                ) : (
                  <p className="font-bold text-sm text-text-primary">Walk-in Customer</p>
                )}
                {bill.customer?.phone && (
                  <p className="text-text-muted flex items-center gap-1">
                    <span className="material-symbols-outlined text-[14px]">call</span>
                    <span>{bill.customer.phone}</span>
                  </p>
                )}
                {!isSalesOperator && bill.customer?.address && (
                  <p className="text-text-muted flex items-center gap-1">
                    <span className="material-symbols-outlined text-[14px]">location_on</span>
                    <span>{bill.customer.address}</span>
                  </p>
                )}
              </div>

              {/* Payment Box */}
              <div className="space-y-1 sm:text-right">
                <span className="text-[10px] font-bold text-text-muted uppercase tracking-wider">Payment Information</span>
                <p className="font-bold text-sm text-text-primary capitalize flex items-center sm:justify-end gap-1.5">
                  <span className="material-symbols-outlined text-[16px] text-primary">payments</span>
                  <span>{formatPaymentModeLabel(bill.payment_mode)}</span>
                </p>
                <p className="text-text-muted">
                  Status:{' '}
                  <span className={`font-semibold ${isCancelled ? 'text-red-600' : 'text-emerald-700'}`}>
                    {isCancelled ? 'Cancelled' : 'Settled'}
                  </span>
                </p>
                {bill.notes && (
                  <p className="text-[11px] text-text-muted italic">Note: {bill.notes}</p>
                )}
              </div>
            </div>

            {/* Line Items Table */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="font-bold text-xs text-text-primary uppercase tracking-wider">
                  Purchased Items ({bill.bill_items?.length || 0})
                </h4>
              </div>

              <div className="border border-border rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-light-background border-b border-border text-[11px] text-text-muted font-semibold">
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">Item / Product</th>
                      <th className="py-2 px-3 text-center">Unit</th>
                      <th className="py-2 px-3 text-center">Qty</th>
                      <th className="py-2 px-3 text-right">Rate</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono text-[11px]">
                    {bill.bill_items && bill.bill_items.length > 0 ? (
                      bill.bill_items.map((item, index) => (
                        <tr key={item.id || index} className="hover:bg-zinc-50">
                          <td className="py-2 px-3 text-text-muted font-sans">{index + 1}</td>
                          <td className="py-2 px-3 font-sans font-semibold text-text-primary">
                            {item.product_name}
                          </td>
                          <td className="py-2 px-3 text-center text-text-muted font-sans">{item.unit}</td>
                          <td className="py-2 px-3 text-center font-bold text-text-primary">
                            {Number(item.quantity).toFixed(2)}
                          </td>
                          <td className="py-2 px-3 text-right text-text-muted">
                            ₹{Number(item.unit_price).toFixed(2)}
                          </td>
                          <td className="py-2 px-3 text-right font-bold text-text-primary">
                            ₹{Number(item.total_price).toFixed(2)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-text-muted font-sans">
                          No items found for this bill.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Financial Summary */}
            {(() => {
              const { subtotal, adjustment, finalAmount, hasAdjustment } =
                resolveBillFinancials(bill);
              return (
                <div className="flex flex-col items-end gap-1 pt-2 border-t border-border">
                  <div className="flex items-center justify-between w-full sm:w-72 text-xs text-text-muted">
                    <span>Items Subtotal:</span>
                    <span className="font-mono font-medium">
                      ₹{subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  {hasAdjustment && (
                    <div className="flex items-center justify-between w-full sm:w-72 text-xs">
                      <span className="text-text-muted">Discount / Round-off Adjustment:</span>
                      <span
                        className={`font-mono font-bold ${
                          adjustment < 0 ? 'text-emerald-700' : 'text-blue-700'
                        }`}
                      >
                        {formatAdjustmentINR(adjustment)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between w-full sm:w-72 text-sm font-bold text-text-primary pt-1 border-t border-dashed border-zinc-300">
                    <span>{hasAdjustment ? 'Final Bill Amount:' : 'Grand Total:'}</span>
                    <span className="font-mono text-base font-extrabold text-primary">
                      ₹{finalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* Audit Logs Trail */}
            {auditLogs.length > 0 && (
              <div className="pt-3 border-t border-border space-y-2">
                <h4 className="font-bold text-[11px] text-text-muted uppercase tracking-wider flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">history</span>
                  <span>Modification &amp; Audit History ({auditLogs.length})</span>
                </h4>
                <div className="space-y-2">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="p-2.5 bg-zinc-50 border border-border rounded-lg text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            log.action === 'CANCEL'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {log.action}
                        </span>
                        <span className="text-text-muted font-sans">
                          {new Date(log.created_at).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-text-primary">
                        <span className="font-medium text-text-muted">Reason:</span> {log.reason}
                      </p>
                      <p className="text-[10px] text-text-muted">
                        Performed by: {log.performed_by_profile?.full_name || log.performed_by_profile?.username || 'Staff'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {loadingAudit && (
              <p className="text-[10px] text-text-muted italic">Checking audit records...</p>
            )}
          </div>

          {/* Action Bar */}
          <div className="p-4 border-t border-border bg-cm-surface flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowThermalReceipt(true)}
                className="py-2 px-3 bg-white hover:bg-zinc-100 text-text-primary text-xs font-semibold rounded-lg border border-border shadow-xs flex items-center gap-1.5 transition"
              >
                <span className="material-symbols-outlined text-[16px]">receipt</span>
                <span>Print 80mm Receipt</span>
              </button>
              <button
                type="button"
                onClick={() => setShowThermalReceipt(true)}
                className="py-2 px-3 bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-semibold rounded-lg shadow-xs flex items-center gap-1.5 transition"
              >
                <span>📱</span>
                <span>WhatsApp / PDF</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {!isCancelled && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEditClick(bill);
                    }}
                    className="py-2 px-3 bg-white hover:bg-zinc-100 text-text-primary text-xs font-semibold rounded-lg border border-border shadow-xs flex items-center gap-1.5 transition"
                  >
                    <span className="material-symbols-outlined text-[16px] text-blue-600">edit</span>
                    <span>Edit Bill</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onCancelClick(bill);
                    }}
                    className="py-2 px-3 bg-white hover:bg-red-50 text-red-600 hover:text-red-700 text-xs font-semibold rounded-lg border border-red-200 shadow-xs flex items-center gap-1.5 transition"
                  >
                    <span className="material-symbols-outlined text-[16px]">cancel</span>
                    <span>Cancel Bill</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={requestClose}
                className="py-2 px-4 bg-zinc-800 hover:bg-black text-white text-xs font-bold rounded-lg transition"
              >
                Close
              </button>
            </div>
          </div>
          </>
        )}
      </AnimatedModal>

      {/* Thermal Receipt Print Modal (Lazy Loaded) */}
      {showThermalReceipt && (
        <Suspense fallback={null}>
          <ThermalReceipt
            bill={{
              id: bill.id,
              bill_number: bill.bill_number,
              bill_date: bill.bill_date,
              customer: bill.customer
                ? {
                    id: bill.customer.id,
                    name: bill.customer.name,
                    phone: bill.customer.phone,
                    address: bill.customer.address,
                  }
                : null,
              total_amount: bill.total_amount,
              payment_mode: bill.payment_mode,
              notes: bill.notes,
              created_at: bill.created_at,
              items: (bill.bill_items || []).map((i) => ({
                product_name: i.product_name,
                unit: i.unit,
                quantity: Number(i.quantity),
                unit_price: Number(i.unit_price),
                total_price: Number(i.total_price),
              })),
            }}
            shopSettings={shopSettings}
            onClose={() => setShowThermalReceipt(false)}
            onNewBill={() => {
              setShowThermalReceipt(false);
              onClose();
            }}
          />
        </Suspense>
      )}
    </>
  );
};
