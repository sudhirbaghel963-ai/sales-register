-- ============================================================================
-- PRODUCTION DATABASE CLEANUP: REMOVE ALL DEVELOPMENT & TEST RECORDS
-- Migration: 20261127185000_production_database_cleanup.sql
-- Architecture: Single-Business Collaborative Shared Domain
-- ============================================================================

-- 1. Delete audit logs
DELETE FROM public.collection_audit_logs;
DELETE FROM public.bill_audit_logs;

-- 2. Delete financial ledgers and bill items
DELETE FROM public.customer_ledger;
DELETE FROM public.bill_items;

-- 3. Delete bills
DELETE FROM public.bills;

-- 4. Delete test customers and test products
DELETE FROM public.customers;
DELETE FROM public.products;

-- 5. Reset bill numbering sequence so the first real bill starts at 00001
ALTER SEQUENCE public.bill_number_seq RESTART WITH 1;

-- 6. Restore clean professional receipt footer message in shop_settings
UPDATE public.shop_settings
SET 
    receipt_footer_message = 'Thank you for your business! Please visit again.',
    updated_at = NOW()
WHERE id = 1;
