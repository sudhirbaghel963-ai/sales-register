-- ============================================================================
-- FINAL LEAST-PRIVILEGE SECURITY SETUP & INITIAL ADMIN PROVISIONING
-- File: supabase/migrations/20261121133200_final_security_grants.sql
-- Architecture: Single-Business Collaborative Shared Domain
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SCHEMA USAGE
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. LEAST-PRIVILEGE TABLE & VIEW GRANTS FOR 'authenticated'
-- ----------------------------------------------------------------------------

-- A. Catalog Master Tables (Customers & Products)
-- Standard table privileges allow client mutations subject to RLS policies.
-- (DELETE is blocked via RLS policies: customers_delete_blocked, products_delete_blocked)
GRANT SELECT, INSERT, UPDATE ON TABLE public.customers TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.products TO authenticated;

-- B. Financial Tables & Audit Logs (READ-ONLY FOR REGULAR CLIENTS)
-- Direct client INSERT, UPDATE, DELETE are strictly blocked by RLS policies.
-- All financial mutations occur exclusively via authorized SECURITY DEFINER RPCs.
GRANT SELECT ON TABLE public.bills TO authenticated;
GRANT SELECT ON TABLE public.bill_items TO authenticated;
GRANT SELECT ON TABLE public.customer_ledger TO authenticated;
GRANT SELECT ON TABLE public.bill_audit_logs TO authenticated;
GRANT SELECT ON TABLE public.collection_audit_logs TO authenticated;

-- C. User Profiles & Derived Views (READ-ONLY FOR REGULAR CLIENTS)
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT SELECT ON TABLE public.customer_balances TO authenticated;

-- D. Shop Settings Table (READ-ONLY TABLE PRIVILEGE FOR AUTHENTICATED)
-- Updates are permitted for admins only, guarded by table GRANT + RLS Policy below.
GRANT SELECT, UPDATE ON TABLE public.shop_settings TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. RESOLUTION ITEM 1: SHOP SETTINGS RLS HARDENING (ADMIN-ONLY UPDATE)
-- ----------------------------------------------------------------------------
-- Ensure existing permissive update policy is replaced with strict is_admin() guard.
DROP POLICY IF EXISTS "shop_settings_update_active" ON public.shop_settings;
CREATE POLICY "shop_settings_update_admin_only" 
ON public.shop_settings 
FOR UPDATE 
TO authenticated 
USING (is_admin()) 
WITH CHECK (is_admin());

-- Ensure read access remains available to all active authenticated staff
DROP POLICY IF EXISTS "shop_settings_select_active" ON public.shop_settings;
CREATE POLICY "shop_settings_select_active" 
ON public.shop_settings 
FOR SELECT 
TO authenticated 
USING (is_active_user());

-- ----------------------------------------------------------------------------
-- 4. LEAST-PRIVILEGE GRANTS FOR 'service_role' (Internal Edge Functions)
-- ----------------------------------------------------------------------------
GRANT ALL ON TABLE public.profiles TO service_role;
GRANT ALL ON TABLE public.customers TO service_role;
GRANT ALL ON TABLE public.products TO service_role;
GRANT ALL ON TABLE public.bills TO service_role;
GRANT ALL ON TABLE public.bill_items TO service_role;
GRANT ALL ON TABLE public.customer_ledger TO service_role;
GRANT ALL ON TABLE public.bill_audit_logs TO service_role;
GRANT ALL ON TABLE public.collection_audit_logs TO service_role;
GRANT ALL ON TABLE public.shop_settings TO service_role;
GRANT SELECT ON TABLE public.customer_balances TO service_role;

-- Sequence usage granted strictly to service_role (No direct access for authenticated)
GRANT USAGE, SELECT ON SEQUENCE public.bill_number_seq TO service_role;

-- ----------------------------------------------------------------------------
-- 5. RESOLUTION ITEM 3: EXACT FUNCTION SIGNATURE REVOKES & GRANTS
-- ----------------------------------------------------------------------------
-- A. Revoke ALL permissions from PUBLIC and anon across all schema routines
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_next_bill_number() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_cancel_bill(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_record_collection(UUID, NUMERIC, public.payment_mode, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_reverse_collection(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_record_refund(UUID, NUMERIC, public.payment_mode, DATE, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_admin_toggle_user_status(UUID, BOOLEAN) FROM PUBLIC, anon;

-- B. Grant EXECUTE to authenticated ONLY on approved user-facing routines
-- Helper checks
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- Financial RPCs
GRANT EXECUTE ON FUNCTION public.rpc_create_bill(DATE, UUID, public.payment_mode, TEXT, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_edit_bill(UUID, DATE, UUID, public.payment_mode, TEXT, JSONB, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_bill(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_record_collection(UUID, NUMERIC, public.payment_mode, DATE, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_reverse_collection(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_record_refund(UUID, NUMERIC, public.payment_mode, DATE, UUID, TEXT) TO authenticated, service_role;

-- Admin-only RPC (Protected internally by is_admin() assertion)
GRANT EXECUTE ON FUNCTION public.rpc_admin_toggle_user_status(UUID, BOOLEAN) TO authenticated, service_role;

-- (Note: public.get_next_bill_number() is NOT granted to authenticated; it is invoked
-- internally by SECURITY DEFINER rpc_create_bill).

-- ----------------------------------------------------------------------------
-- 6. RESOLUTION ITEM 2: SAFE IDEMPOTENT INITIAL ADMIN PROVISIONING
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_admin_auth_id UUID;
    v_existing_profile RECORD;
BEGIN
    -- Locate existing auth user for admin@business.local
    SELECT id INTO v_admin_auth_id 
    FROM auth.users 
    WHERE email = 'admin@business.local';

    IF v_admin_auth_id IS NULL THEN
        RAISE EXCEPTION 'Prerequisite check failed: auth.users record for admin@business.local does not exist.';
    END IF;

    -- Query current state of profiles row
    SELECT * INTO v_existing_profile 
    FROM public.profiles 
    WHERE id = v_admin_auth_id;

    IF v_existing_profile.id IS NULL THEN
        -- Case A: Clean initial provisioning
        INSERT INTO public.profiles (id, username, full_name, role, is_active)
        VALUES (v_admin_auth_id, 'admin', 'Sudhir (Admin)', 'admin', true);
        RAISE NOTICE 'SUCCESS: Initial Admin profile provisioned for user %', v_admin_auth_id;

    ELSIF v_existing_profile.role = 'admin' AND v_existing_profile.is_active = true THEN
        -- Case B: Profile already correctly provisioned
        RAISE NOTICE 'SUCCESS: Admin profile is already present and active.';

    ELSE
        -- Case C: Profile exists with unexpected role or inactive status.
        -- DO NOT silently overwrite or promote; stop and require explicit operator verification.
        RAISE EXCEPTION 'CONFLICT DETECTED: Profile for admin@business.local already exists with role "%" and is_active = %. Silent promotion aborted.',
            v_existing_profile.role, v_existing_profile.is_active;
    END IF;
END $$;
