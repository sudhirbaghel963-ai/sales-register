-- ============================================================================
-- SALES REGISTER & DIGITAL KHATA: DEFINITIVE PRODUCTION SCHEMA (PHASE 2)
-- Architecture: Single-Business Shared Domain with Append-Only Audited Ledger
-- ============================================================================

-- Ensure required crypto & uuid extensions are available
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. ENUMS & CORE TYPES
-- ============================================================================
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('admin', 'partner');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE bill_status AS ENUM ('completed', 'cancelled');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE payment_mode AS ENUM ('cash', 'upi', 'card', 'cheque', 'bank_transfer', 'udhaar');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE ledger_entry_type AS ENUM (
        'debit_sale',        -- New Udhaar sale (increases customer debt)
        'credit_payment',    -- Collection received (reduces customer debt)
        'credit_reversal',   -- Reverses debit_sale (bill cancellation or edit reduction)
        'debit_reversal',    -- Reverses credit_payment (collection cancellation/correction)
        'debit_refund'       -- Payout of advance/excess credit to customer
    );
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- ============================================================================
-- 2. CORE TABLES
-- ============================================================================

-- A. Profiles (User ID / Username based authentication linked to auth.users)
CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
    username TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role user_role NOT NULL DEFAULT 'partner',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT check_valid_username CHECK (
        username ~ '^[a-z0-9_]{3,30}$'
    )
);

-- B. Customers Registry
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- C. Products Master (Descriptive master labels only - NO inventory/stock count locks)
CREATE TABLE IF NOT EXISTS products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    default_unit TEXT NOT NULL DEFAULT 'pcs',
    barcode TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- D. Bill Number Sequence Generator
CREATE SEQUENCE IF NOT EXISTS bill_number_seq START WITH 1 INCREMENT BY 1;

-- E. Sales Bills Table
CREATE TABLE IF NOT EXISTS bills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bill_number TEXT NOT NULL UNIQUE,
    bill_date DATE NOT NULL,
    customer_id UUID REFERENCES customers(id) ON DELETE RESTRICT,
    total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount > 0),
    payment_mode payment_mode NOT NULL,
    status bill_status NOT NULL DEFAULT 'completed',
    created_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    cancelled_by UUID REFERENCES profiles(id) ON DELETE RESTRICT,
    cancelled_at TIMESTAMPTZ,
    cancellation_reason TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Past-date allowed, future-date strictly forbidden (IST timezone check)
    CONSTRAINT check_bill_not_future CHECK (
        bill_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE
    ),
    -- Udhaar payment mode strictly requires customer selection
    CONSTRAINT check_udhaar_requires_customer CHECK (
        (payment_mode = 'udhaar' AND customer_id IS NOT NULL) OR
        (payment_mode <> 'udhaar')
    )
);

-- F. Bill Line Items Table (Permanent historical snapshots)
CREATE TABLE IF NOT EXISTS bill_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bill_id UUID NOT NULL REFERENCES bills(id) ON DELETE RESTRICT,
    product_id UUID REFERENCES products(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL, -- Preserved historical name snapshot
    unit TEXT NOT NULL,         -- Preserved historical unit snapshot
    quantity NUMERIC(10, 2) NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price > 0),
    total_price NUMERIC(12, 2) NOT NULL CHECK (total_price > 0),
    sort_order INT NOT NULL DEFAULT 0
);

-- G. Customer Ledger (Digital Khata - Append Only)
CREATE TABLE IF NOT EXISTS customer_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    bill_id UUID REFERENCES bills(id) ON DELETE RESTRICT,
    entry_type ledger_entry_type NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    payment_mode payment_mode, -- For collections/refunds
    entry_date DATE NOT NULL,
    recorded_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    reference_ledger_id UUID REFERENCES customer_ledger(id) ON DELETE RESTRICT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT check_ledger_not_future CHECK (
        entry_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE
    ),
    CONSTRAINT check_collection_payment_mode CHECK (
        (entry_type IN ('credit_payment', 'debit_refund') AND payment_mode IS NOT NULL AND payment_mode <> 'udhaar') OR
        (entry_type NOT IN ('credit_payment', 'debit_refund'))
    )
);

-- H. Bill Audit Logs Table (Immutable historical state)
CREATE TABLE IF NOT EXISTS bill_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bill_id UUID NOT NULL REFERENCES bills(id) ON DELETE RESTRICT,
    action TEXT NOT NULL, -- 'EDIT', 'CANCEL'
    old_state JSONB NOT NULL,
    new_state JSONB NOT NULL,
    performed_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- I. Collection Audit Logs Table (Immutable reversal audits)
CREATE TABLE IF NOT EXISTS collection_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ledger_id UUID NOT NULL REFERENCES customer_ledger(id) ON DELETE RESTRICT,
    action TEXT NOT NULL, -- 'REVERSAL'
    reversal_ledger_id UUID NOT NULL REFERENCES customer_ledger(id) ON DELETE RESTRICT,
    performed_by UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- J. Shop Settings Table (Single-row store settings)
CREATE TABLE IF NOT EXISTS shop_settings (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    shop_name TEXT NOT NULL,
    address TEXT,
    phone TEXT,
    gstin TEXT,
    receipt_footer_message TEXT,
    printer_paper_width INT NOT NULL DEFAULT 80, -- 58 or 80 mm
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. VIEWS & SYSTEM FUNCTIONS
-- ============================================================================

-- Dynamic Customer Balance Calculation View
-- Positive: Customer owes debt (Udhaar)
-- Zero: Clear balance
-- Negative: Advance / refundable credit
CREATE OR REPLACE VIEW customer_balances AS
SELECT 
    c.id AS customer_id,
    c.name,
    c.phone,
    COALESCE(SUM(
        CASE 
            WHEN l.entry_type IN ('debit_sale', 'debit_reversal', 'debit_refund') THEN l.amount
            WHEN l.entry_type IN ('credit_payment', 'credit_reversal') THEN -l.amount
            ELSE 0 
        END
    ), 0.00) AS outstanding_balance
FROM customers c
LEFT JOIN customer_ledger l ON c.id = l.customer_id
GROUP BY c.id, c.name, c.phone;

-- Security Definer: Check if current caller is an active user in real-time
CREATE OR REPLACE FUNCTION is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        (SELECT is_active FROM profiles WHERE id = auth.uid()),
        false
    );
$$;

-- Security Definer: Check if current caller is an active admin in real-time
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        (SELECT (role = 'admin' AND is_active = true) FROM profiles WHERE id = auth.uid()),
        false
    );
$$;

-- Bill Number Generator with IST Date Prefix
CREATE OR REPLACE FUNCTION get_next_bill_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    next_val BIGINT;
    year_prefix TEXT;
BEGIN
    next_val := nextval('bill_number_seq');
    year_prefix := TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata', 'YYYYMM');
    RETURN 'BILL-' || year_prefix || '-' || LPAD(next_val::TEXT, 5, '0');
END;
$$;

-- Protect Last Active Admin from deactivation or demotion
CREATE OR REPLACE FUNCTION prevent_last_admin_removal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    active_admin_count INT;
BEGIN
    IF OLD.role = 'admin' AND OLD.is_active = true THEN
        IF (NEW.is_active = false) OR (NEW.role <> 'admin') THEN
            SELECT COUNT(*) INTO active_admin_count
            FROM profiles
            WHERE role = 'admin' AND is_active = true AND id <> OLD.id;

            IF active_admin_count = 0 THEN
                RAISE EXCEPTION 'Action rejected: Cannot deactivate or demote the sole active administrator.';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_last_admin_removal ON profiles;
CREATE TRIGGER trg_prevent_last_admin_removal
BEFORE UPDATE OR DELETE ON profiles
FOR EACH ROW EXECUTE FUNCTION prevent_last_admin_removal();

-- ============================================================================
-- 4. HARDENED ROW LEVEL SECURITY (RLS) & DEFAULT PRIVILEGES
-- ============================================================================

-- Revoke default execution on any future functions created in public
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;

-- Enable RLS across all tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE collection_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_settings ENABLE ROW LEVEL SECURITY;

-- Profiles: Active users can read, only admin can update
DROP POLICY IF EXISTS "profiles_select_active" ON profiles;
CREATE POLICY "profiles_select_active" ON profiles FOR SELECT TO authenticated USING (is_active_user());

DROP POLICY IF EXISTS "profiles_admin_update" ON profiles;
CREATE POLICY "profiles_admin_update" ON profiles FOR UPDATE TO authenticated USING (is_admin()) WITH CHECK (is_admin());

-- Customers & Products: Active users can view, insert, update. Delete blocked.
DROP POLICY IF EXISTS "customers_select_active" ON customers;
CREATE POLICY "customers_select_active" ON customers FOR SELECT TO authenticated USING (is_active_user());
DROP POLICY IF EXISTS "customers_insert_active" ON customers;
CREATE POLICY "customers_insert_active" ON customers FOR INSERT TO authenticated WITH CHECK (is_active_user());
DROP POLICY IF EXISTS "customers_update_active" ON customers;
CREATE POLICY "customers_update_active" ON customers FOR UPDATE TO authenticated USING (is_active_user()) WITH CHECK (is_active_user());
DROP POLICY IF EXISTS "customers_delete_blocked" ON customers;
CREATE POLICY "customers_delete_blocked" ON customers FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "products_select_active" ON products;
CREATE POLICY "products_select_active" ON products FOR SELECT TO authenticated USING (is_active_user());
DROP POLICY IF EXISTS "products_insert_active" ON products;
CREATE POLICY "products_insert_active" ON products FOR INSERT TO authenticated WITH CHECK (is_active_user());
DROP POLICY IF EXISTS "products_update_active" ON products;
CREATE POLICY "products_update_active" ON products FOR UPDATE TO authenticated USING (is_active_user()) WITH CHECK (is_active_user());
DROP POLICY IF EXISTS "products_delete_blocked" ON products;
CREATE POLICY "products_delete_blocked" ON products FOR DELETE TO authenticated USING (false);

-- Financial Tables: Direct writes blocked; mutations happen exclusively via RPC
DROP POLICY IF EXISTS "bills_select_active" ON bills;
CREATE POLICY "bills_select_active" ON bills FOR SELECT TO authenticated USING (is_active_user());
DROP POLICY IF EXISTS "bills_block_insert" ON bills;
CREATE POLICY "bills_block_insert" ON bills FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "bills_block_update" ON bills;
CREATE POLICY "bills_block_update" ON bills FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS "bills_block_delete" ON bills;
CREATE POLICY "bills_block_delete" ON bills FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "bill_items_select_active" ON bill_items;
CREATE POLICY "bill_items_select_active" ON bill_items FOR SELECT TO authenticated USING (is_active_user());
DROP POLICY IF EXISTS "bill_items_block_insert" ON bill_items;
CREATE POLICY "bill_items_block_insert" ON bill_items FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "bill_items_block_update" ON bill_items;
CREATE POLICY "bill_items_block_update" ON bill_items FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS "bill_items_block_delete" ON bill_items;
CREATE POLICY "bill_items_block_delete" ON bill_items FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "customer_ledger_select_active" ON customer_ledger;
CREATE POLICY "customer_ledger_select_active" ON customer_ledger FOR SELECT TO authenticated USING (is_active_user());
DROP POLICY IF EXISTS "customer_ledger_block_insert" ON customer_ledger;
CREATE POLICY "customer_ledger_block_insert" ON customer_ledger FOR INSERT TO authenticated WITH CHECK (false);
DROP POLICY IF EXISTS "customer_ledger_block_update" ON customer_ledger;
CREATE POLICY "customer_ledger_block_update" ON customer_ledger FOR UPDATE TO authenticated USING (false);
DROP POLICY IF EXISTS "customer_ledger_block_delete" ON customer_ledger;
CREATE POLICY "customer_ledger_block_delete" ON customer_ledger FOR DELETE TO authenticated USING (false);

DROP POLICY IF EXISTS "bill_audit_logs_select_active" ON bill_audit_logs;
CREATE POLICY "bill_audit_logs_select_active" ON bill_audit_logs FOR SELECT TO authenticated USING (is_active_user());
DROP POLICY IF EXISTS "bill_audit_logs_block_mutation" ON bill_audit_logs;
CREATE POLICY "bill_audit_logs_block_mutation" ON bill_audit_logs FOR ALL TO authenticated USING (false);

DROP POLICY IF EXISTS "collection_audit_logs_select_active" ON collection_audit_logs;
CREATE POLICY "collection_audit_logs_select_active" ON collection_audit_logs FOR SELECT TO authenticated USING (is_active_user());
DROP POLICY IF EXISTS "collection_audit_logs_block_mutation" ON collection_audit_logs;
CREATE POLICY "collection_audit_logs_block_mutation" ON collection_audit_logs FOR ALL TO authenticated USING (false);

-- Shop Settings
DROP POLICY IF EXISTS "shop_settings_select_active" ON shop_settings;
CREATE POLICY "shop_settings_select_active" ON shop_settings FOR SELECT TO authenticated USING (is_active_user());
DROP POLICY IF EXISTS "shop_settings_update_active" ON shop_settings;
CREATE POLICY "shop_settings_update_active" ON shop_settings FOR UPDATE TO authenticated USING (is_active_user()) WITH CHECK (is_active_user());

-- ============================================================================
-- 5. TRANSACTIONAL SECURE RPCs
-- ============================================================================

-- 5.1 Create Bill
CREATE OR REPLACE FUNCTION rpc_create_bill(
    p_bill_date DATE,
    p_customer_id UUID,
    p_payment_mode payment_mode,
    p_notes TEXT,
    p_items JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_bill_id UUID;
    v_calculated_total NUMERIC(12, 2) := 0.00;
    v_item RECORD;
    v_item_total NUMERIC(12, 2);
    v_today DATE;
    v_item_count INT;
    v_new_bill_number TEXT;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    v_today := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
    IF p_bill_date > v_today THEN
        RAISE EXCEPTION 'Validation error: Future-dated bills are not allowed (Max date: %).', v_today;
    END IF;

    IF p_payment_mode = 'udhaar' AND p_customer_id IS NULL THEN
        RAISE EXCEPTION 'Validation error: Udhaar sale requires a valid customer profile.';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
        RAISE EXCEPTION 'Validation error: Items payload must be a non-null JSON array.';
    END IF;

    v_item_count := jsonb_array_length(p_items);
    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Validation error: A bill must contain at least one line item.';
    END IF;

    FOR v_item IN SELECT * FROM jsonb_to_recordset(p_items) AS (
        product_id UUID, product_name TEXT, unit TEXT, quantity NUMERIC, unit_price NUMERIC
    ) LOOP
        IF NULLIF(TRIM(v_item.product_name), '') IS NULL THEN
            RAISE EXCEPTION 'Validation error: Product name cannot be blank.';
        END IF;
        IF NULLIF(TRIM(v_item.unit), '') IS NULL THEN
            RAISE EXCEPTION 'Validation error: Product unit cannot be blank for item %.', v_item.product_name;
        END IF;
        IF v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
            RAISE EXCEPTION 'Validation error: Item % must have a quantity greater than zero.', v_item.product_name;
        END IF;
        IF v_item.unit_price IS NULL OR v_item.unit_price <= 0 THEN
            RAISE EXCEPTION 'Validation error: Item % must have a unit price greater than zero.', v_item.product_name;
        END IF;

        v_item_total := ROUND(v_item.quantity * v_item.unit_price, 2);
        v_calculated_total := v_calculated_total + v_item_total;
    END LOOP;

    IF v_calculated_total <= 0 THEN
        RAISE EXCEPTION 'Validation error: Bill total must be strictly greater than zero.';
    END IF;

    IF p_payment_mode = 'udhaar' THEN
        PERFORM id FROM customers WHERE id = p_customer_id FOR UPDATE;
    END IF;

    v_new_bill_number := get_next_bill_number();

    INSERT INTO bills (
        bill_number, bill_date, customer_id, total_amount, payment_mode, status, created_by, notes
    ) VALUES (
        v_new_bill_number, p_bill_date, p_customer_id, v_calculated_total, p_payment_mode, 'completed', v_user_id, p_notes
    ) RETURNING id INTO v_bill_id;

    INSERT INTO bill_items (bill_id, product_id, product_name, unit, quantity, unit_price, total_price, sort_order)
    SELECT 
        v_bill_id,
        (val->>'product_id')::UUID,
        TRIM(val->>'product_name'),
        TRIM(val->>'unit'),
        (val->>'quantity')::NUMERIC,
        (val->>'unit_price')::NUMERIC,
        ROUND(((val->>'quantity')::NUMERIC) * ((val->>'unit_price')::NUMERIC), 2),
        ordinality
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(val, ordinality);

    IF p_payment_mode = 'udhaar' THEN
        INSERT INTO customer_ledger (
            customer_id, bill_id, entry_type, amount, payment_mode, entry_date, recorded_by, notes
        ) VALUES (
            p_customer_id, v_bill_id, 'debit_sale', v_calculated_total, NULL, p_bill_date, v_user_id, 'Udhaar bill: ' || v_new_bill_number
        );
    END IF;

    RETURN v_bill_id;
END;
$$;

-- 5.2 Edit Bill (Deadlock-safe canonical lock ordering & post-lock re-validation)
CREATE OR REPLACE FUNCTION rpc_edit_bill(
    p_bill_id UUID,
    p_new_bill_date DATE,
    p_new_customer_id UUID,
    p_new_payment_mode payment_mode,
    p_new_notes TEXT,
    p_new_items JSONB,
    p_edit_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_pre_bill RECORD;
    v_old_bill RECORD;
    v_old_items JSONB;
    v_new_total NUMERIC(12, 2) := 0.00;
    v_item RECORD;
    v_item_total NUMERIC(12, 2);
    v_today DATE;
    v_item_count INT;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    IF NULLIF(TRIM(p_edit_reason), '') IS NULL THEN
        RAISE EXCEPTION 'Audit error: An explicit reason must be provided for editing a bill.';
    END IF;

    v_today := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
    IF p_new_bill_date > v_today THEN
        RAISE EXCEPTION 'Validation error: Future-dated bills are not allowed (Max date: %).', v_today;
    END IF;

    IF p_new_payment_mode = 'udhaar' AND p_new_customer_id IS NULL THEN
        RAISE EXCEPTION 'Validation error: Udhaar sale requires a valid customer profile.';
    END IF;

    IF p_new_items IS NULL OR jsonb_typeof(p_new_items) <> 'array' THEN
        RAISE EXCEPTION 'Validation error: Items payload must be a non-null JSON array.';
    END IF;

    v_item_count := jsonb_array_length(p_new_items);
    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Validation error: A bill must contain at least one line item.';
    END IF;

    FOR v_item IN SELECT * FROM jsonb_to_recordset(p_new_items) AS (
        product_id UUID, product_name TEXT, unit TEXT, quantity NUMERIC, unit_price NUMERIC
    ) LOOP
        IF NULLIF(TRIM(v_item.product_name), '') IS NULL OR NULLIF(TRIM(v_item.unit), '') IS NULL THEN
            RAISE EXCEPTION 'Validation error: Product name and unit cannot be blank.';
        END IF;
        IF v_item.quantity IS NULL OR v_item.quantity <= 0 OR v_item.unit_price IS NULL OR v_item.unit_price <= 0 THEN
            RAISE EXCEPTION 'Validation error: Item % must have positive quantity and unit price.', v_item.product_name;
        END IF;
        v_item_total := ROUND(v_item.quantity * v_item.unit_price, 2);
        v_new_total := v_new_total + v_item_total;
    END LOOP;

    IF v_new_total <= 0 THEN
        RAISE EXCEPTION 'Validation error: Bill total must be strictly greater than zero.';
    END IF;

    SELECT id, customer_id, status INTO v_pre_bill FROM bills WHERE id = p_bill_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Bill ID % does not exist.', p_bill_id;
    END IF;

    IF v_pre_bill.status = 'cancelled' THEN
        RAISE EXCEPTION 'Illegal operation: Cancelled bills cannot be edited.';
    END IF;

    -- Canonical customer lock order
    PERFORM id FROM customers 
    WHERE id IN (v_pre_bill.customer_id, p_new_customer_id)
    ORDER BY id ASC
    FOR UPDATE;

    SELECT * INTO v_old_bill FROM bills WHERE id = p_bill_id FOR UPDATE;

    -- Post-Lock Re-Validation
    IF v_old_bill.status = 'cancelled' THEN
        RAISE EXCEPTION 'Concurrency conflict: Bill was cancelled while waiting for locks. Edit aborted.';
    END IF;

    IF (v_pre_bill.customer_id IS DISTINCT FROM v_old_bill.customer_id) THEN
        RAISE EXCEPTION 'Concurrency conflict: Bill customer was modified concurrently. Please retry.';
    END IF;

    SELECT jsonb_agg(to_jsonb(i)) INTO v_old_items FROM bill_items i WHERE i.bill_id = p_bill_id;

    -- Ledger adjustments
    IF v_old_bill.payment_mode = 'udhaar' AND p_new_payment_mode <> 'udhaar' THEN
        INSERT INTO customer_ledger (
            customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
        ) VALUES (
            v_old_bill.customer_id, p_bill_id, 'credit_reversal', v_old_bill.total_amount,
            p_new_bill_date, v_user_id, 'Payment mode changed to ' || p_new_payment_mode || ': ' || p_edit_reason
        );
    ELSIF v_old_bill.payment_mode <> 'udhaar' AND p_new_payment_mode = 'udhaar' THEN
        INSERT INTO customer_ledger (
            customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
        ) VALUES (
            p_new_customer_id, p_bill_id, 'debit_sale', v_new_total,
            p_new_bill_date, v_user_id, 'Payment mode changed to Udhaar: ' || p_edit_reason
        );
    ELSIF v_old_bill.payment_mode = 'udhaar' AND p_new_payment_mode = 'udhaar' THEN
        IF v_old_bill.customer_id <> p_new_customer_id THEN
            INSERT INTO customer_ledger (
                customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
            ) VALUES (
                v_old_bill.customer_id, p_bill_id, 'credit_reversal', v_old_bill.total_amount,
                p_new_bill_date, v_user_id, 'Reversal: Bill reassigned to another customer: ' || p_edit_reason
            );
            INSERT INTO customer_ledger (
                customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
            ) VALUES (
                p_new_customer_id, p_bill_id, 'debit_sale', v_new_total,
                p_new_bill_date, v_user_id, 'Reassigned bill from another customer: ' || p_edit_reason
            );
        ELSIF v_old_bill.total_amount <> v_new_total THEN
            IF v_new_total > v_old_bill.total_amount THEN
                INSERT INTO customer_ledger (
                    customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
                ) VALUES (
                    p_new_customer_id, p_bill_id, 'debit_sale', (v_new_total - v_old_bill.total_amount),
                    p_new_bill_date, v_user_id, 'Bill edit amount increase: ' || p_edit_reason
                );
            ELSE
                INSERT INTO customer_ledger (
                    customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
                ) VALUES (
                    p_new_customer_id, p_bill_id, 'credit_reversal', (v_old_bill.total_amount - v_new_total),
                    p_new_bill_date, v_user_id, 'Bill edit amount decrease: ' || p_edit_reason
                );
            END IF;
        END IF;
    END IF;

    UPDATE bills SET
        bill_date = p_new_bill_date,
        customer_id = p_new_customer_id,
        payment_mode = p_new_payment_mode,
        total_amount = v_new_total,
        notes = p_new_notes,
        updated_at = NOW()
    WHERE id = p_bill_id;

    DELETE FROM bill_items WHERE bill_id = p_bill_id;
    INSERT INTO bill_items (bill_id, product_id, product_name, unit, quantity, unit_price, total_price, sort_order)
    SELECT 
        p_bill_id,
        (val->>'product_id')::UUID,
        TRIM(val->>'product_name'),
        TRIM(val->>'unit'),
        (val->>'quantity')::NUMERIC,
        (val->>'unit_price')::NUMERIC,
        ROUND(((val->>'quantity')::NUMERIC) * ((val->>'unit_price')::NUMERIC), 2),
        ordinality
    FROM jsonb_array_elements(p_new_items) WITH ORDINALITY AS t(val, ordinality);

    INSERT INTO bill_audit_logs (bill_id, action, old_state, new_state, performed_by, reason)
    VALUES (
        p_bill_id,
        'EDIT',
        jsonb_build_object('bill', to_jsonb(v_old_bill), 'items', v_old_items),
        jsonb_build_object(
            'bill', jsonb_build_object('bill_date', p_new_bill_date, 'customer_id', p_new_customer_id, 'payment_mode', p_new_payment_mode, 'total_amount', v_new_total, 'notes', p_new_notes),
            'items', p_new_items
        ),
        v_user_id,
        p_edit_reason
    );
END;
$$;

-- 5.3 Cancel Bill
CREATE OR REPLACE FUNCTION rpc_cancel_bill(
    p_bill_id UUID,
    p_cancellation_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_pre_customer_id UUID;
    v_bill RECORD;
    v_items JSONB;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    IF NULLIF(TRIM(p_cancellation_reason), '') IS NULL THEN
        RAISE EXCEPTION 'Audit error: A valid cancellation reason must be recorded.';
    END IF;

    SELECT customer_id, status INTO v_pre_customer_id, v_bill.status 
    FROM bills WHERE id = p_bill_id;
    
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Bill ID % does not exist.', p_bill_id;
    END IF;

    IF v_bill.status = 'cancelled' THEN
        RAISE EXCEPTION 'Illegal operation: Bill is already cancelled.';
    END IF;

    IF v_pre_customer_id IS NOT NULL THEN
        PERFORM id FROM customers WHERE id = v_pre_customer_id FOR UPDATE;
    END IF;

    SELECT * INTO v_bill FROM bills WHERE id = p_bill_id FOR UPDATE;

    IF v_bill.status = 'cancelled' THEN
        RAISE EXCEPTION 'Concurrency conflict: Bill was already cancelled by another user while waiting for lock.';
    END IF;

    IF (v_pre_customer_id IS DISTINCT FROM v_bill.customer_id) THEN
        RAISE EXCEPTION 'Concurrency conflict: Bill customer was modified concurrently. Please retry the operation.';
    END IF;

    SELECT jsonb_agg(to_jsonb(i)) INTO v_items FROM bill_items i WHERE i.bill_id = p_bill_id;

    UPDATE bills SET
        status = 'cancelled',
        cancelled_by = v_user_id,
        cancelled_at = NOW(),
        cancellation_reason = p_cancellation_reason,
        updated_at = NOW()
    WHERE id = p_bill_id;

    IF v_bill.payment_mode = 'udhaar' THEN
        IF EXISTS (
            SELECT 1 FROM customer_ledger 
            WHERE bill_id = p_bill_id AND entry_type = 'credit_reversal'
        ) THEN
            RAISE EXCEPTION 'Integrity error: A reversal entry already exists for this bill.';
        END IF;

        INSERT INTO customer_ledger (
            customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
        ) VALUES (
            v_bill.customer_id, p_bill_id, 'credit_reversal', v_bill.total_amount,
            (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE, v_user_id,
            'Cancellation of ' || v_bill.bill_number || ': ' || p_cancellation_reason
        );
    END IF;

    INSERT INTO bill_audit_logs (bill_id, action, old_state, new_state, performed_by, reason)
    VALUES (
        p_bill_id,
        'CANCEL',
        jsonb_build_object('bill', to_jsonb(v_bill), 'items', v_items),
        jsonb_build_object('status', 'cancelled', 'cancelled_at', NOW(), 'reason', p_cancellation_reason),
        v_user_id,
        p_cancellation_reason
    );
END;
$$;

-- 5.4 Record Collection
CREATE OR REPLACE FUNCTION rpc_record_collection(
    p_customer_id UUID,
    p_amount NUMERIC(12, 2),
    p_payment_mode payment_mode,
    p_collection_date DATE,
    p_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_current_balance NUMERIC(12, 2);
    v_ledger_id UUID;
    v_today DATE;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Validation error: Collection amount must be strictly greater than zero.';
    END IF;

    IF p_payment_mode = 'udhaar' THEN
        RAISE EXCEPTION 'Validation error: Udhaar cannot be used as a payment mode to collect debt.';
    END IF;

    v_today := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
    IF p_collection_date > v_today THEN
        RAISE EXCEPTION 'Validation error: Future-dated collections are not allowed (Max date: %).', v_today;
    END IF;

    PERFORM id FROM customers WHERE id = p_customer_id FOR UPDATE;

    SELECT outstanding_balance INTO v_current_balance
    FROM customer_balances
    WHERE customer_id = p_customer_id;

    v_current_balance := COALESCE(v_current_balance, 0.00);

    IF p_amount > v_current_balance THEN
        RAISE EXCEPTION 'Business rule violation: Collection amount (₹%) exceeds customer outstanding balance (₹%).',
            p_amount, v_current_balance;
    END IF;

    INSERT INTO customer_ledger (
        customer_id, entry_type, amount, payment_mode, entry_date, recorded_by, notes
    ) VALUES (
        p_customer_id, 'credit_payment', p_amount, p_payment_mode, p_collection_date, v_user_id, p_notes
    ) RETURNING id INTO v_ledger_id;

    RETURN v_ledger_id;
END;
$$;

-- 5.5 Reverse Collection
CREATE OR REPLACE FUNCTION rpc_reverse_collection(
    p_target_ledger_id UUID,
    p_reversal_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_target RECORD;
    v_reversal_id UUID;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    IF NULLIF(TRIM(p_reversal_reason), '') IS NULL THEN
        RAISE EXCEPTION 'Audit error: An explicit reason must be provided to reverse a collection.';
    END IF;

    SELECT * INTO v_target FROM customer_ledger WHERE id = p_target_ledger_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Ledger entry % does not exist.', p_target_ledger_id;
    END IF;

    IF v_target.entry_type <> 'credit_payment' THEN
        RAISE EXCEPTION 'Illegal operation: Only payment collections can be reversed using this procedure.';
    END IF;

    PERFORM id FROM customers WHERE id = v_target.customer_id FOR UPDATE;

    IF EXISTS (SELECT 1 FROM customer_ledger WHERE reference_ledger_id = p_target_ledger_id AND entry_type = 'debit_reversal') THEN
        RAISE EXCEPTION 'Illegal operation: This collection has already been reversed.';
    END IF;

    INSERT INTO customer_ledger (
        customer_id, entry_type, amount, payment_mode, entry_date, recorded_by, reference_ledger_id, notes
    ) VALUES (
        v_target.customer_id, 'debit_reversal', v_target.amount, v_target.payment_mode,
        (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE, v_user_id, p_target_ledger_id,
        'Reversal of collection: ' || p_reversal_reason
    ) RETURNING id INTO v_reversal_id;

    INSERT INTO collection_audit_logs (ledger_id, action, reversal_ledger_id, performed_by, reason)
    VALUES (p_target_ledger_id, 'REVERSAL', v_reversal_id, v_user_id, p_reversal_reason);

    RETURN v_reversal_id;
END;
$$;

-- 5.6 Record Refund
CREATE OR REPLACE FUNCTION rpc_record_refund(
    p_customer_id UUID,
    p_amount NUMERIC(12, 2),
    p_payment_mode payment_mode,
    p_refund_date DATE,
    p_linked_bill_id UUID,
    p_refund_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_current_balance NUMERIC(12, 2);
    v_max_refundable NUMERIC(12, 2);
    v_linked_bill RECORD;
    v_ledger_id UUID;
    v_today DATE;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Validation error: Refund amount must be greater than zero.';
    END IF;

    IF p_payment_mode = 'udhaar' THEN
        RAISE EXCEPTION 'Validation error: Udhaar cannot be used as a payment mode for refunds.';
    END IF;

    IF NULLIF(TRIM(p_refund_reason), '') IS NULL THEN
        RAISE EXCEPTION 'Audit error: An explicit reason must be provided to issue a refund.';
    END IF;

    v_today := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
    IF p_refund_date > v_today THEN
        RAISE EXCEPTION 'Validation error: Future-dated refunds are not allowed (Max date: %).', v_today;
    END IF;

    PERFORM id FROM customers WHERE id = p_customer_id FOR UPDATE;

    IF p_linked_bill_id IS NOT NULL THEN
        SELECT id, bill_number, customer_id, status, payment_mode 
        INTO v_linked_bill 
        FROM bills 
        WHERE id = p_linked_bill_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Validation error: Linked bill ID % does not exist.', p_linked_bill_id;
        END IF;

        IF v_linked_bill.customer_id IS DISTINCT FROM p_customer_id THEN
            RAISE EXCEPTION 'Validation error: Linked bill % belongs to another customer, not %.',
                v_linked_bill.bill_number, p_customer_id;
        END IF;
    END IF;

    SELECT outstanding_balance INTO v_current_balance
    FROM customer_balances
    WHERE customer_id = p_customer_id;

    v_current_balance := COALESCE(v_current_balance, 0.00);

    IF v_current_balance >= 0 THEN
        RAISE EXCEPTION 'Business rule violation: Customer has no refundable advance balance (Current balance: ₹% debt).',
            v_current_balance;
    END IF;

    v_max_refundable := ABS(v_current_balance);
    IF p_amount > v_max_refundable THEN
        RAISE EXCEPTION 'Business rule violation: Refund amount (₹%) exceeds available customer advance balance (₹%).',
            p_amount, v_max_refundable;
    END IF;

    INSERT INTO customer_ledger (
        customer_id, bill_id, entry_type, amount, payment_mode, entry_date, recorded_by, notes
    ) VALUES (
        p_customer_id, p_linked_bill_id, 'debit_refund', p_amount, p_payment_mode, p_refund_date, v_user_id,
        'Refund payout (' || p_payment_mode || ')' || 
        COALESCE(' for bill ' || v_linked_bill.bill_number, '') || ': ' || p_refund_reason
    ) RETURNING id INTO v_ledger_id;

    RETURN v_ledger_id;
END;
$$;

-- 5.7 Admin User Status Toggle
CREATE OR REPLACE FUNCTION rpc_admin_toggle_user_status(
    p_target_user_id UUID,
    p_is_active BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT is_admin() THEN
        RAISE EXCEPTION 'Access denied: Only active administrators can toggle user access.';
    END IF;

    UPDATE profiles
    SET is_active = p_is_active, updated_at = NOW()
    WHERE id = p_target_user_id;
END;
$$;

-- ============================================================================
-- 6. EXPLICIT FUNCTION REVOKES & GRANTS
-- ============================================================================
REVOKE ALL ON FUNCTION is_active_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION get_next_bill_number() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION rpc_create_bill(DATE, UUID, payment_mode, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION rpc_edit_bill(UUID, DATE, UUID, payment_mode, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION rpc_cancel_bill(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION rpc_record_collection(UUID, NUMERIC, payment_mode, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION rpc_reverse_collection(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION rpc_record_refund(UUID, NUMERIC, payment_mode, DATE, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION rpc_admin_toggle_user_status(UUID, BOOLEAN) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION is_active_user() TO authenticated;
GRANT EXECUTE ON FUNCTION is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_create_bill(DATE, UUID, payment_mode, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_edit_bill(UUID, DATE, UUID, payment_mode, TEXT, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_cancel_bill(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_record_collection(UUID, NUMERIC, payment_mode, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_reverse_collection(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_record_refund(UUID, NUMERIC, payment_mode, DATE, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION rpc_admin_toggle_user_status(UUID, BOOLEAN) TO authenticated;
