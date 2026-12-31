export type PaymentMode = 'cash' | 'upi' | 'card' | 'cheque' | 'bank_transfer' | 'udhaar';
export type BillStatus = 'completed' | 'cancelled';
export type UserRole = 'admin' | 'partner' | 'sales_operator';

export const DEFAULT_BUSINESS_NAME = 'Vinomangal Electricals';

export const SUPPORTED_UNITS = [
  'Piece',
  'Kg',
  'Gram',
  'Litre',
  'Meter',
  'Box',
  'Roll',
  'Coil',
  'Set',
  'Packet',
  'Pair',
] as const;

export type SupportedUnit = typeof SUPPORTED_UNITS[number];

export interface Customer {
  id: string;
  name: string;
  phone?: string | null;
  address?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
  current_balance?: number;
}

export type LedgerEntryType =
  | 'debit_sale'
  | 'credit_payment'
  | 'credit_reversal'
  | 'debit_reversal'
  | 'debit_refund';

export interface CustomerWithStats extends Customer {
  total_purchases: number;
  total_udhaar: number;
  total_received: number;
  outstanding_balance: number;
  bills_count: number;
  last_transaction_date?: string | null;
  has_udhaar_history?: boolean;
  total_collections?: number;
  last_udhaar_date?: string | null;
}

export interface CustomerLedgerEntry {
  id: string;
  customer_id: string;
  bill_id?: string | null;
  entry_type: LedgerEntryType;
  amount: number;
  payment_mode?: PaymentMode | null;
  entry_date: string;
  recorded_by: string;
  reference_ledger_id?: string | null;
  notes?: string | null;
  created_at: string;
  bill?: {
    id: string;
    bill_number: string;
    bill_date: string;
    total_amount: number;
    payment_mode: PaymentMode;
    status: BillStatus;
  } | null;
  recorded_by_profile?: {
    full_name: string;
    username: string;
  } | null;
  running_balance?: number;
}

export interface MainProduct {
  id: string;
  name: string;
  description?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface SubProduct {
  id: string;
  main_product_id: string;
  name: string;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface Product {
  id: string;
  name: string;
  default_unit: string;
  barcode?: string | null;
  sku?: string | null;
  main_product_id?: string | null;
  main_product_name?: string | null;
  sub_product_id?: string | null;
  sub_product_name?: string | null;
  variant_size?: string | null;
  available_stock?: number;
  min_stock_alert?: number;
  purchase_price?: number | null;
  selling_price?: number | null;
  total_added?: number;
  total_sold?: number;
  stock_value?: number | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ProductHierarchyCatalog {
  main_products: MainProduct[];
  sub_products: SubProduct[];
  variants: Product[];
}

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock' | 'negative_stock';

export type InventoryMovementType =
  | 'stock_in'
  | 'sale'
  | 'sale_edit'
  | 'sale_cancellation'
  | 'manual_adjustment';

export interface InventoryMovement {
  id: string;
  product_id: string;
  movement_type: InventoryMovementType;
  quantity_added: number;
  quantity_deducted: number;
  previous_stock: number;
  new_stock: number;
  unit: string;
  purchase_price?: number | null;
  supplier_name?: string | null;
  movement_date: string;
  bill_id?: string | null;
  bill_number?: string | null;
  performed_by: string;
  reason_notes?: string | null;
  is_override: boolean;
  override_reason?: string | null;
  created_at: string;
  product?: {
    id: string;
    name: string;
    default_unit: string;
  } | null;
  performed_by_profile?: {
    full_name: string;
    username: string;
  } | null;
}

export interface InsufficientStockItem {
  product_id?: string | null;
  product_name: string;
  unit: string;
  available: number;
  requested: number;
  shortage: number;
}

export interface BillItemInput {
  id: string; // Temporary local ID for keying
  product_id?: string | null;
  product_name: string;
  unit: string;
  quantity: number | '';
  unit_price: number | '';
  total_price: number;
}

export interface ShopSettings {
  id: number;
  shop_name: string;
  address?: string | null;
  phone?: string | null;
  gstin?: string | null;
  receipt_footer_message?: string | null;
  printer_paper_width: number;
}

export interface PersistedBillResult {
  id: string;
  bill_number: string;
  bill_date: string;
  customer?: Customer | null;
  subtotal_amount?: number;
  adjustment_amount?: number;
  total_amount: number;
  payment_mode: PaymentMode;
  notes?: string | null;
  created_at: string;
  whatsapp_number?: string | null;
  items: {
    product_name: string;
    unit: string;
    quantity: number;
    unit_price: number;
    total_price: number;
  }[];
}

export interface Bill {
  id: string;
  bill_number: string;
  bill_date: string;
  time: string;
  customer_name?: string;
  customer_phone?: string;
  total_amount: number;
  payment_mode: PaymentMode;
  status: BillStatus;
  created_by_name: string;
  items_summary: string;
}

export interface KPIStats {
  today_gross_sales: number;
  today_bills_count: number;
  today_cash_inflow: number;
  today_udhaar_collections: number;
  total_outstanding_udhaar: number;
  debtor_customers_count: number;
  recovered_accounts_count?: number;
}

export interface PaymentBreakdown {
  mode: PaymentMode;
  label: string;
  amount: number;
  percentage: number;
  color: string;
}

export interface BillItemDetail {
  id: string;
  bill_id: string;
  product_id?: string | null;
  product_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  sort_order: number;
}

export interface BillWithDetails {
  id: string;
  bill_number: string;
  bill_date: string;
  customer_id?: string | null;
  subtotal_amount?: number;
  adjustment_amount?: number;
  total_amount: number;
  payment_mode: PaymentMode;
  status: BillStatus;
  created_by: string;
  cancelled_by?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
  notes?: string | null;
  whatsapp_number?: string | null;
  created_at: string;
  updated_at: string;
  customer?: {
    id: string;
    name: string;
    phone?: string | null;
    address?: string | null;
  } | null;
  created_by_profile?: {
    full_name: string;
    username: string;
  } | null;
  cancelled_by_profile?: {
    full_name: string;
    username: string;
  } | null;
  bill_items: BillItemDetail[];
}

export interface BillAuditLog {
  id: string;
  bill_id: string;
  action: 'EDIT' | 'CANCEL';
  old_state: any;
  new_state: any;
  performed_by: string;
  reason: string;
  created_at: string;
  performed_by_profile?: {
    full_name: string;
    username: string;
  } | null;
}

export interface CollectionRecord {
  id: string;
  customer_id: string;
  amount: number;
  payment_mode: PaymentMode;
  entry_date: string;
  recorded_by: string;
  notes?: string | null;
  created_at: string;
  customer?: {
    id: string;
    name: string;
    phone?: string | null;
    address?: string | null;
  } | null;
  recorded_by_profile?: {
    full_name: string;
    username: string;
  } | null;
  is_reversed?: boolean;
  reversal_entry?: {
    id: string;
    entry_date: string;
    notes?: string | null;
    created_at: string;
  } | null;
}

export interface CollectionAuditLog {
  id: string;
  ledger_id: string;
  action: string;
  reversal_ledger_id: string;
  performed_by: string;
  reason: string;
  created_at: string;
  performed_by_profile?: {
    full_name: string;
    username: string;
  } | null;
}

export interface PersistedCollectionResult {
  id: string;
  customer_id: string;
  customer_name: string;
  customer_phone?: string | null;
  amount: number;
  payment_mode: PaymentMode;
  collection_date: string;
  notes?: string | null;
  previous_balance: number;
  remaining_balance: number;
  created_at: string;
  recorded_by_name?: string;
}


