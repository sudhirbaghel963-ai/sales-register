-- ============================================================================
-- GOOGLE OAUTH SECURITY HARDENING FOR public.handle_new_user()
-- Migration: 20261231193000_google_oauth_profile_security.sql
-- Guarantees:
--   * Existing Admin / Partner / Sales Operator profiles & roles remain untouched
--   * New OAuth signups (e.g. uninvited Google accounts) cannot self-activate as
--     active Partners; they default to is_active = false until an Admin enables
--   * Sanitizes usernames derived from email prefixes containing dots or symbols
--     so check_valid_username constraint never rejects valid Google emails
--   * Admin-provisioned email accounts (provider = 'email') remain active
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_raw_base TEXT;
    v_username TEXT;
    v_fullname TEXT;
    v_requested_role TEXT;
    v_provider TEXT;
    v_is_active BOOLEAN := true;
    v_role public.user_role := 'partner';
BEGIN
    v_raw_base := LOWER(TRIM(COALESCE(
        NEW.raw_user_meta_data->>'username',
        SPLIT_PART(NEW.email, '@', 1),
        'user'
    )));

    -- Sanitize to strictly ^[a-z0-9_]{3,30}$ matching check_valid_username
    v_username := REGEXP_REPLACE(v_raw_base, '[^a-z0-9_]', '_', 'g');
    v_username := TRIM(BOTH '_' FROM REGEXP_REPLACE(v_username, '_+', '_', 'g'));
    IF LENGTH(v_username) < 3 THEN
        v_username := RPAD(COALESCE(NULLIF(v_username, ''), 'usr'), 3, '0');
    END IF;
    v_username := LEFT(v_username, 25);

    IF EXISTS (SELECT 1 FROM public.profiles WHERE username = v_username AND id <> NEW.id) THEN
        v_username := LEFT(v_username, 25) || '_' || SUBSTRING(REPLACE(NEW.id::text, '-', ''), 1, 4);
    END IF;

    v_fullname := TRIM(COALESCE(
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'name',
        v_username
    ));

    v_requested_role := LOWER(TRIM(COALESCE(NEW.raw_user_meta_data->>'role', 'partner')));
    v_provider := LOWER(TRIM(COALESCE(NEW.raw_app_meta_data->>'provider', 'email')));

    -- Prevent uninvited third-party OAuth logins from self-activating into business data
    IF v_provider <> 'email' THEN
        v_is_active := false;
    END IF;

    -- Preserve Admin role for bootstrapped Admin UUID or existing admin profile.
    IF NEW.id = 'd92835fb-67ad-4807-a3f9-b74171e39d00' THEN
        v_role := 'admin';
        v_is_active := true;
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
        v_is_active,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        full_name = EXCLUDED.full_name,
        updated_at = NOW();

    RETURN NEW;
END;
$$;
