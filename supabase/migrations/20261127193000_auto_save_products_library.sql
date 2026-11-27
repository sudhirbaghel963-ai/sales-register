-- Migration: Add unique index on products(LOWER(TRIM(name))) and update rpc_create_bill to auto-save products atomically

-- 1. Unique index on lower trimmed product name to prevent any duplicate products
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_lower_trimmed_name ON public.products (LOWER(TRIM(name)));

-- 2. Update rpc_create_bill to auto-save products into product library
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

    INSERT INTO bill_items (bill_id, product_id, product_name, unit, quantity, unit_price, total_price, sort_order)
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
        INSERT INTO customer_ledger (
            customer_id, bill_id, entry_type, amount, payment_mode, entry_date, recorded_by, notes
        ) VALUES (
            p_customer_id, v_bill_id, 'debit_sale', v_calculated_total, NULL, p_bill_date, v_user_id, 'Udhaar bill: ' || v_new_bill_number
        );
    END IF;

    RETURN v_bill_id;
END;
$$;
