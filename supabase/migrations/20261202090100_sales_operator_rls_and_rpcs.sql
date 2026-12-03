-- ============================================================================
-- ROLE-BASED ACCESS CONTROL (RLS & RPC HARDENING) FOR sales_operator
-- Migration: 20261202090100_sales_operator_rls_and_rpcs.sql
-- Preserves 100% of Admin & Partner permissions while isolating Sales Operators
-- to creating bills, viewing only their own bills created today (IST), and
-- editing/cancelling only their own bills created today (IST).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ROLE & DATE HELPER FUNCTIONS
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_ist_date()
RETURNS DATE
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_partner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        (SELECT (role IN ('admin', 'partner') AND is_active = true) FROM public.profiles WHERE id = auth.uid()),
        false
    );
$$;

CREATE OR REPLACE FUNCTION public.is_sales_operator()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        (SELECT (role = 'sales_operator' AND is_active = true) FROM public.profiles WHERE id = auth.uid()),
        false
    );
$$;

-- ----------------------------------------------------------------------------
-- 2. ENSURE customer_balances VIEW ENFORCES CALLER RLS (PG 15+ security_invoker)
-- ----------------------------------------------------------------------------
ALTER VIEW public.customer_balances SET (security_invoker = true);

-- ----------------------------------------------------------------------------
-- 3. TABLE ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------

-- A. Profiles: Active users can read only their own profile; Admins & Partners can read directory
DROP POLICY IF EXISTS "profiles_select_active" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_scoped" ON public.profiles;
CREATE POLICY "profiles_select_scoped"
ON public.profiles
FOR SELECT
TO authenticated
USING ((id = auth.uid() AND is_active_user()) OR is_admin_or_partner());

-- B. Customers: Restricted to Admin & Partner (Sales Operators use minimal rpc_pos_lookup_customers)
DROP POLICY IF EXISTS "customers_select_active" ON public.customers;
DROP POLICY IF EXISTS "customers_select_staff" ON public.customers;
CREATE POLICY "customers_select_staff"
ON public.customers
FOR SELECT
TO authenticated
USING (is_admin_or_partner());

DROP POLICY IF EXISTS "customers_insert_active" ON public.customers;
DROP POLICY IF EXISTS "customers_insert_staff" ON public.customers;
CREATE POLICY "customers_insert_staff"
ON public.customers
FOR INSERT
TO authenticated
WITH CHECK (is_admin_or_partner());

DROP POLICY IF EXISTS "customers_update_active" ON public.customers;
DROP POLICY IF EXISTS "customers_update_staff" ON public.customers;
CREATE POLICY "customers_update_staff"
ON public.customers
FOR UPDATE
TO authenticated
USING (is_admin_or_partner())
WITH CHECK (is_admin_or_partner());

-- C. Products: Restricted to Admin & Partner (Sales Operators use minimal rpc_pos_lookup_products)
DROP POLICY IF EXISTS "products_select_active" ON public.products;
DROP POLICY IF EXISTS "products_select_staff" ON public.products;
CREATE POLICY "products_select_staff"
ON public.products
FOR SELECT
TO authenticated
USING (is_admin_or_partner());

DROP POLICY IF EXISTS "products_insert_active" ON public.products;
DROP POLICY IF EXISTS "products_insert_staff" ON public.products;
CREATE POLICY "products_insert_staff"
ON public.products
FOR INSERT
TO authenticated
WITH CHECK (is_admin_or_partner());

DROP POLICY IF EXISTS "products_update_active" ON public.products;
DROP POLICY IF EXISTS "products_update_staff" ON public.products;
CREATE POLICY "products_update_staff"
ON public.products
FOR UPDATE
TO authenticated
USING (is_admin_or_partner())
WITH CHECK (is_admin_or_partner());

-- D. Bills: Admin/Partner see all; Sales Operator sees ONLY own bills dated today (IST)
DROP POLICY IF EXISTS "bills_select_active" ON public.bills;
DROP POLICY IF EXISTS "bills_select_scoped" ON public.bills;
CREATE POLICY "bills_select_scoped"
ON public.bills
FOR SELECT
TO authenticated
USING (
    is_admin_or_partner()
    OR (
        is_sales_operator()
        AND created_by = auth.uid()
        AND bill_date = public.current_ist_date()
    )
);

-- E. Bill Items: Scoped identically via parent bill ownership + today IST date
DROP POLICY IF EXISTS "bill_items_select_active" ON public.bill_items;
DROP POLICY IF EXISTS "bill_items_select_scoped" ON public.bill_items;
CREATE POLICY "bill_items_select_scoped"
ON public.bill_items
FOR SELECT
TO authenticated
USING (
    is_admin_or_partner()
    OR (
        is_sales_operator()
        AND EXISTS (
            SELECT 1
            FROM public.bills b
            WHERE b.id = bill_items.bill_id
              AND b.created_by = auth.uid()
              AND b.bill_date = public.current_ist_date()
        )
    )
);

-- F. Customer Ledger & Audit Logs: Restricted to Admin & Partner
DROP POLICY IF EXISTS "customer_ledger_select_active" ON public.customer_ledger;
DROP POLICY IF EXISTS "customer_ledger_select_staff" ON public.customer_ledger;
CREATE POLICY "customer_ledger_select_staff"
ON public.customer_ledger
FOR SELECT
TO authenticated
USING (is_admin_or_partner());

DROP POLICY IF EXISTS "bill_audit_logs_select_active" ON public.bill_audit_logs;
DROP POLICY IF EXISTS "bill_audit_logs_select_staff" ON public.bill_audit_logs;
CREATE POLICY "bill_audit_logs_select_staff"
ON public.bill_audit_logs
FOR SELECT
TO authenticated
USING (is_admin_or_partner());

DROP POLICY IF EXISTS "collection_audit_logs_select_active" ON public.collection_audit_logs;
DROP POLICY IF EXISTS "collection_audit_logs_select_staff" ON public.collection_audit_logs;
CREATE POLICY "collection_audit_logs_select_staff"
ON public.collection_audit_logs
FOR SELECT
TO authenticated
USING (is_admin_or_partner());

-- G. Shop Settings: Active staff can read (needed for thermal receipt headers); only Admin/Partner can update
DROP POLICY IF EXISTS "shop_settings_update_active" ON public.shop_settings;
DROP POLICY IF EXISTS "shop_settings_update_admin_only" ON public.shop_settings;
DROP POLICY IF EXISTS "shop_settings_update_staff" ON public.shop_settings;
CREATE POLICY "shop_settings_update_staff"
ON public.shop_settings
FOR UPDATE
TO authenticated
USING (is_admin_or_partner())
WITH CHECK (is_admin_or_partner());

-- H. Apex AI Knowledge Chunks: Restricted to Admin & Partner
DROP POLICY IF EXISTS "ai_knowledge_select_active" ON public.ai_knowledge_chunks;
DROP POLICY IF EXISTS "ai_knowledge_select_staff" ON public.ai_knowledge_chunks;
CREATE POLICY "ai_knowledge_select_staff"
ON public.ai_knowledge_chunks
FOR SELECT
TO authenticated
USING (is_admin_or_partner());

-- ----------------------------------------------------------------------------
-- 4. PROFILE PROVISIONING & ROLE ADMINISTRATION
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_username TEXT;
    v_fullname TEXT;
    v_requested_role TEXT;
    v_role public.user_role := 'partner';
BEGIN
    v_username := LOWER(TRIM(COALESCE(
        NEW.raw_user_meta_data->>'username',
        SPLIT_PART(NEW.email, '@', 1)
    )));

    v_fullname := TRIM(COALESCE(
        NEW.raw_user_meta_data->>'full_name',
        v_username
    ));

    IF EXISTS (SELECT 1 FROM public.profiles WHERE username = v_username AND id <> NEW.id) THEN
        v_username := v_username || '_' || SUBSTRING(REPLACE(NEW.id::text, '-', ''), 1, 4);
    END IF;

    v_requested_role := LOWER(TRIM(COALESCE(NEW.raw_user_meta_data->>'role', 'partner')));

    -- Preserve Admin role for bootstrapped Admin UUID or existing admin profile.
    -- Never allow unprivileged metadata to elevate a brand new account to 'admin'.
    IF NEW.id = 'd92835fb-67ad-4807-a3f9-b74171e39d00' THEN
        v_role := 'admin';
    ELSIF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.id AND role = 'admin') THEN
        v_role := 'admin';
    ELSIF v_requested_role = 'sales_operator' THEN
        v_role := 'sales_operator';
    ELSE
        v_role := 'partner';
    END IF;

    INSERT INTO public.profiles (
        id,
        username,
        full_name,
        role,
        is_active,
        created_at,
        updated_at
    ) VALUES (
        NEW.id,
        v_username,
        v_fullname,
        v_role,
        true,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        username = EXCLUDED.username,
        full_name = EXCLUDED.full_name,
        updated_at = NOW();

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_admin_update_user_role(
    p_target_user_id UUID,
    p_new_role public.user_role
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT is_admin() THEN
        RAISE EXCEPTION 'Access denied: Only active administrators can update user roles.';
    END IF;

    IF p_target_user_id IS NULL THEN
        RAISE EXCEPTION 'Validation error: Target user ID is required.';
    END IF;

    IF p_new_role IS NULL THEN
        RAISE EXCEPTION 'Validation error: Role is required.';
    END IF;

    UPDATE public.profiles
    SET role = p_new_role,
        updated_at = NOW()
    WHERE id = p_target_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Target user ID % does not exist.', p_target_user_id;
    END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. MINIMAL SCOPED POS LOOKUPS & OPERATOR TODAY'S SALES RPC
-- ----------------------------------------------------------------------------

-- Minimal customer search for POS billing/editing (omits address, created_at, balances)
CREATE OR REPLACE FUNCTION public.rpc_pos_lookup_customers(
    p_query TEXT DEFAULT '',
    p_limit INT DEFAULT 25
)
RETURNS TABLE (
    id UUID,
    name TEXT,
    phone TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_query TEXT;
    v_limit INT;
BEGIN
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    v_clean_query := TRIM(COALESCE(p_query, ''));
    v_limit := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);

    RETURN QUERY
    SELECT c.id, c.name, c.phone
    FROM public.customers c
    WHERE c.is_active = true
      AND (
          v_clean_query = ''
          OR c.name ILIKE ('%' || v_clean_query || '%')
          OR COALESCE(c.phone, '') ILIKE ('%' || v_clean_query || '%')
      )
    ORDER BY c.name ASC
    LIMIT v_limit;
END;
$$;

-- Minimal product search for POS billing/editing
CREATE OR REPLACE FUNCTION public.rpc_pos_lookup_products(
    p_query TEXT DEFAULT '',
    p_limit INT DEFAULT 50
)
RETURNS TABLE (
    id UUID,
    name TEXT,
    default_unit TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_query TEXT;
    v_limit INT;
BEGIN
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    v_clean_query := TRIM(COALESCE(p_query, ''));
    v_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);

    RETURN QUERY
    SELECT p.id, p.name, p.default_unit
    FROM public.products p
    WHERE p.is_active = true
      AND (
          v_clean_query = ''
          OR p.name ILIKE ('%' || v_clean_query || '%')
      )
    ORDER BY p.name ASC
    LIMIT v_limit;
END;
$$;

-- Scoped Today's Sales list for the currently authenticated user (IST today, created_by = auth.uid())
-- Includes only customer (id, name, phone) without exposing customer address, balances, or ledger history.
CREATE OR REPLACE FUNCTION public.rpc_operator_get_today_bills()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_today DATE;
    v_result JSONB;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    v_today := public.current_ist_date();

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', b.id,
                'bill_number', b.bill_number,
                'bill_date', b.bill_date,
                'customer_id', b.customer_id,
                'total_amount', b.total_amount,
                'payment_mode', b.payment_mode,
                'status', b.status,
                'created_by', b.created_by,
                'cancelled_by', b.cancelled_by,
                'cancelled_at', b.cancelled_at,
                'cancellation_reason', b.cancellation_reason,
                'notes', b.notes,
                'created_at', b.created_at,
                'updated_at', b.updated_at,
                'customer', CASE
                    WHEN c.id IS NOT NULL THEN jsonb_build_object(
                        'id', c.id,
                        'name', c.name,
                        'phone', c.phone
                    )
                    ELSE NULL
                END,
                'created_by_profile', CASE
                    WHEN cp.id IS NOT NULL THEN jsonb_build_object(
                        'full_name', cp.full_name,
                        'username', cp.username
                    )
                    ELSE NULL
                END,
                'cancelled_by_profile', CASE
                    WHEN xp.id IS NOT NULL THEN jsonb_build_object(
                        'full_name', xp.full_name,
                        'username', xp.username
                    )
                    ELSE NULL
                END,
                'bill_items', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'id', bi.id,
                            'bill_id', bi.bill_id,
                            'product_id', bi.product_id,
                            'product_name', bi.product_name,
                            'unit', bi.unit,
                            'quantity', bi.quantity,
                            'unit_price', bi.unit_price,
                            'total_price', bi.total_price,
                            'sort_order', bi.sort_order
                        )
                        ORDER BY bi.sort_order ASC
                    )
                    FROM public.bill_items bi
                    WHERE bi.bill_id = b.id
                ), '[]'::jsonb)
            )
            ORDER BY b.created_at DESC
        ),
        '[]'::jsonb
    ) INTO v_result
    FROM public.bills b
    LEFT JOIN public.customers c ON c.id = b.customer_id
    LEFT JOIN public.profiles cp ON cp.id = b.created_by
    LEFT JOIN public.profiles xp ON xp.id = b.cancelled_by
    WHERE b.created_by = v_user_id
      AND b.bill_date = v_today;

    RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. HARDEN EXISTING BILLING RPCs WITH ROLE + OWNERSHIP + TODAY-ONLY GUARDS
-- ----------------------------------------------------------------------------

-- 6.1 rpc_create_bill: Sales Operators may create bills ONLY for today (IST)
CREATE OR REPLACE FUNCTION public.rpc_create_bill(
    p_bill_date DATE,
    p_customer_id UUID,
    p_payment_mode public.payment_mode,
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
    IF is_sales_operator() AND p_bill_date IS DISTINCT FROM v_today THEN
        RAISE EXCEPTION 'Access denied: Sales Operators can only create bills for today (%).', v_today;
    END IF;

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
        PERFORM id FROM public.customers WHERE id = p_customer_id FOR UPDATE;
    END IF;

    v_new_bill_number := get_next_bill_number();

    INSERT INTO public.bills (
        bill_number, bill_date, customer_id, total_amount, payment_mode, status, created_by, notes
    ) VALUES (
        v_new_bill_number, p_bill_date, p_customer_id, v_calculated_total, p_payment_mode, 'completed', v_user_id, p_notes
    ) RETURNING id INTO v_bill_id;

    -- Automatically save any new product items into the products table
    FOR v_item IN SELECT DISTINCT TRIM(val->>'product_name') AS p_name, TRIM(val->>'unit') AS p_unit
                  FROM jsonb_array_elements(p_items) AS val
    LOOP
        IF NULLIF(v_item.p_name, '') IS NOT NULL THEN
            INSERT INTO public.products (name, default_unit)
            VALUES (v_item.p_name, COALESCE(NULLIF(v_item.p_unit, ''), 'Piece'))
            ON CONFLICT (LOWER(TRIM(name))) DO NOTHING;
        END IF;
    END LOOP;

    INSERT INTO public.bill_items (bill_id, product_id, product_name, unit, quantity, unit_price, total_price, sort_order)
    SELECT
        v_bill_id,
        COALESCE((val->>'product_id')::UUID, p.id),
        TRIM(val->>'product_name'),
        TRIM(val->>'unit'),
        (val->>'quantity')::NUMERIC,
        (val->>'unit_price')::NUMERIC,
        ROUND(((val->>'quantity')::NUMERIC) * ((val->>'unit_price')::NUMERIC), 2),
        ordinality
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(val, ordinality)
    LEFT JOIN public.products p ON LOWER(TRIM(p.name)) = LOWER(TRIM(val->>'product_name'));

    IF p_payment_mode = 'udhaar' THEN
        INSERT INTO public.customer_ledger (
            customer_id, bill_id, entry_type, amount, payment_mode, entry_date, recorded_by, notes
        ) VALUES (
            p_customer_id, v_bill_id, 'debit_sale', v_calculated_total, NULL, p_bill_date, v_user_id, 'Udhaar bill: ' || v_new_bill_number
        );
    END IF;

    RETURN v_bill_id;
END;
$$;

-- 6.2 rpc_edit_bill: Enforce owner + today-IST for Sales Operators; auto-save new products server-side
CREATE OR REPLACE FUNCTION public.rpc_edit_bill(
    p_bill_id UUID,
    p_new_bill_date DATE,
    p_new_customer_id UUID,
    p_new_payment_mode public.payment_mode,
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
        RAISE EXCEPTION 'Audit error: An explicit edit reason is required.';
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

    SELECT id, customer_id, status, created_by, bill_date INTO v_pre_bill
    FROM public.bills WHERE id = p_bill_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Bill ID % does not exist.', p_bill_id;
    END IF;

    IF is_sales_operator() THEN
        IF v_pre_bill.created_by IS DISTINCT FROM v_user_id THEN
            RAISE EXCEPTION 'Access denied: Sales Operators can only edit bills they created themselves.';
        END IF;
        IF v_pre_bill.bill_date IS DISTINCT FROM v_today THEN
            RAISE EXCEPTION 'Access denied: Sales Operators can only edit bills from today (%).', v_today;
        END IF;
        IF p_new_bill_date IS DISTINCT FROM v_today THEN
            RAISE EXCEPTION 'Access denied: Sales Operators cannot change bill date away from today (%).', v_today;
        END IF;
    END IF;

    IF v_pre_bill.status = 'cancelled' THEN
        RAISE EXCEPTION 'Illegal operation: Cancelled bills cannot be edited.';
    END IF;

    -- Canonical customer lock order
    PERFORM id FROM public.customers
    WHERE id IN (v_pre_bill.customer_id, p_new_customer_id)
    ORDER BY id ASC
    FOR UPDATE;

    SELECT * INTO v_old_bill FROM public.bills WHERE id = p_bill_id FOR UPDATE;

    IF v_old_bill.status = 'cancelled' THEN
        RAISE EXCEPTION 'Concurrency conflict: Bill was cancelled while waiting for locks. Edit aborted.';
    END IF;

    IF is_sales_operator() AND (v_old_bill.created_by IS DISTINCT FROM v_user_id OR v_old_bill.bill_date IS DISTINCT FROM v_today) THEN
        RAISE EXCEPTION 'Access denied: Sales Operators can only edit own bills from today (%).', v_today;
    END IF;

    IF (v_pre_bill.customer_id IS DISTINCT FROM v_old_bill.customer_id) THEN
        RAISE EXCEPTION 'Concurrency conflict: Bill customer was modified concurrently. Please retry.';
    END IF;

    SELECT jsonb_agg(to_jsonb(i)) INTO v_old_items FROM public.bill_items i WHERE i.bill_id = p_bill_id;

    -- Ledger adjustments
    IF v_old_bill.payment_mode = 'udhaar' AND p_new_payment_mode <> 'udhaar' THEN
        INSERT INTO public.customer_ledger (
            customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
        ) VALUES (
            v_old_bill.customer_id, p_bill_id, 'credit_reversal', v_old_bill.total_amount,
            p_new_bill_date, v_user_id, 'Payment mode changed to ' || p_new_payment_mode || ': ' || p_edit_reason
        );
    ELSIF v_old_bill.payment_mode <> 'udhaar' AND p_new_payment_mode = 'udhaar' THEN
        INSERT INTO public.customer_ledger (
            customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
        ) VALUES (
            p_new_customer_id, p_bill_id, 'debit_sale', v_new_total,
            p_new_bill_date, v_user_id, 'Payment mode changed to Udhaar: ' || p_edit_reason
        );
    ELSIF v_old_bill.payment_mode = 'udhaar' AND p_new_payment_mode = 'udhaar' THEN
        IF v_old_bill.customer_id <> p_new_customer_id THEN
            INSERT INTO public.customer_ledger (
                customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
            ) VALUES (
                v_old_bill.customer_id, p_bill_id, 'credit_reversal', v_old_bill.total_amount,
                p_new_bill_date, v_user_id, 'Reversal: Bill reassigned to another customer: ' || p_edit_reason
            );
            INSERT INTO public.customer_ledger (
                customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
            ) VALUES (
                p_new_customer_id, p_bill_id, 'debit_sale', v_new_total,
                p_new_bill_date, v_user_id, 'Reassigned bill from another customer: ' || p_edit_reason
            );
        ELSIF v_old_bill.total_amount <> v_new_total THEN
            IF v_new_total > v_old_bill.total_amount THEN
                INSERT INTO public.customer_ledger (
                    customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
                ) VALUES (
                    p_new_customer_id, p_bill_id, 'debit_sale', (v_new_total - v_old_bill.total_amount),
                    p_new_bill_date, v_user_id, 'Bill edit amount increase: ' || p_edit_reason
                );
            ELSE
                INSERT INTO public.customer_ledger (
                    customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
                ) VALUES (
                    p_new_customer_id, p_bill_id, 'credit_reversal', (v_old_bill.total_amount - v_new_total),
                    p_new_bill_date, v_user_id, 'Bill edit amount decrease: ' || p_edit_reason
                );
            END IF;
        END IF;
    END IF;

    UPDATE public.bills SET
        bill_date = p_new_bill_date,
        customer_id = p_new_customer_id,
        payment_mode = p_new_payment_mode,
        total_amount = v_new_total,
        notes = p_new_notes,
        updated_at = NOW()
    WHERE id = p_bill_id;

    -- Auto-save any new product items into the products library atomically
    FOR v_item IN SELECT DISTINCT TRIM(val->>'product_name') AS p_name, TRIM(val->>'unit') AS p_unit
                  FROM jsonb_array_elements(p_new_items) AS val
    LOOP
        IF NULLIF(v_item.p_name, '') IS NOT NULL THEN
            INSERT INTO public.products (name, default_unit)
            VALUES (v_item.p_name, COALESCE(NULLIF(v_item.p_unit, ''), 'Piece'))
            ON CONFLICT (LOWER(TRIM(name))) DO NOTHING;
        END IF;
    END LOOP;

    DELETE FROM public.bill_items WHERE bill_id = p_bill_id;
    INSERT INTO public.bill_items (bill_id, product_id, product_name, unit, quantity, unit_price, total_price, sort_order)
    SELECT
        p_bill_id,
        COALESCE((val->>'product_id')::UUID, p.id),
        TRIM(val->>'product_name'),
        TRIM(val->>'unit'),
        (val->>'quantity')::NUMERIC,
        (val->>'unit_price')::NUMERIC,
        ROUND(((val->>'quantity')::NUMERIC) * ((val->>'unit_price')::NUMERIC), 2),
        ordinality
    FROM jsonb_array_elements(p_new_items) WITH ORDINALITY AS t(val, ordinality)
    LEFT JOIN public.products p ON LOWER(TRIM(p.name)) = LOWER(TRIM(val->>'product_name'));

    INSERT INTO public.bill_audit_logs (bill_id, action, old_state, new_state, performed_by, reason)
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

-- 6.3 rpc_cancel_bill: Preserve v_pre_bill fix + enforce owner + today-IST for Sales Operators
CREATE OR REPLACE FUNCTION public.rpc_cancel_bill(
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
    v_pre_bill RECORD;
    v_bill RECORD;
    v_items JSONB;
    v_today DATE;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    IF NULLIF(TRIM(p_cancellation_reason), '') IS NULL THEN
        RAISE EXCEPTION 'Audit error: A valid cancellation reason must be recorded.';
    END IF;

    v_today := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;

    SELECT id, customer_id, status, created_by, bill_date INTO v_pre_bill
    FROM public.bills WHERE id = p_bill_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Bill ID % does not exist.', p_bill_id;
    END IF;

    IF is_sales_operator() THEN
        IF v_pre_bill.created_by IS DISTINCT FROM v_user_id THEN
            RAISE EXCEPTION 'Access denied: Sales Operators can only cancel bills they created themselves.';
        END IF;
        IF v_pre_bill.bill_date IS DISTINCT FROM v_today THEN
            RAISE EXCEPTION 'Access denied: Sales Operators can only cancel bills from today (%).', v_today;
        END IF;
    END IF;

    IF v_pre_bill.status = 'cancelled' THEN
        RAISE EXCEPTION 'Illegal operation: Bill is already cancelled.';
    END IF;

    IF v_pre_bill.customer_id IS NOT NULL THEN
        PERFORM id FROM public.customers WHERE id = v_pre_bill.customer_id FOR UPDATE;
    END IF;

    SELECT * INTO v_bill FROM public.bills WHERE id = p_bill_id FOR UPDATE;

    IF v_bill.status = 'cancelled' THEN
        RAISE EXCEPTION 'Concurrency conflict: Bill was already cancelled by another user while waiting for lock.';
    END IF;

    IF is_sales_operator() AND (v_bill.created_by IS DISTINCT FROM v_user_id OR v_bill.bill_date IS DISTINCT FROM v_today) THEN
        RAISE EXCEPTION 'Access denied: Sales Operators can only cancel own bills from today (%).', v_today;
    END IF;

    IF (v_pre_bill.customer_id IS DISTINCT FROM v_bill.customer_id) THEN
        RAISE EXCEPTION 'Concurrency conflict: Bill customer was modified concurrently. Please retry the operation.';
    END IF;

    SELECT jsonb_agg(to_jsonb(i)) INTO v_items FROM public.bill_items i WHERE i.bill_id = p_bill_id;

    UPDATE public.bills SET
        status = 'cancelled',
        cancelled_by = v_user_id,
        cancelled_at = NOW(),
        cancellation_reason = p_cancellation_reason,
        updated_at = NOW()
    WHERE id = p_bill_id;

    IF v_bill.payment_mode = 'udhaar' THEN
        IF EXISTS (
            SELECT 1 FROM public.customer_ledger
            WHERE bill_id = p_bill_id AND entry_type = 'credit_reversal'
        ) THEN
            RAISE EXCEPTION 'Integrity error: A reversal entry already exists for this bill.';
        END IF;

        INSERT INTO public.customer_ledger (
            customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
        ) VALUES (
            v_bill.customer_id, p_bill_id, 'credit_reversal', v_bill.total_amount,
            v_today, v_user_id,
            'Cancellation of ' || v_bill.bill_number || ': ' || p_cancellation_reason
        );
    END IF;

    INSERT INTO public.bill_audit_logs (bill_id, action, old_state, new_state, performed_by, reason)
    VALUES (
        p_bill_id,
        'CANCEL',
        jsonb_build_object('bill', to_jsonb(v_bill), 'items', v_items),
        jsonb_build_object(
            'bill', jsonb_build_object('status', 'cancelled', 'cancelled_by', v_user_id, 'cancellation_reason', p_cancellation_reason),
            'items', v_items
        ),
        v_user_id,
        p_cancellation_reason
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. RESTRICT COLLECTIONS, REFUNDS & AI RPCs TO ADMIN / PARTNER ONLY
-- ----------------------------------------------------------------------------

-- 7.1 rpc_record_collection
CREATE OR REPLACE FUNCTION public.rpc_record_collection(
    p_customer_id UUID,
    p_amount NUMERIC(12, 2),
    p_payment_mode public.payment_mode,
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
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Collections are restricted to Administrators and Partners.';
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

    PERFORM id FROM public.customers WHERE id = p_customer_id FOR UPDATE;

    SELECT outstanding_balance INTO v_current_balance
    FROM public.customer_balances
    WHERE customer_id = p_customer_id;

    v_current_balance := COALESCE(v_current_balance, 0.00);

    IF p_amount > v_current_balance THEN
        RAISE EXCEPTION 'Business rule violation: Collection amount (₹%) exceeds customer outstanding balance (₹%).',
            p_amount, v_current_balance;
    END IF;

    INSERT INTO public.customer_ledger (
        customer_id, entry_type, amount, payment_mode, entry_date, recorded_by, notes
    ) VALUES (
        p_customer_id, 'credit_payment', p_amount, p_payment_mode, p_collection_date, v_user_id, p_notes
    ) RETURNING id INTO v_ledger_id;

    RETURN v_ledger_id;
END;
$$;

-- 7.2 rpc_reverse_collection
CREATE OR REPLACE FUNCTION public.rpc_reverse_collection(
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
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Collection reversals are restricted to Administrators and Partners.';
    END IF;

    IF NULLIF(TRIM(p_reversal_reason), '') IS NULL THEN
        RAISE EXCEPTION 'Audit error: An explicit reason must be provided to reverse a collection.';
    END IF;

    SELECT * INTO v_target FROM public.customer_ledger WHERE id = p_target_ledger_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Ledger entry % does not exist.', p_target_ledger_id;
    END IF;

    IF v_target.entry_type <> 'credit_payment' THEN
        RAISE EXCEPTION 'Illegal operation: Only payment collections can be reversed using this procedure.';
    END IF;

    PERFORM id FROM public.customers WHERE id = v_target.customer_id FOR UPDATE;

    IF EXISTS (SELECT 1 FROM public.customer_ledger WHERE reference_ledger_id = p_target_ledger_id AND entry_type = 'debit_reversal') THEN
        RAISE EXCEPTION 'Illegal operation: This collection has already been reversed.';
    END IF;

    INSERT INTO public.customer_ledger (
        customer_id, entry_type, amount, payment_mode, entry_date, recorded_by, reference_ledger_id, notes
    ) VALUES (
        v_target.customer_id, 'debit_reversal', v_target.amount, v_target.payment_mode,
        (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE, v_user_id, p_target_ledger_id,
        'Reversal of collection: ' || p_reversal_reason
    ) RETURNING id INTO v_reversal_id;

    INSERT INTO public.collection_audit_logs (ledger_id, action, reversal_ledger_id, performed_by, reason)
    VALUES (p_target_ledger_id, 'REVERSAL', v_reversal_id, v_user_id, p_reversal_reason);

    RETURN v_reversal_id;
END;
$$;

-- 7.3 rpc_record_refund
CREATE OR REPLACE FUNCTION public.rpc_record_refund(
    p_customer_id UUID,
    p_amount NUMERIC(12, 2),
    p_payment_mode public.payment_mode,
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
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Refunds are restricted to Administrators and Partners.';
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

    PERFORM id FROM public.customers WHERE id = p_customer_id FOR UPDATE;

    IF p_linked_bill_id IS NOT NULL THEN
        SELECT id, bill_number, customer_id, status, payment_mode
        INTO v_linked_bill
        FROM public.bills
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
    FROM public.customer_balances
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

    INSERT INTO public.customer_ledger (
        customer_id, bill_id, entry_type, amount, payment_mode, entry_date, recorded_by, notes
    ) VALUES (
        p_customer_id, p_linked_bill_id, 'debit_refund', p_amount, p_payment_mode, p_refund_date, v_user_id,
        'Refund payout (' || p_payment_mode || ')' ||
        COALESCE(' for bill ' || v_linked_bill.bill_number, '') || ': ' || p_refund_reason
    ) RETURNING id INTO v_ledger_id;

    RETURN v_ledger_id;
END;
$$;

-- 7.4 Apex AI Assistant RPCs: Restrict to Admin & Partner only
CREATE OR REPLACE FUNCTION public.match_ai_knowledge(
    query_embedding vector(768),
    match_count INT DEFAULT 5,
    similarity_threshold FLOAT DEFAULT 0.45,
    filter_category TEXT DEFAULT NULL
)
RETURNS TABLE (
    id UUID,
    doc_key TEXT,
    title TEXT,
    category TEXT,
    content TEXT,
    metadata JSONB,
    similarity FLOAT
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
    v_limit INT;
    v_threshold FLOAT;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Apex AI Assistant is restricted to Administrators and Partners.';
    END IF;

    v_limit := LEAST(GREATEST(COALESCE(match_count, 5), 1), 10);
    v_threshold := LEAST(GREATEST(COALESCE(similarity_threshold, 0.45), 0.0), 1.0);

    RETURN QUERY
    SELECT
        k.id,
        k.doc_key,
        k.title,
        k.category,
        k.content,
        k.metadata,
        (1 - (k.embedding <=> query_embedding))::FLOAT AS similarity
    FROM public.ai_knowledge_chunks k
    WHERE (filter_category IS NULL OR k.category = filter_category)
      AND (1 - (k.embedding <=> query_embedding)) >= v_threshold
    ORDER BY k.embedding <=> query_embedding ASC
    LIMIT v_limit;
END;
$$;

-- Update AI BI helpers by replacing is_active_user() guard cleanly
DO $$
DECLARE
    v_fn TEXT;
    v_def TEXT;
    v_updated TEXT;
BEGIN
    FOR v_fn IN
        SELECT unnest(ARRAY[
            'ai_get_sales_summary',
            'ai_get_top_products',
            'ai_get_top_udhaar_customers',
            'ai_get_collections_summary'
        ])
    LOOP
        SELECT pg_get_functiondef(p.oid) INTO v_def
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = v_fn;

        IF v_def IS NOT NULL AND position('is_active_user()' in v_def) > 0 THEN
            v_updated := replace(v_def, 'is_active_user()', 'is_admin_or_partner()');
            EXECUTE v_updated;
        END IF;
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 8. LEAST-PRIVILEGE EXECUTE GRANTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.current_ist_date() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin_or_partner() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_sales_operator() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_admin_update_user_role(UUID, public.user_role) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_pos_lookup_customers(TEXT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_pos_lookup_products(TEXT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_operator_get_today_bills() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.current_ist_date() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin_or_partner() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_sales_operator() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_admin_update_user_role(UUID, public.user_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_pos_lookup_customers(TEXT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_pos_lookup_products(TEXT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_operator_get_today_bills() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_bill(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_record_collection(UUID, NUMERIC, public.payment_mode, DATE, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_reverse_collection(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_record_refund(UUID, NUMERIC, public.payment_mode, DATE, UUID, TEXT) TO authenticated, service_role;
