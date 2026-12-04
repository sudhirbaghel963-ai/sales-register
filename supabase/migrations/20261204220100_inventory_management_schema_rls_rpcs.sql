-- ============================================================================
-- COMPLETE INVENTORY MANAGEMENT SYSTEM: SCHEMA, RLS, AUDIT TRAIL & ATOMIC RPCs
-- Migration: 20261204220100_inventory_management_schema_rls_rpcs.sql
-- Preserves:
--   * All existing Admin, Partner, and Sales Operator role permissions
--   * Existing bills & customer_ledger data without fabrication
--   * Existing idx_products_lower_trimmed_name auto-save uniqueness
--   * Zero direct stock tampering outside SECURITY DEFINER RPCs
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXTEND PRODUCTS TABLE WITH INVENTORY & PRICING COLUMNS
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS available_stock NUMERIC(12, 3) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS min_stock_alert NUMERIC(12, 3) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS purchase_price NUMERIC(12, 2),
    ADD COLUMN IF NOT EXISTS selling_price NUMERIC(12, 2);

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.products'::regclass
          AND conname = 'check_products_min_stock_non_negative'
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT check_products_min_stock_non_negative CHECK (min_stock_alert >= 0);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.products'::regclass
          AND conname = 'check_products_purchase_price_non_negative'
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT check_products_purchase_price_non_negative CHECK (purchase_price IS NULL OR purchase_price >= 0);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.products'::regclass
          AND conname = 'check_products_selling_price_non_negative'
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT check_products_selling_price_non_negative CHECK (selling_price IS NULL OR selling_price >= 0);
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_lower_trimmed_name
    ON public.products (LOWER(TRIM(name)));

-- Normalize default_unit default on existing schema from legacy 'pcs' to 'Piece' if unset
ALTER TABLE public.products ALTER COLUMN default_unit SET DEFAULT 'Piece';

-- ----------------------------------------------------------------------------
-- 2. IMMUTABLE INVENTORY MOVEMENTS LEDGER & IDEMPOTENCY TABLES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    movement_type public.inventory_movement_type NOT NULL,
    quantity_added NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (quantity_added >= 0),
    quantity_deducted NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (quantity_deducted >= 0),
    previous_stock NUMERIC(12, 3) NOT NULL,
    new_stock NUMERIC(12, 3) NOT NULL,
    unit TEXT NOT NULL,
    purchase_price NUMERIC(12, 2) CHECK (purchase_price IS NULL OR purchase_price >= 0),
    supplier_name TEXT,
    movement_date DATE NOT NULL DEFAULT ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE),
    bill_id UUID REFERENCES public.bills(id) ON DELETE RESTRICT,
    bill_number TEXT,
    performed_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    reason_notes TEXT,
    is_override BOOLEAN NOT NULL DEFAULT false,
    override_reason TEXT,
    idempotency_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT check_inventory_movement_nonzero CHECK (
        (quantity_added > 0 AND quantity_deducted = 0)
        OR (quantity_deducted > 0 AND quantity_added = 0)
    )
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_product_created
    ON public.inventory_movements (product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_bill_id
    ON public.inventory_movements (bill_id)
    WHERE bill_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inventory_movements_date
    ON public.inventory_movements (movement_date DESC, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_movements_idempotency
    ON public.inventory_movements (idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.inventory_idempotency_keys (
    idempotency_key TEXT PRIMARY KEY,
    operation TEXT NOT NULL,
    actor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    resource_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS & Least-Privilege Grants for inventory tables
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_idempotency_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inventory_movements_select_staff" ON public.inventory_movements;
CREATE POLICY "inventory_movements_select_staff"
    ON public.inventory_movements
    FOR SELECT
    TO authenticated
    USING (is_admin_or_partner());

DROP POLICY IF EXISTS "inventory_movements_block_insert" ON public.inventory_movements;
CREATE POLICY "inventory_movements_block_insert"
    ON public.inventory_movements
    FOR INSERT
    TO authenticated
    WITH CHECK (false);

DROP POLICY IF EXISTS "inventory_movements_block_update" ON public.inventory_movements;
CREATE POLICY "inventory_movements_block_update"
    ON public.inventory_movements
    FOR UPDATE
    TO authenticated
    USING (false);

DROP POLICY IF EXISTS "inventory_movements_block_delete" ON public.inventory_movements;
CREATE POLICY "inventory_movements_block_delete"
    ON public.inventory_movements
    FOR DELETE
    TO authenticated
    USING (false);

DROP POLICY IF EXISTS "inventory_idempotency_block_all" ON public.inventory_idempotency_keys;
CREATE POLICY "inventory_idempotency_block_all"
    ON public.inventory_idempotency_keys
    FOR ALL
    TO authenticated
    USING (false)
    WITH CHECK (false);

REVOKE ALL ON TABLE public.inventory_movements FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.inventory_idempotency_keys FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.inventory_movements TO authenticated;
GRANT ALL ON TABLE public.inventory_movements TO service_role;
GRANT ALL ON TABLE public.inventory_idempotency_keys TO service_role;

-- ----------------------------------------------------------------------------
-- 3. INTEGRITY & IMMUTABILITY TRIGGERS + QUANTITY FORMATTING HELPER
-- ----------------------------------------------------------------------------

-- Format NUMERIC(12,3) cleanly without trailing zeros (e.g. 5.000 -> '5', 2.500 -> '2.5')
CREATE OR REPLACE FUNCTION public.format_stock_qty(p_val NUMERIC)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM (ROUND(COALESCE(p_val, 0), 3)::NUMERIC(12, 3))::TEXT));
$$;

-- Guard products.available_stock against direct client INSERT/UPDATE tampering
CREATE OR REPLACE FUNCTION public.guard_direct_product_stock_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_setting('app.stock_rpc_active', true) IS DISTINCT FROM '1' THEN
        IF TG_OP = 'INSERT' AND COALESCE(NEW.available_stock, 0) <> 0 THEN
            RAISE EXCEPTION 'Security violation: Opening stock must be created via rpc_inventory_create_product or Stock Inward so audit history is preserved.';
        END IF;
        IF TG_OP = 'UPDATE' AND (NEW.available_stock IS DISTINCT FROM OLD.available_stock) THEN
            RAISE EXCEPTION 'Security violation: Direct modification of available_stock is blocked. Use authorized Stock Inward, Adjustment, or Billing RPCs.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_direct_product_stock ON public.products;
CREATE TRIGGER trg_guard_direct_product_stock
    BEFORE INSERT OR UPDATE ON public.products
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_direct_product_stock_mutation();

-- Enforce strict immutability on inventory_movements (never update or delete history)
CREATE OR REPLACE FUNCTION public.prevent_inventory_movement_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Audit error: Historical inventory movements are strictly immutable and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_inventory_movement_mutation ON public.inventory_movements;
CREATE TRIGGER trg_prevent_inventory_movement_mutation
    BEFORE UPDATE OR DELETE ON public.inventory_movements
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_inventory_movement_mutation();

-- ----------------------------------------------------------------------------
-- 4. UPDATE MINIMAL POS LOOKUP RPC TO EXPOSE ONLY STOCK QUANTITY NEEDED IN POS
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.rpc_pos_lookup_products(TEXT, INT);
CREATE FUNCTION public.rpc_pos_lookup_products(
    p_query TEXT DEFAULT '',
    p_limit INT DEFAULT 50
)
RETURNS TABLE (
    id UUID,
    name TEXT,
    default_unit TEXT,
    available_stock NUMERIC(12, 3)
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
    SELECT p.id, p.name, p.default_unit, p.available_stock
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

-- ----------------------------------------------------------------------------
-- 5. INVENTORY MANAGEMENT RPCs (ADMIN & PARTNER ONLY)
-- ----------------------------------------------------------------------------

-- 5.1 Create Product with optional Initial Opening Stock (atomic audit movement)
CREATE OR REPLACE FUNCTION public.rpc_inventory_create_product(
    p_name TEXT,
    p_default_unit TEXT DEFAULT 'Piece',
    p_barcode TEXT DEFAULT NULL,
    p_min_stock_alert NUMERIC(12, 3) DEFAULT 0,
    p_purchase_price NUMERIC(12, 2) DEFAULT NULL,
    p_selling_price NUMERIC(12, 2) DEFAULT NULL,
    p_opening_stock NUMERIC(12, 3) DEFAULT 0,
    p_supplier_name TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_clean_name TEXT;
    v_clean_unit TEXT;
    v_product_id UUID;
    v_opening NUMERIC(12, 3);
    v_min_alert NUMERIC(12, 3);
    v_today DATE;
    v_existing_res UUID;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Product & inventory management is restricted to Administrators and Partners.';
    END IF;

    IF NULLIF(TRIM(p_idempotency_key), '') IS NOT NULL THEN
        INSERT INTO public.inventory_idempotency_keys (idempotency_key, operation, actor_id)
        VALUES (TRIM(p_idempotency_key), 'create_product', v_user_id)
        ON CONFLICT (idempotency_key) DO NOTHING;

        IF NOT FOUND THEN
            SELECT resource_id INTO v_existing_res
            FROM public.inventory_idempotency_keys
            WHERE idempotency_key = TRIM(p_idempotency_key)
              AND operation = 'create_product'
              AND actor_id = v_user_id;
            IF v_existing_res IS NOT NULL THEN
                RETURN v_existing_res;
            END IF;
        END IF;
    END IF;

    v_clean_name := TRIM(COALESCE(p_name, ''));
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Validation error: Product name cannot be blank.';
    END IF;

    v_clean_unit := COALESCE(NULLIF(TRIM(p_default_unit), ''), 'Piece');
    v_opening := ROUND(COALESCE(p_opening_stock, 0), 3);
    v_min_alert := ROUND(COALESCE(p_min_stock_alert, 0), 3);

    IF v_opening < 0 THEN
        RAISE EXCEPTION 'Validation error: Opening stock cannot be negative.';
    END IF;

    IF v_min_alert < 0 THEN
        RAISE EXCEPTION 'Validation error: Minimum stock alert level cannot be negative.';
    END IF;

    IF p_purchase_price IS NOT NULL AND p_purchase_price < 0 THEN
        RAISE EXCEPTION 'Validation error: Purchase price cannot be negative.';
    END IF;

    IF p_selling_price IS NOT NULL AND p_selling_price < 0 THEN
        RAISE EXCEPTION 'Validation error: Selling price cannot be negative.';
    END IF;

    IF EXISTS (SELECT 1 FROM public.products WHERE LOWER(TRIM(name)) = LOWER(v_clean_name)) THEN
        RAISE EXCEPTION 'Duplicate product: "%" already exists in catalog.', v_clean_name;
    END IF;

    v_today := public.current_ist_date();
    PERFORM set_config('app.stock_rpc_active', '1', true);

    INSERT INTO public.products (
        name,
        default_unit,
        barcode,
        available_stock,
        min_stock_alert,
        purchase_price,
        selling_price,
        is_active
    ) VALUES (
        v_clean_name,
        v_clean_unit,
        NULLIF(TRIM(p_barcode), ''),
        v_opening,
        v_min_alert,
        p_purchase_price,
        p_selling_price,
        true
    ) RETURNING id INTO v_product_id;

    IF v_opening > 0 THEN
        INSERT INTO public.inventory_movements (
            product_id,
            movement_type,
            quantity_added,
            quantity_deducted,
            previous_stock,
            new_stock,
            unit,
            purchase_price,
            supplier_name,
            movement_date,
            performed_by,
            reason_notes
        ) VALUES (
            v_product_id,
            'stock_in',
            v_opening,
            0,
            0,
            v_opening,
            v_clean_unit,
            p_purchase_price,
            NULLIF(TRIM(p_supplier_name), ''),
            v_today,
            v_user_id,
            COALESCE(NULLIF(TRIM(p_notes), ''), 'Opening stock added on product creation')
        );
    END IF;

    IF NULLIF(TRIM(p_idempotency_key), '') IS NOT NULL THEN
        UPDATE public.inventory_idempotency_keys
        SET resource_id = v_product_id
        WHERE idempotency_key = TRIM(p_idempotency_key);
    END IF;

    RETURN v_product_id;
END;
$$;

-- 5.2 Stock Inward / New Stock Addition
CREATE OR REPLACE FUNCTION public.rpc_inventory_stock_in(
    p_product_id UUID,
    p_quantity NUMERIC(12, 3),
    p_purchase_price NUMERIC(12, 2) DEFAULT NULL,
    p_supplier_name TEXT DEFAULT NULL,
    p_movement_date DATE DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_prod RECORD;
    v_qty NUMERIC(12, 3);
    v_prev_stock NUMERIC(12, 3);
    v_new_stock NUMERIC(12, 3);
    v_today DATE;
    v_move_date DATE;
    v_movement_id UUID;
    v_clean_key TEXT;
    v_existing_id UUID;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Adding stock is restricted to Administrators and Partners.';
    END IF;

    v_clean_key := NULLIF(TRIM(p_idempotency_key), '');
    IF v_clean_key IS NOT NULL THEN
        SELECT id INTO v_existing_id
        FROM public.inventory_movements
        WHERE idempotency_key = v_clean_key;
        IF FOUND THEN
            RETURN v_existing_id;
        END IF;
    END IF;

    IF p_product_id IS NULL THEN
        RAISE EXCEPTION 'Validation error: Product selection is required.';
    END IF;

    v_qty := ROUND(COALESCE(p_quantity, 0), 3);
    IF v_qty <= 0 THEN
        RAISE EXCEPTION 'Validation error: Stock quantity received must be greater than zero.';
    END IF;

    IF p_purchase_price IS NOT NULL AND p_purchase_price < 0 THEN
        RAISE EXCEPTION 'Validation error: Purchase price cannot be negative.';
    END IF;

    v_today := public.current_ist_date();
    v_move_date := COALESCE(p_movement_date, v_today);
    IF v_move_date > v_today THEN
        RAISE EXCEPTION 'Validation error: Future-dated stock inward is not allowed (Max date: %).', v_today;
    END IF;

    SELECT * INTO v_prod
    FROM public.products
    WHERE id = p_product_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Product ID % does not exist.', p_product_id;
    END IF;

    v_prev_stock := COALESCE(v_prod.available_stock, 0);
    v_new_stock := ROUND(v_prev_stock + v_qty, 3);

    PERFORM set_config('app.stock_rpc_active', '1', true);

    UPDATE public.products
    SET available_stock = v_new_stock,
        purchase_price = COALESCE(p_purchase_price, purchase_price),
        updated_at = NOW()
    WHERE id = p_product_id;

    INSERT INTO public.inventory_movements (
        product_id,
        movement_type,
        quantity_added,
        quantity_deducted,
        previous_stock,
        new_stock,
        unit,
        purchase_price,
        supplier_name,
        movement_date,
        performed_by,
        reason_notes,
        idempotency_key
    ) VALUES (
        p_product_id,
        'stock_in',
        v_qty,
        0,
        v_prev_stock,
        v_new_stock,
        COALESCE(NULLIF(TRIM(v_prod.default_unit), ''), 'Piece'),
        p_purchase_price,
        NULLIF(TRIM(p_supplier_name), ''),
        v_move_date,
        v_user_id,
        COALESCE(NULLIF(TRIM(p_notes), ''), 'Stock inward recorded'),
        v_clean_key
    ) RETURNING id INTO v_movement_id;

    RETURN v_movement_id;
END;
$$;

-- 5.3 Manual Stock Adjustment (+/- signed adjustment quantity)
CREATE OR REPLACE FUNCTION public.rpc_inventory_adjust_stock(
    p_product_id UUID,
    p_adjustment_qty NUMERIC(12, 3),
    p_reason TEXT,
    p_adjustment_date DATE DEFAULT NULL,
    p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_prod RECORD;
    v_delta NUMERIC(12, 3);
    v_prev_stock NUMERIC(12, 3);
    v_new_stock NUMERIC(12, 3);
    v_today DATE;
    v_adj_date DATE;
    v_clean_reason TEXT;
    v_movement_id UUID;
    v_clean_key TEXT;
    v_existing_id UUID;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Manual stock adjustments are restricted to Administrators and Partners.';
    END IF;

    v_clean_key := NULLIF(TRIM(p_idempotency_key), '');
    IF v_clean_key IS NOT NULL THEN
        SELECT id INTO v_existing_id
        FROM public.inventory_movements
        WHERE idempotency_key = v_clean_key;
        IF FOUND THEN
            RETURN v_existing_id;
        END IF;
    END IF;

    IF p_product_id IS NULL THEN
        RAISE EXCEPTION 'Validation error: Product selection is required.';
    END IF;

    v_delta := ROUND(COALESCE(p_adjustment_qty, 0), 3);
    IF v_delta = 0 THEN
        RAISE EXCEPTION 'Validation error: Adjustment quantity cannot be zero.';
    END IF;

    v_clean_reason := TRIM(COALESCE(p_reason, ''));
    IF v_clean_reason = '' THEN
        RAISE EXCEPTION 'Audit error: A valid reason is required for manual stock adjustments.';
    END IF;

    v_today := public.current_ist_date();
    v_adj_date := COALESCE(p_adjustment_date, v_today);
    IF v_adj_date > v_today THEN
        RAISE EXCEPTION 'Validation error: Future-dated adjustments are not allowed (Max date: %).', v_today;
    END IF;

    SELECT * INTO v_prod
    FROM public.products
    WHERE id = p_product_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Product ID % does not exist.', p_product_id;
    END IF;

    v_prev_stock := COALESCE(v_prod.available_stock, 0);
    v_new_stock := ROUND(v_prev_stock + v_delta, 3);

    PERFORM set_config('app.stock_rpc_active', '1', true);

    UPDATE public.products
    SET available_stock = v_new_stock,
        updated_at = NOW()
    WHERE id = p_product_id;

    INSERT INTO public.inventory_movements (
        product_id,
        movement_type,
        quantity_added,
        quantity_deducted,
        previous_stock,
        new_stock,
        unit,
        movement_date,
        performed_by,
        reason_notes,
        idempotency_key
    ) VALUES (
        p_product_id,
        'manual_adjustment',
        CASE WHEN v_delta > 0 THEN v_delta ELSE 0 END,
        CASE WHEN v_delta < 0 THEN ABS(v_delta) ELSE 0 END,
        v_prev_stock,
        v_new_stock,
        COALESCE(NULLIF(TRIM(v_prod.default_unit), ''), 'Piece'),
        v_adj_date,
        v_user_id,
        v_clean_reason,
        v_clean_key
    ) RETURNING id INTO v_movement_id;

    RETURN v_movement_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. TRANSACTIONAL STOCK-AWARE BILLING RPCs (CREATE, EDIT, CANCEL)
-- ----------------------------------------------------------------------------

-- 6.1 Drop old overload signature cleanly before replacing with inventory-enabled RPC
DROP FUNCTION IF EXISTS public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB);
CREATE FUNCTION public.rpc_create_bill(
    p_bill_date DATE,
    p_customer_id UUID,
    p_payment_mode public.payment_mode,
    p_notes TEXT,
    p_items JSONB,
    p_allow_negative_override BOOLEAN DEFAULT false,
    p_override_reason TEXT DEFAULT NULL,
    p_idempotency_key TEXT DEFAULT NULL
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
    v_stock_rec RECORD;
    v_item_total NUMERIC(12, 2);
    v_today DATE;
    v_item_count INT;
    v_new_bill_number TEXT;
    v_clean_key TEXT;
    v_existing_bill_id UUID;
    v_override_used BOOLEAN := false;
    v_clean_override_reason TEXT;
    v_shortage_msgs TEXT[] := ARRAY[]::TEXT[];
    v_shortage_details JSONB := '[]'::jsonb;
    v_prev_stock NUMERIC(12, 3);
    v_new_stock NUMERIC(12, 3);
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    -- Sales Operators can NEVER authorize insufficient-stock override
    IF COALESCE(p_allow_negative_override, false) AND is_sales_operator() THEN
        RAISE EXCEPTION 'Access denied: Sales Operators cannot override insufficient stock.';
    END IF;

    -- Prevent duplicate bill creation & stock deductions on retried requests
    v_clean_key := NULLIF(TRIM(p_idempotency_key), '');
    IF v_clean_key IS NOT NULL THEN
        INSERT INTO public.inventory_idempotency_keys (idempotency_key, operation, actor_id)
        VALUES (v_clean_key, 'create_bill', v_user_id)
        ON CONFLICT (idempotency_key) DO NOTHING;

        IF NOT FOUND THEN
            SELECT resource_id INTO v_existing_bill_id
            FROM public.inventory_idempotency_keys
            WHERE idempotency_key = v_clean_key
              AND operation = 'create_bill'
              AND actor_id = v_user_id;

            IF v_existing_bill_id IS NOT NULL THEN
                RETURN v_existing_bill_id;
            END IF;
            RAISE EXCEPTION 'Duplicate request detected while original request is still in progress. Please retry.';
        END IF;
    END IF;

    v_today := public.current_ist_date();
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

    -- Auto-save newly entered products before locking so they participate in atomic stock check
    FOR v_item IN
        SELECT DISTINCT TRIM(val->>'product_name') AS p_name, TRIM(val->>'unit') AS p_unit
        FROM jsonb_array_elements(p_items) AS val
    LOOP
        IF NULLIF(v_item.p_name, '') IS NOT NULL THEN
            INSERT INTO public.products (name, default_unit)
            VALUES (v_item.p_name, COALESCE(NULLIF(v_item.p_unit, ''), 'Piece'))
            ON CONFLICT (LOWER(TRIM(name))) DO NOTHING;
        END IF;
    END LOOP;

    -- Lock involved products in canonical id ASC order to prevent deadlocks & race conditions
    CREATE TEMP TABLE IF NOT EXISTS _tmp_create_stock (
        product_id UUID PRIMARY KEY,
        product_name TEXT,
        unit TEXT,
        req_qty NUMERIC(12, 3),
        available_stock NUMERIC(12, 3)
    ) ON COMMIT DROP;
    TRUNCATE _tmp_create_stock;

    INSERT INTO _tmp_create_stock (product_id, product_name, unit, req_qty, available_stock)
    SELECT
        p.id,
        p.name,
        COALESCE(NULLIF(TRIM(p.default_unit), ''), 'Piece'),
        ROUND(SUM((t.val->>'quantity')::NUMERIC), 3) AS req_qty,
        p.available_stock
    FROM jsonb_array_elements(p_items) AS t(val)
    INNER JOIN public.products p
        ON p.id = COALESCE(NULLIF(TRIM(t.val->>'product_id'), '')::UUID, (
            SELECT p2.id FROM public.products p2
            WHERE LOWER(TRIM(p2.name)) = LOWER(TRIM(t.val->>'product_name'))
            LIMIT 1
        ))
    GROUP BY p.id, p.name, p.default_unit, p.available_stock
    ORDER BY p.id ASC;

    -- Acquire FOR UPDATE locks in canonical order
    FOR v_stock_rec IN
        SELECT s.product_id, p.name, COALESCE(NULLIF(TRIM(p.default_unit), ''), 'Piece') AS unit,
               s.req_qty, p.available_stock
        FROM _tmp_create_stock s
        INNER JOIN public.products p ON p.id = s.product_id
        ORDER BY s.product_id ASC
        FOR UPDATE OF p
    LOOP
        IF v_stock_rec.req_qty > v_stock_rec.available_stock THEN
            v_override_used := true;
            v_shortage_msgs := array_append(
                v_shortage_msgs,
                'Insufficient stock. Only ' || public.format_stock_qty(v_stock_rec.available_stock) || ' ' || v_stock_rec.unit ||
                ' are available, but ' || public.format_stock_qty(v_stock_rec.req_qty) || ' ' || v_stock_rec.unit ||
                ' are requested for ' || v_stock_rec.name || '.'
            );
            v_shortage_details := v_shortage_details || jsonb_build_object(
                'product_id', v_stock_rec.product_id,
                'product_name', v_stock_rec.name,
                'unit', v_stock_rec.unit,
                'available', ROUND(v_stock_rec.available_stock, 3),
                'requested', ROUND(v_stock_rec.req_qty, 3),
                'shortage', ROUND(v_stock_rec.req_qty - v_stock_rec.available_stock, 3)
            );
        END IF;

        UPDATE _tmp_create_stock
        SET available_stock = v_stock_rec.available_stock,
            product_name = v_stock_rec.name,
            unit = v_stock_rec.unit
        WHERE product_id = v_stock_rec.product_id;
    END LOOP;

    IF array_length(v_shortage_msgs, 1) > 0 AND NOT COALESCE(p_allow_negative_override, false) THEN
        RAISE EXCEPTION 'INSUFFICIENT_STOCK:% |DETAILS=%', array_to_string(v_shortage_msgs, ' '), v_shortage_details::TEXT;
    END IF;

    v_clean_override_reason := CASE
        WHEN v_override_used AND COALESCE(p_allow_negative_override, false) THEN
            COALESCE(NULLIF(TRIM(p_override_reason), ''), 'Authorized insufficient-stock override')
        ELSE NULL
    END;

    v_new_bill_number := get_next_bill_number();

    INSERT INTO public.bills (
        bill_number, bill_date, customer_id, total_amount, payment_mode, status, created_by, notes
    ) VALUES (
        v_new_bill_number, p_bill_date, p_customer_id, v_calculated_total, p_payment_mode, 'completed', v_user_id, p_notes
    ) RETURNING id INTO v_bill_id;

    INSERT INTO public.bill_items (bill_id, product_id, product_name, unit, quantity, unit_price, total_price, sort_order)
    SELECT
        v_bill_id,
        COALESCE(NULLIF(TRIM(val->>'product_id'), '')::UUID, p.id),
        TRIM(val->>'product_name'),
        TRIM(val->>'unit'),
        (val->>'quantity')::NUMERIC,
        (val->>'unit_price')::NUMERIC,
        ROUND(((val->>'quantity')::NUMERIC) * ((val->>'unit_price')::NUMERIC), 2),
        ordinality
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(val, ordinality)
    LEFT JOIN public.products p ON LOWER(TRIM(p.name)) = LOWER(TRIM(val->>'product_name'));

    -- Deduct inventory stock & append immutable audit movements atomically
    PERFORM set_config('app.stock_rpc_active', '1', true);

    FOR v_stock_rec IN SELECT * FROM _tmp_create_stock ORDER BY product_id ASC LOOP
        v_prev_stock := v_stock_rec.available_stock;
        v_new_stock := ROUND(v_prev_stock - v_stock_rec.req_qty, 3);

        UPDATE public.products
        SET available_stock = v_new_stock,
            updated_at = NOW()
        WHERE id = v_stock_rec.product_id;

        INSERT INTO public.inventory_movements (
            product_id,
            movement_type,
            quantity_added,
            quantity_deducted,
            previous_stock,
            new_stock,
            unit,
            movement_date,
            bill_id,
            bill_number,
            performed_by,
            reason_notes,
            is_override,
            override_reason
        ) VALUES (
            v_stock_rec.product_id,
            'sale',
            0,
            v_stock_rec.req_qty,
            v_prev_stock,
            v_new_stock,
            v_stock_rec.unit,
            p_bill_date,
            v_bill_id,
            v_new_bill_number,
            v_user_id,
            'Sold via bill ' || v_new_bill_number,
            (v_stock_rec.req_qty > v_prev_stock) AND COALESCE(p_allow_negative_override, false),
            CASE
                WHEN (v_stock_rec.req_qty > v_prev_stock) AND COALESCE(p_allow_negative_override, false)
                THEN v_clean_override_reason
                ELSE NULL
            END
        );
    END LOOP;

    IF p_payment_mode = 'udhaar' THEN
        INSERT INTO public.customer_ledger (
            customer_id, bill_id, entry_type, amount, payment_mode, entry_date, recorded_by, notes
        ) VALUES (
            p_customer_id, v_bill_id, 'debit_sale', v_calculated_total, NULL, p_bill_date, v_user_id, 'Udhaar bill: ' || v_new_bill_number
        );
    END IF;

    IF v_clean_key IS NOT NULL THEN
        UPDATE public.inventory_idempotency_keys
        SET resource_id = v_bill_id
        WHERE idempotency_key = v_clean_key;
    END IF;

    RETURN v_bill_id;
END;
$$;

-- 6.2 Drop old rpc_edit_bill overload cleanly and replace with net-delta stock reconciliation + override guard
DROP FUNCTION IF EXISTS public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT);
CREATE FUNCTION public.rpc_edit_bill(
    p_bill_id UUID,
    p_new_bill_date DATE,
    p_new_customer_id UUID,
    p_new_payment_mode public.payment_mode,
    p_new_notes TEXT,
    p_new_items JSONB,
    p_edit_reason TEXT,
    p_allow_negative_override BOOLEAN DEFAULT false,
    p_override_reason TEXT DEFAULT NULL,
    p_idempotency_key TEXT DEFAULT NULL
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
    v_rec RECORD;
    v_item_total NUMERIC(12, 2);
    v_today DATE;
    v_item_count INT;
    v_clean_key TEXT;
    v_existing_res UUID;
    v_shortage_msgs TEXT[] := ARRAY[]::TEXT[];
    v_shortage_details JSONB := '[]'::jsonb;
    v_clean_override_reason TEXT;
    v_prev_stock NUMERIC(12, 3);
    v_new_stock NUMERIC(12, 3);
    v_delta NUMERIC(12, 3);
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    -- Sales Operators can NEVER authorize insufficient-stock override
    IF COALESCE(p_allow_negative_override, false) AND is_sales_operator() THEN
        RAISE EXCEPTION 'Access denied: Sales Operators cannot override insufficient stock.';
    END IF;

    -- Prevent duplicate edit execution & double stock adjustments on retried requests
    v_clean_key := NULLIF(TRIM(p_idempotency_key), '');
    IF v_clean_key IS NOT NULL THEN
        INSERT INTO public.inventory_idempotency_keys (idempotency_key, operation, actor_id)
        VALUES (v_clean_key, 'edit_bill', v_user_id)
        ON CONFLICT (idempotency_key) DO NOTHING;

        IF NOT FOUND THEN
            SELECT resource_id INTO v_existing_res
            FROM public.inventory_idempotency_keys
            WHERE idempotency_key = v_clean_key
              AND operation = 'edit_bill'
              AND actor_id = v_user_id;

            IF v_existing_res IS NOT NULL THEN
                RETURN;
            END IF;
            RAISE EXCEPTION 'Duplicate edit request detected while original request is still in progress. Please retry.';
        END IF;
    END IF;

    IF NULLIF(TRIM(p_edit_reason), '') IS NULL THEN
        RAISE EXCEPTION 'Audit error: An explicit edit reason is required.';
    END IF;

    v_today := public.current_ist_date();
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

    -- Auto-save any newly entered product names into catalog before locking
    FOR v_item IN
        SELECT DISTINCT TRIM(val->>'product_name') AS p_name, TRIM(val->>'unit') AS p_unit
        FROM jsonb_array_elements(p_new_items) AS val
    LOOP
        IF NULLIF(v_item.p_name, '') IS NOT NULL THEN
            INSERT INTO public.products (name, default_unit)
            VALUES (v_item.p_name, COALESCE(NULLIF(v_item.p_unit, ''), 'Piece'))
            ON CONFLICT (LOWER(TRIM(name))) DO NOTHING;
        END IF;
    END LOOP;

    -- Compute net delta per product_id: (old_qty - new_qty)
    CREATE TEMP TABLE IF NOT EXISTS _tmp_edit_stock (
        product_id UUID PRIMARY KEY,
        product_name TEXT,
        unit TEXT,
        old_qty NUMERIC(12, 3),
        new_qty NUMERIC(12, 3),
        current_stock NUMERIC(12, 3)
    ) ON COMMIT DROP;
    TRUNCATE _tmp_edit_stock;

    WITH old_agg AS (
        SELECT
            COALESCE(bi.product_id, (
                SELECT p2.id FROM public.products p2
                WHERE LOWER(TRIM(p2.name)) = LOWER(TRIM(bi.product_name))
                LIMIT 1
            )) AS product_id,
            ROUND(SUM(bi.quantity), 3) AS qty
        FROM public.bill_items bi
        WHERE bi.bill_id = p_bill_id
        GROUP BY 1
    ),
    new_agg AS (
        SELECT
            COALESCE(NULLIF(TRIM(t.val->>'product_id'), '')::UUID, (
                SELECT p2.id FROM public.products p2
                WHERE LOWER(TRIM(p2.name)) = LOWER(TRIM(t.val->>'product_name'))
                LIMIT 1
            )) AS product_id,
            ROUND(SUM((t.val->>'quantity')::NUMERIC), 3) AS qty
        FROM jsonb_array_elements(p_new_items) AS t(val)
        GROUP BY 1
    )
    INSERT INTO _tmp_edit_stock (product_id, product_name, unit, old_qty, new_qty, current_stock)
    SELECT
        COALESCE(o.product_id, n.product_id) AS product_id,
        p.name,
        COALESCE(NULLIF(TRIM(p.default_unit), ''), 'Piece'),
        COALESCE(o.qty, 0),
        COALESCE(n.qty, 0),
        p.available_stock
    FROM old_agg o
    FULL OUTER JOIN new_agg n ON n.product_id = o.product_id
    INNER JOIN public.products p ON p.id = COALESCE(o.product_id, n.product_id)
    WHERE COALESCE(o.product_id, n.product_id) IS NOT NULL
    ORDER BY COALESCE(o.product_id, n.product_id) ASC;

    -- Lock involved product rows canonically and evaluate net extra stock requirements
    FOR v_rec IN
        SELECT e.product_id, p.name, COALESCE(NULLIF(TRIM(p.default_unit), ''), 'Piece') AS unit,
               e.old_qty, e.new_qty, p.available_stock
        FROM _tmp_edit_stock e
        INNER JOIN public.products p ON p.id = e.product_id
        ORDER BY e.product_id ASC
        FOR UPDATE OF p
    LOOP
        UPDATE _tmp_edit_stock
        SET current_stock = v_rec.available_stock,
            product_name = v_rec.name,
            unit = v_rec.unit
        WHERE product_id = v_rec.product_id;

        -- Net stock after reversing old_qty and applying new_qty
        v_delta := ROUND(v_rec.old_qty - v_rec.new_qty, 3);
        v_new_stock := ROUND(v_rec.available_stock + v_delta, 3);

        -- Trigger insufficient stock only when edit consumes additional stock AND ends below zero
        IF v_delta < 0 AND v_new_stock < 0 THEN
            DECLARE
                v_effective_avail NUMERIC(12, 3) := ROUND(v_rec.available_stock + v_rec.old_qty, 3);
            BEGIN
                v_shortage_msgs := array_append(
                    v_shortage_msgs,
                    'Insufficient stock. Only ' || public.format_stock_qty(v_effective_avail) || ' ' || v_rec.unit ||
                    ' are available, but ' || public.format_stock_qty(v_rec.new_qty) || ' ' || v_rec.unit ||
                    ' are requested for ' || v_rec.name || '.'
                );
                v_shortage_details := v_shortage_details || jsonb_build_object(
                    'product_id', v_rec.product_id,
                    'product_name', v_rec.name,
                    'unit', v_rec.unit,
                    'available', v_effective_avail,
                    'requested', ROUND(v_rec.new_qty, 3),
                    'shortage', ROUND(v_rec.new_qty - v_effective_avail, 3)
                );
            END;
        END IF;
    END LOOP;

    IF array_length(v_shortage_msgs, 1) > 0 AND NOT COALESCE(p_allow_negative_override, false) THEN
        RAISE EXCEPTION 'INSUFFICIENT_STOCK:% |DETAILS=%', array_to_string(v_shortage_msgs, ' '), v_shortage_details::TEXT;
    END IF;

    v_clean_override_reason := CASE
        WHEN array_length(v_shortage_msgs, 1) > 0 AND COALESCE(p_allow_negative_override, false) THEN
            COALESCE(NULLIF(TRIM(p_override_reason), ''), 'Authorized insufficient-stock override during bill edit')
        ELSE NULL
    END;

    -- Customer ledger adjustments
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

    DELETE FROM public.bill_items WHERE bill_id = p_bill_id;
    INSERT INTO public.bill_items (bill_id, product_id, product_name, unit, quantity, unit_price, total_price, sort_order)
    SELECT
        p_bill_id,
        COALESCE(NULLIF(TRIM(val->>'product_id'), '')::UUID, p.id),
        TRIM(val->>'product_name'),
        TRIM(val->>'unit'),
        (val->>'quantity')::NUMERIC,
        (val->>'unit_price')::NUMERIC,
        ROUND(((val->>'quantity')::NUMERIC) * ((val->>'unit_price')::NUMERIC), 2),
        ordinality
    FROM jsonb_array_elements(p_new_items) WITH ORDINALITY AS t(val, ordinality)
    LEFT JOIN public.products p ON LOWER(TRIM(p.name)) = LOWER(TRIM(val->>'product_name'));

    -- Apply net stock deltas & record sale_edit inventory movements
    PERFORM set_config('app.stock_rpc_active', '1', true);

    FOR v_rec IN SELECT * FROM _tmp_edit_stock ORDER BY product_id ASC LOOP
        v_delta := ROUND(v_rec.old_qty - v_rec.new_qty, 3);
        IF v_delta <> 0 THEN
            v_prev_stock := v_rec.current_stock;
            v_new_stock := ROUND(v_prev_stock + v_delta, 3);

            UPDATE public.products
            SET available_stock = v_new_stock,
                updated_at = NOW()
            WHERE id = v_rec.product_id;

            INSERT INTO public.inventory_movements (
                product_id,
                movement_type,
                quantity_added,
                quantity_deducted,
                previous_stock,
                new_stock,
                unit,
                movement_date,
                bill_id,
                bill_number,
                performed_by,
                reason_notes,
                is_override,
                override_reason
            ) VALUES (
                v_rec.product_id,
                'sale_edit',
                CASE WHEN v_delta > 0 THEN v_delta ELSE 0 END,
                CASE WHEN v_delta < 0 THEN ABS(v_delta) ELSE 0 END,
                v_prev_stock,
                v_new_stock,
                v_rec.unit,
                p_new_bill_date,
                p_bill_id,
                v_old_bill.bill_number,
                v_user_id,
                'Bill edit (' || v_old_bill.bill_number || '): ' || p_edit_reason,
                (v_delta < 0 AND v_new_stock < 0) AND COALESCE(p_allow_negative_override, false),
                CASE
                    WHEN (v_delta < 0 AND v_new_stock < 0) AND COALESCE(p_allow_negative_override, false)
                    THEN v_clean_override_reason
                    ELSE NULL
                END
            );
        END IF;
    END LOOP;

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

    IF v_clean_key IS NOT NULL THEN
        UPDATE public.inventory_idempotency_keys
        SET resource_id = p_bill_id
        WHERE idempotency_key = v_clean_key;
    END IF;
END;
$$;

-- 6.3 Update rpc_cancel_bill to restore all sold quantities atomically to stock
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
    v_restore RECORD;
    v_prev_stock NUMERIC(12, 3);
    v_new_stock NUMERIC(12, 3);
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    IF NULLIF(TRIM(p_cancellation_reason), '') IS NULL THEN
        RAISE EXCEPTION 'Audit error: A valid cancellation reason must be recorded.';
    END IF;

    v_today := public.current_ist_date();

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

    -- Restore inventory quantities atomically in canonical product_id ASC order
    PERFORM set_config('app.stock_rpc_active', '1', true);

    FOR v_restore IN
        WITH agg AS (
            SELECT
                COALESCE(bi.product_id, (
                    SELECT p2.id FROM public.products p2
                    WHERE LOWER(TRIM(p2.name)) = LOWER(TRIM(bi.product_name))
                    LIMIT 1
                )) AS product_id,
                ROUND(SUM(bi.quantity), 3) AS restore_qty
            FROM public.bill_items bi
            WHERE bi.bill_id = p_bill_id
            GROUP BY 1
        )
        SELECT a.product_id, a.restore_qty, p.available_stock,
               COALESCE(NULLIF(TRIM(p.default_unit), ''), 'Piece') AS unit
        FROM agg a
        INNER JOIN public.products p ON p.id = a.product_id
        WHERE a.product_id IS NOT NULL AND a.restore_qty > 0
        ORDER BY a.product_id ASC
        FOR UPDATE OF p
    LOOP
        v_prev_stock := v_restore.available_stock;
        v_new_stock := ROUND(v_prev_stock + v_restore.restore_qty, 3);

        UPDATE public.products
        SET available_stock = v_new_stock,
            updated_at = NOW()
        WHERE id = v_restore.product_id;

        INSERT INTO public.inventory_movements (
            product_id,
            movement_type,
            quantity_added,
            quantity_deducted,
            previous_stock,
            new_stock,
            unit,
            movement_date,
            bill_id,
            bill_number,
            performed_by,
            reason_notes
        ) VALUES (
            v_restore.product_id,
            'sale_cancellation',
            v_restore.restore_qty,
            0,
            v_prev_stock,
            v_new_stock,
            v_restore.unit,
            v_today,
            p_bill_id,
            v_bill.bill_number,
            v_user_id,
            'Cancellation of ' || v_bill.bill_number || ': ' || p_cancellation_reason
        );
    END LOOP;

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
-- 7. EXACT FUNCTION SIGNATURE REVOKE / GRANT HARDENING
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.format_stock_qty(NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.guard_direct_product_stock_mutation() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.prevent_inventory_movement_mutation() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_pos_lookup_products(TEXT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_create_product(TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_stock_in(UUID, NUMERIC, NUMERIC, TEXT, DATE, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_adjust_stock(UUID, NUMERIC, TEXT, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_cancel_bill(UUID, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.format_stock_qty(NUMERIC) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_pos_lookup_products(TEXT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_create_product(TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_stock_in(UUID, NUMERIC, NUMERIC, TEXT, DATE, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_adjust_stock(UUID, NUMERIC, TEXT, DATE, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB, BOOLEAN, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT, BOOLEAN, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_bill(UUID, TEXT) TO authenticated, service_role;
