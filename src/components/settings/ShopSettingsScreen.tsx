import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { getShopSettings, emitCacheInvalidation } from '../../lib/appCache';
import { DEFAULT_BUSINESS_NAME } from '../../types';

export const ShopSettingsScreen: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Form Fields mapped strictly to shop_settings columns
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [receiptFooterMessage, setReceiptFooterMessage] = useState('');
  const [printerPaperWidth, setPrinterPaperWidth] = useState<number>(80);

  // Field-level validation errors
  const [fieldErrors, setFieldErrors] = useState<{ [key: string]: string }>({});

  const loadSettings = async (force = false) => {
    try {
      setLoading(true);
      setError(null);

      const data = await getShopSettings(force);

      if (data) {
        setShopName(data.shop_name || '');
        setPhone(data.phone || '');
        setAddress(data.address || '');
        setGstin(data.gstin || '');
        setReceiptFooterMessage(data.receipt_footer_message || '');
        setPrinterPaperWidth(data.printer_paper_width || 80);
      } else {
        // Defaults if table is empty
        setShopName(DEFAULT_BUSINESS_NAME);
        setPhone('9876543210');
        setAddress('123 Market Road, Commercial Complex');
        setReceiptFooterMessage('Thank you for your business!');
        setPrinterPaperWidth(80);
      }
    } catch (err: any) {
      console.error('Failed to load shop settings:', err);
      setError(err.message || 'Failed to load shop settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const validate = (): boolean => {
    const errors: { [key: string]: string } = {};

    // 1. Shop Name required
    if (!shopName.trim()) {
      errors.shopName = 'Shop name is required.';
    }

    // 2. Phone validation if provided (optional)
    if (phone.trim()) {
      const cleanPhone = phone.replace(/[\s\-\(\)\+]/g, '');
      if (!/^\d{10,12}$/.test(cleanPhone)) {
        errors.phone = 'Phone number must be a valid 10-12 digit number.';
      }
    }

    // 3. GSTIN validation if provided (optional, Indian GST format: 15 alphanumeric)
    // 2 digits (state) + 10 chars (PAN) + 1 entity num + 'Z' + 1 checksum char
    if (gstin.trim()) {
      const cleanGstin = gstin.trim().toUpperCase();
      const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstinRegex.test(cleanGstin)) {
        errors.gstin = 'Invalid GSTIN format (e.g. 27AAAAA0000A1Z5).';
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    if (!validate()) {
      return;
    }

    try {
      setSaving(true);

      const payload = {
        shop_name: shopName.trim(),
        phone: phone.trim() || null,
        address: address.trim() || null,
        gstin: gstin.trim().toUpperCase() || null,
        receipt_footer_message: receiptFooterMessage.trim() || null,
        printer_paper_width: Number(printerPaperWidth) || 80,
        updated_at: new Date().toISOString(),
      };

      // Check if row 1 exists
      const { data: existing } = await supabase
        .from('shop_settings')
        .select('id')
        .eq('id', 1)
        .maybeSingle();

      if (existing) {
        const { error: updateErr } = await supabase
          .from('shop_settings')
          .update(payload)
          .eq('id', 1);

        if (updateErr) throw updateErr;
      } else {
        const { error: insertErr } = await supabase
          .from('shop_settings')
          .insert({ id: 1, ...payload });

        if (insertErr) throw insertErr;
      }

      emitCacheInvalidation('settings_mutated');
      setSuccessMessage('Shop settings and receipt parameters updated successfully!');
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      console.error('Failed to update shop settings:', err);
      setError(err.message || 'Failed to update shop settings. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 max-w-4xl">
      {/* 1. Header Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <img src="/logo.png" alt="Shop Logo" className="w-8 h-8 rounded-lg object-contain bg-[#FEF6EB] shadow-xs border border-border" />
            <h1 className="text-lg font-bold text-text-primary tracking-tight">
              Shop Information &amp; Thermal Receipts
            </h1>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Configure business identity, contact details, tax identifiers, and 80mm thermal voucher headers
          </p>
        </div>

        <button
          onClick={() => loadSettings(true)}
          disabled={loading}
          className="p-2 text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg border border-border transition flex items-center justify-center self-start sm:self-auto"
          title="Reload settings"
        >
          <span className={`material-symbols-outlined text-[18px] ${loading ? 'animate-spin' : ''}`}>
            refresh
          </span>
        </button>
      </div>

      {/* Notifications */}
      {successMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2 animate-in fade-in">
          <span className="material-symbols-outlined text-[18px] text-emerald-600">check_circle</span>
          <span>{successMessage}</span>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px]">error</span>
            <span>{error}</span>
          </div>
          <button onClick={() => loadSettings(true)} className="underline font-bold hover:text-red-900">
            Retry
          </button>
        </div>
      )}

      {/* 2. Settings Form Container */}
      <div className="vm-section-enter vm-stagger-1 bg-white border border-border rounded-xl shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-16 text-center space-y-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs text-text-muted">Loading business settings...</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-6">
            {/* Section 1: Business Identity */}
            <div className="space-y-4">
              <div className="border-b border-border pb-2">
                <h3 className="text-xs font-bold text-text-primary uppercase tracking-wider">
                  Store Profile
                </h3>
                <p className="text-[11px] text-text-muted">
                  These details appear prominently at the top of every generated thermal bill &amp; collection receipt
                </p>
              </div>

              {/* Logo Preview */}
              <div className="flex items-center gap-3 p-3 bg-light-background rounded-lg border border-border">
                <img
                  src="/logo.png"
                  alt="Store Logo"
                  className="w-14 h-14 rounded-xl object-contain bg-[#FEF6EB] shadow-sm border border-border shrink-0"
                />
                <div>
                  <div className="text-xs font-bold text-text-primary">Official Store Logo</div>
                  <div className="text-[11px] text-text-muted">
                    Applied system-wide across POS TopBar, Navigation, Login, PWA icons, and Receipts.
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-text-primary mb-1">
                    Shop / Business Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder={`e.g. ${DEFAULT_BUSINESS_NAME}`}
                    className={`w-full px-3 py-2 text-xs border rounded-lg bg-light-background focus:bg-white focus:ring-1 transition ${
                      fieldErrors.shopName
                        ? 'border-red-300 focus:ring-red-400 focus:border-red-400'
                        : 'border-border focus:ring-primary focus:border-primary'
                    }`}
                  />
                  {fieldErrors.shopName && (
                    <p className="text-[10px] text-red-600 mt-1">{fieldErrors.shopName}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">
                    Contact Phone Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. +91 98765 43210"
                    className={`w-full px-3 py-2 text-xs border rounded-lg bg-light-background focus:bg-white focus:ring-1 transition ${
                      fieldErrors.phone
                        ? 'border-red-300 focus:ring-red-400 focus:border-red-400'
                        : 'border-border focus:ring-primary focus:border-primary'
                    }`}
                  />
                  {fieldErrors.phone && (
                    <p className="text-[10px] text-red-600 mt-1">{fieldErrors.phone}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">
                    GSTIN Identifier (Optional)
                  </label>
                  <input
                    type="text"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="e.g. 27AAAAA0000A1Z5"
                    className={`w-full px-3 py-2 text-xs border font-mono rounded-lg bg-light-background focus:bg-white focus:ring-1 transition ${
                      fieldErrors.gstin
                        ? 'border-red-300 focus:ring-red-400 focus:border-red-400'
                        : 'border-border focus:ring-primary focus:border-primary'
                    }`}
                  />
                  {fieldErrors.gstin && (
                    <p className="text-[10px] text-red-600 mt-1">{fieldErrors.gstin}</p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-text-primary mb-1">
                    Store Physical Address (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="e.g. Shop #12, Commercial Market, M.G. Road..."
                    className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Receipt Customization */}
            <div className="space-y-4 pt-2">
              <div className="border-b border-border pb-2">
                <h3 className="text-xs font-bold text-text-primary uppercase tracking-wider">
                  Thermal Receipt Settings
                </h3>
                <p className="text-[11px] text-text-muted">
                  Configure thermal printing paper specifications and custom customer messages
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">
                    Thermal Paper Width
                  </label>
                  <select
                    value={printerPaperWidth}
                    onChange={(e) => setPrinterPaperWidth(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition font-medium"
                  >
                    <option value={80}>80 mm Standard Thermal Roll</option>
                    <option value={58}>58 mm Compact Roll</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-text-primary mb-1">
                    Receipt Footer Message (Optional)
                  </label>
                  <input
                    type="text"
                    value={receiptFooterMessage}
                    onChange={(e) => setReceiptFooterMessage(e.target.value)}
                    placeholder="e.g. Thank you for your business! Please visit again."
                    className="w-full px-3 py-2 text-xs border border-border rounded-lg bg-light-background focus:bg-white focus:ring-1 focus:ring-primary focus:border-primary transition"
                  />
                  <p className="text-[10px] text-text-muted mt-1">
                    Printed centered at the bottom of customer receipts &amp; payment vouchers.
                  </p>
                </div>
              </div>
            </div>

            {/* Submit Action */}
            <div className="pt-4 border-t border-border flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => loadSettings(true)}
                disabled={saving}
                className="px-4 py-2 border border-border text-xs font-semibold rounded-lg hover:bg-zinc-100 transition text-text-muted hover:text-text-primary"
              >
                Reset
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-primary hover:bg-primary-hover active:scale-95 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    <span>Saving Changes...</span>
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[16px]">save</span>
                    <span>Save Shop Settings</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
