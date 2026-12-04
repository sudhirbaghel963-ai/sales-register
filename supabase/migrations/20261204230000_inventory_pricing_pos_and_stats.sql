-- ============================================================================
-- INVENTORY PRICING IN POS LOOKUP & AUTHORITATIVE LEDGER STATS RPC
-- Migration: 20261204230000_inventory_pricing_pos_and_stats.sql
-- Changes:
--   1. Recreates rpc_pos_lookup_products(TEXT, INT) to return selling_price
--      alongside (id, name, default_unit, available_stock) so Sales Operators,
--      Partners, and Admins get automatic selling price fill in POS without
--      exposing purchase_price, supplier details, or movement history.
--   2. Adds rpc_inventory_get_products_with_stats() (Admin & Partner only) to
--      compute authoritative total_added, net total_sold (accounting for
--      sale_edit & sale_cancellation reversals), available_stock, and
--      stock_value directly from public.products and public.inventory_movements.
-- ============================================================================

-- 1. Update POS minimal product lookup to include selling_price ONLY (never purchase_price)
DROP FUNCTION IF EXISTS public.rpc_pos_lookup_products(TEXT, INT);
CREATE FUNCTION public.rpc_pos_lookup_products(
    p_query TEXT DEFAULT '',
    p_limit INT DEFAULT 50
)
RETURNS TABLE (
    id UUID,
    name TEXT,
    default_unit TEXT,
    available_stock NUMERIC(12, 3),
    selling_price NUMERIC(12, 2)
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
    SELECT p.id, p.name, p.default_unit, p.available_stock, p.selling_price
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

-- 2. Authoritative Products & Inventory Statistics RPC (Admin & Partner ONLY)
CREATE OR REPLACE FUNCTION public.rpc_inventory_get_products_with_stats()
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
    updated_at TIMESTAMPTZ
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
        p.updated_at
    FROM public.products p
    LEFT JOIN movement_agg ma ON ma.product_id = p.id
    ORDER BY p.created_at DESC, p.name ASC;
END;
$$;

-- 3. Least-Privilege Permissions
REVOKE ALL ON FUNCTION public.rpc_pos_lookup_products(TEXT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_inventory_get_products_with_stats() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.rpc_pos_lookup_products(TEXT, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_inventory_get_products_with_stats() TO authenticated, service_role;
