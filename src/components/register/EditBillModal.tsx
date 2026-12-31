import React, { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import {
  emitCacheInvalidation,
  getCustomersWithBalances,
  getPosCustomersLookup,
  getPosCategoryCatalog,
  getPosProductsLookup,
} from '../../lib/appCache';
import type {
  BillWithDetails,
  Category,
  Customer,
  Product,
  SubCategory,
  PaymentMode,
  BillItemInput,
  InsufficientStockItem,
} from '../../types';
import { SUPPORTED_UNITS } from '../../types';
import {
  filterMatchingProducts,
  formatProductBillLabel,
  formatProductCategoryPath,
  formatStockQty,
  parseInsufficientStockError,
  createIdempotencyKey,
} from '../../utils/inventoryUtils';
import {
  computeBillAdjustment,
  formatAdjustmentINR,
  resolveBillFinancials,
  roundCurrency,
} from '../../utils/billAdjustmentUtils';
import { AnimatedModal } from '../common/Motion';
import { AnimatedDropdown } from '../common/AnimatedDropdown';
import { StockOverrideModal } from '../billing/StockOverrideModal';
import { PosCategoryCascadeSelector } from '../billing/PosCategoryCascadeSelector';

interface EditBillModalProps {
  bill: BillWithDetails;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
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

export const EditBillModal: React.FC<EditBillModalProps> = ({
  bill,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { isSalesOperator } = useAuth();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [subCategories, setSubCategories] = useState<SubCategory[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [activeProductRowId, setActiveProductRowId] = useState<string | null>(null);
  const [highlightedSuggestionIndex, setHighlightedSuggestionIndex] = useState<number>(-1);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    bill.customer_id || null
  );
  const [customerSearch, setCustomerSearch] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);

  // Inline New Customer State
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);

  // Bill metadata state
  const [billDate, setBillDate] = useState(bill.bill_date);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(bill.payment_mode);
  const [notes, setNotes] = useState(bill.notes || '');
  const [editReason, setEditReason] = useState('');
  const canEditFinalAmount = !isSalesOperator;
  const [isFinalAmountEdited, setIsFinalAmountEdited] = useState(false);
  const [finalAmountInput, setFinalAmountInput] = useState('');

  // Line Items
  const [items, setItems] = useState<BillItemInput[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stockOverridePrompt, setStockOverridePrompt] = useState<{
    warningMessage: string;
    shortageItems: InsufficientStockItem[];
  } | null>(null);
  const editIdempotencyKeyRef = React.useRef<string | null>(null);

  // Maximum allowed date is today in IST
  const todayIST = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
  }).format(new Date());

  // Load Customers & Products & Prepopulate Bill items
  useEffect(() => {
    if (isOpen) {
      const loadData = async () => {
        try {
          const [custList, catalog] = await Promise.all([
            isSalesOperator ? getPosCustomersLookup('', 100) : getCustomersWithBalances(),
            isSalesOperator
              ? getPosCategoryCatalog().catch(async () => ({
                  categories: [],
                  sub_categories: [],
                  products: await getPosProductsLookup('', 200),
                }))
              : getPosCategoryCatalog(),
          ]);

          const mergedCustomers = [...custList];
          if (bill.customer && !mergedCustomers.some((c) => c.id === bill.customer!.id)) {
            mergedCustomers.unshift({
              id: bill.customer.id,
              name: bill.customer.name,
              phone: bill.customer.phone ?? null,
            });
          }

          setCustomers(mergedCustomers);
          setCategories(catalog.categories);
          setSubCategories(catalog.sub_categories);
          setProducts(catalog.products);
        } catch (err) {
          console.warn('Failed loading auxiliary data:', err);
        }
      };

      loadData();

      // Reset values to current bill state
      setBillDate(bill.bill_date);
      setSelectedCustomerId(bill.customer_id || null);
      setPaymentMode(bill.payment_mode);
      setNotes(bill.notes || '');
      setEditReason('');
      setError(null);
      const existingFinancials = resolveBillFinancials(bill);
      setIsFinalAmountEdited(existingFinancials.hasAdjustment);
      setFinalAmountInput(
        existingFinancials.hasAdjustment ? String(existingFinancials.finalAmount) : ''
      );

      if (bill.bill_items && bill.bill_items.length > 0) {
        setItems(
          bill.bill_items.map((i, idx) => ({
            id: i.id || `item-${idx}-${Date.now()}`,
            product_id: i.product_id || null,
            product_name: i.product_name,
            unit: i.unit,
            quantity: Number(i.quantity),
            unit_price: Number(i.unit_price),
            total_price: Number(i.total_price),
          }))
        );
      } else {
        setItems([
          {
            id: `item-${Date.now()}`,
            product_id: null,
            product_name: '',
            unit: 'Piece',
            quantity: 1,
            unit_price: '',
            total_price: 0,
          },
        ]);
      }
    }
  }, [isOpen, bill, isSalesOperator]);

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

  // Selected customer object
  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);

  // Filtered customer list
  const filteredCustomers = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
      (c.phone && c.phone.includes(customerSearch))
  );

  // Handle adding line item
  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${Math.random()}`,
        product_id: null,
        product_name: '',
        unit: 'Piece',
        quantity: 1,
        unit_price: '',
        total_price: 0,
      },
    ]);
  };

  // Handle removing line item
  const handleRemoveItem = (id: string) => {
    if (items.length <= 1) {
      setError('Bill must contain at least one line item.');
      return;
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  // Handle changing item field
  const handleItemChange = (
    id: string,
    field: keyof BillItemInput,
    value: any
  ) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const updated = {
          ...item,
          [field]: value,
          ...(field === 'product_name' ? { product_id: null } : {}),
        };

        // Recalculate line total if quantity or unit_price changes
        if (field === 'quantity' || field === 'unit_price') {
          const qty = Number(updated.quantity) || 0;
          const price = Number(updated.unit_price) || 0;
          updated.total_price = Number((qty * price).toFixed(2));
        }

        return updated;
      })
    );
  };

  // Handle selecting an existing product
  const handleSelectProduct = (itemId: string, prod: Product) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const qty = Number(item.quantity) || 1;
        const hasSavedSellingPrice =
          prod.selling_price !== null &&
          prod.selling_price !== undefined &&
          Number(prod.selling_price) > 0;
        const nextPrice = hasSavedSellingPrice
          ? Number(prod.selling_price)
          : item.unit_price;
        const price = Number(nextPrice) || 0;
        return {
          ...item,
          product_id: prod.id,
          product_name: formatProductBillLabel(prod),
          unit: prod.default_unit || 'Piece',
          quantity: qty,
          unit_price: nextPrice,
          total_price: Number((qty * price).toFixed(2)),
        };
      })
    );
  };

  // Create new customer inline
  const handleCreateNewCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim()) return;

    try {
      setSavingCustomer(true);
      const { data, error: insertError } = await supabase
        .from('customers')
        .insert({
          name: newCustName.trim(),
          phone: newCustPhone.trim() || null,
          address: newCustAddress.trim() || null,
        })
        .select()
        .single();

      if (insertError) throw insertError;

      if (data) {
        setCustomers((prev) => [...prev, data]);
        setSelectedCustomerId(data.id);
        setShowNewCustomerModal(false);
        setNewCustName('');
        setNewCustPhone('');
        setNewCustAddress('');
      }
    } catch (err: any) {
      alert(`Failed to add customer: ${err.message || 'Unknown error'}`);
    } finally {
      setSavingCustomer(false);
    }
  };

  // Calculate subtotal, adjustment, and final amount
  const subtotalAmount = roundCurrency(
    items.reduce((acc, item) => acc + (item.total_price || 0), 0)
  );
  const parsedFinalInput =
    finalAmountInput.trim() === '' ? Number.NaN : Number(finalAmountInput);
  const effectiveFinalRaw =
    canEditFinalAmount && isFinalAmountEdited ? parsedFinalInput : subtotalAmount;
  const {
    finalAmount: grandTotal,
    adjustment: adjustmentAmount,
  } = computeBillAdjustment(
    subtotalAmount,
    Number.isFinite(effectiveFinalRaw) ? effectiveFinalRaw : 0
  );

  // Form submission via RPC
  const handleSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // 1. Validate edit reason
    const trimmedReason = editReason.trim();
    if (!trimmedReason) {
      setError('An explicit edit reason is required for auditing.');
      return;
    }

    // 2. Validate bill date
    if (billDate > todayIST) {
      setError(`Future-dated bills are not permitted. Maximum allowed date is ${todayIST}.`);
      return;
    }

    // 3. Validate payment mode & customer
    if (paymentMode === 'udhaar' && !selectedCustomerId) {
      setError('Credit sales require selecting an explicit customer. Walk-in is not permitted for credit sales.');
      return;
    }

    // 4. Validate items
    if (items.length === 0) {
      setError('Bill must contain at least one line item.');
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const itm = items[i];
      if (!itm.product_name.trim()) {
        setError(`Item #${i + 1} must have a valid product name.`);
        return;
      }
      const qty = Number(itm.quantity);
      if (isNaN(qty) || qty <= 0) {
        setError(`Item #${i + 1} (${itm.product_name}) has invalid quantity. Must be greater than 0.`);
        return;
      }
      const price = Number(itm.unit_price);
      if (isNaN(price) || price <= 0) {
        setError(`Item #${i + 1} (${itm.product_name}) has invalid rate. Must be greater than 0.`);
        return;
      }
    }

    if (subtotalAmount <= 0) {
      setError('Bill subtotal must be greater than zero.');
      return;
    }

    if (
      canEditFinalAmount &&
      isFinalAmountEdited &&
      (!Number.isFinite(parsedFinalInput) || parsedFinalInput <= 0)
    ) {
      setError('Final Bill Amount must be strictly greater than zero.');
      return;
    }

    if (grandTotal <= 0) {
      setError('Final Bill Amount must be strictly greater than zero.');
      return;
    }

    await executeEditBill(false);
  };

  const executeEditBill = async (
    allowNegativeOverride = false,
    overrideReason?: string
  ) => {
    const trimmedReason = editReason.trim();
    if (!editIdempotencyKeyRef.current) {
      editIdempotencyKeyRef.current = createIdempotencyKey('edit');
    }

    try {
      setIsSubmitting(true);
      setError(null);

      const payloadItems = items.map((itm) => ({
        product_id: itm.product_id || null,
        product_name: itm.product_name.trim(),
        unit: itm.unit,
        quantity: Number(itm.quantity),
        unit_price: Number(itm.unit_price),
      }));

      const { error: rpcError } = await supabase.rpc('rpc_edit_bill', {
        p_bill_id: bill.id,
        p_new_bill_date: billDate,
        p_new_customer_id: selectedCustomerId,
        p_new_payment_mode: paymentMode,
        p_new_notes: notes.trim() || null,
        p_new_items: payloadItems,
        p_edit_reason: trimmedReason,
        p_allow_negative_override: allowNegativeOverride,
        p_override_reason: overrideReason || null,
        p_idempotency_key: editIdempotencyKeyRef.current,
        p_new_final_amount: canEditFinalAmount && isFinalAmountEdited ? grandTotal : null,
      });

      if (rpcError) {
        const insufficient = parseInsufficientStockError(rpcError.message);
        if (insufficient) {
          if (isSalesOperator) {
            const cleanBase = insufficient.warningMessage.replace(
              /\s*Continue with authorized override\?$/,
              ''
            );
            setError(
              `${cleanBase} Sales Operators cannot override insufficient stock.`
            );
          } else {
            setStockOverridePrompt({
              warningMessage: insufficient.warningMessage,
              shortageItems: insufficient.items,
            });
          }
          return;
        }
        throw new Error(rpcError.message || 'Failed to update bill.');
      }

      editIdempotencyKeyRef.current = null;
      setStockOverridePrompt(null);
      emitCacheInvalidation('bill_mutated');
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Bill edit error:', err);
      setError(err.message || 'Failed to update bill.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <AnimatedModal
        isOpen={isOpen}
        onClose={onClose}
        closeOnBackdrop={!isSubmitting}
        backdropClassName="bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        panelClassName="bg-white border border-border rounded-xl shadow-2xl max-w-3xl w-full my-auto flex flex-col max-h-[92vh] overflow-hidden"
      >
        {(requestClose) => (
          <>
            {/* Header */}
            <div className="p-4 border-b border-border bg-cm-surface flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-blue-600">edit_note</span>
                <div>
                  <h3 className="text-sm font-bold text-text-primary">
                    Edit Bill <span className="font-mono">{bill.bill_number}</span>
                  </h3>
                  <p className="text-[11px] text-text-muted">
                    Make corrections and maintain verified historical ledger consistency
                  </p>
                </div>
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
        <form onSubmit={handleSubmitEdit} className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
              <span>{error}</span>
            </div>
          )}

          {/* Row 1: Bill Date & Payment Mode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-text-primary mb-1">
                Bill Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                required
                min={isSalesOperator ? todayIST : undefined}
                max={todayIST}
                disabled={isSalesOperator}
                value={billDate}
                onChange={(e) => {
                  if (!isSalesOperator) setBillDate(e.target.value);
                }}
                className="w-full px-3 py-2 border border-border rounded-lg text-xs focus:ring-1 focus:ring-primary focus:border-primary disabled:bg-zinc-100 disabled:text-text-muted disabled:cursor-not-allowed"
              />
              <p className="text-[10px] text-text-muted mt-0.5">
                {isSalesOperator
                  ? `Sales Operators can only edit today's bills (${todayIST}).`
                  : `Past dates allowed. Future dates forbidden (Max: ${todayIST}).`}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-primary mb-1">
                Payment Mode <span className="text-red-500">*</span>
              </label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                className="w-full px-3 py-2 border border-border rounded-lg text-xs focus:ring-1 focus:ring-primary focus:border-primary font-medium capitalize"
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="cheque">Cheque</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="udhaar">Credit (On Account)</option>
              </select>
            </div>
          </div>

          {/* Row 2: Customer Selection */}
          <div className="p-3 bg-light-background border border-border rounded-lg space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-text-muted">person</span>
                <span>Customer</span>
                {paymentMode === 'udhaar' && <span className="text-red-500">* (Mandatory for Credit)</span>}
              </label>
              {!isSalesOperator && (
                <button
                  type="button"
                  onClick={() => setShowNewCustomerModal(true)}
                  className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-[14px]">add</span>
                  <span>New Customer</span>
                </button>
              )}
            </div>

            <div className="relative">
              <div className="flex items-center gap-2">
                <div className="flex-1 relative">
                  <input
                    type="text"
                    value={
                      selectedCustomer
                        ? `${selectedCustomer.name}${selectedCustomer.phone ? ` (${selectedCustomer.phone})` : ''}`
                        : customerSearch
                    }
                    onChange={(e) => {
                      setSelectedCustomerId(null);
                      setCustomerSearch(e.target.value);
                      setIsCustomerDropdownOpen(true);
                    }}
                    onFocus={() => setIsCustomerDropdownOpen(true)}
                    placeholder="Search customer by name or phone..."
                    className="w-full px-3 py-2 border border-border rounded-lg text-xs bg-white focus:ring-1 focus:ring-primary focus:border-primary"
                  />
                  {selectedCustomerId && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomerId(null);
                        setCustomerSearch('');
                      }}
                      className="absolute right-2.5 top-2 text-text-muted hover:text-text-primary"
                    >
                      <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  )}
                </div>

                {paymentMode !== 'udhaar' && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId(null);
                      setCustomerSearch('');
                      setIsCustomerDropdownOpen(false);
                    }}
                    className={`px-3 py-2 text-xs rounded-lg border font-semibold transition shrink-0 ${
                      !selectedCustomerId
                        ? 'bg-zinc-800 text-white border-zinc-800'
                        : 'bg-white text-text-muted border-border hover:bg-zinc-50'
                    }`}
                  >
                    Walk-in
                  </button>
                )}
              </div>

              {/* Customer Dropdown Results */}
              <AnimatedDropdown
                isOpen={isCustomerDropdownOpen && !selectedCustomerId}
                className="absolute left-0 right-0 top-full mt-1 bg-white border border-border rounded-lg shadow-lg max-h-48 overflow-y-auto z-20 divide-y divide-border"
              >
                {filteredCustomers.length > 0 ? (
                  filteredCustomers.map((cust) => (
                    <button
                      type="button"
                      key={cust.id}
                      onClick={() => {
                        setSelectedCustomerId(cust.id);
                        setIsCustomerDropdownOpen(false);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-zinc-50 flex items-center justify-between transition"
                    >
                      <div>
                        <div className="font-semibold text-xs text-text-primary">{cust.name}</div>
                        {cust.phone && <div className="text-[10px] text-text-muted">{cust.phone}</div>}
                      </div>
                      <span className="material-symbols-outlined text-[16px] text-text-muted">chevron_right</span>
                    </button>
                  ))
                ) : (
                  <div className="p-3 text-center text-text-muted text-[11px]">
                    No matching customer found.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewCustomerModal(true);
                        setNewCustName(customerSearch);
                        setIsCustomerDropdownOpen(false);
                      }}
                      className="text-primary font-semibold hover:underline ml-1"
                    >
                      Create &quot;{customerSearch}&quot;?
                    </button>
                  </div>
                )}
              </AnimatedDropdown>
            </div>
          </div>

          {/* Row 3: Items Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-text-muted">shopping_bag</span>
                <span>Bill Items ({items.length})</span>
              </label>
              <button
                type="button"
                onClick={handleAddItem}
                className="py-1 px-2.5 bg-white hover:bg-zinc-100 text-text-primary text-[11px] font-semibold rounded-lg border border-border shadow-xs flex items-center gap-1 transition"
              >
                <span className="material-symbols-outlined text-[14px]">add</span>
                <span>Add Item</span>
              </button>
            </div>

            <div className="border border-border rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[550px]">
                <thead>
                  <tr className="bg-light-background border-b border-border text-[11px] text-text-muted font-semibold">
                    <th className="py-2 px-3">Product / Item Name</th>
                    <th className="py-2 px-2 w-28">Unit</th>
                    <th className="py-2 px-2 w-24 text-right">Qty</th>
                    <th className="py-2 px-2 w-28 text-right">Rate (₹)</th>
                    <th className="py-2 px-2 w-28 text-right">Amount (₹)</th>
                    <th className="py-2 px-2 w-10 text-center"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-xs">
                  {items.map((item) => (
                    <tr key={item.id} className="align-middle hover:bg-zinc-50/50">
                      {/* Product Name & Quick Select */}
                      <td className="py-2 px-3 relative product-suggestion-container">
                        <PosCategoryCascadeSelector
                          categories={categories}
                          subCategories={subCategories}
                          products={products}
                          selectedProductId={item.product_id}
                          onSelectProduct={(product) => handleSelectProduct(item.id, product)}
                        />
                        <input
                          type="text"
                          required
                          value={item.product_name}
                          onChange={(e) => {
                            handleItemChange(item.id, 'product_name', e.target.value);
                            setActiveProductRowId(item.id);
                            setHighlightedSuggestionIndex(-1);
                          }}
                          onFocus={() => {
                            setActiveProductRowId(item.id);
                            setHighlightedSuggestionIndex(-1);
                          }}
                          onKeyDown={(e) => {
                            if (activeProductRowId !== item.id) return;
                            const matches = filterMatchingProducts(products, item.product_name);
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
                                handleSelectProduct(item.id, matches[highlightedSuggestionIndex]);
                                setActiveProductRowId(null);
                                setHighlightedSuggestionIndex(-1);
                              }
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setActiveProductRowId(null);
                            }
                          }}
                          placeholder="Item name..."
                          className="w-full px-2 py-1.5 text-xs border border-border rounded focus:ring-1 focus:ring-primary focus:border-primary"
                        />

                        {/* Flipkart-Style Smart Product Suggestions Dropdown */}
                        {(() => {
                          const matches = filterMatchingProducts(products, item.product_name);
                          const isSuggestionsOpen = activeProductRowId === item.id && matches.length > 0;

                          return (
                            <AnimatedDropdown
                              isOpen={isSuggestionsOpen}
                              className="absolute left-3 right-3 top-full mt-1 bg-white border border-zinc-200 rounded-lg shadow-xl z-50 max-h-56 overflow-y-auto divide-y divide-zinc-100"
                              onMouseDown={(e) => e.preventDefault()}
                            >
                              {matches.slice(0, 10).map((suggestion, sIdx) => {
                                const isHighlighted = highlightedSuggestionIndex === sIdx;
                                const catPath = formatProductCategoryPath(suggestion);
                                return (
                                  <div
                                    key={suggestion.id}
                                    onClick={() => {
                                      handleSelectProduct(item.id, suggestion);
                                      setActiveProductRowId(null);
                                      setHighlightedSuggestionIndex(-1);
                                    }}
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
                                      <div className="truncate">
                                        <span className="truncate block">
                                          {highlightMatch(suggestion.name, item.product_name)}
                                        </span>
                                        {catPath && (
                                          <span className="text-[10px] text-text-muted truncate block">
                                            {catPath}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {suggestion.selling_price !== null &&
                                        suggestion.selling_price !== undefined &&
                                        Number(suggestion.selling_price) > 0 && (
                                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-primary-subtle text-primary border border-primary/20">
                                            ₹{Number(suggestion.selling_price).toLocaleString('en-IN')}
                                          </span>
                                        )}
                                      <span
                                        className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
                                          Number(suggestion.available_stock ?? 0) <= 0
                                            ? 'bg-red-50 text-red-700 border-red-200'
                                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        }`}
                                      >
                                        {formatStockQty(suggestion.available_stock ?? 0)} {suggestion.default_unit || 'Piece'}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </AnimatedDropdown>
                          );
                        })()}
                      </td>

                      {/* Unit */}
                      <td className="py-2 px-2">
                        <select
                          value={item.unit}
                          onChange={(e) => handleItemChange(item.id, 'unit', e.target.value)}
                          className="w-full px-2 py-1.5 text-xs border border-border rounded focus:ring-1 focus:ring-primary focus:border-primary"
                        >
                          {SUPPORTED_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Qty */}
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={item.quantity}
                          onChange={(e) =>
                            handleItemChange(
                              item.id,
                              'quantity',
                              e.target.value === '' ? '' : Number(e.target.value)
                            )
                          }
                          className="w-full px-2 py-1.5 text-xs border border-border rounded text-right font-mono focus:ring-1 focus:ring-primary focus:border-primary"
                        />
                      </td>

                      {/* Rate */}
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={item.unit_price}
                          onChange={(e) =>
                            handleItemChange(
                              item.id,
                              'unit_price',
                              e.target.value === '' ? '' : Number(e.target.value)
                            )
                          }
                          className="w-full px-2 py-1.5 text-xs border border-border rounded text-right font-mono focus:ring-1 focus:ring-primary focus:border-primary"
                        />
                      </td>

                      {/* Amount */}
                      <td className="py-2 px-2 text-right font-bold font-mono text-text-primary">
                        ₹{(item.total_price || 0).toFixed(2)}
                      </td>

                      {/* Delete */}
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          disabled={items.length <= 1}
                          className="p-1 text-zinc-400 hover:text-red-600 disabled:opacity-30 transition"
                        >
                          <span className="material-symbols-outlined text-[16px]">delete</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Subtotal, Adjustment & Editable Final Bill Amount Bar */}
            <div className="p-3 bg-zinc-50 border border-border rounded-lg space-y-2">
              <div className="flex items-center justify-between text-xs text-text-muted">
                <span>Subtotal:</span>
                <span className="font-mono font-semibold text-text-primary">
                  ₹{subtotalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>

              {canEditFinalAmount ? (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-text-muted">Discount / Round-off Adjustment:</span>
                    <span
                      className={`font-mono font-bold ${
                        adjustmentAmount < -0.005
                          ? 'text-emerald-700'
                          : adjustmentAmount > 0.005
                          ? 'text-blue-700'
                          : 'text-text-muted'
                      }`}
                    >
                      {formatAdjustmentINR(adjustmentAmount)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-dashed border-zinc-300">
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor="edit-final-bill-amount"
                        className="text-xs font-bold text-text-primary"
                      >
                        Final Bill Amount (₹):
                      </label>
                      {isFinalAmountEdited && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsFinalAmountEdited(false);
                            setFinalAmountInput('');
                          }}
                          className="text-[11px] font-semibold text-primary hover:underline"
                        >
                          Reset to Subtotal
                        </button>
                      )}
                    </div>
                    <input
                      id="edit-final-bill-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={
                        isFinalAmountEdited
                          ? finalAmountInput
                          : subtotalAmount > 0
                          ? String(subtotalAmount)
                          : ''
                      }
                      placeholder="0.00"
                      onChange={(e) => {
                        setIsFinalAmountEdited(true);
                        setFinalAmountInput(e.target.value);
                      }}
                      className="w-40 px-2.5 py-1.5 text-right text-sm font-extrabold font-mono text-primary bg-white border border-border rounded-lg focus:ring-1 focus:ring-primary focus:border-primary"
                    />
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between pt-1 border-t border-dashed border-zinc-300">
                  <span className="text-xs font-semibold text-text-muted">Final Bill Amount:</span>
                  <span className="text-base font-extrabold font-mono text-primary">
                    ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Row 4: Notes */}
          <div>
            <label className="block text-xs font-semibold text-text-primary mb-1">
              Bill Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Delivery terms, PO reference..."
              className="w-full px-3 py-2 border border-border rounded-lg text-xs focus:ring-1 focus:ring-primary focus:border-primary"
            />
          </div>

          {/* Row 5: Mandatory Edit Reason */}
          <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-lg space-y-1">
            <label className="block text-xs font-bold text-amber-900">
              Reason for Modification <span className="text-red-500">* (Mandatory)</span>
            </label>
            <input
              type="text"
              required
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="e.g. Corrected item quantity, updated customer name, changed unit price..."
              className="w-full px-3 py-2 border border-amber-300 rounded-lg text-xs bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
            />
            <p className="text-[10px] text-amber-800">
              PostgreSQL will record this edit reason with snapshot diffs into `bill_audit_logs`.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="pt-3 border-t border-border flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="px-3 py-2 text-xs font-semibold text-text-muted hover:text-text-primary hover:bg-zinc-100 rounded-lg transition"
            >
              Discard Changes
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !editReason.trim() || grandTotal <= 0}
              className="px-4 py-2 bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 transition"
            >
              {isSubmitting ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Saving Updates...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]">save</span>
                  <span>Save Bill Changes</span>
                </>
              )}
            </button>
          </div>
        </form>
        </>
        )}
      </AnimatedModal>

      {/* Inline New Customer Modal (Admin/Partner only) */}
      <AnimatedModal
        isOpen={!isSalesOperator && showNewCustomerModal}
        onClose={() => setShowNewCustomerModal(false)}
        zIndexClass="z-60"
        panelClassName="bg-white border border-border rounded-xl shadow-xl max-w-sm w-full p-4 space-y-3"
      >
        {(requestCustomerClose) => (
          <>
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h4 className="text-xs font-bold text-text-primary">Add New Customer</h4>
              <button
                type="button"
                onClick={requestCustomerClose}
                className="text-text-muted hover:text-text-primary"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            </div>
            <form onSubmit={handleCreateNewCustomer} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-text-primary mb-1">
                  Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  placeholder="e.g. Ramesh Patel"
                  className="w-full px-2.5 py-1.5 border border-border rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-text-primary mb-1">
                  Phone (Optional)
                </label>
                <input
                  type="text"
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="w-full px-2.5 py-1.5 border border-border rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-text-primary mb-1">
                  Address (Optional)
                </label>
                <input
                  type="text"
                  value={newCustAddress}
                  onChange={(e) => setNewCustAddress(e.target.value)}
                  placeholder="e.g. Sector 4, Gandhinagar"
                  className="w-full px-2.5 py-1.5 border border-border rounded-lg text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={requestCustomerClose}
                  className="px-3 py-1.5 text-xs text-text-muted hover:bg-zinc-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCustomer || !newCustName.trim()}
                  className="px-3 py-1.5 bg-primary text-white text-xs font-semibold rounded-lg shadow-xs hover:bg-primary-hover"
                >
                  {savingCustomer ? 'Saving...' : 'Add Customer'}
                </button>
              </div>
            </form>
          </>
        )}
      </AnimatedModal>
      {/* Authorized Insufficient-Stock Override Modal (Admin & Partner Only) */}
      {!isSalesOperator && stockOverridePrompt && (
        <StockOverrideModal
          isOpen={true}
          warningMessage={stockOverridePrompt.warningMessage}
          shortageItems={stockOverridePrompt.shortageItems}
          isSubmitting={isSubmitting}
          confirmLabel="Authorize Override & Save Changes"
          onCancel={() => {
            editIdempotencyKeyRef.current = null;
            setStockOverridePrompt(null);
          }}
          onConfirmOverride={(overrideReason) => {
            executeEditBill(true, overrideReason);
          }}
        />
      )}
    </>
  );
};
