-- ============================================================================
-- FIX: Missing unique expression index on public.products matching ON CONFLICT
-- Migration: 20261204210000_fix_products_unique_index_on_conflict.sql
-- Root cause:
--   rpc_create_bill and rpc_edit_bill insert newly billed products via:
--     INSERT INTO public.products (name, default_unit)
--     VALUES (...)
--     ON CONFLICT (LOWER(TRIM(name))) DO NOTHING;
--   Because idx_products_lower_trimmed_name was missing on the live database,
--   PostgreSQL raised:
--     "There is no unique or exclusion constraint matching the ON CONFLICT specification."
-- ============================================================================

-- 1. Safely normalize whitespace and merge any case/whitespace duplicates before
--    creating the unique expression index, re-pointing bill_items.product_id
--    so no historical bill line references are lost.
DO $$
DECLARE
    v_dup RECORD;
BEGIN
    -- Step A: Re-point bill_items referencing non-canonical duplicate products
    FOR v_dup IN
        WITH ranked AS (
            SELECT
                id,
                LOWER(TRIM(name)) AS norm_key,
                FIRST_VALUE(id) OVER (
                    PARTITION BY LOWER(TRIM(name))
                    ORDER BY created_at ASC, id ASC
                ) AS canonical_id,
                ROW_NUMBER() OVER (
                    PARTITION BY LOWER(TRIM(name))
                    ORDER BY created_at ASC, id ASC
                ) AS rn
            FROM public.products
            WHERE NULLIF(TRIM(name), '') IS NOT NULL
        )
        SELECT id AS duplicate_id, canonical_id
        FROM ranked
        WHERE rn > 1
    LOOP
        UPDATE public.bill_items
        SET product_id = v_dup.canonical_id
        WHERE product_id = v_dup.duplicate_id;

        DELETE FROM public.products
        WHERE id = v_dup.duplicate_id;
    END LOOP;

    -- Step B: Trim any leading/trailing spaces on remaining canonical product names
    UPDATE public.products
    SET name = TRIM(name),
        updated_at = NOW()
    WHERE name <> TRIM(name);
END $$;

-- 2. Create the exact unique expression index matching ON CONFLICT (LOWER(TRIM(name)))
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_lower_trimmed_name
    ON public.products (LOWER(TRIM(name)));
