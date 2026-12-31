import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import {
  getCustomersWithBalances,
  getPosCustomersLookup,
  getPosCategoryCatalog,
  getPosProductsLookup,
  getShopSettings,
  emitCacheInvalidation,
  subscribeCacheInvalidation,
} from '../../lib/appCache';
import { SUPPORTED_UNITS } from '../../types';
import type {
  Category,
  Customer,
  Product,
  SubCategory,
  BillItemInput,
  PaymentMode,
  PersistedBillResult,
  ShopSettings,
  InsufficientStockItem,
} from '../../types';
import { validateIndianPhone, encodeBillNotes } from '../../utils/phoneNotesUtils';
import {
  computeBillAdjustment,
  formatAdjustmentINR,
  roundCurrency,
} from '../../utils/billAdjustmentUtils';
import {
  filterMatchingProducts,
  formatProductBillLabel,
  formatProductCategoryPath,
  formatStockQty,
  parseInsufficientStockError,
  createIdempotencyKey,
} from '../../utils/inventoryUtils';
import { StockOverrideModal } from './StockOverrideModal';
import { PosCategoryCascadeSelector } from './PosCategoryCascadeSelector';
import { AnimatedDropdown } from '../common/AnimatedDropdown';

const ThermalReceipt = lazy(() =>
  import('./ThermalReceipt').then((m) => ({ default: m.ThermalReceipt }))
);

interface NewBillPOSProps {
  onBillCreated?: (billNumber: string) => void;
  onCancel?: () => void;
  isActive?: boolean;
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

export const NewBillPOS: React.FC<NewBillPOSProps> = ({ onBillCreated, onCancel, isActive = true }) => {
  const { isSalesOperator } = useAuth();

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
  const [highlightedCustomerIndex, setHighlightedCustomerIndex] = useState<number>(-1);
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [customerLoading, setCustomerLoading] = useState(false);
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [updateCustomerPhone, setUpdateCustomerPhone] = useState(false);
  const searchTimeoutRefCust = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-fill WhatsApp number when selecting an existing customer with a saved phone
  useEffect(() => {
    if (selectedCustomer?.phone) {
      const parsed = validateIndianPhone(selectedCustomer.phone);
      setWhatsappNumber(parsed.isValid ? parsed.cleanPhone : selectedCustomer.phone.replace(/\D/g, '').slice(-10));
      setUpdateCustomerPhone(false);
    }
  }, [selectedCustomer]);

  // --- Product & Line Items State ---
  const [categories, setCategories] = useState<Category[]>([]);
  const [subCategories, setSubCategories] = useState<SubCategory[]>([]);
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

  // --- Saved Receipt & Stock Override State ---
  const [savedBill, setSavedBill] = useState<PersistedBillResult | null>(null);
  const [isFinalAmountEdited, setIsFinalAmountEdited] = useState(false);
  const [finalAmountInput, setFinalAmountInput] = useState('');
  const [shopSettings, setShopSettings] = useState<ShopSettings | null>(null);
  const [stockOverridePrompt, setStockOverridePrompt] = useState<{
    warningMessage: string;
    shortageItems: InsufficientStockItem[];
  } | null>(null);
  const submitIdempotencyKeyRef = useRef<string | null>(null);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const needsRefreshRef = useRef(false);

  const loadCustomers = useCallback(async (force = false) => {
    try {
      const list = isSalesOperator
        ? await getPosCustomersLookup('', 50)
        : await getCustomersWithBalances(force);
      setCustomers(list);
    } catch (err) {
      console.warn('Customer load skipped:', err);
    }
  }, [isSalesOperator]);

  const loadProducts = useCallback(async (force = false) => {
    try {
      const catalog = await getPosCategoryCatalog(force);
      setCategories(catalog.categories);
      setSubCategories(catalog.sub_categories);
      setProducts(catalog.products);
    } catch (err) {
      console.warn('Product load skipped:', err);
    }
  }, []);

  const loadShopSettings = useCallback(async (force = false) => {
    try {
      const data = await getShopSettings(force);
      if (data) setShopSettings(data);
    } catch (err) {
      console.warn('Shop settings load skipped:', err);
    }
  }, []);

  // Load existing customers, products, and shop settings in parallel (using shared cache)
  useEffect(() => {
    Promise.all([loadCustomers(), loadProducts(), loadShopSettings()]);

    const unsub = subscribeCacheInvalidation((scopes) => {
      if (scopes.has('settings')) {
        loadShopSettings();
      }
      if (scopes.has('customers') || scopes.has('ledger') || scopes.has('products') || scopes.has('all')) {
        if (isActiveRef.current) {
          if (scopes.has('customers') || scopes.has('ledger') || scopes.has('all')) loadCustomers();
          if (scopes.has('products') || scopes.has('all')) loadProducts();
        } else {
          needsRefreshRef.current = true;
        }
      }
    });

    return unsub;
  }, [loadCustomers, loadProducts, loadShopSettings]);

  useEffect(() => {
    if (isActive && needsRefreshRef.current) {
      needsRefreshRef.current = false;
      Promise.all([loadCustomers(), loadProducts(), loadShopSettings()]);
    }
  }, [isActive, loadCustomers, loadProducts, loadShopSettings]);

  // Close suggestions dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.product-suggestion-container')) {
        setActiveProductRowId(null);
      }
      if (!target.closest('.customer-suggestion-container')) {
        setShowCustomerDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const searchLiveCustomers = (query: string) => {
    if (searchTimeoutRefCust.current) clearTimeout(searchTimeoutRefCust.current);
    const cleanQ = query.trim();
    if (!cleanQ || cleanQ.length < 1) return;

    searchTimeoutRefCust.current = setTimeout(async () => {
      try {
        if (isSalesOperator) {
          const custData = await getPosCustomersLookup(cleanQ, 15);
          if (custData.length > 0) {
            setCustomers((prev) => {
              const existingMap = new Map(prev.map((c) => [c.id, c]));
              let changed = false;
              for (const item of custData) {
                if (!existingMap.has(item.id)) {
                  existingMap.set(item.id, item);
                  changed = true;
                }
              }
              return changed ? Array.from(existingMap.values()) : prev;
            });
          }
          return;
        }

        const { data: custData, error: custErr } = await supabase
          .from('customers')
          .select('*')
          .or(`name.ilike.%${cleanQ}%,phone.ilike.%${cleanQ}%`)
          .limit(10);

        if (!custErr && custData && custData.length > 0) {
          const custIds = custData.map((c) => c.id);
          const { data: balData } = await supabase
            .from('customer_balances')
            .select('customer_id, outstanding_balance')
            .in('customer_id', custIds);

          const balMap = new Map<string, number>();
          (balData || []).forEach((b: any) => {
            balMap.set(b.customer_id, Number(b.outstanding_balance) || 0);
          });

          setCustomers((prev) => {
            const existingMap = new Map(prev.map((c) => [c.id, c]));
            let changed = false;
            for (const item of custData) {
              const curBal = balMap.get(item.id) ?? (existingMap.get(item.id)?.current_balance || 0);
              const enriched = { ...item, current_balance: curBal };
              if (!existingMap.has(item.id) || existingMap.get(item.id)?.current_balance !== curBal) {
                existingMap.set(item.id, enriched);
                changed = true;
              }
            }
            return changed ? Array.from(existingMap.values()) : prev;
          });
        }
      } catch (err) {
        console.warn('Live customer search notice:', err);
      }
    }, 150);
  };

  const searchLiveProducts = (query: string) => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    const cleanQ = query.trim();
    if (!cleanQ) return;

    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const data = await getPosProductsLookup(cleanQ, 20);

        if (data && data.length > 0) {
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

  // --- Line Item Handlers ---
  const handleItemChange = (id: string, field: keyof BillItemInput, value: any) => {
    if (field === 'product_name') {
      searchLiveProducts(value);
    }
    setItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const updated = {
            ...item,
            [field]: value,
            ...(field === 'product_name' ? { product_id: null } : {}),
          };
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
    submitIdempotencyKeyRef.current = null;
    setItems((prev) =>
      prev.map((i) => {
        if (i.id === itemId) {
          const q = Number(i.quantity) || 1;
          const hasSavedSellingPrice =
            product.selling_price !== null &&
            product.selling_price !== undefined &&
            Number(product.selling_price) > 0;
          const nextPrice = hasSavedSellingPrice
            ? Number(product.selling_price)
            : i.unit_price;
          const p = Number(nextPrice) || 0;
          return {
            ...i,
            product_id: product.id,
            product_name: formatProductBillLabel(product),
            unit: product.default_unit || i.unit || 'Piece',
            unit_price: nextPrice,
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
  const canEditFinalAmount = !isSalesOperator;
  const subtotalAmount = roundCurrency(
    items.reduce((sum, item) => sum + (Number(item.total_price) || 0), 0)
  );
  const parsedFinalInput =
    finalAmountInput.trim() === '' ? Number.NaN : Number(finalAmountInput);
  const effectiveFinalRaw =
    canEditFinalAmount && isFinalAmountEdited ? parsedFinalInput : subtotalAmount;
  const {
    finalAmount: grandTotal,
    adjustment: adjustmentAmount,
    hasAdjustment,
  } = computeBillAdjustment(
    subtotalAmount,
    Number.isFinite(effectiveFinalRaw) ? effectiveFinalRaw : 0
  );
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
        const enriched: Customer = { ...data, current_balance: 0 };
        setCustomers((prev) => [...prev, enriched]);
        setSelectedCustomer(enriched);
        setCustomerSearch(enriched.name);
        if (enriched.phone) {
          const parsed = validateIndianPhone(enriched.phone);
          setWhatsappNumber(parsed.isValid ? parsed.cleanPhone : enriched.phone.replace(/\D/g, '').slice(-10));
          setUpdateCustomerPhone(false);
        }
        setIsAddingCustomer(false);
        setShowCustomerDropdown(false);
        setNewCustName('');
        setNewCustPhone('');
        setNewCustAddress('');
        emitCacheInvalidation('customer_mutated');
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
      setErrorMessage('Validation Error: Credit (On Account) sale strictly requires selecting or adding a customer.');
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

    if (subtotalAmount <= 0) {
      setErrorMessage('Validation Error: Bill subtotal must be strictly greater than zero.');
      return;
    }

    if (
      canEditFinalAmount &&
      isFinalAmountEdited &&
      (!Number.isFinite(parsedFinalInput) || parsedFinalInput <= 0)
    ) {
      setErrorMessage('Validation Error: Final Bill Amount must be strictly greater than zero.');
      return;
    }

    if (grandTotal <= 0) {
      setErrorMessage('Validation Error: Final Bill Amount must be strictly greater than zero.');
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
    if (whatsappNumber.trim()) {
      const waValidation = validateIndianPhone(whatsappNumber.trim());
      if (!waValidation.isValid) {
        setErrorMessage(`Validation Error: ${waValidation.error} (Or leave WhatsApp field blank).`);
        return;
      }
    }

    // 2. Prepare RPC Payload
    await executeCreateBill(false);
  };

  const executeCreateBill = async (
    allowNegativeOverride = false,
    overrideReason?: string
  ) => {
    const rpcItemsPayload = items.map((item) => ({
      product_id: item.product_id || null,
      product_name: item.product_name.trim(),
      unit: item.unit.trim() || 'Piece',
      quantity: Number(item.quantity),
      unit_price: Number(item.unit_price),
    }));

    let cleanWA: string | null = null;
    if (whatsappNumber.trim()) {
      const waValidation = validateIndianPhone(whatsappNumber.trim());
      if (waValidation.isValid) {
        cleanWA = waValidation.cleanPhone;
      }
    }

    if (!submitIdempotencyKeyRef.current) {
      submitIdempotencyKeyRef.current = createIdempotencyKey('bill');
    }

    setIsSubmitting(true);
    setErrorMessage('');
    try {
      const notesPayload = encodeBillNotes(notes, cleanWA);

      // Execute the approved atomic stored procedure (handles bill, stock deduction, & auto-save atomically)
      const { data: newBillId, error: rpcError } = await supabase.rpc('rpc_create_bill', {
        p_bill_date: billDate,
        p_customer_id: selectedCustomer?.id || null,
        p_payment_mode: paymentMode,
        p_notes: notesPayload,
        p_items: rpcItemsPayload,
        p_allow_negative_override: allowNegativeOverride,
        p_override_reason: overrideReason || null,
        p_idempotency_key: submitIdempotencyKeyRef.current,
        p_final_amount: canEditFinalAmount && isFinalAmountEdited ? grandTotal : null,
      });

      if (rpcError) {
        const insufficient = parseInsufficientStockError(rpcError.message);
        if (insufficient) {
          if (isSalesOperator) {
            const cleanBase = insufficient.warningMessage.replace(
              /\s*Continue with authorized override\?$/,
              ''
            );
            setErrorMessage(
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
        throw rpcError;
      }

      const phonePromise =
        !isSalesOperator && updateCustomerPhone && selectedCustomer && cleanWA
          ? supabase
              .from('customers')
              .update({ phone: cleanWA })
              .eq('id', selectedCustomer.id)
              .then(({ error }) => {
                if (error) console.warn('Customer phone update notice:', error);
              })
          : Promise.resolve();

      const billFetchPromise = supabase
        .from('bills')
        .select('id, bill_number, bill_date, subtotal_amount, adjustment_amount, total_amount, payment_mode, notes, created_at, bill_items(product_name, unit, quantity, unit_price, total_price)')
        .eq('id', newBillId)
        .single();

      const [, { data: billRecord, error: fetchErr }] = await Promise.all([
        phonePromise,
        billFetchPromise,
      ]);

      submitIdempotencyKeyRef.current = null;
      setStockOverridePrompt(null);
      loadProducts(true);
      emitCacheInvalidation('bill_mutated');

      if (fetchErr || !billRecord) {
        throw new Error('Bill was saved, but could not load receipt data: ' + (fetchErr?.message || 'Not found'));
      }

      // Prepare receipt object
      const result: PersistedBillResult = {
        id: billRecord.id,
        bill_number: billRecord.bill_number,
        bill_date: billRecord.bill_date,
        customer: selectedCustomer,
        subtotal_amount:
          billRecord.subtotal_amount !== null && billRecord.subtotal_amount !== undefined
            ? Number(billRecord.subtotal_amount)
            : subtotalAmount,
        adjustment_amount:
          billRecord.adjustment_amount !== null && billRecord.adjustment_amount !== undefined
            ? Number(billRecord.adjustment_amount)
            : adjustmentAmount,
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
    submitIdempotencyKeyRef.current = null;
    setStockOverridePrompt(null);
    setSavedBill(null);
    setSelectedCustomer(null);
    setWhatsappNumber('');
    setUpdateCustomerPhone(false);
    setPaymentMode('cash');
    setNotes('');
    setIsFinalAmountEdited(false);
    setFinalAmountInput('');
    setErrorMessage('');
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

  // --- Customer Autocomplete Selection & Navigation Handlers ---
  const handleSelectCustomer = (cust: Customer) => {
    setSelectedCustomer(cust);
    setCustomerSearch(cust.name);
    setShowCustomerDropdown(false);
    setHighlightedCustomerIndex(-1);

    // Auto-fill WhatsApp number if available
    if (cust.phone) {
      const parsed = validateIndianPhone(cust.phone);
      setWhatsappNumber(parsed.isValid ? parsed.cleanPhone : cust.phone.replace(/\D/g, '').slice(-10));
      setUpdateCustomerPhone(false);
    }
  };

  const handleCustomerSearchChange = (value: string) => {
    setCustomerSearch(value);
    setHighlightedCustomerIndex(-1);

    // If an existing customer was linked, but user alters the name, unlink the customer ID
    if (selectedCustomer && selectedCustomer.name !== value) {
      setSelectedCustomer(null);
    }

    if (value.trim().length >= 1) {
      setShowCustomerDropdown(true);
      searchLiveCustomers(value);
    } else {
      setShowCustomerDropdown(false);
    }
  };

  const handleCustomerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showCustomerDropdown || filteredCustomers.length === 0) {
      if (e.key === 'ArrowDown' && customerSearch.trim().length >= 1) {
        setShowCustomerDropdown(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedCustomerIndex((prev) =>
        prev < filteredCustomers.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedCustomerIndex((prev) =>
        prev > 0 ? prev - 1 : filteredCustomers.length - 1
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedCustomerIndex >= 0 && highlightedCustomerIndex < filteredCustomers.length) {
        handleSelectCustomer(filteredCustomers[highlightedCustomerIndex]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setShowCustomerDropdown(false);
      setHighlightedCustomerIndex(-1);
    }
  };

  // Filtered customer search with prefix prioritization
  const filteredCustomers = React.useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q || q.length < 1) return [];

    const matches = customers.filter((c) => {
      const nameMatch = c.name.toLowerCase().includes(q);
      const phoneMatch = c.phone ? c.phone.includes(q) : false;
      return nameMatch || phoneMatch;
    });

    // Prioritize customers whose names start with the typed query
    matches.sort((a, b) => {
      const aStarts = a.name.toLowerCase().startsWith(q);
      const bStarts = b.name.toLowerCase().startsWith(q);
      if (aStarts && !bStarts) return -1;
      if (!aStarts && bStarts) return 1;
      return a.name.localeCompare(b.name);
    });

    return matches.slice(0, 10);
  }, [customers, customerSearch]);

  const findMatchedProduct = (item: BillItemInput): Product | undefined => {
    if (item.product_id) {
      const byId = products.find((p) => p.id === item.product_id);
      if (byId) return byId;
    }
    const clean = item.product_name.trim().toLowerCase();
    if (!clean) return undefined;
    return products.find((p) => p.name.trim().toLowerCase() === clean);
  };

  const renderProductDescriptionInput = (item: BillItemInput, inputClassName: string) => {
    const matchedProduct = findMatchedProduct(item);
    const reqQty = Number(item.quantity) || 0;
    const availStock = Number(matchedProduct?.available_stock ?? 0);
    const hasShortage = Boolean(matchedProduct) && reqQty > availStock;

    return (
    <div className="relative w-full product-suggestion-container">
      <PosCategoryCascadeSelector
        categories={categories}
        subCategories={subCategories}
        products={products}
        selectedProductId={item.product_id}
        onSelectProduct={(product) => handleSelectProductSuggestion(item.id, product)}
      />
      <input
        type="text"
        required
        placeholder="Search by category, sub-category, product, SKU or type custom..."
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
        className={inputClassName}
      />

      {matchedProduct && (
        <div className="mt-1 flex items-center gap-2 flex-wrap text-[10px]">
          <span
            className={`font-mono font-semibold px-1.5 py-0.5 rounded border ${
              availStock <= 0
                ? 'bg-red-50 text-red-700 border-red-200'
                : hasShortage
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            Available: {formatStockQty(availStock)} {matchedProduct.default_unit || 'Piece'}
          </span>
          {hasShortage && (
            <span className="font-semibold text-amber-800">
              {isSalesOperator
                ? `Short by ${formatStockQty(reqQty - availStock)} (Override disabled)`
                : `Short by ${formatStockQty(reqQty - availStock)} (Override needed)`}
            </span>
          )}
        </div>
      )}

      {/* Flipkart-Style Smart Product Suggestions Dropdown */}
      {(() => {
        const matches = filterMatchingProducts(products, item.product_name);
        const isSuggestionsOpen = activeProductRowId === item.id && matches.length > 0;

        return (
          <AnimatedDropdown
            isOpen={isSuggestionsOpen}
            className="absolute left-0 w-full min-w-[240px] top-full mt-1 bg-white border border-zinc-200 rounded-lg shadow-2xl z-50 max-h-56 overflow-y-auto divide-y divide-zinc-100"
            onMouseDown={(e) => e.preventDefault()}
          >
            {matches.slice(0, 10).map((suggestion, sIdx) => {
              const isHighlighted = highlightedSuggestionIndex === sIdx;
              const stockQty = Number(suggestion.available_stock ?? 0);
              const catPath = formatProductCategoryPath(suggestion);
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
                        stockQty < 0
                          ? 'bg-red-100 text-red-800 border-red-200'
                          : stockQty === 0
                          ? 'bg-orange-50 text-orange-700 border-orange-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {formatStockQty(stockQty)} {suggestion.default_unit || 'Piece'}
                    </span>
                  </div>
                </div>
              );
            })}
          </AnimatedDropdown>
        );
      })()}
    </div>
    );
  };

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
            Instant billing, manual pricing per transaction, atomic digital customer ledger
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-2 text-xs font-semibold text-text-secondary bg-white hover:bg-zinc-100 border border-border rounded-lg transition cursor-pointer"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={handleSubmitBill}
            disabled={isSubmitting}
            className="px-4 py-2 bg-primary hover:bg-primary-hover active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-xs rounded-lg shadow-sm flex items-center gap-1.5 transition cursor-pointer"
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
          <div className="vm-section-enter vm-stagger-1 bg-white border border-border rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-bold text-text-primary uppercase tracking-wider flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-primary">person</span>
                Customer Details
              </h2>
              {selectedCustomer ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCustomer(null);
                    setCustomerSearch('');
                    setWhatsappNumber('');
                    setUpdateCustomerPhone(false);
                    setShowCustomerDropdown(false);
                    setHighlightedCustomerIndex(-1);
                  }}
                  className="text-[11px] text-primary hover:underline font-semibold"
                >
                  Change Customer
                </button>
              ) : (
                <span className="text-[11px] text-text-muted">
                  {paymentMode === 'udhaar' ? (
                    <strong className="text-danger-dark font-bold">Customer Required for Credit</strong>
                  ) : (
                    'Default: Walk-in Customer'
                  )}
                </span>
              )}
            </div>

            {selectedCustomer ? (
              <div className="p-3 rounded-lg bg-primary-subtle border border-primary/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-primary text-white flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[18px]">person</span>
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-text-primary flex items-center gap-2 flex-wrap">
                      <span className="truncate">{selectedCustomer.name}</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-white text-primary border border-primary/30 uppercase tracking-wider shrink-0">
                        Selected
                      </span>
                    </div>
                    <div className="text-xs text-text-secondary flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5 font-mono">
                      {selectedCustomer.phone ? (
                        <span>Ph: {selectedCustomer.phone}</span>
                      ) : (
                        <span className="font-sans italic text-zinc-400">No phone</span>
                      )}
                      {!isSalesOperator && selectedCustomer.address && (
                        <span className="font-sans truncate max-w-[180px]">· {selectedCustomer.address}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 self-end sm:self-center shrink-0">
                  {!isSalesOperator && (
                    Number(selectedCustomer.current_balance) > 0 ? (
                      <div className="text-right">
                        <span className="text-[9px] uppercase tracking-wider font-bold text-amber-900 block">
                          Outstanding Balance
                        </span>
                        <span className="text-xs font-extrabold text-amber-900 px-2.5 py-0.5 rounded bg-amber-100 border border-amber-300 inline-block font-mono">
                          ₹{Number(selectedCustomer.current_balance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    ) : (
                      <div className="text-right">
                        <span className="text-[9px] uppercase tracking-wider font-semibold text-emerald-800 block">
                          Account Balance
                        </span>
                        <span className="text-xs font-bold text-emerald-800 px-2.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 inline-block">
                          Clear (₹0.00)
                        </span>
                      </div>
                    )
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomer(null);
                      setCustomerSearch('');
                      setWhatsappNumber('');
                      setUpdateCustomerPhone(false);
                      setShowCustomerDropdown(false);
                      setHighlightedCustomerIndex(-1);
                    }}
                    title="Deselect Customer"
                    className="p-1 text-zinc-400 hover:text-danger hover:bg-white rounded-lg transition"
                  >
                    <span className="material-symbols-outlined text-[18px]">close</span>
                  </button>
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
              <div className="relative customer-suggestion-container">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted text-[16px]">
                      search
                    </span>
                    <input
                      type="text"
                      value={customerSearch}
                      onChange={(e) => handleCustomerSearchChange(e.target.value)}
                      onFocus={() => {
                        if (customerSearch.trim().length >= 1) setShowCustomerDropdown(true);
                      }}
                      onKeyDown={handleCustomerKeyDown}
                      placeholder="Type customer name or search by phone..."
                      className="w-full pl-8 pr-8 py-2 text-xs bg-light-background border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary focus:bg-white transition"
                    />
                    {customerSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerSearch('');
                          setSelectedCustomer(null);
                          setShowCustomerDropdown(false);
                          setHighlightedCustomerIndex(-1);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 p-0.5"
                      >
                        <span className="material-symbols-outlined text-[14px]">cancel</span>
                      </button>
                    )}
                  </div>
                  {!isSalesOperator && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewCustName(customerSearch.trim());
                        setIsAddingCustomer(true);
                        setShowCustomerDropdown(false);
                      }}
                      className="px-3 py-2 bg-white hover:bg-light-background text-primary border border-primary/30 rounded-lg text-xs font-semibold flex items-center gap-1 transition shrink-0"
                    >
                      <span className="material-symbols-outlined text-[16px]">person_add</span>
                      <span className="hidden sm:inline">New Customer</span>
                      <span className="sm:hidden">New</span>
                    </button>
                  )}
                </div>

                {/* Smart Customer Suggestions Dropdown */}
                <AnimatedDropdown
                  isOpen={showCustomerDropdown && customerSearch.trim().length >= 1}
                  className="absolute left-0 right-0 top-full mt-1 bg-white border border-border rounded-lg shadow-2xl z-50 max-h-56 overflow-y-auto divide-y divide-border-subtle"
                  onMouseDown={(e) => e.preventDefault()}
                >
                  <div
                    onClick={() => {
                      setSelectedCustomer(null);
                      setCustomerSearch('');
                      setShowCustomerDropdown(false);
                    }}
                    className="p-2.5 text-xs hover:bg-light-background cursor-pointer flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[16px] text-zinc-400">store</span>
                      <span className="font-semibold text-text-primary">Walk-in Customer (Default)</span>
                    </div>
                    <span className="text-[10px] text-text-muted font-sans">Cash / Direct Sale</span>
                  </div>

                  {filteredCustomers.map((cust, sIdx) => {
                    const isHighlighted = highlightedCustomerIndex === sIdx;
                    const hasUdhaar = Number(cust.current_balance) > 0;
                    return (
                      <div
                        key={cust.id}
                        onClick={() => handleSelectCustomer(cust)}
                        onMouseEnter={() => setHighlightedCustomerIndex(sIdx)}
                        className={`p-2.5 text-xs cursor-pointer flex items-center justify-between transition ${
                          isHighlighted ? 'bg-blue-50 text-blue-900 font-medium' : 'hover:bg-zinc-50 text-zinc-800'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 truncate mr-2">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                              isHighlighted ? 'bg-primary text-white' : 'bg-zinc-100 text-zinc-600'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[15px]">person</span>
                          </div>
                          <div className="truncate">
                            <div className="font-bold text-text-primary truncate">
                              {highlightMatch(cust.name, customerSearch)}
                            </div>
                            <div className="text-[11px] text-text-muted flex items-center gap-2 font-mono">
                              {cust.phone ? (
                                <span>Ph: {highlightMatch(cust.phone, customerSearch)}</span>
                              ) : (
                                <span className="italic font-sans text-[10px]">No phone</span>
                              )}
                              {!isSalesOperator && cust.address && (
                                <span className="truncate max-w-[120px] font-sans">· {cust.address}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {!isSalesOperator && (
                          <div className="shrink-0 text-right">
                            {hasUdhaar ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                                Due: ₹{Number(cust.current_balance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                                Clear
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {filteredCustomers.length === 0 && (
                    <div className="p-3 text-center text-xs text-text-muted">
                      <div>No existing customer found matching &quot;{customerSearch}&quot;.</div>
                      {!isSalesOperator && (
                        <button
                          type="button"
                          onClick={() => {
                            setNewCustName(customerSearch.trim());
                            setIsAddingCustomer(true);
                            setShowCustomerDropdown(false);
                          }}
                          className="mt-1.5 inline-flex items-center gap-1 text-primary font-bold hover:underline"
                        >
                          <span className="material-symbols-outlined text-[15px]">person_add</span>
                          <span>Add &quot;{customerSearch.trim()}&quot; as new customer</span>
                        </button>
                      )}
                    </div>
                  )}

                  {!isSalesOperator && filteredCustomers.length > 0 && (
                    <div
                      onClick={() => {
                        setNewCustName(customerSearch.trim());
                        setIsAddingCustomer(true);
                        setShowCustomerDropdown(false);
                      }}
                      className="p-2 bg-light-background hover:bg-zinc-100 cursor-pointer text-xs text-primary font-semibold flex items-center justify-center gap-1.5 border-t border-border-subtle"
                    >
                      <span className="material-symbols-outlined text-[15px]">add_circle</span>
                      <span>Add &quot;{customerSearch.trim()}&quot; as new customer instead</span>
                    </div>
                  )}
                </AnimatedDropdown>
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

              {/* Optional Prompt to update existing customer contact (Admin/Partner only) */}
              {!isSalesOperator && selectedCustomer && whatsappNumber && whatsappNumber !== selectedCustomer.phone?.replace(/\D/g, '').slice(-10) && (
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
          <div className="vm-section-enter vm-stagger-2 bg-white border border-border rounded-xl p-4 shadow-sm space-y-3">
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
                  <span>Add Product</span>
                </button>
              </div>
            </div>

            {/* Mobile Stacked Cards (Zero horizontal scrolling required) */}
            <div className="md:hidden space-y-3">
              {items.map((item, idx) => (
                <div
                  key={item.id}
                  className="p-3 rounded-xl border border-border bg-light-background/60 space-y-2.5"
                >
                  {/* Card Header: Item # + Live Amount + Delete */}
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-border">
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-white border border-border text-text-secondary font-mono">
                      Item #{idx + 1}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <div className="text-right">
                        <span className="text-[10px] text-text-muted mr-1">Amount:</span>
                        <span className="font-mono text-xs font-extrabold text-text-primary">
                          ₹{item.total_price.toFixed(2)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        title="Remove Line"
                        aria-label={`Remove item ${idx + 1}`}
                        className="p-1.5 text-text-muted hover:text-danger hover:bg-danger-subtle bg-white border border-border rounded-lg transition"
                      >
                        <span className="material-symbols-outlined text-[15px]">delete</span>
                      </button>
                    </div>
                  </div>

                  {/* Row 1: Full-width Product Description */}
                  <div>
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-text-muted mb-1">
                      Product Description *
                    </label>
                    {renderProductDescriptionInput(
                      item,
                      'w-full px-2.5 py-2 text-xs bg-white border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary font-medium'
                    )}
                  </div>

                  {/* Row 2: Unit, Quantity, Selling Rate stacked below */}
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-wider text-text-muted mb-1">
                        Unit
                      </label>
                      <select
                        value={item.unit}
                        onChange={(e) => handleItemChange(item.id, 'unit', e.target.value)}
                        className="w-full px-1.5 py-2 text-xs bg-white border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary"
                      >
                        {SUPPORTED_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-wider text-text-muted mb-1">
                        Qty *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        value={item.quantity}
                        onChange={(e) => handleItemChange(item.id, 'quantity', e.target.value)}
                        className="w-full px-2 py-2 text-xs text-right font-mono font-bold bg-white border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold uppercase tracking-wider text-text-muted mb-1">
                        Rate (₹) *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        placeholder="0.00"
                        value={item.unit_price}
                        onChange={(e) => handleItemChange(item.id, 'unit_price', e.target.value)}
                        className="w-full px-2 py-2 text-xs text-right font-mono font-bold bg-white border border-border rounded-lg text-text-primary focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Line Items Table */}
            <div className="hidden md:block overflow-x-auto min-h-[280px] pb-28">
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
                        {renderProductDescriptionInput(
                          item,
                          'w-full px-2 py-1 text-xs bg-white border border-border rounded text-text-primary focus:outline-none focus:border-primary font-medium'
                        )}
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
                <span>Add Product</span>
              </button>
              <div className="text-xs text-text-muted">
                Total Products: <span className="font-bold text-text-primary">{items.length}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Checkout, Date & Payment Mode (4 cols) */}
        <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-[68px]">
          {/* Bill Meta & Date */}
          <div className="vm-section-enter vm-stagger-3 bg-white border border-border rounded-xl p-4 shadow-sm space-y-3">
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
                disabled={isSalesOperator}
                value={billDate}
                onChange={(e) => {
                  if (!isSalesOperator) setBillDate(e.target.value);
                }}
                className="w-full px-3 py-2 text-xs bg-light-background border border-border rounded-lg text-text-primary font-mono focus:outline-none focus:border-primary focus:bg-white disabled:bg-zinc-100 disabled:text-text-muted disabled:cursor-not-allowed"
              />
              <span className="text-[10px] text-text-muted block mt-1">
                {isSalesOperator
                  ? 'Locked to today’s business date (IST).'
                  : 'Past dates allowed. Future dates blocked.'}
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
                <span>Credit (On Account)</span>
              </button>
            </div>

            {paymentMode === 'udhaar' && !selectedCustomer && (
              <div className="p-2 rounded bg-danger-subtle text-danger-dark text-[11px] font-semibold flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px]">warning</span>
                <span>Select a customer in the top section to enable Credit.</span>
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

            <div className="pt-2 border-t border-border space-y-2">
              <div className="flex items-center justify-between text-xs text-text-secondary">
                <span>Subtotal:</span>
                <span className="font-mono font-semibold text-text-primary">
                  ₹{subtotalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>

              {canEditFinalAmount && (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-text-secondary">Discount / Round-off Adjustment:</span>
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

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="pos-final-bill-amount"
                        className="text-xs font-bold text-text-primary"
                      >
                        Final Bill Amount (₹)
                      </label>
                      {isFinalAmountEdited && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsFinalAmountEdited(false);
                            setFinalAmountInput('');
                          }}
                          className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                        >
                          Reset to Subtotal
                        </button>
                      )}
                    </div>
                    <input
                      id="pos-final-bill-amount"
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
                      className="w-full px-3 py-2 text-right font-mono text-lg font-extrabold text-primary bg-light-background border border-border rounded-lg focus:outline-none focus:border-primary focus:bg-white transition"
                    />
                  </div>
                </>
              )}

              <div className="pt-1 border-t border-dashed border-border flex items-baseline justify-between">
                <span className="text-sm font-bold text-text-primary">Final Bill Amount:</span>
                <span className="font-mono text-2xl font-extrabold text-primary tracking-tight">
                  ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSubmitBill}
              disabled={isSubmitting}
              className="w-full py-3 bg-primary hover:bg-primary-hover active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm rounded-lg shadow-md flex items-center justify-center gap-2 transition cursor-pointer"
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

      {/* Mobile Sticky Bottom Generate Bill Action Bar (above bottom nav) */}
      <div className="lg:hidden sticky bottom-[62px] z-30 bg-white/95 backdrop-blur-sm border border-border rounded-xl p-3 shadow-lg flex items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted block">
            Final Amount ({totalItemCount} {totalItemCount === 1 ? 'item' : 'items'})
          </span>
          <span className="font-mono text-base font-extrabold text-primary truncate block">
            ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </span>
          {hasAdjustment && (
            <span className="text-[10px] font-mono text-text-muted truncate block">
              Sub ₹{subtotalAmount.toFixed(2)} • Adj {formatAdjustmentINR(adjustmentAmount)}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={handleSubmitBill}
          disabled={isSubmitting}
          className="px-4 py-2.5 bg-primary hover:bg-primary-hover active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs rounded-lg shadow-sm flex items-center gap-1.5 transition shrink-0 cursor-pointer"
        >
          {isSubmitting ? (
            <>
              <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
              <span>Saving...</span>
            </>
          ) : (
            <>
              <span className="material-symbols-outlined text-[16px]">receipt_long</span>
              <span>Generate Bill</span>
            </>
          )}
        </button>
      </div>

      {/* Authorized Insufficient-Stock Override Modal (Admin & Partner Only) */}
      {!isSalesOperator && stockOverridePrompt && (
        <StockOverrideModal
          isOpen={true}
          warningMessage={stockOverridePrompt.warningMessage}
          shortageItems={stockOverridePrompt.shortageItems}
          isSubmitting={isSubmitting}
          confirmLabel="Authorize Override & Complete Sale"
          onCancel={() => {
            submitIdempotencyKeyRef.current = null;
            setStockOverridePrompt(null);
          }}
          onConfirmOverride={(overrideReason) => {
            executeCreateBill(true, overrideReason);
          }}
        />
      )}

      {/* 80mm Thermal Receipt Modal (Lazy Loaded) */}
      {savedBill && (
        <Suspense fallback={null}>
          <ThermalReceipt
            bill={savedBill}
            shopSettings={shopSettings}
            onClose={() => setSavedBill(null)}
            onNewBill={handleResetForNextBill}
          />
        </Suspense>
      )}
    </div>
  );
};
