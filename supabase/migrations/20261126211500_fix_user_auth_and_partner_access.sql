-- ============================================================================
-- FIX USER AUTHENTICATION, PROFILE PROVISIONING & PARTNER ACCESS
-- Migration: 20261126211500_fix_user_auth_and_partner_access.sql
-- Architecture: Single-Business Collaborative Shared Domain
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. FIX TRIGGER prevent_last_admin_removal (MUST RETURN OLD ON DELETE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION prevent_last_admin_removal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    active_admin_count INT;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.role = 'admin' AND OLD.is_active = true THEN
            SELECT COUNT(*) INTO active_admin_count
            FROM profiles
            WHERE role = 'admin' AND is_active = true AND id <> OLD.id;

            IF active_admin_count = 0 THEN
                RAISE EXCEPTION 'Action rejected: Cannot delete the sole active administrator.';
            END IF;
        END IF;
        RETURN OLD;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.role = 'admin' AND OLD.is_active = true THEN
            IF (NEW.is_active = false) OR (NEW.role <> 'admin') THEN
                SELECT COUNT(*) INTO active_admin_count
                FROM profiles
                WHERE role = 'admin' AND is_active = true AND id <> OLD.id;

                IF active_admin_count = 0 THEN
                    RAISE EXCEPTION 'Action rejected: Cannot deactivate or demote the sole active administrator.';
                END IF;
            END IF;
        END IF;
        RETURN NEW;
    END IF;
    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. ADD ON DELETE CASCADE TO profiles_id_fkey
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- ----------------------------------------------------------------------------
-- 3. CLEAN UP BROKEN TEST USER
-- ----------------------------------------------------------------------------
DELETE FROM auth.identities WHERE user_id = '73b866d1-b743-401e-9098-ed331a350ef8';
DELETE FROM public.profiles WHERE id = '73b866d1-b743-401e-9098-ed331a350ef8';
DELETE FROM auth.users WHERE id = '73b866d1-b743-401e-9098-ed331a350ef8';

-- ----------------------------------------------------------------------------
-- 4. AUTOMATED, IDEMPOTENT PROFILE CREATION TRIGGER ON auth.users
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_username TEXT;
    v_fullname TEXT;
    v_role user_role := 'partner';
BEGIN
    v_username := LOWER(TRIM(COALESCE(
        NEW.raw_user_meta_data->>'username',
        SPLIT_PART(NEW.email, '@', 1)
    )));

    v_fullname := TRIM(COALESCE(
        NEW.raw_user_meta_data->>'full_name',
        v_username
    ));

    -- Handle potential username collisions safely
    IF EXISTS (SELECT 1 FROM public.profiles WHERE username = v_username AND id <> NEW.id) THEN
        v_username := v_username || '_' || SUBSTRING(REPLACE(NEW.id::text, '-', ''), 1, 4);
    END IF;

    -- Strictly preserve Admin role for existing Admin UUID
    IF NEW.id = 'd92835fb-67ad-4807-a3f9-b74171e39d00' THEN
        v_role := 'admin';
    ELSIF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.id AND role = 'admin') THEN
        v_role := 'admin';
    ELSE
        -- All newly created users MUST receive 'partner' role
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
        true,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        username = EXCLUDED.username,
        full_name = EXCLUDED.full_name,
        updated_at = NOW();

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_auth_user_created ON auth.users;
CREATE TRIGGER trg_on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 5. ALLOW ALL ACTIVE AUTHENTICATED USERS TO UPDATE SHARED SHOP SETTINGS
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "shop_settings_update_admin_only" ON public.shop_settings;
DROP POLICY IF EXISTS "shop_settings_update_active" ON public.shop_settings;

CREATE POLICY "shop_settings_update_active"
ON public.shop_settings
FOR UPDATE
TO authenticated
USING (is_active_user())
WITH CHECK (is_active_user());

DROP POLICY IF EXISTS "shop_settings_select_active" ON public.shop_settings;
CREATE POLICY "shop_settings_select_active"
ON public.shop_settings
FOR SELECT
TO authenticated
USING (is_active_user());

-- ----------------------------------------------------------------------------
-- 6. ENSURE PROFILES SELECT POLICY ALLOWS USERS TO READ THEIR OWN PROFILE
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_active" ON public.profiles;
CREATE POLICY "profiles_select_active"
ON public.profiles
FOR SELECT
TO authenticated
USING (is_active_user() OR id = auth.uid());

DROP POLICY IF EXISTS "profiles_admin_update" ON public.profiles;
CREATE POLICY "profiles_admin_update"
ON public.profiles
FOR UPDATE
TO authenticated
USING (is_admin())
WITH CHECK (is_admin());
