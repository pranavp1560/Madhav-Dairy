-- =============================================================================
-- Migration 045: Safe Batch & Order Deletion + Admin-Only Initial Delete RBAC
-- Description:
--   1. Adds public.has_module_permission(module, action) backed by role_permissions.
--   2. Adds DELETE RLS policies for public.orders, public.order_items, and public.order_status_history.
--   3. Adds SECURITY DEFINER RPCs public.delete_production_batch and public.delete_sales_order
--      with RBAC checks and foreign-key dependency safeguards.
--   4. Ensures ('batches', 'delete') and ('orders', 'delete') permissions exist and are
--      initially assigned ONLY to the 'admin' role (configurable anytime via Roles & Permissions).
-- =============================================================================

BEGIN;

-- 1. Module-level RBAC permission helper (reads live role_permissions)
CREATE OR REPLACE FUNCTION public.has_module_permission(p_module text, p_action text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    CASE
      WHEN current_user IN ('postgres', 'service_role', 'supabase_admin') THEN true
      WHEN auth.uid() IS NULL THEN false
      ELSE EXISTS (
        SELECT 1
        FROM public.user_roles ur
        JOIN public.roles r ON r.id = ur.role_id
        JOIN public.role_permissions rp ON rp.role_id = r.id
        JOIN public.permissions p ON p.id = rp.permission_id
        WHERE ur.user_id = (SELECT auth.uid())
          AND p.module = p_module
          AND p.action = p_action
          AND (
            r.organization_id = (SELECT public.current_user_org_id())
            OR (SELECT public.current_user_org_id()) IS NULL
          )
      )
    END;
$$;

REVOKE EXECUTE ON FUNCTION public.has_module_permission(text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.has_module_permission(text, text) TO authenticated;

-- 2. Add missing DELETE policies for orders, order_items, and order_status_history
DROP POLICY IF EXISTS "orders_delete_internal" ON public.orders;
CREATE POLICY "orders_delete_internal" ON public.orders
  FOR DELETE TO authenticated
  USING (
    organization_id = (SELECT public.current_user_org_id())
    AND (SELECT public.current_user_type()) = 'internal'
    AND (SELECT public.has_module_permission('orders', 'delete'))
  );

DROP POLICY IF EXISTS "order_items_delete_internal" ON public.order_items;
CREATE POLICY "order_items_delete_internal" ON public.order_items
  FOR DELETE TO authenticated
  USING (
    order_id IN (
      SELECT id FROM public.orders
      WHERE organization_id = (SELECT public.current_user_org_id())
        AND (SELECT public.current_user_type()) = 'internal'
        AND (
          (SELECT public.has_module_permission('orders', 'delete'))
          OR (SELECT public.has_module_permission('orders', 'edit'))
        )
    )
  );

DROP POLICY IF EXISTS "order_history_delete_internal" ON public.order_status_history;
CREATE POLICY "order_history_delete_internal" ON public.order_status_history
  FOR DELETE TO authenticated
  USING (
    order_id IN (
      SELECT id FROM public.orders
      WHERE organization_id = (SELECT public.current_user_org_id())
        AND (SELECT public.current_user_type()) = 'internal'
        AND (SELECT public.has_module_permission('orders', 'delete'))
    )
  );

-- 3. Safe Atomic Batch Deletion RPC
CREATE OR REPLACE FUNCTION public.delete_production_batch(p_batch_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_batch public.batches%ROWTYPE;
  v_invoice_count integer := 0;
  v_transfer_count integer := 0;
  v_remaining_batches integer := 0;
BEGIN
  IF auth.uid() IS NULL OR (SELECT public.current_user_type()) <> 'internal' THEN
    RAISE EXCEPTION 'Access denied: Only authenticated internal staff can delete batches.';
  END IF;

  IF NOT (SELECT public.has_module_permission('batches', 'delete')) THEN
    RAISE EXCEPTION 'Access denied: You do not have permission to delete batches.';
  END IF;

  v_org_id := public.current_user_org_id();

  SELECT * INTO v_batch
  FROM public.batches
  WHERE id = p_batch_id
    AND (v_org_id IS NULL OR organization_id = v_org_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found or belongs to another organization.';
  END IF;

  -- Protect billed invoices from losing batch traceability
  SELECT count(*) INTO v_invoice_count
  FROM public.invoice_items
  WHERE batch_id = p_batch_id;

  IF v_invoice_count > 0 THEN
    RAISE EXCEPTION 'Cannot delete batch %: It is linked to % invoice item(s). Please delete or update those invoice(s) first.',
      v_batch.batch_number, v_invoice_count;
  END IF;

  -- Protect stock transfer records
  SELECT count(*) INTO v_transfer_count
  FROM public.stock_transfer_items
  WHERE batch_id = p_batch_id;

  IF v_transfer_count > 0 THEN
    RAISE EXCEPTION 'Cannot delete batch %: It is referenced in % stock transfer record(s).',
      v_batch.batch_number, v_transfer_count;
  END IF;

  -- Unlink from any order items (matches ON DELETE SET NULL)
  UPDATE public.order_items
  SET batch_id = NULL
  WHERE batch_id = p_batch_id;

  -- Clean up any customer freshness tracking rows no longer tied to invoice_items
  DELETE FROM public.customer_product_batches
  WHERE batch_id = p_batch_id;

  -- Clean up batch notifications, inventory ledger transactions, alerts, and stock
  DELETE FROM public.notifications
  WHERE reference_type = 'batches' AND reference_id = p_batch_id;

  DELETE FROM public.inventory_transactions
  WHERE batch_id = p_batch_id;

  DELETE FROM public.expiry_alerts
  WHERE batch_id = p_batch_id;

  DELETE FROM public.batch_stock
  WHERE batch_id = p_batch_id;

  DELETE FROM public.batches
  WHERE id = p_batch_id;

  -- Clean up corresponding production run item (and empty run if no batches remain)
  IF v_batch.production_run_id IS NOT NULL THEN
    DELETE FROM public.production_run_items
    WHERE production_run_id = v_batch.production_run_id
      AND product_sku_id = v_batch.product_sku_id;

    SELECT count(*) INTO v_remaining_batches
    FROM public.batches
    WHERE production_run_id = v_batch.production_run_id;

    IF v_remaining_batches = 0 THEN
      DELETE FROM public.production_runs
      WHERE id = v_batch.production_run_id;
    END IF;
  END IF;

  BEGIN
    PERFORM public.log_audit_event(
      v_batch.organization_id,
      'delete',
      'batch',
      p_batch_id::text,
      NULL,
      jsonb_build_object(
        'batch_number', v_batch.batch_number,
        'product_sku_id', v_batch.product_sku_id,
        'deleted_at', now()
      )
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'success', true,
    'deleted_batch_id', p_batch_id,
    'batch_number', v_batch.batch_number
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_production_batch(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.delete_production_batch(uuid) TO authenticated;

-- 4. Safe Atomic Order Deletion RPC
CREATE OR REPLACE FUNCTION public.delete_sales_order(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_order public.orders%ROWTYPE;
  v_invoice_number text;
BEGIN
  IF auth.uid() IS NULL OR (SELECT public.current_user_type()) <> 'internal' THEN
    RAISE EXCEPTION 'Access denied: Only authenticated internal staff can delete orders.';
  END IF;

  IF NOT (SELECT public.has_module_permission('orders', 'delete')) THEN
    RAISE EXCEPTION 'Access denied: You do not have permission to delete orders.';
  END IF;

  v_org_id := public.current_user_org_id();

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND (v_org_id IS NULL OR organization_id = v_org_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found or belongs to another organization.';
  END IF;

  -- Prevent deleting an order that already has a generated invoice
  SELECT invoice_number INTO v_invoice_number
  FROM public.invoices
  WHERE order_id = p_order_id
  LIMIT 1;

  IF v_invoice_number IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot delete order %: Invoice % exists for this order. Please delete the invoice first.',
      v_order.order_number, v_invoice_number;
  END IF;

  -- Clean up non-cascading / related references
  UPDATE public.customer_product_batches
  SET order_id = NULL
  WHERE order_id = p_order_id;

  DELETE FROM public.notifications
  WHERE reference_type = 'orders' AND reference_id = p_order_id;

  DELETE FROM public.inventory_transactions
  WHERE reference_type = 'order' AND reference_id = p_order_id;

  DELETE FROM public.order_status_history
  WHERE order_id = p_order_id;

  DELETE FROM public.order_items
  WHERE order_id = p_order_id;

  DELETE FROM public.orders
  WHERE id = p_order_id;

  BEGIN
    PERFORM public.log_audit_event(
      v_order.organization_id,
      'delete',
      'order',
      p_order_id::text,
      NULL,
      jsonb_build_object(
        'order_number', v_order.order_number,
        'status', v_order.status,
        'total_amount', v_order.total_amount,
        'deleted_at', now()
      )
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'success', true,
    'deleted_order_id', p_order_id,
    'order_number', v_order.order_number
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_sales_order(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.delete_sales_order(uuid) TO authenticated;

-- 5. Ensure ('batches', 'delete') and ('orders', 'delete') permissions exist and
--    initially grant them ONLY to 'admin' role (Admin can grant to other roles via Roles & Permissions)
INSERT INTO public.permissions (module, action, description)
VALUES
  ('batches', 'delete', 'DELETE access for batches'),
  ('orders', 'delete', 'DELETE access for orders')
ON CONFLICT (module, action) DO NOTHING;

DO $$
DECLARE
  v_perm_batches_delete uuid;
  v_perm_orders_delete uuid;
  v_role RECORD;
BEGIN
  SELECT id INTO v_perm_batches_delete
  FROM public.permissions WHERE module = 'batches' AND action = 'delete' LIMIT 1;

  SELECT id INTO v_perm_orders_delete
  FROM public.permissions WHERE module = 'orders' AND action = 'delete' LIMIT 1;

  -- Revoke initial delete permissions for batches/orders from non-admin roles
  IF v_perm_batches_delete IS NOT NULL THEN
    DELETE FROM public.role_permissions rp
    USING public.roles r
    WHERE rp.role_id = r.id
      AND rp.permission_id = v_perm_batches_delete
      AND r.name <> 'admin';
  END IF;

  IF v_perm_orders_delete IS NOT NULL THEN
    DELETE FROM public.role_permissions rp
    USING public.roles r
    WHERE rp.role_id = r.id
      AND rp.permission_id = v_perm_orders_delete
      AND r.name <> 'admin';
  END IF;

  -- Ensure all admin roles have both delete permissions enabled initially
  FOR v_role IN SELECT id FROM public.roles WHERE name = 'admin' LOOP
    IF v_perm_batches_delete IS NOT NULL THEN
      INSERT INTO public.role_permissions (role_id, permission_id)
      VALUES (v_role.id, v_perm_batches_delete)
      ON CONFLICT DO NOTHING;
    END IF;

    IF v_perm_orders_delete IS NOT NULL THEN
      INSERT INTO public.role_permissions (role_id, permission_id)
      VALUES (v_role.id, v_perm_orders_delete)
      ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
END $$;

COMMIT;
