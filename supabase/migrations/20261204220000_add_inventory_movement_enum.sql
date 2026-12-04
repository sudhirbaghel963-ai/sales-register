-- ============================================================================
-- ADD INVENTORY MOVEMENT TYPE ENUM
-- Migration: 20261204220000_add_inventory_movement_enum.sql
-- Standalone enum creation so subsequent schema/RPC migrations commit cleanly.
-- ============================================================================

DO $$ BEGIN
    CREATE TYPE public.inventory_movement_type AS ENUM (
        'stock_in',
        'sale',
        'sale_edit',
        'sale_cancellation',
        'manual_adjustment'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
