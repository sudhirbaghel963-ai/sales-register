import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { emitCacheInvalidation } from '../../lib/appCache';
import type { Customer } from '../../types';
import { AnimatedModal } from '../common/Motion';

interface CustomerModalProps {
  isOpen: boolean;
  customer?: Customer | null; // If provided, edit mode; else create mode
  onClose: () => void;
  onSuccess: (savedCustomer: Customer) => void;
}

export const CustomerModal: React.FC<CustomerModalProps> = ({
  isOpen,
  customer,
  onClose,
  onSuccess,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEditMode = Boolean(customer?.id);

  useEffect(() => {
    if (isOpen) {
      if (customer) {
        setName(customer.name || '');
        setPhone(customer.phone || '');
        setAddress(customer.address || '');
      } else {
        setName('');
        setPhone('');
        setAddress('');
      }
      setError(null);
    }
  }, [isOpen, customer]);

  // Sensible phone validation (optional, but if provided, must contain 6-15 digits)
  const validatePhone = (val: string): boolean => {
    if (!val.trim()) return true; // Phone is optional
    const digitsOnly = val.replace(/\D/g, '');
    return digitsOnly.length >= 6 && digitsOnly.length <= 15;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Customer name is required.');
      return;
    }

    const trimmedPhone = phone.trim();
    if (trimmedPhone && !validatePhone(trimmedPhone)) {
      setError('Please enter a valid phone number (6 to 15 digits), or leave it empty.');
      return;
    }

    const trimmedAddress = address.trim();

    try {
      setIsSubmitting(true);

      if (isEditMode && customer?.id) {
        // Edit existing customer (Preserves customer ID and transaction history)
        const { data, error: updateErr } = await supabase
          .from('customers')
          .update({
            name: trimmedName,
            phone: trimmedPhone || null,
            address: trimmedAddress || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', customer.id)
          .select()
          .single();

        if (updateErr) throw updateErr;

        emitCacheInvalidation('customer_mutated');
        onSuccess(data);
        onClose();
      } else {
        // Create new customer
        const { data, error: insertErr } = await supabase
          .from('customers')
          .insert({
            name: trimmedName,
            phone: trimmedPhone || null,
            address: trimmedAddress || null,
          })
          .select()
          .single();

        if (insertErr) throw insertErr;

        emitCacheInvalidation('customer_mutated');
        onSuccess(data);
        onClose();
      }
    } catch (err: any) {
      console.error('Customer save error:', err);
      setError(err.message || 'Failed to save customer record.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatedModal
      isOpen={isOpen}
      onClose={onClose}
      closeOnBackdrop={!isSubmitting}
      panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-md w-full my-auto overflow-hidden"
    >
      {(requestClose) => (
        <>
          {/* Header */}
          <div className="p-4 border-b border-border bg-cm-surface flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] text-primary">
                {isEditMode ? 'manage_accounts' : 'person_add'}
              </span>
              <h3 className="text-sm font-bold text-text-primary">
                {isEditMode ? 'Edit Customer' : 'Add New Customer'}
              </h3>
            </div>
            <button
              onClick={requestClose}
              disabled={isSubmitting}
              className="p-1 text-text-muted hover:text-text-primary rounded-lg transition"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-xs">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
              <span>{error}</span>
            </div>
          )}

          {/* Name Field */}
          <div>
            <label className="block text-xs font-semibold text-text-primary mb-1">
              Customer / Business Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Ramesh Patel or Acme Hardware"
              className="w-full px-3 py-2 text-xs border border-border rounded-lg focus:ring-1 focus:ring-primary focus:border-primary"
              disabled={isSubmitting}
            />
          </div>

          {/* Phone Field */}
          <div>
            <label className="block text-xs font-semibold text-text-primary mb-1">
              Phone Number (Optional)
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. +91 98765 43210 or 9876543210"
              className="w-full px-3 py-2 text-xs border border-border rounded-lg focus:ring-1 focus:ring-primary focus:border-primary"
              disabled={isSubmitting}
            />
            <p className="text-[10px] text-text-muted mt-0.5">
              Used for one-click calling and WhatsApp transaction receipts.
            </p>
          </div>

          {/* Address Field */}
          <div>
            <label className="block text-xs font-semibold text-text-primary mb-1">
              Shop / Billing Address (Optional)
            </label>
            <textarea
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. Shop No. 12, Main Market, GIDC Phase 2"
              className="w-full px-3 py-2 text-xs border border-border rounded-lg focus:ring-1 focus:ring-primary focus:border-primary resize-none"
              disabled={isSubmitting}
            />
          </div>

          {isEditMode && (
            <div className="p-2.5 bg-zinc-50 border border-border rounded-lg text-[10px] text-text-muted space-y-0.5">
              <p className="font-semibold text-zinc-700">Financial Integrity Preserved:</p>
              <p>Updating contact info does not alter past bills, customer ledger entries, or outstanding balances.</p>
            </div>
          )}

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-border">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="px-3 py-2 text-xs font-semibold text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !name.trim()}
              className="px-4 py-2 bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">save</span>
                  <span>{isEditMode ? 'Update Customer' : 'Add Customer'}</span>
                </>
              )}
            </button>
          </div>
        </form>
        </>
      )}
    </AnimatedModal>
  );
};
