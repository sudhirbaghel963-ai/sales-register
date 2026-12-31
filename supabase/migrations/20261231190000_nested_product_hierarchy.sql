-- ============================================================================
-- NESTED PRODUCT & SUB-PRODUCT HIERARCHY (MAIN PRODUCT -> SUB-PRODUCT -> VARIANT)
-- Migration: 20261231190000_nested_product_hierarchy.sql
-- Guarantees:
--   * Preserves all existing public.products, bills, bill_items, and
--     inventory_movements records without destructive drops
--   * Keeps public.products as the authoritative Variant/SKU table referenced by
--     bill_items.product_id and inventory_movements.product_id
--   * Enforces Admin/Partner write/pricing isolation and Sales Operator safety
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PARENT HIERARCHY TABLES: main_products & sub_products
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.main_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_main_products_lower_trimmed_name
    ON public.main_products (LOWER(TRIM(name)))
    WHERE is_active = true;

CREATE TABLE IF NOT EXISTS public.sub_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    main_product_id UUID NOT NULL REFERENCES public.main_products(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sub_products_main_id
    ON public.sub_products (main_product_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sub_products_parent_lower_name
    ON public.sub_products (main_product_id, LOWER(TRIM(name)))
    WHERE is_active = true;

-- RLS & Least-Privilege Grants for hierarchy parent tables
ALTER TABLE public.main_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sub_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "main_products_select_staff" ON public.main_products;
CREATE POLICY "main_products_select_staff"
    ON public.main_products FOR SELECT TO authenticated
    USING (is_admin_or_partner());

DROP POLICY IF EXISTS "main_products_insert_staff" ON public.main_products;
CREATE POLICY "main_products_insert_staff"
    ON public.main_products FOR INSERT TO authenticated
    WITH CHECK (is_admin_or_partner());

DROP POLICY IF EXISTS "main_products_update_staff" ON public.main_products;
CREATE POLICY "main_products_update_staff"
    ON public.main_products FOR UPDATE TO authenticated
    USING (is_admin_or_partner())
    WITH CHECK (is_admin_or_partner());

DROP POLICY IF EXISTS "main_products_delete_blocked" ON public.main_products;
CREATE POLICY "main_products_delete_blocked"
    ON public.main_products FOR DELETE TO authenticated
    USING (false);

DROP POLICY IF EXISTS "sub_products_select_staff" ON public.sub_products;
CREATE POLICY "sub_products_select_staff"
    ON public.sub_products FOR SELECT TO authenticated
    USING (is_admin_or_partner());

DROP POLICY IF EXISTS "sub_products_insert_staff" ON public.sub_products;
CREATE POLICY "sub_products_insert_staff"
    ON public.sub_products FOR INSERT TO authenticated
    WITH CHECK (is_admin_or_partner());

DROP POLICY IF EXISTS "sub_products_update_staff" ON public.sub_products;
CREATE POLICY "sub_products_update_staff"
    ON public.sub_products FOR UPDATE TO authenticated
    USING (is_admin_or_partner())
    WITH CHECK (is_admin_or_partner());

DROP POLICY IF EXISTS "sub_products_delete_blocked" ON public.sub_products;
CREATE POLICY "sub_products_delete_blocked"
    ON public.sub_products FOR DELETE TO authenticated
    USING (false);

REVOKE ALL ON TABLE public.main_products FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.sub_products FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.main_products TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.sub_products TO authenticated;
GRANT ALL ON TABLE public.main_products TO service_role;
GRANT ALL ON TABLE public.sub_products TO service_role;

-- ----------------------------------------------------------------------------
-- 2. EXTEND public.products AS FINAL VARIANT / SKU TABLE (BACKWARD-COMPATIBLE)
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS main_product_id UUID REFERENCES public.main_products(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS sub_product_id UUID REFERENCES public.sub_products(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS variant_size TEXT,
    ADD COLUMN IF NOT EXISTS sku TEXT;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.products'::regclass
          AND conname = 'check_products_hierarchy_pair'
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT check_products_hierarchy_pair CHECK (
                (main_product_id IS NULL AND sub_product_id IS NULL)
                OR (main_product_id IS NOT NULL AND sub_product_id IS NOT NULL)
            );
    END IF;
END $$;

-- Ensure existing active products have a non-empty SKU if barcode/sku are absent
UPDATE public.products
SET sku = COALESCE(
    NULLIF(TRIM(sku), ''),
    NULLIF(TRIM(barcode), ''),
    'SKU-' || UPPER(SUBSTRING(REPLACE(id::TEXT, '-', ''), 1, 8))
)
WHERE NULLIF(TRIM(sku), '') IS NULL;

-- Recreate idx_products_lower_trimmed_name scoped to active items so archived items
-- do not block future creation of active products/variants with the same name
DROP INDEX IF EXISTS public.idx_products_lower_trimmed_name;
CREATE UNIQUE INDEX idx_products_lower_trimmed_name
    ON public.products (LOWER(TRIM(name)))
    WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_products_main_product_id
    ON public.products (main_product_id)
    WHERE main_product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_sub_product_id
    ON public.products (sub_product_id)
    WHERE sub_product_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_lower_trimmed_sku
    ON public.products (LOWER(TRIM(sku)))
    WHERE is_active = true AND NULLIF(TRIM(sku), '') IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_sub_lower_size
    ON public.products (sub_product_id, LOWER(TRIM(variant_size)))
    WHERE is_active = true AND sub_product_id IS NOT NULL AND NULLIF(TRIM(variant_size), '') IS NOT NULL;

-- Cross-table parent integrity guard trigger: sub_product must belong to main_product
CREATE OR REPLACE FUNCTION public.guard_product_hierarchy_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sub_main_id UUID;
BEGIN
    IF NEW.sub_product_id IS NOT NULL THEN
        SELECT main_product_id INTO v_sub_main_id
        FROM public.sub_products
        WHERE id = NEW.sub_product_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Integrity error: Sub-product ID % does not exist.', NEW.sub_product_id;
        END IF;

        IF NEW.main_product_id IS DISTINCT FROM v_sub_main_id THEN
            RAISE EXCEPTION 'Integrity error: Sub-product does not belong to the specified main product.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_product_hierarchy_integrity ON public.products;
CREATE TRIGGER trg_guard_product_hierarchy_integrity
    BEFORE INSERT OR UPDATE ON public.products
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_product_hierarchy_integrity();

-- Canonical full display name composer helper
CREATE OR REPLACE FUNCTION public.compose_variant_display_name(
    p_main_name TEXT,
    p_sub_name TEXT,
    p_size TEXT
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT TRIM(COALESCE(p_main_name, '')) || ' - ' || TRIM(COALESCE(p_sub_name, '')) || ' - ' || TRIM(COALESCE(p_size, ''));
$$;

-- ----------------------------------------------------------------------------
-- 3. HIERARCHICAL CATALOG & SCOPED POS LOOKUP RPCs
-- ----------------------------------------------------------------------------

-- 3.1 Update rpc_pos_lookup_products (all active roles; NEVER returns purchase_price)
DROP FUNCTION IF EXISTS public.rpc_pos_lookup_products(TEXT, INT);
CREATE FUNCTION public.rpc_pos_lookup_products(
    p_query TEXT DEFAULT '',
    p_limit INT DEFAULT 200
)
RETURNS TABLE (
    id UUID,
    name TEXT,
    default_unit TEXT,
    available_stock NUMERIC(12, 3),
    selling_price NUMERIC(12, 2),
    main_product_id UUID,
    main_product_name TEXT,
    sub_product_id UUID,
    sub_product_name TEXT,
    variant_size TEXT,
    sku TEXT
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
    v_limit := LEAST(GREATEST(COALESCE(p_limit, 200), 1), 500);

    RETURN QUERY
    SELECT
        p.id,
        p.name,
        p.default_unit,
        p.available_stock,
        p.selling_price,
        p.main_product_id,
        mp.name AS main_product_name,
        p.sub_product_id,
        sp.name AS sub_product_name,
        p.variant_size,
        p.sku
    FROM public.products p
    LEFT JOIN public.main_products mp ON mp.id = p.main_product_id
    LEFT JOIN public.sub_products sp ON sp.id = p.sub_product_id
    WHERE p.is_active = true
      AND (
          v_clean_query = ''
          OR p.name ILIKE ('%' || v_clean_query || '%')
          OR COALESCE(mp.name, '') ILIKE ('%' || v_clean_query || '%')
          OR COALESCE(sp.name, '') ILIKE ('%' || v_clean_query || '%')
          OR COALESCE(p.variant_size, '') ILIKE ('%' || v_clean_query || '%')
          OR COALESCE(p.sku, '') ILIKE ('%' || v_clean_query || '%')
          OR COALESCE(p.barcode, '') ILIKE ('%' || v_clean_query || '%')
      )
    ORDER BY COALESCE(mp.name, p.name) ASC, COALESCE(sp.name, '') ASC, COALESCE(p.variant_size, p.name) ASC
    LIMIT v_limit;
END;
$$;

-- 3.2 Full POS 3-Level Selector RPC (all active roles; NEVER returns purchase_price or stock_value)
CREATE OR REPLACE FUNCTION public.rpc_pos_get_hierarchy()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_main JSONB;
    v_sub JSONB;
    v_variants JSONB;
BEGIN
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', mp.id,
            'name', mp.name,
            'description', mp.description,
            'is_active', mp.is_active
        )
        ORDER BY mp.name ASC
    ), '[]'::jsonb)
    INTO v_main
    FROM public.main_products mp
    WHERE mp.is_active = true;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', sp.id,
            'main_product_id', sp.main_product_id,
            'name', sp.name,
            'is_active', sp.is_active
        )
        ORDER BY sp.name ASC
    ), '[]'::jsonb)
    INTO v_sub
    FROM public.sub_products sp
    INNER JOIN public.main_products mp ON mp.id = sp.main_product_id AND mp.is_active = true
    WHERE sp.is_active = true;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', p.id,
            'name', p.name,
            'default_unit', p.default_unit,
            'available_stock', p.available_stock,
            'selling_price', p.selling_price,
            'main_product_id', p.main_product_id,
            'main_product_name', mp.name,
            'sub_product_id', p.sub_product_id,
            'sub_product_name', sp.name,
            'variant_size', p.variant_size,
            'sku', p.sku
        )
        ORDER BY COALESCE(mp.name, p.name) ASC, COALESCE(sp.name, '') ASC, COALESCE(p.variant_size, p.name) ASC
    ), '[]'::jsonb)
    INTO v_variants
    FROM public.products p
    LEFT JOIN public.main_products mp ON mp.id = p.main_product_id
    LEFT JOIN public.sub_products sp ON sp.id = p.sub_product_id
    WHERE p.is_active = true;

    RETURN jsonb_build_object(
        'main_products', v_main,
        'sub_products', v_sub,
        'variants', v_variants
    );
END;
$$;

-- 3.3 Update Authoritative Inventory Stats RPC (Admin & Partner ONLY)
DROP FUNCTION IF EXISTS public.rpc_inventory_get_products_with_stats();
CREATE FUNCTION public.rpc_inventory_get_products_with_stats()
RETURNS TABLE (
    id UUID,
    name TEXT,
    default_unit TEXT,
    barcode TEXT,
    available_stock NUMERIC(12, 3),
    min_stock_alert NUMERIC(12, 3),
    purchase_price NUMERIC(12, 2),
    selling_price NUMERIC(12, 2),
    total_added NUMERIC(12, 3),
    total_sold NUMERIC(12, 3),
    stock_value NUMERIC(14, 2),
    is_active BOOLEAN,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    main_product_id UUID,
    main_product_name TEXT,
    sub_product_id UUID,
    sub_product_name TEXT,
    variant_size TEXT,
    sku TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Inventory & pricing dashboard is restricted to Administrators and Partners.';
    END IF;

    RETURN QUERY
    WITH movement_agg AS (
        SELECT
            m.product_id,
            ROUND(
                COALESCE(SUM(m.quantity_added) FILTER (WHERE m.movement_type = 'stock_in'), 0),
                3
            ) AS net_added,
            ROUND(
                GREATEST(
                    0,
                    COALESCE(
                        SUM(m.quantity_deducted - m.quantity_added)
                            FILTER (WHERE m.movement_type IN ('sale', 'sale_edit', 'sale_cancellation')),
                        0
                    )
                ),
                3
            ) AS net_sold
        FROM public.inventory_movements m
        GROUP BY m.product_id
    )
    SELECT
        p.id,
        p.name,
        p.default_unit,
        p.barcode,
        p.available_stock,
        p.min_stock_alert,
        p.purchase_price,
        p.selling_price,
        COALESCE(ma.net_added, 0)::NUMERIC(12, 3) AS total_added,
        COALESCE(ma.net_sold, 0)::NUMERIC(12, 3) AS total_sold,
        CASE
            WHEN p.purchase_price IS NOT NULL
            THEN ROUND(p.available_stock * p.purchase_price, 2)::NUMERIC(14, 2)
            ELSE NULL
        END AS stock_value,
        p.is_active,
        p.created_at,
        p.updated_at,
        p.main_product_id,
        mp.name AS main_product_name,
        p.sub_product_id,
        sp.name AS sub_product_name,
        p.variant_size,
        p.sku
    FROM public.products p
    LEFT JOIN movement_agg ma ON ma.product_id = p.id
    LEFT JOIN public.main_products mp ON mp.id = p.main_product_id
    LEFT JOIN public.sub_products sp ON sp.id = p.sub_product_id
    WHERE p.is_active = true
    ORDER BY COALESCE(mp.name, p.name) ASC, COALESCE(sp.name, '') ASC, p.created_at DESC, p.name ASC;
END;
$$;

-- 3.4 Authoritative Full Hierarchy Catalog RPC (Admin & Partner ONLY; includes empty parents)
CREATE OR REPLACE FUNCTION public.rpc_inventory_get_hierarchy_catalog()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_main JSONB;
    v_sub JSONB;
    v_variants JSONB;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Inventory & pricing hierarchy is restricted to Administrators and Partners.';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', mp.id,
            'name', mp.name,
            'description', mp.description,
            'is_active', mp.is_active,
            'created_at', mp.created_at,
            'updated_at', mp.updated_at
        )
        ORDER BY mp.name ASC
    ), '[]'::jsonb)
    INTO v_main
    FROM public.main_products mp
    WHERE mp.is_active = true;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', sp.id,
            'main_product_id', sp.main_product_id,
            'name', sp.name,
            'is_active', sp.is_active,
            'created_at', sp.created_at,
            'updated_at', sp.updated_at
        )
        ORDER BY sp.name ASC
    ), '[]'::jsonb)
    INTO v_sub
    FROM public.sub_products sp
    INNER JOIN public.main_products mp ON mp.id = sp.main_product_id AND mp.is_active = true
    WHERE sp.is_active = true;

    SELECT COALESCE(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    INTO v_variants
    FROM public.rpc_inventory_get_products_with_stats() r;

    RETURN jsonb_build_object(
        'main_products', v_main,
        'sub_products', v_sub,
        'variants', v_variants
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. NESTED HIERARCHY WRITE & DELETE RPCs (ADMIN & PARTNER ONLY)
-- ----------------------------------------------------------------------------

-- 4.1 Atomic Multi-Sub-Product & Multi-Variant Creation Wizard RPC
CREATE OR REPLACE FUNCTION public.rpc_inventory_create_product_hierarchy(
    p_main_product_id UUID DEFAULT NULL,
    p_main_name TEXT DEFAULT NULL,
    p_main_description TEXT DEFAULT NULL,
    p_sub_products JSONB DEFAULT '[]'::jsonb,
    p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_main_id UUID;
    v_main_name TEXT;
    v_sub JSONB;
    v_sub_id UUID;
    v_sub_name TEXT;
    v_var JSONB;
    v_var_size TEXT;
    v_var_sku TEXT;
    v_var_unit TEXT;
    v_var_min_alert NUMERIC(12, 3);
    v_var_purchase NUMERIC(12, 2);
    v_var_selling NUMERIC(12, 2);
    v_var_opening NUMERIC(12, 3);
    v_var_supplier TEXT;
    v_var_notes TEXT;
    v_full_name TEXT;
    v_var_id UUID;
    v_today DATE;
    v_sub_count INT := 0;
    v_var_count INT := 0;
    v_clean_key TEXT;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Product & inventory management is restricted to Administrators and Partners.';
    END IF;

    v_clean_key := NULLIF(TRIM(p_idempotency_key), '');
    IF v_clean_key IS NOT NULL THEN
        INSERT INTO public.inventory_idempotency_keys (idempotency_key, operation, actor_id)
        VALUES (v_clean_key, 'create_hierarchy', v_user_id)
        ON CONFLICT (idempotency_key) DO NOTHING;

        IF NOT FOUND THEN
            SELECT resource_id INTO v_main_id
            FROM public.inventory_idempotency_keys
            WHERE idempotency_key = v_clean_key
              AND operation = 'create_hierarchy'
              AND actor_id = v_user_id;
            IF v_main_id IS NOT NULL THEN
                RETURN jsonb_build_object(
                    'main_product_id', v_main_id,
                    'deduplicated', true
                );
            END IF;
        END IF;
    END IF;

    IF p_main_product_id IS NOT NULL THEN
        SELECT id, name INTO v_main_id, v_main_name
        FROM public.main_products
        WHERE id = p_main_product_id AND is_active = true
        FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Not found: Main product ID % does not exist.', p_main_product_id;
        END IF;
    ELSE
        v_main_name := TRIM(COALESCE(p_main_name, ''));
        IF v_main_name = '' THEN
            RAISE EXCEPTION 'Validation error: Main product name is required.';
        END IF;

        SELECT id INTO v_main_id
        FROM public.main_products
        WHERE LOWER(TRIM(name)) = LOWER(v_main_name) AND is_active = true
        LIMIT 1;

        IF v_main_id IS NULL THEN
            INSERT INTO public.main_products (name, description, is_active)
            VALUES (v_main_name, NULLIF(TRIM(p_main_description), ''), true)
            RETURNING id INTO v_main_id;
        END IF;
    END IF;

    IF p_sub_products IS NULL OR jsonb_typeof(p_sub_products) <> 'array' THEN
        RAISE EXCEPTION 'Validation error: Sub-products list must be a JSON array.';
    END IF;

    v_today := public.current_ist_date();
    PERFORM set_config('app.stock_rpc_active', '1', true);

    FOR v_sub IN SELECT * FROM jsonb_array_elements(p_sub_products) LOOP
        v_sub_name := TRIM(COALESCE(v_sub->>'name', ''));
        IF v_sub_name = '' THEN
            RAISE EXCEPTION 'Validation error: Sub-product / Brand name cannot be blank.';
        END IF;

        SELECT id INTO v_sub_id
        FROM public.sub_products
        WHERE main_product_id = v_main_id
          AND LOWER(TRIM(name)) = LOWER(v_sub_name)
          AND is_active = true
        LIMIT 1;

        IF v_sub_id IS NULL THEN
            INSERT INTO public.sub_products (main_product_id, name, is_active)
            VALUES (v_main_id, v_sub_name, true)
            RETURNING id INTO v_sub_id;
            v_sub_count := v_sub_count + 1;
        END IF;

        IF v_sub->'variants' IS NULL OR jsonb_typeof(v_sub->'variants') <> 'array' OR jsonb_array_length(v_sub->'variants') = 0 THEN
            RAISE EXCEPTION 'Validation error: Sub-product "%" must include at least one size / variant.', v_sub_name;
        END IF;

        FOR v_var IN SELECT * FROM jsonb_array_elements(v_sub->'variants') LOOP
            v_var_size := TRIM(COALESCE(v_var->>'variant_size', v_var->>'size', ''));
            IF v_var_size = '' THEN
                RAISE EXCEPTION 'Validation error: Variant size is required under sub-product "%".', v_sub_name;
            END IF;

            v_var_unit := COALESCE(NULLIF(TRIM(v_var->>'default_unit'), ''), NULLIF(TRIM(v_var->>'unit'), ''), 'Piece');
            v_var_min_alert := ROUND(COALESCE(NULLIF(TRIM(v_var->>'min_stock_alert'), '')::NUMERIC, 0), 3);
            v_var_purchase := CASE
                WHEN NULLIF(TRIM(v_var->>'purchase_price'), '') IS NULL THEN NULL
                ELSE ROUND((v_var->>'purchase_price')::NUMERIC, 2)
            END;
            v_var_selling := CASE
                WHEN NULLIF(TRIM(v_var->>'selling_price'), '') IS NULL THEN NULL
                ELSE ROUND((v_var->>'selling_price')::NUMERIC, 2)
            END;
            v_var_opening := ROUND(COALESCE(NULLIF(TRIM(v_var->>'opening_stock'), '')::NUMERIC, 0), 3);
            v_var_supplier := NULLIF(TRIM(v_var->>'supplier_name'), '');
            v_var_notes := NULLIF(TRIM(v_var->>'notes'), '');

            IF v_var_min_alert < 0 THEN
                RAISE EXCEPTION 'Validation error: Minimum stock alert cannot be negative for "% - %".', v_sub_name, v_var_size;
            END IF;
            IF v_var_purchase IS NOT NULL AND v_var_purchase < 0 THEN
                RAISE EXCEPTION 'Validation error: Purchase price cannot be negative for "% - %".', v_sub_name, v_var_size;
            END IF;
            IF v_var_selling IS NOT NULL AND v_var_selling < 0 THEN
                RAISE EXCEPTION 'Validation error: Selling price cannot be negative for "% - %".', v_sub_name, v_var_size;
            END IF;
            IF v_var_opening < 0 THEN
                RAISE EXCEPTION 'Validation error: Opening stock cannot be negative for "% - %".', v_sub_name, v_var_size;
            END IF;

            IF EXISTS (
                SELECT 1 FROM public.products
                WHERE sub_product_id = v_sub_id
                  AND LOWER(TRIM(variant_size)) = LOWER(v_var_size)
                  AND is_active = true
            ) THEN
                RAISE EXCEPTION 'Duplicate variant: Size "%" already exists under "% - %".', v_var_size, v_main_name, v_sub_name;
            END IF;

            v_var_sku := NULLIF(TRIM(COALESCE(v_var->>'sku', v_var->>'barcode', '')), '');
            IF v_var_sku IS NULL THEN
                v_var_sku := 'SKU-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 8));
            ELSIF EXISTS (
                SELECT 1 FROM public.products
                WHERE LOWER(TRIM(sku)) = LOWER(v_var_sku) AND is_active = true
            ) THEN
                RAISE EXCEPTION 'Duplicate SKU: SKU "%" is already assigned to another active variant.', v_var_sku;
            END IF;

            v_full_name := public.compose_variant_display_name(v_main_name, v_sub_name, v_var_size);

            IF EXISTS (
                SELECT 1 FROM public.products
                WHERE LOWER(TRIM(name)) = LOWER(v_full_name) AND is_active = true
            ) THEN
                RAISE EXCEPTION 'Duplicate product: Variant "%" already exists.', v_full_name;
            END IF;

            INSERT INTO public.products (
                main_product_id,
                sub_product_id,
                variant_size,
                sku,
                barcode,
                name,
                default_unit,
                available_stock,
                min_stock_alert,
                purchase_price,
                selling_price,
                is_active
            ) VALUES (
                v_main_id,
                v_sub_id,
                v_var_size,
                v_var_sku,
                v_var_sku,
                v_full_name,
                v_var_unit,
                v_var_opening,
                v_var_min_alert,
                v_var_purchase,
                v_var_selling,
                true
            ) RETURNING id INTO v_var_id;

            IF v_var_opening > 0 THEN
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
                    v_var_id,
                    'stock_in',
                    v_var_opening,
                    0,
                    0,
                    v_var_opening,
                    v_var_unit,
                    v_var_purchase,
                    v_var_supplier,
                    v_today,
                    v_user_id,
                    COALESCE(v_var_notes, 'Opening stock added on variant creation')
                );
            END IF;

            v_var_count := v_var_count + 1;
        END LOOP;
    END LOOP;

    IF v_clean_key IS NOT NULL THEN
        UPDATE public.inventory_idempotency_keys
        SET resource_id = v_main_id
        WHERE idempotency_key = v_clean_key;
    END IF;

    RETURN jsonb_build_object(
        'main_product_id', v_main_id,
        'main_product_name', v_main_name,
        'sub_products_created', v_sub_count,
        'variants_created', v_var_count
    );
END;
$$;

-- 4.2 Save / Rename Main Product
CREATE OR REPLACE FUNCTION public.rpc_inventory_save_main_product(
    p_id UUID DEFAULT NULL,
    p_name TEXT DEFAULT NULL,
    p_description TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_name TEXT;
    v_id UUID;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Main product management is restricted to Administrators and Partners.';
    END IF;

    v_clean_name := TRIM(COALESCE(p_name, ''));
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Validation error: Main product name cannot be blank.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.main_products
        WHERE LOWER(TRIM(name)) = LOWER(v_clean_name)
          AND is_active = true
          AND (p_id IS NULL OR id <> p_id)
    ) THEN
        RAISE EXCEPTION 'Duplicate main product: "%" already exists.', v_clean_name;
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.main_products (name, description, is_active)
        VALUES (v_clean_name, NULLIF(TRIM(p_description), ''), true)
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.main_products
        SET name = v_clean_name,
            description = NULLIF(TRIM(p_description), ''),
            updated_at = NOW()
        WHERE id = p_id AND is_active = true
        RETURNING id INTO v_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Not found: Main product ID % does not exist.', p_id;
        END IF;

        -- Cascade display name update across active variants cleanly
        UPDATE public.products p
        SET name = public.compose_variant_display_name(v_clean_name, sp.name, COALESCE(NULLIF(TRIM(p.variant_size), ''), p.name)),
            updated_at = NOW()
        FROM public.sub_products sp
        WHERE p.main_product_id = v_id
          AND p.sub_product_id = sp.id
          AND p.is_active = true;
    END IF;

    RETURN v_id;
END;
$$;

-- 4.3 Save / Rename Sub-Product (Brand)
CREATE OR REPLACE FUNCTION public.rpc_inventory_save_sub_product(
    p_id UUID DEFAULT NULL,
    p_main_product_id UUID DEFAULT NULL,
    p_name TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_name TEXT;
    v_main RECORD;
    v_id UUID;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Sub-product management is restricted to Administrators and Partners.';
    END IF;

    v_clean_name := TRIM(COALESCE(p_name, ''));
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Validation error: Sub-product / Brand name cannot be blank.';
    END IF;

    IF p_id IS NULL THEN
        IF p_main_product_id IS NULL THEN
            RAISE EXCEPTION 'Validation error: Parent main product is required.';
        END IF;

        SELECT id, name INTO v_main
        FROM public.main_products
        WHERE id = p_main_product_id AND is_active = true;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Not found: Parent main product does not exist.';
        END IF;

        IF EXISTS (
            SELECT 1 FROM public.sub_products
            WHERE main_product_id = p_main_product_id
              AND LOWER(TRIM(name)) = LOWER(v_clean_name)
              AND is_active = true
        ) THEN
            RAISE EXCEPTION 'Duplicate sub-product: "%" already exists under "%".', v_clean_name, v_main.name;
        END IF;

        INSERT INTO public.sub_products (main_product_id, name, is_active)
        VALUES (p_main_product_id, v_clean_name, true)
        RETURNING id INTO v_id;
    ELSE
        SELECT mp.id, mp.name INTO v_main
        FROM public.sub_products sp
        INNER JOIN public.main_products mp ON mp.id = sp.main_product_id
        WHERE sp.id = p_id AND sp.is_active = true AND mp.is_active = true;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Not found: Sub-product ID % does not exist.', p_id;
        END IF;

        IF EXISTS (
            SELECT 1 FROM public.sub_products
            WHERE main_product_id = v_main.id
              AND LOWER(TRIM(name)) = LOWER(v_clean_name)
              AND is_active = true
              AND id <> p_id
        ) THEN
            RAISE EXCEPTION 'Duplicate sub-product: "%" already exists under "%".', v_clean_name, v_main.name;
        END IF;

        UPDATE public.sub_products
        SET name = v_clean_name,
            updated_at = NOW()
        WHERE id = p_id
        RETURNING id INTO v_id;

        UPDATE public.products p
        SET name = public.compose_variant_display_name(v_main.name, v_clean_name, COALESCE(NULLIF(TRIM(p.variant_size), ''), p.name)),
            updated_at = NOW()
        WHERE p.sub_product_id = v_id
          AND p.is_active = true;
    END IF;

    RETURN v_id;
END;
$$;

-- 4.4 Save / Create / Edit Single Variant (supports assigning standalone product into hierarchy)
CREATE OR REPLACE FUNCTION public.rpc_inventory_save_variant(
    p_id UUID DEFAULT NULL,
    p_main_product_id UUID DEFAULT NULL,
    p_sub_product_id UUID DEFAULT NULL,
    p_variant_size TEXT DEFAULT NULL,
    p_sku TEXT DEFAULT NULL,
    p_default_unit TEXT DEFAULT 'Piece',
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
    v_main RECORD;
    v_sub RECORD;
    v_size TEXT;
    v_sku TEXT;
    v_unit TEXT;
    v_min_alert NUMERIC(12, 3);
    v_opening NUMERIC(12, 3);
    v_full_name TEXT;
    v_variant_id UUID;
    v_today DATE;
    v_clean_key TEXT;
    v_existing_res UUID;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Variant management is restricted to Administrators and Partners.';
    END IF;

    IF p_id IS NULL THEN
        v_clean_key := NULLIF(TRIM(p_idempotency_key), '');
        IF v_clean_key IS NOT NULL THEN
            INSERT INTO public.inventory_idempotency_keys (idempotency_key, operation, actor_id)
            VALUES (v_clean_key, 'create_variant', v_user_id)
            ON CONFLICT (idempotency_key) DO NOTHING;

            IF NOT FOUND THEN
                SELECT resource_id INTO v_existing_res
                FROM public.inventory_idempotency_keys
                WHERE idempotency_key = v_clean_key
                  AND operation = 'create_variant'
                  AND actor_id = v_user_id;
                IF v_existing_res IS NOT NULL THEN
                    RETURN v_existing_res;
                END IF;
            END IF;
        END IF;
    END IF;

    v_unit := COALESCE(NULLIF(TRIM(p_default_unit), ''), 'Piece');
    v_min_alert := ROUND(COALESCE(p_min_stock_alert, 0), 3);
    v_opening := ROUND(COALESCE(p_opening_stock, 0), 3);

    IF v_min_alert < 0 THEN
        RAISE EXCEPTION 'Validation error: Minimum stock alert cannot be negative.';
    END IF;
    IF p_purchase_price IS NOT NULL AND p_purchase_price < 0 THEN
        RAISE EXCEPTION 'Validation error: Purchase price cannot be negative.';
    END IF;
    IF p_selling_price IS NOT NULL AND p_selling_price < 0 THEN
        RAISE EXCEPTION 'Validation error: Selling price cannot be negative.';
    END IF;
    IF p_id IS NULL AND v_opening < 0 THEN
        RAISE EXCEPTION 'Validation error: Opening stock cannot be negative.';
    END IF;

    IF p_main_product_id IS NULL OR p_sub_product_id IS NULL THEN
        RAISE EXCEPTION 'Validation error: Both Main Product and Sub-Product are required for a variant.';
    END IF;

    SELECT id, name INTO v_main FROM public.main_products WHERE id = p_main_product_id AND is_active = true;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Main product does not exist.';
    END IF;

    SELECT id, main_product_id, name INTO v_sub FROM public.sub_products WHERE id = p_sub_product_id AND is_active = true;
    IF NOT FOUND OR v_sub.main_product_id IS DISTINCT FROM v_main.id THEN
        RAISE EXCEPTION 'Validation error: Sub-product does not belong to selected Main product.';
    END IF;

    v_size := TRIM(COALESCE(p_variant_size, ''));
    IF v_size = '' THEN
        RAISE EXCEPTION 'Validation error: Variant / Size name cannot be blank.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.products
        WHERE sub_product_id = v_sub.id
          AND LOWER(TRIM(variant_size)) = LOWER(v_size)
          AND is_active = true
          AND (p_id IS NULL OR id <> p_id)
    ) THEN
        RAISE EXCEPTION 'Duplicate variant: Size "%" already exists under "% - %".', v_size, v_main.name, v_sub.name;
    END IF;

    v_sku := NULLIF(TRIM(p_sku), '');
    IF v_sku IS NULL THEN
        v_sku := 'SKU-' || UPPER(SUBSTRING(REPLACE(COALESCE(p_id, gen_random_uuid())::TEXT, '-', ''), 1, 8));
    ELSIF EXISTS (
        SELECT 1 FROM public.products
        WHERE LOWER(TRIM(sku)) = LOWER(v_sku)
          AND is_active = true
          AND (p_id IS NULL OR id <> p_id)
    ) THEN
        RAISE EXCEPTION 'Duplicate SKU: SKU "%" is already in use.', v_sku;
    END IF;

    v_full_name := public.compose_variant_display_name(v_main.name, v_sub.name, v_size);

    IF EXISTS (
        SELECT 1 FROM public.products
        WHERE LOWER(TRIM(name)) = LOWER(v_full_name)
          AND is_active = true
          AND (p_id IS NULL OR id <> p_id)
    ) THEN
        RAISE EXCEPTION 'Duplicate product name: "%" already exists.', v_full_name;
    END IF;

    IF p_id IS NULL THEN
        v_today := public.current_ist_date();
        PERFORM set_config('app.stock_rpc_active', '1', true);

        INSERT INTO public.products (
            main_product_id,
            sub_product_id,
            variant_size,
            sku,
            barcode,
            name,
            default_unit,
            available_stock,
            min_stock_alert,
            purchase_price,
            selling_price,
            is_active
        ) VALUES (
            v_main.id,
            v_sub.id,
            v_size,
            v_sku,
            v_sku,
            v_full_name,
            v_unit,
            v_opening,
            v_min_alert,
            p_purchase_price,
            p_selling_price,
            true
        ) RETURNING id INTO v_variant_id;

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
                v_variant_id,
                'stock_in',
                v_opening,
                0,
                0,
                v_opening,
                v_unit,
                p_purchase_price,
                NULLIF(TRIM(p_supplier_name), ''),
                v_today,
                v_user_id,
                COALESCE(NULLIF(TRIM(p_notes), ''), 'Opening stock added on variant creation')
            );
        END IF;

        IF v_clean_key IS NOT NULL THEN
            UPDATE public.inventory_idempotency_keys
            SET resource_id = v_variant_id
            WHERE idempotency_key = v_clean_key;
        END IF;
    ELSE
        UPDATE public.products
        SET main_product_id = v_main.id,
            sub_product_id = v_sub.id,
            variant_size = v_size,
            sku = v_sku,
            barcode = v_sku,
            name = v_full_name,
            default_unit = v_unit,
            min_stock_alert = v_min_alert,
            purchase_price = p_purchase_price,
            selling_price = p_selling_price,
            updated_at = NOW()
        WHERE id = p_id AND is_active = true
        RETURNING id INTO v_variant_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Not found: Variant ID % does not exist.', p_id;
        END IF;
    END IF;

    RETURN v_variant_id;
END;
$$;

-- 4.5 Safe Delete / Archive Variant RPC (preserves bill_items & immutable audit history)
CREATE OR REPLACE FUNCTION public.rpc_inventory_delete_variant(
    p_variant_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_has_history BOOLEAN;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Deleting products is restricted to Administrators and Partners.';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = p_variant_id AND is_active = true) THEN
        RAISE EXCEPTION 'Not found: Variant ID % does not exist or is already removed.', p_variant_id;
    END IF;

    SELECT (
        EXISTS (SELECT 1 FROM public.bill_items WHERE product_id = p_variant_id)
        OR EXISTS (SELECT 1 FROM public.inventory_movements WHERE product_id = p_variant_id)
    ) INTO v_has_history;

    IF v_has_history THEN
        UPDATE public.products
        SET is_active = false,
            updated_at = NOW()
        WHERE id = p_variant_id;

        RETURN jsonb_build_object('action', 'archived', 'id', p_variant_id);
    ELSE
        DELETE FROM public.products WHERE id = p_variant_id;
        RETURN jsonb_build_object('action', 'deleted', 'id', p_variant_id);
    END IF;
END;
$$;

-- 4.6 Safe Delete / Archive Sub-Product RPC
CREATE OR REPLACE FUNCTION public.rpc_inventory_delete_sub_product(
    p_sub_product_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rec RECORD;
    v_deleted INT := 0;
    v_archived INT := 0;
    v_res JSONB;
    v_remaining INT;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Deleting sub-products is restricted to Administrators and Partners.';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.sub_products WHERE id = p_sub_product_id AND is_active = true) THEN
        RAISE EXCEPTION 'Not found: Sub-product does not exist or is already removed.';
    END IF;

    FOR v_rec IN
        SELECT id FROM public.products
        WHERE sub_product_id = p_sub_product_id AND is_active = true
    LOOP
        v_res := public.rpc_inventory_delete_variant(v_rec.id);
        IF (v_res->>'action') = 'archived' THEN
            v_archived := v_archived + 1;
        ELSE
            v_deleted := v_deleted + 1;
        END IF;
    END LOOP;

    SELECT COUNT(*) INTO v_remaining FROM public.products WHERE sub_product_id = p_sub_product_id;

    IF v_remaining = 0 THEN
        DELETE FROM public.sub_products WHERE id = p_sub_product_id;
        RETURN jsonb_build_object('action', 'deleted', 'variants_deleted', v_deleted, 'variants_archived', v_archived);
    ELSE
        UPDATE public.sub_products SET is_active = false, updated_at = NOW() WHERE id = p_sub_product_id;
        RETURN jsonb_build_object('action', 'archived', 'variants_deleted', v_deleted, 'variants_archived', v_archived);
    END IF;
END;
$$;

-- 4.7 Safe Delete / Archive Main Product RPC
CREATE OR REPLACE FUNCTION public.rpc_inventory_delete_main_product(
    p_main_product_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sub RECORD;
    v_remaining_subs INT;
    v_remaining_vars INT;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Deleting main products is restricted to Administrators and Partners.';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.main_products WHERE id = p_main_product_id AND is_active = true) THEN
        RAISE EXCEPTION 'Not found: Main product does not exist or is already removed.';
    END IF;

    FOR v_sub IN
        SELECT id FROM public.sub_products
        WHERE main_product_id = p_main_product_id AND is_active = true
    LOOP
        PERFORM public.rpc_inventory_delete_sub_product(v_sub.id);
    END LOOP;

    SELECT COUNT(*) INTO v_remaining_subs FROM public.sub_products WHERE main_product_id = p_main_product_id;
    SELECT COUNT(*) INTO v_remaining_vars FROM public.products WHERE main_product_id = p_main_product_id;

    IF v_remaining_subs = 0 AND v_remaining_vars = 0 THEN
        DELETE FROM public.main_products WHERE id = p_main_product_id;
        RETURN jsonb_build_object('action', 'deleted', 'id', p_main_product_id);
    ELSE
        UPDATE public.main_products SET is_active = false, updated_at = NOW() WHERE id = p_main_product_id;
        RETURN jsonb_build_object('action', 'archived', 'id', p_main_product_id);
    END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. UPDATE rpc_create_bill & rpc_edit_bill FOR PARTIAL UNIQUE INDEX MATCHING
--    & ACTIVE VARIANT VALIDATION (PRESERVES ALL BILLING / UDHAAR / AUDIT LOGIC)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB, BOOLEAN, TEXT, TEXT, NUMERIC);
CREATE FUNCTION public.rpc_create_bill(
    p_bill_date DATE,
    p_customer_id UUID,
    p_payment_mode public.payment_mode,
    p_notes TEXT,
    p_items JSONB,
    p_allow_negative_override BOOLEAN DEFAULT false,
    p_override_reason TEXT DEFAULT NULL,
    p_idempotency_key TEXT DEFAULT NULL,
    p_final_amount NUMERIC DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_bill_id UUID;
    v_calculated_subtotal NUMERIC(12, 2) := 0.00;
    v_final_total NUMERIC(12, 2);
    v_adjustment_amount NUMERIC(12, 2);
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

    IF COALESCE(p_allow_negative_override, false) AND is_sales_operator() THEN
        RAISE EXCEPTION 'Access denied: Sales Operators cannot override insufficient stock.';
    END IF;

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

        IF v_item.product_id IS NOT NULL THEN
            IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = v_item.product_id AND is_active = true) THEN
                RAISE EXCEPTION 'Validation error: Selected variant for "%" is inactive or not found.', v_item.product_name;
            END IF;
        END IF;

        v_item_total := ROUND(v_item.quantity * v_item.unit_price, 2);
        v_calculated_subtotal := v_calculated_subtotal + v_item_total;
    END LOOP;

    IF v_calculated_subtotal <= 0 THEN
        RAISE EXCEPTION 'Validation error: Bill subtotal must be strictly greater than zero.';
    END IF;

    v_final_total := CASE
        WHEN p_final_amount IS NULL THEN v_calculated_subtotal
        ELSE ROUND(p_final_amount, 2)
    END;

    IF v_final_total <= 0 THEN
        RAISE EXCEPTION 'Validation error: Final bill amount must be strictly greater than zero.';
    END IF;

    v_adjustment_amount := ROUND(v_final_total - v_calculated_subtotal, 2);

    IF is_sales_operator() AND v_adjustment_amount <> 0 THEN
        RAISE EXCEPTION 'Access denied: Sales Operators cannot manually adjust the final bill amount.';
    END IF;

    IF p_payment_mode = 'udhaar' THEN
        PERFORM id FROM public.customers WHERE id = p_customer_id FOR UPDATE;
    END IF;

    -- Auto-save manually entered unlinked items while matching partial active index
    FOR v_item IN
        SELECT DISTINCT
            TRIM(val->>'product_name') AS p_name,
            TRIM(val->>'unit') AS p_unit
        FROM jsonb_array_elements(p_items) AS val
        WHERE NULLIF(TRIM(val->>'product_id'), '') IS NULL
    LOOP
        IF NULLIF(v_item.p_name, '') IS NOT NULL THEN
            INSERT INTO public.products (name, default_unit)
            VALUES (v_item.p_name, COALESCE(NULLIF(v_item.p_unit, ''), 'Piece'))
            ON CONFLICT (LOWER(TRIM(name))) WHERE is_active = true DO NOTHING;
        END IF;
    END LOOP;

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
              AND p2.is_active = true
            LIMIT 1
        ))
    GROUP BY p.id, p.name, p.default_unit, p.available_stock
    ORDER BY p.id ASC;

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
        bill_number, bill_date, customer_id, subtotal_amount, adjustment_amount, total_amount, payment_mode, status, created_by, notes
    ) VALUES (
        v_new_bill_number, p_bill_date, p_customer_id, v_calculated_subtotal, v_adjustment_amount, v_final_total, p_payment_mode, 'completed', v_user_id, p_notes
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
    LEFT JOIN public.products p ON LOWER(TRIM(p.name)) = LOWER(TRIM(val->>'product_name')) AND p.is_active = true;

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
            p_customer_id, v_bill_id, 'debit_sale', v_final_total, NULL, p_bill_date, v_user_id, 'Udhaar bill: ' || v_new_bill_number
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

DROP FUNCTION IF EXISTS public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT, BOOLEAN, TEXT, TEXT, NUMERIC);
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
    p_idempotency_key TEXT DEFAULT NULL,
    p_new_final_amount NUMERIC DEFAULT NULL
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
    v_new_subtotal NUMERIC(12, 2) := 0.00;
    v_new_total NUMERIC(12, 2);
    v_new_adjustment NUMERIC(12, 2);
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

    IF COALESCE(p_allow_negative_override, false) AND is_sales_operator() THEN
        RAISE EXCEPTION 'Access denied: Sales Operators cannot override insufficient stock.';
    END IF;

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
        v_new_subtotal := v_new_subtotal + v_item_total;
    END LOOP;

    IF v_new_subtotal <= 0 THEN
        RAISE EXCEPTION 'Validation error: Bill subtotal must be strictly greater than zero.';
    END IF;

    v_new_total := CASE
        WHEN p_new_final_amount IS NULL THEN v_new_subtotal
        ELSE ROUND(p_new_final_amount, 2)
    END;

    IF v_new_total <= 0 THEN
        RAISE EXCEPTION 'Validation error: Final bill amount must be strictly greater than zero.';
    END IF;

    v_new_adjustment := ROUND(v_new_total - v_new_subtotal, 2);

    IF is_sales_operator() AND v_new_adjustment <> 0 THEN
        RAISE EXCEPTION 'Access denied: Sales Operators cannot manually adjust the final bill amount.';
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

    -- Auto-save manually typed unlinked items matching partial active index
    FOR v_item IN
        SELECT DISTINCT TRIM(val->>'product_name') AS p_name, TRIM(val->>'unit') AS p_unit
        FROM jsonb_array_elements(p_new_items) AS val
        WHERE NULLIF(TRIM(val->>'product_id'), '') IS NULL
    LOOP
        IF NULLIF(v_item.p_name, '') IS NOT NULL THEN
            INSERT INTO public.products (name, default_unit)
            VALUES (v_item.p_name, COALESCE(NULLIF(v_item.p_unit, ''), 'Piece'))
            ON CONFLICT (LOWER(TRIM(name))) WHERE is_active = true DO NOTHING;
        END IF;
    END LOOP;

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
                WHERE LOWER(TRIM(p2.name)) = LOWER(TRIM(bi.product_name)) AND p2.is_active = true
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
                WHERE LOWER(TRIM(p2.name)) = LOWER(TRIM(t.val->>'product_name')) AND p2.is_active = true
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

        v_delta := ROUND(v_rec.old_qty - v_rec.new_qty, 3);
        v_new_stock := ROUND(v_rec.available_stock + v_delta, 3);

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
        subtotal_amount = v_new_subtotal,
        adjustment_amount = v_new_adjustment,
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
    LEFT JOIN public.products p ON LOWER(TRIM(p.name)) = LOWER(TRIM(val->>'product_name')) AND p.is_active = true;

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
            'bill', jsonb_build_object(
                'bill_date', p_new_bill_date,
                'customer_id', p_new_customer_id,
                'payment_mode', p_new_payment_mode,
                'subtotal_amount', v_new_subtotal,
                'adjustment_amount', v_new_adjustment,
                'total_amount', v_new_total,
                'notes', p_new_notes
            ),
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

-- ----------------------------------------------------------------------------
-- 6. LEAST-PRIVILEGE GRANTS & REVOKE STATEMENTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.guard_product_hierarchy_integrity() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.compose_variant_display_name(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_pos_lookup_products(TEXT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_pos_get_hierarchy() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_get_products_with_stats() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_get_hierarchy_catalog() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_create_product_hierarchy(UUID, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_save_main_product(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_save_sub_product(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_save_variant(UUID, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_delete_variant(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_delete_sub_product(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_delete_main_product(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB, BOOLEAN, TEXT, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT, BOOLEAN, TEXT, TEXT, NUMERIC) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.compose_variant_display_name(TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_pos_lookup_products(TEXT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_pos_get_hierarchy() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_get_products_with_stats() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_get_hierarchy_catalog() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_create_product_hierarchy(UUID, TEXT, TEXT, JSONB, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_save_main_product(UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_save_sub_product(UUID, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_save_variant(UUID, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_delete_variant(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_delete_sub_product(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_delete_main_product(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB, BOOLEAN, TEXT, TEXT, NUMERIC) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT, BOOLEAN, TEXT, TEXT, NUMERIC) TO authenticated, service_role;
