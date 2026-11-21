-- ============================================================================
-- PHASE 7 BACKEND CORRECTION: ADMIN USER PROVISIONING & SHOP SETTINGS INITIALIZATION
-- Migration: 20261121151500_phase7_admin_provisions.sql
-- Architecture: Single-Business Collaborative Shared Domain
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. INITIALIZE DEFAULT SHOP SETTINGS ROW IF EMPTY
-- ----------------------------------------------------------------------------
INSERT INTO public.shop_settings (
    id,
    shop_name,
    phone,
    address,
    gstin,
    receipt_footer_message,
    printer_paper_width
) VALUES (
    1,
    'Apex Trading Co.',
    '9876543210',
    '123 Market Road, Commercial Complex',
    '27AAAAA0000A1Z5',
    'Thank you for your business! Please visit again.',
    80
) ON CONFLICT (id) DO NOTHING;

-- Grant INSERT on shop_settings to authenticated (guarded by is_admin() RLS policy)
GRANT INSERT, UPDATE ON TABLE public.shop_settings TO authenticated;

DROP POLICY IF EXISTS "shop_settings_insert_admin_only" ON public.shop_settings;
CREATE POLICY "shop_settings_insert_admin_only"
ON public.shop_settings
FOR INSERT
TO authenticated
WITH CHECK (is_admin());

-- ----------------------------------------------------------------------------
-- 2. SECURE ADMIN USER PROVISIONING RPC (rpc_admin_create_user)
-- ----------------------------------------------------------------------------
-- Allows authenticated Administrators to provision new staff profiles safely
-- into auth.users and public.profiles without exposing service-role keys.

CREATE OR REPLACE FUNCTION public.rpc_admin_create_user(
    p_username TEXT,
    p_full_name TEXT,
    p_password TEXT,
    p_role user_role DEFAULT 'partner'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
    v_admin_id UUID;
    v_new_user_id UUID;
    v_clean_username TEXT;
    v_clean_fullname TEXT;
    v_synthetic_email TEXT;
    v_encrypted_pw TEXT;
    v_now TIMESTAMPTZ := NOW();
BEGIN
    -- 1. Caller Authorization Check (Admin only)
    IF NOT is_admin() THEN
        RAISE EXCEPTION 'Access denied: Only active administrators can provision user accounts.';
    END IF;

    -- 2. Validate Inputs
    v_clean_username := LOWER(TRIM(p_username));
    v_clean_fullname := TRIM(p_full_name);

    IF v_clean_username IS NULL OR v_clean_username = '' THEN
        RAISE EXCEPTION 'Validation error: Username cannot be blank.';
    END IF;

    IF v_clean_fullname IS NULL OR v_clean_fullname = '' THEN
        RAISE EXCEPTION 'Validation error: Full name cannot be blank.';
    END IF;

    IF v_clean_username !~ '^[a-z0-9_]{3,30}$' THEN
        RAISE EXCEPTION 'Validation error: Username must be 3-30 characters with lowercase letters, numbers, or underscores only.';
    END IF;

    IF p_password IS NULL OR LENGTH(p_password) < 6 THEN
        RAISE EXCEPTION 'Validation error: Password must be at least 6 characters.';
    END IF;

    -- 3. Check for existing username in profiles
    IF EXISTS (SELECT 1 FROM public.profiles WHERE username = v_clean_username) THEN
        RAISE EXCEPTION 'Validation error: Username "%" is already taken.', v_clean_username;
    END IF;

    v_synthetic_email := v_clean_username || '@business.local';

    -- 4. Check for existing email in auth.users
    IF EXISTS (SELECT 1 FROM auth.users WHERE email = v_synthetic_email) THEN
        RAISE EXCEPTION 'Validation error: An auth user with identifier "%" already exists.', v_synthetic_email;
    END IF;

    -- 5. Generate secure bcrypt password hash
    v_encrypted_pw := extensions.crypt(p_password, extensions.gen_salt('bf'));
    v_new_user_id := extensions.gen_random_uuid();

    -- 6. Insert atomic auth.users row
    INSERT INTO auth.users (
        instance_id,
        id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        raw_app_meta_data,
        raw_user_meta_data,
        is_super_admin,
        created_at,
        updated_at
    ) VALUES (
        '00000000-0000-0000-0000-000000000000',
        v_new_user_id,
        'authenticated',
        'authenticated',
        v_synthetic_email,
        v_encrypted_pw,
        v_now,
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('username', v_clean_username, 'full_name', v_clean_fullname, 'role', p_role::text),
        false,
        v_now,
        v_now
    );

    -- 7. Insert or update corresponding profiles row
    INSERT INTO public.profiles (
        id,
        username,
        full_name,
        role,
        is_active,
        created_at,
        updated_at
    ) VALUES (
        v_new_user_id,
        v_clean_username,
        v_clean_fullname,
        p_role,
        true,
        v_now,
        v_now
    )
    ON CONFLICT (id) DO UPDATE SET
        username = EXCLUDED.username,
        full_name = EXCLUDED.full_name,
        role = EXCLUDED.role,
        is_active = true,
        updated_at = v_now;

    RETURN v_new_user_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. PERMISSIONS FOR rpc_admin_create_user
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_admin_create_user(TEXT, TEXT, TEXT, user_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_user(TEXT, TEXT, TEXT, user_role) TO authenticated, service_role;
