-- ============================================================================
-- FLEXIBLE CATEGORY -> OPTIONAL SUB-CATEGORY -> PRODUCT MANAGEMENT SYSTEM
-- Migration: 20261231200000_category_optional_subcategory_products.sql
-- Guarantees:
--   * Preserves all existing public.products, bills, bill_items, and
--     inventory_movements records without destructive product/transaction drops
--   * Supports Categories with Sub-Categories, Categories with Direct Products,
--     and Categories containing both simultaneously
--   * Enforces Admin & Partner write permissions and Sales Operator isolation
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CATEGORIES & SUB-CATEGORIES TABLES + RLS + LEAST-PRIVILEGE GRANTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL CHECK (NULLIF(TRIM(name), '') IS NOT NULL),
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_lower_trimmed_name
    ON public.categories (LOWER(TRIM(name)))
    WHERE is_active = true;

CREATE TABLE IF NOT EXISTS public.sub_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
    name TEXT NOT NULL CHECK (NULLIF(TRIM(name), '') IS NOT NULL),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_sub_categories_id_category UNIQUE (id, category_id)
);

CREATE INDEX IF NOT EXISTS idx_sub_categories_category_id
    ON public.sub_categories (category_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sub_categories_parent_lower_name
    ON public.sub_categories (category_id, LOWER(TRIM(name)))
    WHERE is_active = true;

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sub_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "categories_select_staff" ON public.categories;
CREATE POLICY "categories_select_staff"
    ON public.categories FOR SELECT TO authenticated
    USING (is_admin_or_partner());

DROP POLICY IF EXISTS "categories_insert_staff" ON public.categories;
CREATE POLICY "categories_insert_staff"
    ON public.categories FOR INSERT TO authenticated
    WITH CHECK (is_admin_or_partner());

DROP POLICY IF EXISTS "categories_update_staff" ON public.categories;
CREATE POLICY "categories_update_staff"
    ON public.categories FOR UPDATE TO authenticated
    USING (is_admin_or_partner())
    WITH CHECK (is_admin_or_partner());

DROP POLICY IF EXISTS "categories_delete_blocked" ON public.categories;
CREATE POLICY "categories_delete_blocked"
    ON public.categories FOR DELETE TO authenticated
    USING (false);

DROP POLICY IF EXISTS "sub_categories_select_staff" ON public.sub_categories;
CREATE POLICY "sub_categories_select_staff"
    ON public.sub_categories FOR SELECT TO authenticated
    USING (is_admin_or_partner());

DROP POLICY IF EXISTS "sub_categories_insert_staff" ON public.sub_categories;
CREATE POLICY "sub_categories_insert_staff"
    ON public.sub_categories FOR INSERT TO authenticated
    WITH CHECK (is_admin_or_partner());

DROP POLICY IF EXISTS "sub_categories_update_staff" ON public.sub_categories;
CREATE POLICY "sub_categories_update_staff"
    ON public.sub_categories FOR UPDATE TO authenticated
    USING (is_admin_or_partner())
    WITH CHECK (is_admin_or_partner());

DROP POLICY IF EXISTS "sub_categories_delete_blocked" ON public.sub_categories;
CREATE POLICY "sub_categories_delete_blocked"
    ON public.sub_categories FOR DELETE TO authenticated
    USING (false);

REVOKE ALL ON TABLE public.categories FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.sub_categories FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.categories TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.sub_categories TO authenticated;
GRANT ALL ON TABLE public.categories TO service_role;
GRANT ALL ON TABLE public.sub_categories TO service_role;

-- ----------------------------------------------------------------------------
-- 2. ADAPT public.products WITH category_id & NULLABLE sub_category_id
--    AND SAFELY REMOVE EMPTY MAIN/SUB PRODUCT LEGACY OBJECTS
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES public.categories(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS sub_category_id UUID REFERENCES public.sub_categories(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS sku TEXT;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.products'::regclass
          AND conname = 'check_products_category_sub_pair'
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT check_products_category_sub_pair CHECK (
                sub_category_id IS NULL OR category_id IS NOT NULL
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.products'::regclass
          AND conname = 'products_sub_category_category_fkey'
    ) THEN
        ALTER TABLE public.products
            ADD CONSTRAINT products_sub_category_category_fkey
            FOREIGN KEY (sub_category_id, category_id)
            REFERENCES public.sub_categories (id, category_id)
            ON DELETE RESTRICT;
    END IF;
END $$;

-- Drop mandatory 3-level hierarchy constraints/indexes
ALTER TABLE public.products
    DROP CONSTRAINT IF EXISTS check_products_hierarchy_pair,
    DROP CONSTRAINT IF EXISTS products_main_product_id_fkey,
    DROP CONSTRAINT IF EXISTS products_sub_product_id_fkey;

DROP INDEX IF EXISTS public.idx_products_lower_trimmed_name;
DROP INDEX IF EXISTS public.idx_products_main_product_id;
DROP INDEX IF EXISTS public.idx_products_sub_product_id;
DROP INDEX IF EXISTS public.idx_products_sub_lower_size;

-- Preserve any data created in main_products / sub_products by migrating it into
-- categories / sub_categories (retaining UUIDs), then remove legacy columns/tables.
DO $$
BEGIN
    IF to_regclass('public.main_products') IS NOT NULL THEN
        INSERT INTO public.categories (id, name, description, is_active, created_at, updated_at)
        SELECT mp.id, mp.name, mp.description, mp.is_active, mp.created_at, mp.updated_at
        FROM public.main_products mp
        ON CONFLICT (id) DO NOTHING;
    END IF;

    IF to_regclass('public.sub_products') IS NOT NULL THEN
        INSERT INTO public.sub_categories (id, category_id, name, is_active, created_at, updated_at)
        SELECT sp.id, sp.main_product_id, sp.name, sp.is_active, sp.created_at, sp.updated_at
        FROM public.sub_products sp
        WHERE EXISTS (SELECT 1 FROM public.categories c WHERE c.id = sp.main_product_id)
        ON CONFLICT (id) DO NOTHING;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'main_product_id'
    ) THEN
        UPDATE public.products p
        SET category_id = COALESCE(p.category_id, p.main_product_id),
            sub_category_id = COALESCE(p.sub_category_id, p.sub_product_id)
        WHERE p.main_product_id IS NOT NULL OR p.sub_product_id IS NOT NULL;
    END IF;

    ALTER TABLE public.products
        DROP COLUMN IF EXISTS main_product_id,
        DROP COLUMN IF EXISTS sub_product_id,
        DROP COLUMN IF EXISTS variant_size;

    DROP TABLE IF EXISTS public.sub_products;
    DROP TABLE IF EXISTS public.main_products;
END $$;

-- Backfill SKUs for any existing rows missing one
UPDATE public.products
SET sku = COALESCE(
    NULLIF(TRIM(sku), ''),
    NULLIF(TRIM(barcode), ''),
    'SKU-' || UPPER(SUBSTRING(REPLACE(id::TEXT, '-', ''), 1, 8))
)
WHERE NULLIF(TRIM(sku), '') IS NULL;

-- Partial unique indexes supporting shared leaf product names across categories/sub-categories
CREATE INDEX IF NOT EXISTS idx_products_category_id
    ON public.products (category_id)
    WHERE category_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_sub_category_id
    ON public.products (sub_category_id)
    WHERE sub_category_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_uncategorized_lower_name
    ON public.products (LOWER(TRIM(name)))
    WHERE is_active = true AND category_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_category_direct_lower_name
    ON public.products (category_id, LOWER(TRIM(name)))
    WHERE is_active = true AND category_id IS NOT NULL AND sub_category_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_subcategory_lower_name
    ON public.products (sub_category_id, LOWER(TRIM(name)))
    WHERE is_active = true AND sub_category_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_lower_trimmed_sku
    ON public.products (LOWER(TRIM(sku)))
    WHERE is_active = true AND NULLIF(TRIM(sku), '') IS NOT NULL;

-- Drop obsolete 3-level Main/Sub Product RPCs
DROP FUNCTION IF EXISTS public.rpc_pos_get_hierarchy();
DROP FUNCTION IF EXISTS public.rpc_inventory_get_hierarchy_catalog();
DROP FUNCTION IF EXISTS public.rpc_inventory_create_product_hierarchy(UUID, TEXT, TEXT, JSONB, TEXT);
DROP FUNCTION IF EXISTS public.rpc_inventory_save_main_product(UUID, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.rpc_inventory_save_sub_product(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS public.rpc_inventory_save_variant(UUID, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.rpc_inventory_delete_variant(UUID);
DROP FUNCTION IF EXISTS public.rpc_inventory_delete_sub_product(UUID);
DROP FUNCTION IF EXISTS public.rpc_inventory_delete_main_product(UUID);
DROP FUNCTION IF EXISTS public.compose_variant_display_name(TEXT, TEXT, TEXT);

-- Cross-table category/sub-category & active-parent integrity trigger
CREATE OR REPLACE FUNCTION public.guard_product_hierarchy_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cat_active BOOLEAN;
    v_sub RECORD;
BEGIN
    IF NULLIF(TRIM(COALESCE(NEW.name, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Validation error: Product name cannot be empty.';
    END IF;

    IF NEW.sub_category_id IS NOT NULL AND NEW.category_id IS NULL THEN
        RAISE EXCEPTION 'Integrity error: category_id is required whenever sub_category_id is set.';
    END IF;

    IF NEW.category_id IS NOT NULL THEN
        SELECT is_active INTO v_cat_active
        FROM public.categories
        WHERE id = NEW.category_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Integrity error: Category ID % does not exist.', NEW.category_id;
        END IF;

        IF NEW.is_active = true AND v_cat_active IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'Integrity error: Active product cannot belong to an archived category.';
        END IF;
    END IF;

    IF NEW.sub_category_id IS NOT NULL THEN
        SELECT id, category_id, is_active INTO v_sub
        FROM public.sub_categories
        WHERE id = NEW.sub_category_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Integrity error: Sub-category ID % does not exist.', NEW.sub_category_id;
        END IF;

        IF NEW.category_id IS DISTINCT FROM v_sub.category_id THEN
            RAISE EXCEPTION 'Integrity error: Sub-category does not belong to the specified category.';
        END IF;

        IF NEW.is_active = true AND v_sub.is_active IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'Integrity error: Active product cannot belong to an archived sub-category.';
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

-- ----------------------------------------------------------------------------
-- 3. POS & INVENTORY CATALOG RPCs (STRICT ROLE SEPARATION)
-- ----------------------------------------------------------------------------

-- 3.1 POS Autocomplete / Lookup (all active roles; NEVER returns purchase_price)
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
    category_id UUID,
    category_name TEXT,
    sub_category_id UUID,
    sub_category_name TEXT,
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
        p.category_id,
        c.name AS category_name,
        p.sub_category_id,
        sc.name AS sub_category_name,
        p.sku
    FROM public.products p
    LEFT JOIN public.categories c ON c.id = p.category_id AND c.is_active = true
    LEFT JOIN public.sub_categories sc ON sc.id = p.sub_category_id AND sc.is_active = true
    WHERE p.is_active = true
      AND (p.category_id IS NULL OR c.id IS NOT NULL)
      AND (p.sub_category_id IS NULL OR sc.id IS NOT NULL)
      AND (
          v_clean_query = ''
          OR p.name ILIKE ('%' || v_clean_query || '%')
          OR COALESCE(c.name, '') ILIKE ('%' || v_clean_query || '%')
          OR COALESCE(sc.name, '') ILIKE ('%' || v_clean_query || '%')
          OR COALESCE(p.sku, '') ILIKE ('%' || v_clean_query || '%')
          OR COALESCE(p.barcode, '') ILIKE ('%' || v_clean_query || '%')
      )
    ORDER BY COALESCE(c.name, 'Uncategorized') ASC, COALESCE(sc.name, '') ASC, p.name ASC
    LIMIT v_limit;
END;
$$;

-- 3.2 Full POS Category -> Optional Sub-Category -> Product Browser RPC
--     (All active roles including Sales Operator; NEVER returns purchase_price or stock_value)
CREATE OR REPLACE FUNCTION public.rpc_pos_get_category_catalog()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_categories JSONB;
    v_sub_categories JSONB;
    v_products JSONB;
BEGIN
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', c.id,
            'name', c.name,
            'description', c.description,
            'is_active', c.is_active
        )
        ORDER BY c.name ASC
    ), '[]'::jsonb)
    INTO v_categories
    FROM public.categories c
    WHERE c.is_active = true;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', sc.id,
            'category_id', sc.category_id,
            'name', sc.name,
            'is_active', sc.is_active
        )
        ORDER BY sc.name ASC
    ), '[]'::jsonb)
    INTO v_sub_categories
    FROM public.sub_categories sc
    INNER JOIN public.categories c ON c.id = sc.category_id AND c.is_active = true
    WHERE sc.is_active = true;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', p.id,
            'name', p.name,
            'default_unit', p.default_unit,
            'available_stock', p.available_stock,
            'selling_price', p.selling_price,
            'category_id', p.category_id,
            'category_name', c.name,
            'sub_category_id', p.sub_category_id,
            'sub_category_name', sc.name,
            'sku', p.sku
        )
        ORDER BY COALESCE(c.name, 'Uncategorized') ASC, COALESCE(sc.name, '') ASC, p.name ASC
    ), '[]'::jsonb)
    INTO v_products
    FROM public.products p
    LEFT JOIN public.categories c ON c.id = p.category_id AND c.is_active = true
    LEFT JOIN public.sub_categories sc ON sc.id = p.sub_category_id AND sc.is_active = true
    WHERE p.is_active = true
      AND (p.category_id IS NULL OR c.id IS NOT NULL)
      AND (p.sub_category_id IS NULL OR sc.id IS NOT NULL);

    RETURN jsonb_build_object(
        'categories', v_categories,
        'sub_categories', v_sub_categories,
        'products', v_products
    );
END;
$$;

-- 3.3 Authoritative Inventory Stats RPC (Admin & Partner ONLY)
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
    category_id UUID,
    category_name TEXT,
    sub_category_id UUID,
    sub_category_name TEXT,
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
        p.category_id,
        c.name AS category_name,
        p.sub_category_id,
        sc.name AS sub_category_name,
        p.sku
    FROM public.products p
    LEFT JOIN movement_agg ma ON ma.product_id = p.id
    LEFT JOIN public.categories c ON c.id = p.category_id AND c.is_active = true
    LEFT JOIN public.sub_categories sc ON sc.id = p.sub_category_id AND sc.is_active = true
    WHERE p.is_active = true
    ORDER BY COALESCE(c.name, 'Uncategorized') ASC, COALESCE(sc.name, '') ASC, p.name ASC;
END;
$$;

-- 3.4 Authoritative Inventory Category Catalog RPC (Admin & Partner ONLY; includes empty parents)
CREATE OR REPLACE FUNCTION public.rpc_inventory_get_category_catalog()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_categories JSONB;
    v_sub_categories JSONB;
    v_products JSONB;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Inventory & pricing catalog is restricted to Administrators and Partners.';
    END IF;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', c.id,
            'name', c.name,
            'description', c.description,
            'is_active', c.is_active,
            'created_at', c.created_at,
            'updated_at', c.updated_at
        )
        ORDER BY c.name ASC
    ), '[]'::jsonb)
    INTO v_categories
    FROM public.categories c
    WHERE c.is_active = true;

    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'id', sc.id,
            'category_id', sc.category_id,
            'name', sc.name,
            'is_active', sc.is_active,
            'created_at', sc.created_at,
            'updated_at', sc.updated_at
        )
        ORDER BY sc.name ASC
    ), '[]'::jsonb)
    INTO v_sub_categories
    FROM public.sub_categories sc
    INNER JOIN public.categories c ON c.id = sc.category_id AND c.is_active = true
    WHERE sc.is_active = true;

    SELECT COALESCE(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
    INTO v_products
    FROM public.rpc_inventory_get_products_with_stats() r;

    RETURN jsonb_build_object(
        'categories', v_categories,
        'sub_categories', v_sub_categories,
        'products', v_products
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. CATEGORY / SUB-CATEGORY / PRODUCT MANAGEMENT & INVENTORY RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.rpc_inventory_save_category(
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
    v_clean_desc TEXT;
    v_id UUID;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Managing categories is restricted to Administrators and Partners.';
    END IF;

    v_clean_name := TRIM(COALESCE(p_name, ''));
    v_clean_desc := NULLIF(TRIM(p_description), '');
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Validation error: Category name is required.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.categories
        WHERE is_active = true
          AND LOWER(TRIM(name)) = LOWER(v_clean_name)
          AND (p_id IS NULL OR id <> p_id)
    ) THEN
        RAISE EXCEPTION 'Duplicate category: "%" already exists.', v_clean_name;
    END IF;

    IF p_id IS NULL THEN
        INSERT INTO public.categories (name, description, is_active)
        VALUES (v_clean_name, v_clean_desc, true)
        RETURNING id INTO v_id;
    ELSE
        UPDATE public.categories
        SET name = v_clean_name,
            description = v_clean_desc,
            updated_at = NOW()
        WHERE id = p_id AND is_active = true
        RETURNING id INTO v_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Not found: Active category ID % does not exist.', p_id;
        END IF;
    END IF;

    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_inventory_save_sub_category(
    p_id UUID DEFAULT NULL,
    p_category_id UUID DEFAULT NULL,
    p_name TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clean_name TEXT;
    v_target_cat_id UUID;
    v_id UUID;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Managing sub-categories is restricted to Administrators and Partners.';
    END IF;

    v_clean_name := TRIM(COALESCE(p_name, ''));
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Validation error: Sub-category name is required.';
    END IF;

    IF p_id IS NULL THEN
        IF p_category_id IS NULL THEN
            RAISE EXCEPTION 'Validation error: Category is required to add a sub-category.';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.categories WHERE id = p_category_id AND is_active = true) THEN
            RAISE EXCEPTION 'Not found: Active category ID % does not exist.', p_category_id;
        END IF;
        v_target_cat_id := p_category_id;

        IF EXISTS (
            SELECT 1 FROM public.sub_categories
            WHERE category_id = v_target_cat_id
              AND is_active = true
              AND LOWER(TRIM(name)) = LOWER(v_clean_name)
        ) THEN
            RAISE EXCEPTION 'Duplicate sub-category: "%" already exists in this category.', v_clean_name;
        END IF;

        INSERT INTO public.sub_categories (category_id, name, is_active)
        VALUES (v_target_cat_id, v_clean_name, true)
        RETURNING id INTO v_id;
    ELSE
        SELECT category_id INTO v_target_cat_id
        FROM public.sub_categories
        WHERE id = p_id AND is_active = true
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Not found: Active sub-category ID % does not exist.', p_id;
        END IF;

        IF p_category_id IS NOT NULL AND p_category_id IS DISTINCT FROM v_target_cat_id THEN
            RAISE EXCEPTION 'Validation error: Reassigning a sub-category to a different category is not allowed.';
        END IF;

        IF EXISTS (
            SELECT 1 FROM public.sub_categories
            WHERE category_id = v_target_cat_id
              AND is_active = true
              AND LOWER(TRIM(name)) = LOWER(v_clean_name)
              AND id <> p_id
        ) THEN
            RAISE EXCEPTION 'Duplicate sub-category: "%" already exists in this category.', v_clean_name;
        END IF;

        UPDATE public.sub_categories
        SET name = v_clean_name,
            updated_at = NOW()
        WHERE id = p_id
        RETURNING id INTO v_id;
    END IF;

    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_inventory_save_category_product(
    p_id UUID DEFAULT NULL,
    p_name TEXT DEFAULT NULL,
    p_category_id UUID DEFAULT NULL,
    p_sub_category_id UUID DEFAULT NULL,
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
    v_clean_key TEXT;
    v_existing_id UUID;
    v_clean_name TEXT;
    v_clean_sku TEXT;
    v_clean_unit TEXT;
    v_opening NUMERIC(12, 3);
    v_min_alert NUMERIC(12, 3);
    v_sub RECORD;
    v_prod_id UUID;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Managing products is restricted to Administrators and Partners.';
    END IF;

    v_clean_key := NULLIF(TRIM(p_idempotency_key), '');
    IF p_id IS NULL AND v_clean_key IS NOT NULL THEN
        INSERT INTO public.inventory_idempotency_keys (idempotency_key, operation, actor_id)
        VALUES (v_clean_key, 'save_category_product', v_user_id)
        ON CONFLICT (idempotency_key) DO NOTHING;

        IF NOT FOUND THEN
            SELECT resource_id INTO v_existing_id
            FROM public.inventory_idempotency_keys
            WHERE idempotency_key = v_clean_key
              AND operation = 'save_category_product'
              AND actor_id = v_user_id;
            IF v_existing_id IS NOT NULL THEN
                RETURN v_existing_id;
            END IF;
            RAISE EXCEPTION 'Duplicate product creation request detected while original request is still running.';
        END IF;
    END IF;

    v_clean_name := TRIM(COALESCE(p_name, ''));
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Validation error: Product name is required.';
    END IF;

    IF p_sub_category_id IS NOT NULL AND p_category_id IS NULL THEN
        RAISE EXCEPTION 'Validation error: Category is required when a sub-category is selected.';
    END IF;

    IF p_category_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.categories WHERE id = p_category_id AND is_active = true) THEN
            RAISE EXCEPTION 'Not found: Selected category does not exist or is archived.';
        END IF;
    END IF;

    IF p_sub_category_id IS NOT NULL THEN
        SELECT id, category_id, is_active INTO v_sub
        FROM public.sub_categories
        WHERE id = p_sub_category_id AND is_active = true;

        IF NOT FOUND OR v_sub.category_id IS DISTINCT FROM p_category_id THEN
            RAISE EXCEPTION 'Integrity error: Selected sub-category does not belong to the selected category.';
        END IF;
    END IF;

    v_clean_unit := COALESCE(NULLIF(TRIM(p_default_unit), ''), 'Piece');
    v_clean_sku := NULLIF(TRIM(p_sku), '');
    IF v_clean_sku IS NULL THEN
        RAISE EXCEPTION 'Validation error: SKU / product code is required.';
    END IF;

    v_min_alert := ROUND(GREATEST(COALESCE(p_min_stock_alert, 0), 0), 3);
    v_opening := ROUND(COALESCE(p_opening_stock, 0), 3);

    IF p_purchase_price IS NOT NULL AND p_purchase_price < 0 THEN
        RAISE EXCEPTION 'Validation error: Purchase price cannot be negative.';
    END IF;
    IF p_selling_price IS NOT NULL AND p_selling_price < 0 THEN
        RAISE EXCEPTION 'Validation error: Selling price cannot be negative.';
    END IF;
    IF p_id IS NULL AND v_opening < 0 THEN
        RAISE EXCEPTION 'Validation error: Opening stock cannot be negative.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.products
        WHERE is_active = true
          AND NULLIF(TRIM(sku), '') IS NOT NULL
          AND LOWER(TRIM(sku)) = LOWER(v_clean_sku)
          AND (p_id IS NULL OR id <> p_id)
    ) THEN
        RAISE EXCEPTION 'Duplicate SKU: Product code "%" already exists.', v_clean_sku;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.products
        WHERE is_active = true
          AND LOWER(TRIM(name)) = LOWER(v_clean_name)
          AND category_id IS NOT DISTINCT FROM p_category_id
          AND sub_category_id IS NOT DISTINCT FROM p_sub_category_id
          AND (p_id IS NULL OR id <> p_id)
    ) THEN
        RAISE EXCEPTION 'Duplicate product: "%" already exists in this location.', v_clean_name;
    END IF;

    IF p_id IS NULL THEN
        PERFORM set_config('app.stock_rpc_active', '1', true);

        INSERT INTO public.products (
            name, category_id, sub_category_id, sku, barcode,
            default_unit, available_stock, min_stock_alert,
            purchase_price, selling_price, is_active
        ) VALUES (
            v_clean_name, p_category_id, p_sub_category_id, v_clean_sku, v_clean_sku,
            v_clean_unit, v_opening, v_min_alert,
            CASE WHEN p_purchase_price IS NOT NULL THEN ROUND(p_purchase_price, 2) ELSE NULL END,
            CASE WHEN p_selling_price IS NOT NULL THEN ROUND(p_selling_price, 2) ELSE NULL END,
            true
        ) RETURNING id INTO v_prod_id;

        IF v_opening > 0 THEN
            INSERT INTO public.inventory_movements (
                product_id, movement_type, quantity_added, quantity_deducted,
                previous_stock, new_stock, unit, purchase_price, supplier_name,
                movement_date, performed_by, reason_notes
            ) VALUES (
                v_prod_id, 'stock_in', v_opening, 0,
                0, v_opening, v_clean_unit,
                CASE WHEN p_purchase_price IS NOT NULL THEN ROUND(p_purchase_price, 2) ELSE NULL END,
                NULLIF(TRIM(p_supplier_name), ''),
                public.current_ist_date(),
                v_user_id,
                COALESCE(NULLIF(TRIM(p_notes), ''), 'Opening stock added on product creation')
            );
        END IF;

        IF v_clean_key IS NOT NULL THEN
            UPDATE public.inventory_idempotency_keys
            SET resource_id = v_prod_id
            WHERE idempotency_key = v_clean_key;
        END IF;
    ELSE
        UPDATE public.products
        SET name = v_clean_name,
            category_id = p_category_id,
            sub_category_id = p_sub_category_id,
            sku = v_clean_sku,
            barcode = v_clean_sku,
            default_unit = v_clean_unit,
            min_stock_alert = v_min_alert,
            purchase_price = CASE WHEN p_purchase_price IS NOT NULL THEN ROUND(p_purchase_price, 2) ELSE NULL END,
            selling_price = CASE WHEN p_selling_price IS NOT NULL THEN ROUND(p_selling_price, 2) ELSE NULL END,
            updated_at = NOW()
        WHERE id = p_id AND is_active = true
        RETURNING id INTO v_prod_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Not found: Active product ID % does not exist.', p_id;
        END IF;
    END IF;

    RETURN v_prod_id;
END;
$$;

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
    v_sku TEXT;
BEGIN
    v_sku := COALESCE(
        NULLIF(TRIM(p_barcode), ''),
        'SKU-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', ''), 1, 8))
    );

    RETURN public.rpc_inventory_save_category_product(
        p_id => NULL,
        p_name => p_name,
        p_category_id => NULL,
        p_sub_category_id => NULL,
        p_sku => v_sku,
        p_default_unit => p_default_unit,
        p_min_stock_alert => p_min_stock_alert,
        p_purchase_price => p_purchase_price,
        p_selling_price => p_selling_price,
        p_opening_stock => p_opening_stock,
        p_supplier_name => p_supplier_name,
        p_notes => p_notes,
        p_idempotency_key => p_idempotency_key
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_inventory_delete_product(
    p_product_id UUID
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

    IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = p_product_id AND is_active = true) THEN
        RAISE EXCEPTION 'Not found: Product ID % does not exist or is already removed.', p_product_id;
    END IF;

    SELECT (
        EXISTS (SELECT 1 FROM public.bill_items WHERE product_id = p_product_id)
        OR EXISTS (SELECT 1 FROM public.inventory_movements WHERE product_id = p_product_id)
    ) INTO v_has_history;

    IF v_has_history THEN
        UPDATE public.products
        SET is_active = false,
            updated_at = NOW()
        WHERE id = p_product_id;

        RETURN jsonb_build_object('action', 'archived', 'id', p_product_id);
    ELSE
        DELETE FROM public.products WHERE id = p_product_id;
        RETURN jsonb_build_object('action', 'deleted', 'id', p_product_id);
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_inventory_delete_sub_category(
    p_sub_category_id UUID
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
        RAISE EXCEPTION 'Access denied: Deleting sub-categories is restricted to Administrators and Partners.';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.sub_categories WHERE id = p_sub_category_id AND is_active = true) THEN
        RAISE EXCEPTION 'Not found: Sub-category does not exist or is already removed.';
    END IF;

    FOR v_rec IN
        SELECT id FROM public.products
        WHERE sub_category_id = p_sub_category_id AND is_active = true
    LOOP
        v_res := public.rpc_inventory_delete_product(v_rec.id);
        IF (v_res->>'action') = 'archived' THEN
            v_archived := v_archived + 1;
        ELSE
            v_deleted := v_deleted + 1;
        END IF;
    END LOOP;

    SELECT COUNT(*) INTO v_remaining FROM public.products WHERE sub_category_id = p_sub_category_id;

    IF v_remaining = 0 THEN
        DELETE FROM public.sub_categories WHERE id = p_sub_category_id;
        RETURN jsonb_build_object('action', 'deleted', 'products_deleted', v_deleted, 'products_archived', v_archived);
    ELSE
        UPDATE public.sub_categories SET is_active = false, updated_at = NOW() WHERE id = p_sub_category_id;
        RETURN jsonb_build_object('action', 'archived', 'products_deleted', v_deleted, 'products_archived', v_archived);
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_inventory_delete_category(
    p_category_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sub RECORD;
    v_prod RECORD;
    v_remaining_subs INT;
    v_remaining_prods INT;
BEGIN
    IF NOT is_admin_or_partner() THEN
        RAISE EXCEPTION 'Access denied: Deleting categories is restricted to Administrators and Partners.';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.categories WHERE id = p_category_id AND is_active = true) THEN
        RAISE EXCEPTION 'Not found: Category does not exist or is already removed.';
    END IF;

    FOR v_sub IN
        SELECT id FROM public.sub_categories
        WHERE category_id = p_category_id AND is_active = true
    LOOP
        PERFORM public.rpc_inventory_delete_sub_category(v_sub.id);
    END LOOP;

    FOR v_prod IN
        SELECT id FROM public.products
        WHERE category_id = p_category_id
          AND sub_category_id IS NULL
          AND is_active = true
    LOOP
        PERFORM public.rpc_inventory_delete_product(v_prod.id);
    END LOOP;

    SELECT COUNT(*) INTO v_remaining_subs FROM public.sub_categories WHERE category_id = p_category_id;
    SELECT COUNT(*) INTO v_remaining_prods FROM public.products WHERE category_id = p_category_id;

    IF v_remaining_subs = 0 AND v_remaining_prods = 0 THEN
        DELETE FROM public.categories WHERE id = p_category_id;
        RETURN jsonb_build_object('action', 'deleted', 'id', p_category_id);
    ELSE
        UPDATE public.categories SET is_active = false, updated_at = NOW() WHERE id = p_category_id;
        RETURN jsonb_build_object('action', 'archived', 'id', p_category_id);
    END IF;
END;
$$;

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

    IF v_prod.is_active IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Validation error: Cannot record stock inward for archived product "%".', v_prod.name;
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
        product_id, movement_type, quantity_added, quantity_deducted,
        previous_stock, new_stock, unit, purchase_price, supplier_name,
        movement_date, performed_by, reason_notes, idempotency_key
    ) VALUES (
        p_product_id, 'stock_in', v_qty, 0,
        v_prev_stock, v_new_stock, COALESCE(NULLIF(TRIM(v_prod.default_unit), ''), 'Piece'),
        p_purchase_price, NULLIF(TRIM(p_supplier_name), ''),
        v_move_date, v_user_id, COALESCE(NULLIF(TRIM(p_notes), ''), 'Stock inward recorded'), v_clean_key
    ) RETURNING id INTO v_movement_id;

    RETURN v_movement_id;
END;
$$;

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

    IF v_prod.is_active IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Validation error: Cannot adjust stock for archived product "%".', v_prod.name;
    END IF;

    v_prev_stock := COALESCE(v_prod.available_stock, 0);
    v_new_stock := ROUND(v_prev_stock + v_delta, 3);

    PERFORM set_config('app.stock_rpc_active', '1', true);

    UPDATE public.products
    SET available_stock = v_new_stock,
        updated_at = NOW()
    WHERE id = p_product_id;

    INSERT INTO public.inventory_movements (
        product_id, movement_type, quantity_added, quantity_deducted,
        previous_stock, new_stock, unit, movement_date, performed_by, reason_notes, idempotency_key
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
-- 5. COMPLETE REVISED rpc_create_bill, rpc_edit_bill & rpc_cancel_bill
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
    v_match_count INT;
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
            IF NOT EXISTS (
                SELECT 1
                FROM public.products p
                LEFT JOIN public.categories c ON c.id = p.category_id
                LEFT JOIN public.sub_categories sc ON sc.id = p.sub_category_id
                WHERE p.id = v_item.product_id
                  AND p.is_active = true
                  AND (p.category_id IS NULL OR c.is_active = true)
                  AND (p.sub_category_id IS NULL OR sc.is_active = true)
            ) THEN
                RAISE EXCEPTION 'Validation error: Selected product for "%" is inactive or not found.', v_item.product_name;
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

    -- Auto-save manually entered unlinked items while respecting Category/Sub-Category partial indexes
    FOR v_item IN
        SELECT DISTINCT
            TRIM(val->>'product_name') AS p_name,
            TRIM(val->>'unit') AS p_unit
        FROM jsonb_array_elements(p_items) AS val
        WHERE NULLIF(TRIM(val->>'product_id'), '') IS NULL
    LOOP
        IF NULLIF(v_item.p_name, '') IS NOT NULL THEN
            IF NOT EXISTS (
                SELECT 1 FROM public.products
                WHERE is_active = true AND category_id IS NULL AND LOWER(TRIM(name)) = LOWER(v_item.p_name)
            ) THEN
                SELECT COUNT(*) INTO v_match_count
                FROM public.products p
                LEFT JOIN public.categories c ON c.id = p.category_id
                LEFT JOIN public.sub_categories sc ON sc.id = p.sub_category_id
                WHERE p.is_active = true
                  AND LOWER(TRIM(p.name)) = LOWER(v_item.p_name)
                  AND (p.category_id IS NULL OR c.is_active = true)
                  AND (p.sub_category_id IS NULL OR sc.is_active = true);

                IF v_match_count <> 1 THEN
                    INSERT INTO public.products (name, default_unit)
                    VALUES (v_item.p_name, COALESCE(NULLIF(v_item.p_unit, ''), 'Piece'))
                    ON CONFLICT (LOWER(TRIM(name))) WHERE is_active = true AND category_id IS NULL DO NOTHING;
                END IF;
            END IF;
        END IF;
    END LOOP;

    CREATE TEMP TABLE IF NOT EXISTS _tmp_create_items (
        ordinality INT NOT NULL,
        resolved_product_id UUID,
        product_name TEXT NOT NULL,
        unit TEXT NOT NULL,
        quantity NUMERIC(12, 3) NOT NULL,
        unit_price NUMERIC(12, 2) NOT NULL
    ) ON COMMIT DROP;
    TRUNCATE _tmp_create_items;

    INSERT INTO _tmp_create_items (ordinality, resolved_product_id, product_name, unit, quantity, unit_price)
    SELECT
        t.ordinality::INT,
        COALESCE(
            NULLIF(TRIM(t.val->>'product_id'), '')::UUID,
            (
                SELECT p2.id
                FROM public.products p2
                LEFT JOIN public.categories c2 ON c2.id = p2.category_id
                LEFT JOIN public.sub_categories sc2 ON sc2.id = p2.sub_category_id
                WHERE p2.is_active = true
                  AND LOWER(TRIM(p2.name)) = LOWER(TRIM(t.val->>'product_name'))
                  AND (p2.category_id IS NULL OR c2.is_active = true)
                  AND (p2.sub_category_id IS NULL OR sc2.is_active = true)
                  AND (
                      p2.category_id IS NULL
                      OR (
                          SELECT COUNT(*)
                          FROM public.products p3
                          WHERE p3.is_active = true
                            AND LOWER(TRIM(p3.name)) = LOWER(TRIM(t.val->>'product_name'))
                      ) = 1
                  )
                ORDER BY (p2.category_id IS NULL) DESC, p2.created_at ASC
                LIMIT 1
            )
        ) AS resolved_product_id,
        TRIM(t.val->>'product_name'),
        TRIM(t.val->>'unit'),
        (t.val->>'quantity')::NUMERIC,
        (t.val->>'unit_price')::NUMERIC
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS t(val, ordinality);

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
        ROUND(SUM(ci.quantity), 3) AS req_qty,
        p.available_stock
    FROM _tmp_create_items ci
    INNER JOIN public.products p ON p.id = ci.resolved_product_id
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
        ci.resolved_product_id,
        ci.product_name,
        ci.unit,
        ci.quantity,
        ci.unit_price,
        ROUND(ci.quantity * ci.unit_price, 2),
        ci.ordinality
    FROM _tmp_create_items ci
    ORDER BY ci.ordinality ASC;

    PERFORM set_config('app.stock_rpc_active', '1', true);

    FOR v_stock_rec IN SELECT * FROM _tmp_create_stock ORDER BY product_id ASC LOOP
        v_prev_stock := v_stock_rec.available_stock;
        v_new_stock := ROUND(v_prev_stock - v_stock_rec.req_qty, 3);

        UPDATE public.products
        SET available_stock = v_new_stock,
            updated_at = NOW()
        WHERE id = v_stock_rec.product_id;

        INSERT INTO public.inventory_movements (
            product_id, movement_type, quantity_added, quantity_deducted,
            previous_stock, new_stock, unit, movement_date, bill_id, bill_number,
            performed_by, reason_notes, is_override, override_reason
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
    v_match_count INT;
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

        IF v_item.product_id IS NOT NULL THEN
            IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = v_item.product_id) THEN
                RAISE EXCEPTION 'Validation error: Selected product for "%" does not exist.', v_item.product_name;
            END IF;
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

    FOR v_item IN
        SELECT DISTINCT TRIM(val->>'product_name') AS p_name, TRIM(val->>'unit') AS p_unit
        FROM jsonb_array_elements(p_new_items) AS val
        WHERE NULLIF(TRIM(val->>'product_id'), '') IS NULL
    LOOP
        IF NULLIF(v_item.p_name, '') IS NOT NULL THEN
            IF NOT EXISTS (
                SELECT 1 FROM public.products
                WHERE is_active = true AND category_id IS NULL AND LOWER(TRIM(name)) = LOWER(v_item.p_name)
            ) THEN
                SELECT COUNT(*) INTO v_match_count
                FROM public.products p
                LEFT JOIN public.categories c ON c.id = p.category_id
                LEFT JOIN public.sub_categories sc ON sc.id = p.sub_category_id
                WHERE p.is_active = true
                  AND LOWER(TRIM(p.name)) = LOWER(v_item.p_name)
                  AND (p.category_id IS NULL OR c.is_active = true)
                  AND (p.sub_category_id IS NULL OR sc.is_active = true);

                IF v_match_count <> 1 THEN
                    INSERT INTO public.products (name, default_unit)
                    VALUES (v_item.p_name, COALESCE(NULLIF(v_item.p_unit, ''), 'Piece'))
                    ON CONFLICT (LOWER(TRIM(name))) WHERE is_active = true AND category_id IS NULL DO NOTHING;
                END IF;
            END IF;
        END IF;
    END LOOP;

    CREATE TEMP TABLE IF NOT EXISTS _tmp_edit_new_items (
        ordinality INT NOT NULL,
        resolved_product_id UUID,
        product_name TEXT NOT NULL,
        unit TEXT NOT NULL,
        quantity NUMERIC(12, 3) NOT NULL,
        unit_price NUMERIC(12, 2) NOT NULL
    ) ON COMMIT DROP;
    TRUNCATE _tmp_edit_new_items;

    INSERT INTO _tmp_edit_new_items (ordinality, resolved_product_id, product_name, unit, quantity, unit_price)
    SELECT
        t.ordinality::INT,
        COALESCE(
            NULLIF(TRIM(t.val->>'product_id'), '')::UUID,
            (
                SELECT p2.id
                FROM public.products p2
                LEFT JOIN public.categories c2 ON c2.id = p2.category_id
                LEFT JOIN public.sub_categories sc2 ON sc2.id = p2.sub_category_id
                WHERE p2.is_active = true
                  AND LOWER(TRIM(p2.name)) = LOWER(TRIM(t.val->>'product_name'))
                  AND (p2.category_id IS NULL OR c2.is_active = true)
                  AND (p2.sub_category_id IS NULL OR sc2.is_active = true)
                  AND (
                      p2.category_id IS NULL
                      OR (
                          SELECT COUNT(*)
                          FROM public.products p3
                          WHERE p3.is_active = true
                            AND LOWER(TRIM(p3.name)) = LOWER(TRIM(t.val->>'product_name'))
                      ) = 1
                  )
                ORDER BY (p2.category_id IS NULL) DESC, p2.created_at ASC
                LIMIT 1
            )
        ) AS resolved_product_id,
        TRIM(t.val->>'product_name'),
        TRIM(t.val->>'unit'),
        (t.val->>'quantity')::NUMERIC,
        (t.val->>'unit_price')::NUMERIC
    FROM jsonb_array_elements(p_new_items) WITH ORDINALITY AS t(val, ordinality);

    CREATE TEMP TABLE IF NOT EXISTS _tmp_edit_stock (
        product_id UUID PRIMARY KEY,
        product_name TEXT,
        unit TEXT,
        old_qty NUMERIC(12, 3),
        new_qty NUMERIC(12, 3),
        current_stock NUMERIC(12, 3),
        is_active BOOLEAN
    ) ON COMMIT DROP;
    TRUNCATE _tmp_edit_stock;

    WITH old_agg AS (
        SELECT
            COALESCE(bi.product_id, (
                SELECT p2.id FROM public.products p2
                WHERE LOWER(TRIM(p2.name)) = LOWER(TRIM(bi.product_name))
                ORDER BY (p2.category_id IS NULL) DESC, p2.is_active DESC, p2.created_at ASC
                LIMIT 1
            )) AS product_id,
            ROUND(SUM(bi.quantity), 3) AS qty
        FROM public.bill_items bi
        WHERE bi.bill_id = p_bill_id
        GROUP BY 1
    ),
    new_agg AS (
        SELECT
            ni.resolved_product_id AS product_id,
            ROUND(SUM(ni.quantity), 3) AS qty
        FROM _tmp_edit_new_items ni
        GROUP BY 1
    )
    INSERT INTO _tmp_edit_stock (product_id, product_name, unit, old_qty, new_qty, current_stock, is_active)
    SELECT
        COALESCE(o.product_id, n.product_id) AS product_id,
        p.name,
        COALESCE(NULLIF(TRIM(p.default_unit), ''), 'Piece'),
        COALESCE(o.qty, 0),
        COALESCE(n.qty, 0),
        p.available_stock,
        (p.is_active AND COALESCE(c.is_active, true) AND COALESCE(sc.is_active, true)) AS is_active
    FROM old_agg o
    FULL OUTER JOIN new_agg n ON n.product_id = o.product_id
    INNER JOIN public.products p ON p.id = COALESCE(o.product_id, n.product_id)
    LEFT JOIN public.categories c ON c.id = p.category_id
    LEFT JOIN public.sub_categories sc ON sc.id = p.sub_category_id
    WHERE COALESCE(o.product_id, n.product_id) IS NOT NULL
    ORDER BY COALESCE(o.product_id, n.product_id) ASC;

    FOR v_rec IN
        SELECT * FROM _tmp_edit_stock
        WHERE new_qty > old_qty AND NOT is_active
    LOOP
        RAISE EXCEPTION 'Validation error: Cannot increase or add archived product "%" during bill edit.', v_rec.product_name;
    END LOOP;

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
        ni.resolved_product_id,
        ni.product_name,
        ni.unit,
        ni.quantity,
        ni.unit_price,
        ROUND(ni.quantity * ni.unit_price, 2),
        ni.ordinality
    FROM _tmp_edit_new_items ni
    ORDER BY ni.ordinality ASC;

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
                product_id, movement_type, quantity_added, quantity_deducted,
                previous_stock, new_stock, unit, movement_date, bill_id, bill_number,
                performed_by, reason_notes, is_override, override_reason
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

    PERFORM set_config('app.stock_rpc_active', '1', true);

    FOR v_restore IN
        WITH agg AS (
            SELECT
                COALESCE(bi.product_id, (
                    SELECT p2.id FROM public.products p2
                    WHERE LOWER(TRIM(p2.name)) = LOWER(TRIM(bi.product_name))
                    ORDER BY (p2.category_id IS NULL) DESC, p2.is_active DESC, p2.created_at ASC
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
            product_id, movement_type, quantity_added, quantity_deducted,
            previous_stock, new_stock, unit, movement_date, bill_id, bill_number,
            performed_by, reason_notes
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
            WHERE bill_id = p_bill_id
              AND entry_type = 'credit_reversal'
              AND notes LIKE 'Cancellation of %'
        ) THEN
            RAISE EXCEPTION 'Integrity error: A cancellation reversal entry already exists for this bill.';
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
-- 6. LEAST-PRIVILEGE GRANTS & REVOKE STATEMENTS
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.guard_product_hierarchy_integrity() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_pos_lookup_products(TEXT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_pos_get_category_catalog() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_get_products_with_stats() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_get_category_catalog() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_save_category(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_save_sub_category(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_save_category_product(UUID, TEXT, UUID, UUID, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_create_product(TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_delete_product(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_delete_sub_category(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_delete_category(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_stock_in(UUID, NUMERIC, NUMERIC, TEXT, DATE, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_adjust_stock(UUID, NUMERIC, TEXT, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB, BOOLEAN, TEXT, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT, BOOLEAN, TEXT, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_cancel_bill(UUID, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.rpc_pos_lookup_products(TEXT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_pos_get_category_catalog() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_get_products_with_stats() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_get_category_catalog() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_save_category(UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_save_sub_category(UUID, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_save_category_product(UUID, TEXT, UUID, UUID, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_create_product(TEXT, TEXT, TEXT, NUMERIC, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_delete_product(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_delete_sub_category(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_delete_category(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_stock_in(UUID, NUMERIC, NUMERIC, TEXT, DATE, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_adjust_stock(UUID, NUMERIC, TEXT, DATE, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB, BOOLEAN, TEXT, TEXT, NUMERIC) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT, BOOLEAN, TEXT, TEXT, NUMERIC) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_bill(UUID, TEXT) TO authenticated, service_role;
