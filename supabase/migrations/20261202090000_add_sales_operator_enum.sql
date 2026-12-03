-- ============================================================================
-- ADD THIRD STAFF ROLE: sales_operator
-- Migration: 20261202090000_add_sales_operator_enum.sql
-- Note: Executed in its own migration so PostgreSQL commits the new enum value
-- cleanly before subsequent RLS policies and RPCs reference 'sales_operator'.
-- ============================================================================

ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'sales_operator';
