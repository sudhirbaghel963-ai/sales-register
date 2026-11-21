-- ============================================================================
-- FIX: rpc_cancel_bill Record Initialization Syntax
-- ============================================================================
-- In PostgreSQL PL/pgSQL, selecting into an unassigned RECORD subfield 
-- (`SELECT ... INTO v_pre_customer_id, v_bill.status`) raises:
--   "record 'v_bill' is not assigned yet"
-- This migration updates rpc_cancel_bill to assign the pre-lock check into
-- a dedicated `v_pre_bill RECORD;` identical to `rpc_edit_bill`.
-- ============================================================================

CREATE OR REPLACE FUNCTION rpc_cancel_bill(
    p_bill_id UUID,
    p_cancellation_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user_id UUID;
    v_pre_bill RECORD;
    v_bill RECORD;
    v_items JSONB;
BEGIN
    v_user_id := auth.uid();
    IF NOT is_active_user() THEN
        RAISE EXCEPTION 'Access denied: User account is inactive or unauthenticated.';
    END IF;

    IF NULLIF(TRIM(p_cancellation_reason), '') IS NULL THEN
        RAISE EXCEPTION 'Audit error: A valid cancellation reason must be recorded.';
    END IF;

    SELECT id, customer_id, status INTO v_pre_bill 
    FROM bills WHERE id = p_bill_id;
    
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Not found: Bill ID % does not exist.', p_bill_id;
    END IF;

    IF v_pre_bill.status = 'cancelled' THEN
        RAISE EXCEPTION 'Illegal operation: Bill is already cancelled.';
    END IF;

    IF v_pre_bill.customer_id IS NOT NULL THEN
        PERFORM id FROM customers WHERE id = v_pre_bill.customer_id FOR UPDATE;
    END IF;

    SELECT * INTO v_bill FROM bills WHERE id = p_bill_id FOR UPDATE;

    IF v_bill.status = 'cancelled' THEN
        RAISE EXCEPTION 'Concurrency conflict: Bill was already cancelled by another user while waiting for lock.';
    END IF;

    IF (v_pre_bill.customer_id IS DISTINCT FROM v_bill.customer_id) THEN
        RAISE EXCEPTION 'Concurrency conflict: Bill customer was modified concurrently. Please retry the operation.';
    END IF;

    SELECT jsonb_agg(to_jsonb(i)) INTO v_items FROM bill_items i WHERE i.bill_id = p_bill_id;

    UPDATE bills SET
        status = 'cancelled',
        cancelled_by = v_user_id,
        cancelled_at = NOW(),
        cancellation_reason = p_cancellation_reason,
        updated_at = NOW()
    WHERE id = p_bill_id;

    IF v_bill.payment_mode = 'udhaar' THEN
        IF EXISTS (
            SELECT 1 FROM customer_ledger 
            WHERE bill_id = p_bill_id AND entry_type = 'credit_reversal'
        ) THEN
            RAISE EXCEPTION 'Integrity error: A reversal entry already exists for this bill.';
        END IF;

        INSERT INTO customer_ledger (
            customer_id, bill_id, entry_type, amount, entry_date, recorded_by, notes
        ) VALUES (
            v_bill.customer_id, p_bill_id, 'credit_reversal', v_bill.total_amount,
            (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::DATE, v_user_id,
            'Cancellation of ' || v_bill.bill_number || ': ' || p_cancellation_reason
        );
    END IF;

    INSERT INTO bill_audit_logs (bill_id, action, old_state, new_state, performed_by, reason)
    VALUES (
        p_bill_id,
        'CANCEL',
        jsonb_build_object('bill', to_jsonb(v_bill), 'items', v_items),
        jsonb_build_object(
            'bill', jsonb_build_object('status', 'cancelled', 'cancelled_by', v_user_id, 'cancellation_reason', p_cancellation_reason),
            'items', v_items
        ),
        v_user_id,
        p_cancellation_reason
    );
END;
$$;

-- Ensure execute permission is granted to authenticated role
GRANT EXECUTE ON FUNCTION rpc_cancel_bill(UUID, TEXT) TO authenticated;
