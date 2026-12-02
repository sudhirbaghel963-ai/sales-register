-- ============================================================================
-- APEX AI ASSISTANT: RAG KNOWLEDGE BASE (PGVECTOR) & READ-ONLY BI SQL HELPERS
-- File: supabase/migrations/20261201160000_apex_ai_rag_and_readonly_tools.sql
-- Security model:
--   * Strictly read-only helpers (SECURITY INVOKER + STABLE + active-user check)
--   * Zero financial mutations via AI
--   * Preserves existing RLS across all core business tables & views
-- ============================================================================

-- 1. Enable pgvector extension (idempotent)
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. RAG Knowledge Chunks Table
CREATE TABLE IF NOT EXISTS public.ai_knowledge_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doc_key TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    content TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    content_hash TEXT NOT NULL,
    embedding vector(768) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast semantic similarity search & category filtering
CREATE INDEX IF NOT EXISTS idx_ai_knowledge_chunks_embedding_hnsw
    ON public.ai_knowledge_chunks
    USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_chunks_category
    ON public.ai_knowledge_chunks (category);

-- RLS & Least-Privilege Grants for ai_knowledge_chunks
ALTER TABLE public.ai_knowledge_chunks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_knowledge_select_active" ON public.ai_knowledge_chunks;
CREATE POLICY "ai_knowledge_select_active"
    ON public.ai_knowledge_chunks
    FOR SELECT
    TO authenticated
    USING (is_active_user());

REVOKE ALL ON TABLE public.ai_knowledge_chunks FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.ai_knowledge_chunks TO authenticated;
GRANT ALL ON TABLE public.ai_knowledge_chunks TO service_role;

-- 3. Vector Similarity Search RPC (Read-Only)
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
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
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

-- 4. Read-Only BI SQL Helper: Sales Summary by Date Range (Asia/Kolkata aware)
CREATE OR REPLACE FUNCTION public.ai_get_sales_summary(
    p_start_date DATE DEFAULT NULL,
    p_end_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_today DATE;
    v_start DATE;
    v_end DATE;
    v_summary JSONB;
BEGIN
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    v_today := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
    v_start := COALESCE(p_start_date, v_today);
    v_end := COALESCE(p_end_date, v_start);

    IF v_end < v_start THEN
        RAISE EXCEPTION 'Invalid date range: end_date (%) is before start_date (%).', v_end, v_start;
    END IF;

    WITH scoped_bills AS (
        SELECT
            id,
            bill_date,
            customer_id,
            total_amount,
            payment_mode,
            status
        FROM public.bills
        WHERE bill_date BETWEEN v_start AND v_end
    ),
    completed AS (
        SELECT * FROM scoped_bills WHERE status = 'completed'
    ),
    cancelled AS (
        SELECT * FROM scoped_bills WHERE status = 'cancelled'
    ),
    mode_breakdown AS (
        SELECT
            payment_mode::TEXT AS mode,
            COUNT(*)::INT AS bill_count,
            COALESCE(SUM(total_amount), 0)::NUMERIC(14, 2) AS total_amount
        FROM completed
        GROUP BY payment_mode
    )
    SELECT jsonb_build_object(
        'start_date', v_start,
        'end_date', v_end,
        'timezone', 'Asia/Kolkata',
        'completed_bills_count', (SELECT COUNT(*)::INT FROM completed),
        'total_sales_amount', (SELECT COALESCE(SUM(total_amount), 0)::NUMERIC(14, 2) FROM completed),
        'average_bill_value', (SELECT COALESCE(ROUND(AVG(total_amount), 2), 0)::NUMERIC(14, 2) FROM completed),
        'walkin_sales_amount', (SELECT COALESCE(SUM(total_amount), 0)::NUMERIC(14, 2) FROM completed WHERE customer_id IS NULL),
        'customer_linked_sales_amount', (SELECT COALESCE(SUM(total_amount), 0)::NUMERIC(14, 2) FROM completed WHERE customer_id IS NOT NULL),
        'cancelled_bills_count', (SELECT COUNT(*)::INT FROM cancelled),
        'cancelled_bills_amount', (SELECT COALESCE(SUM(total_amount), 0)::NUMERIC(14, 2) FROM cancelled),
        'payment_mode_breakdown', COALESCE(
            (SELECT jsonb_object_agg(
                mode,
                jsonb_build_object('bill_count', bill_count, 'total_amount', total_amount)
            ) FROM mode_breakdown),
            '{}'::jsonb
        )
    ) INTO v_summary;

    RETURN v_summary;
END;
$$;

-- 5. Read-Only BI SQL Helper: Top Selling Products
CREATE OR REPLACE FUNCTION public.ai_get_top_products(
    p_start_date DATE DEFAULT NULL,
    p_end_date DATE DEFAULT NULL,
    p_limit INT DEFAULT 10,
    p_sort_by TEXT DEFAULT 'revenue'
)
RETURNS TABLE (
    product_name TEXT,
    default_unit TEXT,
    total_quantity NUMERIC,
    total_revenue NUMERIC,
    bill_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_today DATE;
    v_start DATE;
    v_end DATE;
    v_limit INT;
    v_sort TEXT;
BEGIN
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    v_today := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
    v_start := COALESCE(p_start_date, v_today - INTERVAL '29 days');
    v_end := COALESCE(p_end_date, v_today);
    v_limit := LEAST(GREATEST(COALESCE(p_limit, 10), 1), 25);
    v_sort := CASE WHEN LOWER(COALESCE(p_sort_by, 'revenue')) = 'quantity' THEN 'quantity' ELSE 'revenue' END;

    IF v_end < v_start THEN
        RAISE EXCEPTION 'Invalid date range: end_date (%) is before start_date (%).', v_end, v_start;
    END IF;

    RETURN QUERY
    SELECT
        MIN(TRIM(bi.product_name)) AS product_name,
        MIN(bi.unit) AS default_unit,
        ROUND(SUM(bi.quantity), 3) AS total_quantity,
        ROUND(SUM(bi.total_price), 2) AS total_revenue,
        COUNT(DISTINCT bi.bill_id) AS bill_count
    FROM public.bill_items bi
    INNER JOIN public.bills b ON b.id = bi.bill_id
    WHERE b.status = 'completed'
      AND b.bill_date BETWEEN v_start AND v_end
    GROUP BY LOWER(TRIM(bi.product_name))
    ORDER BY
        CASE WHEN v_sort = 'quantity' THEN SUM(bi.quantity) ELSE SUM(bi.total_price) END DESC,
        SUM(bi.total_price) DESC
    LIMIT v_limit;
END;
$$;

-- 6. Read-Only BI SQL Helper: Top Udhaar Customers & Portfolio Total
CREATE OR REPLACE FUNCTION public.ai_get_top_udhaar_customers(
    p_limit INT DEFAULT 10,
    p_min_balance NUMERIC DEFAULT 0.01
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_limit INT;
    v_min NUMERIC;
    v_result JSONB;
BEGIN
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    v_limit := LEAST(GREATEST(COALESCE(p_limit, 10), 1), 25);
    v_min := GREATEST(COALESCE(p_min_balance, 0.01), 0);

    WITH debtors AS (
        SELECT
            cb.customer_id,
            cb.name,
            cb.phone,
            cb.outstanding_balance::NUMERIC(14, 2) AS outstanding_balance,
            (
                SELECT MAX(cl.entry_date)
                FROM public.customer_ledger cl
                WHERE cl.customer_id = cb.customer_id
            ) AS last_activity_date
        FROM public.customer_balances cb
        INNER JOIN public.customers c ON c.id = cb.customer_id
        WHERE c.is_active = TRUE
          AND cb.outstanding_balance >= v_min
    ),
    top_debtors AS (
        SELECT * FROM debtors
        ORDER BY outstanding_balance DESC, name ASC
        LIMIT v_limit
    )
    SELECT jsonb_build_object(
        'total_debtors_count', (SELECT COUNT(*)::INT FROM debtors),
        'total_outstanding_udhaar', (SELECT COALESCE(SUM(outstanding_balance), 0)::NUMERIC(14, 2) FROM debtors),
        'customers', COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'customer_id', customer_id,
                    'name', name,
                    'phone', phone,
                    'outstanding_balance', outstanding_balance,
                    'last_activity_date', last_activity_date
                )
            ) FROM top_debtors),
            '[]'::jsonb
        )
    ) INTO v_result;

    RETURN v_result;
END;
$$;

-- 7. Read-Only BI SQL Helper: Debt Collections & Ledger Summary
CREATE OR REPLACE FUNCTION public.ai_get_collections_summary(
    p_start_date DATE DEFAULT NULL,
    p_end_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_today DATE;
    v_start DATE;
    v_end DATE;
    v_result JSONB;
BEGIN
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    v_today := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE;
    v_start := COALESCE(p_start_date, v_today);
    v_end := COALESCE(p_end_date, v_start);

    IF v_end < v_start THEN
        RAISE EXCEPTION 'Invalid date range: end_date (%) is before start_date (%).', v_end, v_start;
    END IF;

    WITH scoped_ledger AS (
        SELECT
            entry_type,
            amount,
            payment_mode
        FROM public.customer_ledger
        WHERE entry_date BETWEEN v_start AND v_end
    ),
    collection_modes AS (
        SELECT
            COALESCE(payment_mode::TEXT, 'unspecified') AS mode,
            COUNT(*)::INT AS entry_count,
            COALESCE(SUM(amount), 0)::NUMERIC(14, 2) AS total_amount
        FROM scoped_ledger
        WHERE entry_type = 'credit_payment'
        GROUP BY COALESCE(payment_mode::TEXT, 'unspecified')
    )
    SELECT jsonb_build_object(
        'start_date', v_start,
        'end_date', v_end,
        'timezone', 'Asia/Kolkata',
        'collections_count', (SELECT COUNT(*)::INT FROM scoped_ledger WHERE entry_type = 'credit_payment'),
        'gross_collections_amount', (SELECT COALESCE(SUM(amount), 0)::NUMERIC(14, 2) FROM scoped_ledger WHERE entry_type = 'credit_payment'),
        'reversals_count', (SELECT COUNT(*)::INT FROM scoped_ledger WHERE entry_type = 'debit_reversal'),
        'reversals_amount', (SELECT COALESCE(SUM(amount), 0)::NUMERIC(14, 2) FROM scoped_ledger WHERE entry_type = 'debit_reversal'),
        'net_collections_amount', (
            SELECT (
                COALESCE(SUM(amount) FILTER (WHERE entry_type = 'credit_payment'), 0)
                - COALESCE(SUM(amount) FILTER (WHERE entry_type = 'debit_reversal'), 0)
            )::NUMERIC(14, 2)
            FROM scoped_ledger
        ),
        'refunds_count', (SELECT COUNT(*)::INT FROM scoped_ledger WHERE entry_type = 'debit_refund'),
        'refunds_amount', (SELECT COALESCE(SUM(amount), 0)::NUMERIC(14, 2) FROM scoped_ledger WHERE entry_type = 'debit_refund'),
        'new_udhaar_issued_amount', (SELECT COALESCE(SUM(amount), 0)::NUMERIC(14, 2) FROM scoped_ledger WHERE entry_type = 'debit_sale'),
        'collection_mode_breakdown', COALESCE(
            (SELECT jsonb_object_agg(
                mode,
                jsonb_build_object('entry_count', entry_count, 'total_amount', total_amount)
            ) FROM collection_modes),
            '{}'::jsonb
        )
    ) INTO v_result;

    RETURN v_result;
END;
$$;

-- 8. Exact Function Signature REVOKE / GRANT Hardening
REVOKE ALL ON FUNCTION public.match_ai_knowledge(vector(768), INT, FLOAT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ai_get_sales_summary(DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ai_get_top_products(DATE, DATE, INT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ai_get_top_udhaar_customers(INT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ai_get_collections_summary(DATE, DATE) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.match_ai_knowledge(vector(768), INT, FLOAT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ai_get_sales_summary(DATE, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ai_get_top_products(DATE, DATE, INT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ai_get_top_udhaar_customers(INT, NUMERIC) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ai_get_collections_summary(DATE, DATE) TO authenticated, service_role;
