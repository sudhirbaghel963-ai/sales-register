import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../../lib/supabase';
import { ThermalReceipt } from './ThermalReceipt';
import { SUPPORTED_UNITS } from '../../types';
import type { Customer, Product, BillItemInput, PaymentMode, PersistedBillResult, ShopSettings } from '../../types';
import { validateIndianPhone, encodeBillNotes } from '../../utils/billShareUtils';

interface NewBillPOSProps {
  onBillCreated?: (billNumber: string) => void;
  onCancel?: () => void;
}

// Flipkart-style search highlight helper
function highlightMatch(text: string, query: string) {
  if (!query.trim()) return <span>{text}</span>;
  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === query.trim().toLowerCase() ? (
          <span key={i} className="font-bold text-primary underline decoration-primary/30 decoration-1">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export const NewBillPOS: React.FC<NewBillPOSProps> = ({ onBillCreated, onCancel }) => {
  // --- Form State ---
  const [billDate, setBillDate] = useState<string>(() => {
    // Current date in IST (Asia/Kolkata) format YYYY-MM-DD
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(now);
  });

  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // --- Customer State ---
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [customerLoading, setCustomerLoading] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [updateCustomerPhone, setUpdateCustomerPhone] = useState(false);

  // Auto-fill WhatsApp number when selecting an existing customer with a saved phone
  useEffect(() => {
    if (selectedCustomer?.phone) {
      const parsed = validateIndianPhone(selectedCustomer.phone);
      setWhatsappNumber(parsed.isValid ? parsed.cleanPhone : selectedCustomer.phone.replace(/\D/g, '').slice(-10));
      setUpdateCustomerPhone(false);
    }
  }, [selectedCustomer]);

  // --- Product & Line Items State ---
  const [products, setProducts] = useState<Product[]>([]);
  const [activeProductRowId, setActiveProductRowId] = useState<string | null>(null);
  const [highlightedSuggestionIndex, setHighlightedSuggestionIndex] = useState<number>(-1);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Multi-item bill items
  const [items, setItems] = useState<BillItemInput[]>([
    {
      id: 'item-1',
      product_name: '',
      unit: 'Piece',
      quantity: 1,
      unit_price: '',
      total_price: 0,
    },
  ]);

  // --- Saved Receipt State ---
  const [savedBill, setSavedBill] = useState<PersistedBillResult | null>(null);
  const [shopSettings, setShopSettings] = useState<ShopSettings | null>(null);

  // Load existing customers, products, and shop settings on mount
  useEffect(() => {
    loadCustomers();
    loadProducts();
    loadShopSettings();
  }, []);

  // Close product suggestions dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.product-suggestion-container')) {
        setActiveProductRowId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const loadCustomers = async () => {
    try {
      const { data } = await supabase.from('customers').select('*').order('name');
      if (data) setCustomers(data);
    } catch (err) {
      console.warn('Customer load skipped:', err);
    }
  };

  const loadProducts = async () => {
    try {
      const { data, error } = await supabase.from('products').select('*').order('name');
      if (!error && data) {
        setProducts(data);
      }
    } catch (err) {
      console.warn('Product load skipped:', err);
    }
  };

  const searchLiveProducts = (query: string) => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    const cleanQ = query.trim();
    if (!cleanQ) return;

    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from('products')
          .select('*')
          .ilike('name', `%${cleanQ}%`)
          .limit(10);
        if (!error && data && data.length > 0) {
          setProducts((prev) => {
            const existingMap = new Map(prev.map((p) => [p.id, p]));
            let changed = false;
            for (const item of data) {
              if (!existingMap.has(item.id)) {
                existingMap.set(item.id, item);
                changed = true;
              }
            }
            return changed ? Array.from(existingMap.values()) : prev;
          });
        }
      } catch (err) {
        console.warn('Live product search notice:', err);
      }
    }, 150);
  };

  const loadShopSettings = async () => {
    try {
      const { data } = await supabase.from('shop_settings').select('*').maybeSingle();
      if (data) setShopSettings(data);
    } catch (err) {
      console.warn('Shop settings load skipped:', err);
    }
  };

  // --- Line Item Handlers ---
  const handleItemChange = (id: string, field: keyof BillItemInput, value: any) => {
    if (field === 'product_name') {
      searchLiveProducts(value);
    }
    setItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const updated = { ...item, [field]: value };
          // Recalculate line total: Quantity * Unit Price
          const q = Number(updated.quantity) || 0;
          const p = Number(updated.unit_price) || 0;
          updated.total_price = Math.round(q * p * 100) / 100;
          return updated;
        }
        return item;
      })
    );
  };

  const handleAddItem = (presetProduct?: Product) => {
    const newItem: BillItemInput = {
      id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      product_id: presetProduct?.id || null,
      product_name: presetProduct?.name || '',
      unit: presetProduct?.default_unit || 'Piece',
      quantity: 1,
      unit_price: '',
      total_price: 0,
    };
    setItems((prev) => [...prev, newItem]);
  };

  const handleSelectProductSuggestion = (itemId: string, product: Product) => {
    setItems((prev) =>
      prev.map((i) => {
        if (i.id === itemId) {
          const q = Number(i.quantity) || 1;
          const p = Number(i.unit_price) || 0;
          return {
            ...i,
            product_id: product.id,
            product_name: product.name,
            unit: product.default_unit || i.unit || 'Piece',
            total_price: Math.round(q * p * 100) / 100,
          };
        }
        return i;
      })
    );
    setActiveProductRowId(null);
    setHighlightedSuggestionIndex(-1);
  };

  const handleRemoveItem = (id: string) => {
    if (items.length <= 1) {
      // Keep at least one row, just clear it
      setItems([
        {
          id: 'item-1',
          product_name: '',
          unit: 'Piece',
          quantity: 1,
          unit_price: '',
          total_price: 0,
        },
      ]);
      return;
    }
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  // --- Calculations ---
  const grandTotal = items.reduce((sum, item) => sum + (Number(item.total_price) || 0), 0);
  const totalItemCount = items.length;

  // --- Inline Customer Creation ---
  const handleCreateCustomerInline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim()) return;

    setCustomerLoading(true);
    try {
      const { data, error } = await supabase
        .from('customers')
        .insert({
          name: newCustName.trim(),
          phone: newCustPhone.trim() || null,
          address: newCustAddress.trim() || null,
        })
        .select()
        .single();

      if (error) throw error;
      if (data) {
        setCustomers((prev) => [...prev, data]);
        setSelectedCustomer(data);
        setIsAddingCustomer(false);
        setNewCustName('');
        setNewCustPhone('');
        setNewCustAddress('');
      }
    } catch (err: any) {
      alert(`Could not add customer: ${err.message}`);
    } finally {
      setCustomerLoading(false);
    }
  };

  // --- Submit Bill via rpc_create_bill ---
  const handleSubmitBill = async () => {
    setErrorMessage('');

    // 1. Validation Checks
    if (paymentMode === 'udhaar' && !selectedCustomer) {
      setErrorMessage('Validation Error: Udhaar (Credit) sale strictly requires selecting or adding a customer.');
      return;
    }

    if (items.length === 0) {
      setErrorMessage('Validation Error: Please add at least one product row to the bill.');
      return;
    }

    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const rowNum = idx + 1;
      const name = item.product_name.trim();
      if (!name) {
        setErrorMessage(`Validation Error: Product name in row #${rowNum} cannot be blank.`);
        return;
      }
      const q = Number(item.quantity);
      if (isNaN(q) || q <= 0) {
        setErrorMessage(`Validation Error: Quantity for "${name}" (row #${rowNum}) must be greater than 0.`);
        return;
      }
      const p = Number(item.unit_price);
      if (isNaN(p) || p <= 0) {
        setErrorMessage(`Validation Error: Selling rate for "${name}" (row #${rowNum}) must be greater than 0.`);
        return;
      }
    }

    if (grandTotal <= 0) {
      setErrorMessage('Validation Error: Bill grand total must be strictly greater than zero.');
      return;
    }

    // Future-date validation (IST)
    const todayIST = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    if (billDate > todayIST) {
      setErrorMessage(`Validation Error: Future dates are not allowed. Selected: ${billDate}, Max permitted: ${todayIST}.`);
      return;
    }

    // Optional WhatsApp Number Validation
    let cleanWA: string | null = null;
    if (whatsappNumber.trim()) {
      const waValidation = validateIndianPhone(whatsappNumber.trim());
      if (!waValidation.isValid) {
        setErrorMessage(`Validation Error: ${waValidation.error} (Or leave WhatsApp field blank).`);
        return;
      }
      cleanWA = waValidation.cleanPhone;
    }

    // 2. Prepare RPC Payload
    const rpcItemsPayload = items.map((item) => ({
      product_id: item.product_id || null,
      product_name: item.product_name.trim(),
      unit: item.unit.trim() || 'Piece',
      quantity: Number(item.quantity),
      unit_price: Number(item.unit_price),
    }));

    setIsSubmitting(true);
    try {
      const notesPayload = encodeBillNotes(notes, cleanWA);

      // Execute the approved atomic stored procedure
      const { data: newBillId, error: rpcError } = await supabase.rpc('rpc_create_bill', {
        p_bill_date: billDate,
        p_customer_id: selectedCustomer?.id || null,
        p_payment_mode: paymentMode,
        p_notes: notesPayload,
        p_items: rpcItemsPayload,
      });

      if (rpcError) throw rpcError;

      // Optionally update selected customer's profile phone number if confirmed
      if (updateCustomerPhone && selectedCustomer && cleanWA) {
        try {
          await supabase.from('customers').update({ phone: cleanWA }).eq('id', selectedCustomer.id);
        } catch (phoneUpdateErr) {
          console.warn('Customer phone update notice:', phoneUpdateErr);
        }
      }

      // 2. Automatically save any new products from the bill into the products library
      try {
        const { data: dbProducts } = await supabase.from('products').select('*');
        const existingList = [...(dbProducts || products)];

        for (const item of items) {
          const cleanName = item.product_name.trim();
          if (!cleanName) continue;

          const exists = existingList.some(
            (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
          );

          if (!exists) {
            const { data: newProd } = await supabase
              .from('products')
              .insert({
                name: cleanName,
                default_unit: item.unit.trim() || 'Piece',
                is_active: true,
              })
              .select()
              .maybeSingle();

            if (newProd) {
              existingList.push(newProd);
            }
          }
        }
        setProducts(existingList);
      } catch (prodSaveErr) {
        console.warn('Auto-save products library notice:', prodSaveErr);
      }
      await loadProducts();

      // 3. Fetch generated bill number for receipt
      const { data: billRecord, error: fetchErr } = await supabase
        .from('bills')
        .select('*, bill_items(*)')
        .eq('id', newBillId)
        .single();

      if (fetchErr || !billRecord) {
        throw new Error('Bill was saved, but could not load receipt data: ' + (fetchErr?.message || 'Not found'));
      }

      // Prepare receipt object
      const result: PersistedBillResult = {
        id: billRecord.id,
        bill_number: billRecord.bill_number,
        bill_date: billRecord.bill_date,
        customer: selectedCustomer,
        total_amount: Number(billRecord.total_amount),
        payment_mode: billRecord.payment_mode,
        notes: billRecord.notes,
        created_at: billRecord.created_at,
        whatsapp_number: cleanWA,
        items: billRecord.bill_items.map((i: any) => ({
          product_name: i.product_name,
          unit: i.unit,
          quantity: Number(i.quantity),
          unit_price: Number(i.unit_price),
          total_price: Number(i.total_price),
        })),
      };

      setSavedBill(result);
      if (onBillCreated) onBillCreated(result.bill_number);
    } catch (err: any) {
      console.error('Bill creation failed:', err);
      setErrorMessage(err.message || 'Failed to create bill. Please verify connection and retry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetForNextBill = () => {
    setSavedBill(null);
    setSelectedCustomer(null);
    setWhatsappNumber('');
    setUpdateCustomerPhone(false);
    setPaymentMode('cash');
    setNotes('');
    setErrorMessage('');
    loadProducts();
    setItems([
      {
        id: `item-${Date.now()}`,
        product_name: '',
        unit: 'Piece',
        quantity: 1,
        unit_price: '',
        total_price: 0,
      },
    ]);
  };

  // Filtered customer search
  const filteredCustomers = customers.filter((c) => {
    if (!customerSearch.trim()) return true;
    const q = customerSearch.toLowerCase();
    return c.name.toLowerCase().includes(q) || (c.phone && c.phone.includes(q));
  });

  return (
    <div className="space-y-4 max-w-6xl mx-auto select-none">
      {/* Top Title Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1 border-b border-border">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-sans tracking-tight text-text-primary">
              Point of Sale • New Bill
            </h1>
            <span className="text-[11px] font-semibold text-primary bg-primary-subtle px-2 py-0.5 rounded-full">
              Live POS
            </span>
          </div>
          <p className="text-xs text-text-muted mt-0.5">
            Instant billing, manual pricing per transaction, atomic digital Khata ledger
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              onClick={onCancel}
              className="px-3 py-1.5 text-xs font-semibold text-text-secondary bg-white hover:bg-zinc-100 border border-border rounded-lg transition"
            >
              Cancel
            </button>
          )}
          <button
            onClick={handleSubmitBill}
            disabled={isSubmitting}
            className="px-4 py-2 bg-primary hover:bg-primary-hover active:scale-[0.98] disabled:opacity-50 text-white font-semibold text-xs rounded-lg shadow-sm flex items-center gap-1.5 transition"
          >
            {isSubmitting ? (
              <>
                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                <span>Saving Bill...</span>
              </>
            ) : (
              <>
                <span className="material-symbols-outlined text-[16px]">receipt_long</span>
                <span>Save &amp; Generate Bill (F2)</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Error Alert Banner */}
      {errorMessage && (
        <div className="p-3 rounded-lg bg-danger-subtle border border-danger/30 text-danger-dark text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
            <span className="font-medium">{errorMessage}</span>
          </div>
          <button onClick={() => setErrorMessage('')} className="p-1 text-danger-dark hover:opacity-75">
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}

      {/* Main Grid: 2 Columns on Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Items & Customer (8 cols) */}
        <div className="lg:col-span-8 space-y-4">
          {/* 1. Customer Section */}
          <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-bold text-text-primary uppercase tracking-wider flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-primary">person</span>
                Customer Details
              </h2>
              {selectedCustomer ? (
                <button
                  onClick={() => setSelectedCustomer(null)}
                  className="text-[11px] text-primary hover:underline font-semibold"
                >
                  Change Customer
                </button>
              ) : (
                <span className="text-[11px] text-text-muted">
                  {paymentMode === 'udhaar' ? (
                    <strong className="text-danger-dark font-bold">Customer Required for Udhaar</strong>
                  ) : (
                    'Default: Walk-in Customer'
                  )}
                </span>
              )}
            </div>

            {selectedCustomer ? (
              <div className="p-3 rounded-lg bg-primary-subtle border border-primary/20 flex items-center justify-between">
                <div>
                  <div className="font-bold text-sm text-text-primary">{selectedCustomer.name}</div>
                  <div className="text-xs text-text-secondary flex items-center gap-3 mt-0.5 font-mono">
                    {selectedCustomer.phone && <span>Ph: {selectedCustomer.phone}</span>}
                    {selectedCustomer.address && <span>{selectedCustomer.address}</span>}
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-semibold uppercase text-text-muted block">Account Type</span>
                  <span className="text-xs font-bold text-primary px-2 py-0.5 rounded bg-white border border-primary/20">
                    Registered
                  </span>
                </div>
              </div>
            ) : isAddingCustomer ? (
              <form onSubmit={handleCreateCustomerInline} className="p-3 rounded-lg bg-light-background border border-border space-y-2">
                <div className="flex items-center justify-between pb-1">
                  <span className="text-xs font-bold text-text-primary">+ Add New Customer</span>
                  <button
                    type="button"
                    onClick={() => setIsAddingCustomer(false)}
                    className="text-[11px] text-text-muted hover:text-text-primary"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Customer Name *"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-white border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary"
                  />
                  <input
                    type="tel"
                    placeholder="Phone (Optional)"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-white border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary"
                  />
                  <input
                    type="text"
                    placeholder="Address / Area"
                    value={newCustAddress}
                    onChange={(e) => setNewCustAddress(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-white border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary"
                  />
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={customerLoading}
                    className="px-3 py-1.5 bg-primary hover:bg-primary-hover text-white text-xs font-semibold rounded-lg shadow-sm"
                  >
                    {customerLoading ? 'Saving...' : 'Save & Select Customer'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="relative">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted text-[16px]">
                      search
                    </span>
                    <input
                      type="text"
                      value={customerSearch}
                      onChange={(e) => {
                        setCustomerSearch(e.target.value);
                        setShowCustomerDropdown(true);
                      }}
                      onFocus={() => setShowCustomerDropdown(true)}
                      placeholder="Search existing customer by name or phone..."
                      className="w-full pl-8 pr-3 py-2 text-xs bg-light-background border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary focus:bg-white transition"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAddingCustomer(true)}
                    className="px-3 py-2 bg-white hover:bg-light-background text-primary border border-primary/30 rounded-lg text-xs font-semibold flex items-center gap-1 transition"
                  >
                    <span className="material-symbols-outlined text-[16px]">person_add</span>
                    <span>+ New</span>
                  </button>
                </div>

                {/* Autocomplete Dropdown */}
                {showCustomerDropdown && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-border rounded-lg shadow-lg z-20 max-h-48 overflow-y-auto divide-y divide-border-subtle">
                    <div
                      onClick={() => {
                        setSelectedCustomer(null);
                        setShowCustomerDropdown(false);
                      }}
                      className="p-2.5 text-xs hover:bg-light-background cursor-pointer flex items-center justify-between"
                    >
                      <span className="font-semibold text-text-primary">Walk-in Customer (Default)</span>
                      <span className="text-[10px] text-text-muted font-sans">Cash / Direct Sale</span>
                    </div>
                    {filteredCustomers.map((cust) => (
                      <div
                        key={cust.id}
                        onClick={() => {
                          setSelectedCustomer(cust);
                          setShowCustomerDropdown(false);
                          setCustomerSearch('');
                        }}
                        className="p-2.5 text-xs hover:bg-light-background cursor-pointer flex items-center justify-between"
                      >
                        <div>
                          <div className="font-bold text-text-primary">{cust.name}</div>
                          {cust.phone && <div className="text-[10px] text-text-muted font-mono">{cust.phone}</div>}
                        </div>
                        <span className="material-symbols-outlined text-text-muted text-[16px]">chevron_right</span>
                      </div>
                    ))}
                    {filteredCustomers.length === 0 && customerSearch && (
                      <div className="p-3 text-center text-xs text-text-muted">
                        No customer found matching "{customerSearch}".{' '}
                        <button
                          type="button"
                          onClick={() => {
                            setNewCustName(customerSearch);
                            setIsAddingCustomer(true);
                            setShowCustomerDropdown(false);
                          }}
                          className="text-primary font-bold hover:underline"
                        >
                          Add as new customer?
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Optional WhatsApp Number Field */}
            <div className="mt-3 pt-3 border-t border-border-subtle">
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-text-primary flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[15px] text-emerald-600">chat</span>
                  <span>WhatsApp Number (Optional)</span>
                </label>
                {selectedCustomer?.phone && (
                  <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                    Auto-filled from customer
                  </span>
                )}
              </div>

              <div className="flex items-center rounded-lg border border-border bg-light-background focus-within:bg-white focus-within:border-primary focus-within:ring-1 focus-within:ring-primary transition overflow-hidden">
                <div className="px-2.5 py-2 bg-zinc-100 border-r border-border text-xs font-semibold text-zinc-600 flex items-center gap-1 select-none">
                  <span>🇮🇳</span>
                  <span>+91</span>
                </div>
                <input
                  type="tel"
                  maxLength={10}
                  value={whatsappNumber}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/\D/g, '');
                    setWhatsappNumber(clean);
                  }}
                  placeholder="Enter 10-digit mobile number for WhatsApp invoice..."
                  className="w-full px-3 py-2 text-xs bg-transparent text-text-primary focus:outline-none font-mono"
                />
                {whatsappNumber && (
                  <button
                    type="button"
                    onClick={() => {
                      setWhatsappNumber('');
                      setUpdateCustomerPhone(false);
                    }}
                    className="p-1.5 text-text-muted hover:text-text-primary mr-1"
                    title="Clear number"
                  >
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                )}
              </div>

              {/* Optional Prompt to update existing customer contact */}
              {selectedCustomer && whatsappNumber && whatsappNumber !== selectedCustomer.phone?.replace(/\D/g, '').slice(-10) && (
                <div className="mt-2 flex items-center gap-2 text-[11px] text-text-secondary bg-zinc-50 p-2 rounded-lg border border-zinc-200">
                  <input
                    type="checkbox"
                    id="updateCustPhone"
                    checked={updateCustomerPhone}
                    onChange={(e) => setUpdateCustomerPhone(e.target.checked)}
                    className="rounded border-border text-primary focus:ring-primary cursor-pointer"
                  />
                  <label htmlFor="updateCustPhone" className="cursor-pointer select-none">
                    Update {selectedCustomer.name}'s saved profile phone to <strong>+91 {whatsappNumber}</strong>
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* 2. Items Section */}
          <div className="bg-white border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border-subtle pb-2">
              <div>
                <h2 className="text-xs font-bold text-text-primary uppercase tracking-wider flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[18px] text-primary">shopping_bag</span>
                  Billed Items &amp; Dynamic Pricing
                </h2>
                <p className="text-[11px] text-text-muted">Rates are entered manually for every bill (no fixed catalog lock)</p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAddItem()}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-primary hover:bg-primary-hover active:scale-95 rounded-lg transition flex items-center gap-1.5 shadow-sm"
                >
                  <span className="material-symbols-outlined text-[16px]">add_circle</span>
                  <span>+ Add Product</span>
                </button>
              </div>
            </div>

            {/* Line Items Table */}
            <div className="overflow-x-auto min-h-[280px] pb-28">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-light-background text-text-secondary text-[11px] font-semibold uppercase tracking-wider border-b border-border">
                    <th className="py-2 px-2.5 w-10">#</th>
                    <th className="py-2 px-2.5 min-w-[240px]">Product Description *</th>
                    <th className="py-2 px-2.5 w-24">Unit</th>
                    <th className="py-2 px-2.5 w-24 text-right">Quantity *</th>
                    <th className="py-2 px-2.5 w-28 text-right">Selling Rate (₹) *</th>
                    <th className="py-2 px-2.5 w-28 text-right">Amount (₹)</th>
                    <th className="py-2 px-2 text-center w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((item, idx) => (
                    <tr key={item.id} className="hover:bg-light-background/40 transition">
                      <td className="py-2 px-2.5 font-mono text-text-muted font-medium">
                        {idx + 1}
                      </td>
                      <td className="py-2 px-2.5 min-w-[240px]">
                        <div className="relative w-full product-suggestion-container">
                          <input
                            type="text"
                            required
                            placeholder="Type product name or select..."
                            value={item.product_name}
                            onChange={(e) => {
                              handleItemChange(item.id, 'product_name', e.target.value);
                              setActiveProductRowId(item.id);
                              setHighlightedSuggestionIndex(-1);
                            }}
                            onFocus={() => {
                              loadProducts();
                              setActiveProductRowId(item.id);
                              setHighlightedSuggestionIndex(-1);
                            }}
                            onKeyDown={(e) => {
                              if (activeProductRowId !== item.id) return;
                              const q = item.product_name.trim().toLowerCase();
                              const matches = products.filter((p) => p.name.toLowerCase().includes(q));
                              if (matches.length === 0) return;

                              if (e.key === 'ArrowDown') {
                                e.preventDefault();
                                setHighlightedSuggestionIndex((prev) =>
                                  prev < matches.length - 1 ? prev + 1 : 0
                                );
                              } else if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                setHighlightedSuggestionIndex((prev) =>
                                  prev > 0 ? prev - 1 : matches.length - 1
                                );
                              } else if (e.key === 'Enter') {
                                if (
                                  highlightedSuggestionIndex >= 0 &&
                                  highlightedSuggestionIndex < matches.length
                                ) {
                                  e.preventDefault();
                                  handleSelectProductSuggestion(
                                    item.id,
                                    matches[highlightedSuggestionIndex]
                                  );
                                }
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setActiveProductRowId(null);
                              }
                            }}
                            className="w-full px-2 py-1 text-xs bg-white border border-border rounded text-text-primary focus:outline-none focus:border-primary font-medium"
                          />

                          {/* Flipkart-Style Smart Product Suggestions Dropdown */}
                          {activeProductRowId === item.id && item.product_name.trim().length > 0 && (() => {
                            const query = item.product_name.trim().toLowerCase();
                            const matches = products.filter((p) => p.name.toLowerCase().includes(query));
                            if (matches.length === 0) return null;

                            return (
                              <div
                                className="absolute left-0 w-full min-w-[260px] top-full mt-1 bg-white border border-zinc-200 rounded-lg shadow-2xl z-50 max-h-56 overflow-y-auto divide-y divide-zinc-100"
                                onMouseDown={(e) => e.preventDefault()}
                              >
                                {matches.slice(0, 10).map((suggestion, sIdx) => {
                                  const isHighlighted = highlightedSuggestionIndex === sIdx;
                                  return (
                                    <div
                                      key={suggestion.id}
                                      onClick={() => handleSelectProductSuggestion(item.id, suggestion)}
                                      onMouseEnter={() => setHighlightedSuggestionIndex(sIdx)}
                                      className={`px-3 py-2 text-xs cursor-pointer flex items-center justify-between transition ${
                                        isHighlighted
                                          ? 'bg-blue-50 text-blue-900 font-medium'
                                          : 'hover:bg-zinc-50 text-zinc-800'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2 truncate mr-2">
                                        <span
                                          className={`material-symbols-outlined text-[15px] shrink-0 ${
                                            isHighlighted ? 'text-primary' : 'text-zinc-400'
                                          }`}
                                        >
                                          search
                                        </span>
                                        <span className="truncate">
                                          {highlightMatch(suggestion.name, item.product_name)}
                                        </span>
                                      </div>
                                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-zinc-100 text-zinc-600 border border-zinc-200 shrink-0">
                                        {suggestion.default_unit || 'Piece'}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </div>
                      </td>
                      <td className="py-2 px-2.5">
                        <select
                          value={item.unit}
                          onChange={(e) => handleItemChange(item.id, 'unit', e.target.value)}
                          className="w-full px-1.5 py-1 text-xs bg-white border border-border rounded text-text-primary focus:outline-none focus:border-primary"
                        >
                          {SUPPORTED_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2.5">
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          required
                          value={item.quantity}
                          onChange={(e) => handleItemChange(item.id, 'quantity', e.target.value)}
                          className="w-full px-2 py-1 text-xs text-right font-mono font-bold bg-white border border-border rounded text-text-primary focus:outline-none focus:border-primary"
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          required
                          placeholder="0.00"
                          value={item.unit_price}
                          onChange={(e) => handleItemChange(item.id, 'unit_price', e.target.value)}
                          className="w-full px-2 py-1 text-xs text-right font-mono font-bold bg-white border border-border rounded text-text-primary focus:outline-none focus:border-primary"
                        />
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono font-bold text-text-primary whitespace-nowrap">
                        ₹{item.total_price.toFixed(2)}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          title="Remove Line"
                          className="p-1 text-text-muted hover:text-danger hover:bg-danger-subtle rounded transition"
                        >
                          <span className="material-symbols-outlined text-[16px]">delete</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Quick Add Product Row Button */}
            <div className="flex items-center justify-between pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => handleAddItem()}
                className="px-3 py-1.5 text-xs font-semibold text-primary bg-primary-subtle border border-primary/20 hover:bg-primary/20 rounded-lg transition flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[16px]">add</span>
                <span>+ Add Product</span>
              </button>
              <div className="text-xs text-text-muted">
                Total Products: <span className="font-bold text-text-primary">{items.length}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Checkout, Date & Payment Mode (4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          {/* Bill Meta & Date */}
          <div className="bg-white border border-border rounded-xl p-4 shadow-sm space-y-3">
            <h2 className="text-xs font-bold text-text-primary uppercase tracking-wider flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px] text-primary">calendar_today</span>
              Bill Date (IST)
            </h2>

            <div>
              <label className="block text-[11px] font-medium text-text-secondary mb-1">
                Transaction Date
              </label>
              <input
                type="date"
                required
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-light-background border border-border rounded-lg text-text-primary font-mono focus:outline-none focus:border-primary focus:bg-white"
              />
              <span className="text-[10px] text-text-muted block mt-1">
                Past dates allowed. Future dates blocked.
              </span>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-text-secondary mb-1">
                Notes / Reference (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. PO number, special instructions"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-light-background border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary focus:bg-white"
              />
            </div>
          </div>

          {/* Payment Mode Selector */}
          <div className="bg-white border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-text-primary uppercase tracking-wider flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-primary">payments</span>
                Payment Tender Mode
              </h2>
              <span className="text-[10px] font-semibold text-text-muted">Strictly 1 Mode</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMode('cash')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition ${
                  paymentMode === 'cash'
                    ? 'bg-success-subtle border-success text-success-dark shadow-sm'
                    : 'bg-light-background border-border text-text-secondary hover:bg-white'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">payments</span>
                <span>Cash Drawer</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMode('upi')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition ${
                  paymentMode === 'upi'
                    ? 'bg-primary-subtle border-primary text-primary shadow-sm'
                    : 'bg-light-background border-border text-text-secondary hover:bg-white'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">qr_code_2</span>
                <span>UPI / QR</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMode('card')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition ${
                  paymentMode === 'card'
                    ? 'bg-indigo-50 border-indigo-600 text-indigo-700 shadow-sm'
                    : 'bg-light-background border-border text-text-secondary hover:bg-white'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">credit_card</span>
                <span>Debit/Credit</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMode('bank_transfer')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition ${
                  paymentMode === 'bank_transfer'
                    ? 'bg-amber-50 border-amber-600 text-amber-700 shadow-sm'
                    : 'bg-light-background border-border text-text-secondary hover:bg-white'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">account_balance</span>
                <span>Bank Transfer</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMode('cheque')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition ${
                  paymentMode === 'cheque'
                    ? 'bg-amber-50 border-amber-600 text-amber-700 shadow-sm'
                    : 'bg-light-background border-border text-text-secondary hover:bg-white'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">description</span>
                <span>Cheque</span>
              </button>

              {/* Udhaar (Credit) Mode */}
              <button
                type="button"
                onClick={() => setPaymentMode('udhaar')}
                className={`py-2 px-2.5 text-xs font-bold rounded-lg border flex items-center gap-1.5 transition ${
                  paymentMode === 'udhaar'
                    ? 'bg-danger-subtle border-danger text-danger-dark shadow-sm'
                    : 'bg-light-background border-border text-danger hover:bg-danger-subtle/40'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">pending_actions</span>
                <span>Udhaar (Credit)</span>
              </button>
            </div>

            {paymentMode === 'udhaar' && !selectedCustomer && (
              <div className="p-2 rounded bg-danger-subtle text-danger-dark text-[11px] font-semibold flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px]">warning</span>
                <span>Select a customer in the top section to enable Udhaar.</span>
              </div>
            )}
          </div>

          {/* Checkout Grand Total Card */}
          <div className="bg-white border border-border rounded-xl p-4 shadow-sm space-y-3">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-text-secondary">
                <span>Items Count:</span>
                <span className="font-mono font-bold text-text-primary">{totalItemCount} line(s)</span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>Payment Mode:</span>
                <span className="font-bold uppercase text-primary">{paymentMode}</span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>Customer:</span>
                <span className="font-semibold text-text-primary truncate max-w-[150px]">
                  {selectedCustomer ? selectedCustomer.name : 'Walk-in'}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-border flex items-baseline justify-between">
              <span className="text-sm font-bold text-text-primary">Grand Total:</span>
              <span className="font-mono text-2xl font-extrabold text-primary tracking-tight">
                ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>

            <button
              onClick={handleSubmitBill}
              disabled={isSubmitting}
              className="w-full py-3 bg-primary hover:bg-primary-hover active:scale-[0.98] disabled:opacity-50 text-white font-bold text-sm rounded-lg shadow-md flex items-center justify-center gap-2 transition"
            >
              {isSubmitting ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                  <span>Executing Transaction...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[20px]">print</span>
                  <span>Save &amp; Print Receipt</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* 80mm Thermal Receipt Modal */}
      {savedBill && (
        <ThermalReceipt
          bill={savedBill}
          shopSettings={shopSettings}
          onClose={() => setSavedBill(null)}
          onNewBill={handleResetForNextBill}
        />
      )}
    </div>
  );
};
