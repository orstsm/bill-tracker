-- Step 2 of 3. Run in the Supabase SQL editor after supabase_setup.sql, then run
-- migrate_reminders.sql. That order matters: step 3 replaces close_billing_month.
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS unique_settings_user_id ON public.settings (user_id);

ALTER TABLE public.settings ADD COLUMN IF NOT EXISTS weekly_budget NUMERIC;
ALTER TABLE public.settings ALTER COLUMN weekly_budget SET DEFAULT 5000;

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS renewal_anchor_day SMALLINT
    CHECK (renewal_anchor_day BETWEEN 1 AND 31);

CREATE OR REPLACE FUNCTION public.close_billing_month(
  p_target_month TEXT,
  p_expected_savings NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_funds NUMERIC;
  v_bills NUMERIC;
  v_withdrawn NUMERIC;
  v_savings NUMERIC;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_target_month IS NULL OR p_target_month !~ '^(January|February|March|April|May|June|July|August|September|October|November|December) [0-9]{4}$' THEN
    RAISE EXCEPTION 'Invalid billing month' USING ERRCODE = '22023';
  END IF;

  -- Serialize rollovers and withdrawals for this account.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::TEXT, 0));
  IF EXISTS (
    SELECT 1 FROM public.withdrawals
    WHERE user_id = v_user_id AND month = p_target_month AND amount = 0
      AND reason = 'ROLLOVER_' || p_target_month
  ) THEN
    RETURN jsonb_build_object('already_closed', true);
  END IF;

  INSERT INTO public.settings (user_id) VALUES (v_user_id)
  ON CONFLICT (user_id) DO NOTHING;
  SELECT ROUND(COALESCE(monthly_income, 0), 2) + ROUND(COALESCE(savings_account_balance, 0), 2)
  INTO v_funds FROM public.settings WHERE user_id = v_user_id FOR UPDATE;

  -- Existing bill edits wait until the preview check and close are complete.
  PERFORM 1 FROM public.bills
  WHERE user_id = v_user_id AND month = p_target_month FOR UPDATE;
  SELECT COALESCE(SUM(ROUND(amount, 2)), 0) INTO v_bills
  FROM public.bills
  WHERE user_id = v_user_id AND month = p_target_month
    AND STRPOS(UPPER(COALESCE(channel, '')), 'CC') = 0;
  SELECT COALESCE(SUM(ROUND(amount, 2)), 0) INTO v_withdrawn
  FROM public.withdrawals
  WHERE user_id = v_user_id AND month = p_target_month;

  v_savings := v_funds - v_bills - v_withdrawn;
  IF v_savings IS DISTINCT FROM p_expected_savings THEN
    RAISE EXCEPTION 'Rollover totals changed' USING ERRCODE = '40001';
  END IF;

  UPDATE public.bills SET status = 'Paid', paid_date = NOW()
  WHERE user_id = v_user_id AND month = p_target_month AND status IS DISTINCT FROM 'Paid';

  UPDATE public.settings SET savings_account_balance = v_savings, monthly_income = 0
  WHERE user_id = v_user_id;

  INSERT INTO public.withdrawals (user_id, month, amount, reason)
  VALUES (v_user_id, p_target_month, 0, 'ROLLOVER_' || p_target_month);

  RETURN jsonb_build_object('already_closed', false, 'new_savings', v_savings);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_cash_withdrawal(
  p_id UUID,
  p_month TEXT,
  p_amount NUMERIC,
  p_reason TEXT,
  p_date TIMESTAMPTZ
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR p_month IS NULL OR p_date IS NULL OR p_amount IS NULL
    OR p_amount::TEXT IN ('NaN', 'Infinity', '-Infinity') OR ROUND(p_amount, 2) <= 0 THEN
    RAISE EXCEPTION 'Invalid withdrawal' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::TEXT, 0));
  INSERT INTO public.withdrawals (id, user_id, month, amount, reason, date)
  VALUES (p_id, v_user_id, p_month, ROUND(p_amount, 2), p_reason, p_date)
  ON CONFLICT (id) DO NOTHING;

  IF FOUND AND EXISTS (
    SELECT 1 FROM public.withdrawals
    WHERE user_id = v_user_id AND month = p_month AND amount = 0
      AND reason = 'ROLLOVER_' || p_month
  ) THEN
    UPDATE public.settings
    SET savings_account_balance = ROUND(COALESCE(savings_account_balance, 0), 2) - ROUND(p_amount, 2)
    WHERE user_id = v_user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cannot adjust a closed month without a settings balance';
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_recurring_biller(
  p_template_id UUID,
  p_bill_id UUID,
  p_month TEXT,
  p_biller TEXT,
  p_statement_date TEXT,
  p_due_date TEXT,
  p_channel TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_template_id IS NULL OR p_bill_id IS NULL OR NULLIF(BTRIM(p_biller), '') IS NULL
    OR p_month IS NULL OR p_month !~ '^(January|February|March|April|May|June|July|August|September|October|November|December) [0-9]{4}$' THEN
    RAISE EXCEPTION 'Invalid biller details' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::TEXT, 0));
  IF EXISTS (SELECT 1 FROM public.bills WHERE id = p_bill_id AND user_id = v_user_id) THEN
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.withdrawals
    WHERE user_id = v_user_id AND month = p_month AND amount = 0
      AND reason = 'ROLLOVER_' || p_month
  ) THEN
    RAISE EXCEPTION 'Billing month is closed' USING ERRCODE = '40001';
  END IF;

  INSERT INTO public.recurring_bills (id, user_id, biller, statement_date, due_date, channel)
  VALUES (p_template_id, v_user_id, BTRIM(p_biller), p_statement_date, p_due_date, p_channel);
  INSERT INTO public.bills (id, user_id, month, biller, statement_date, due_date, channel, amount, status)
  VALUES (p_bill_id, v_user_id, p_month, BTRIM(p_biller), p_statement_date, p_due_date, p_channel, 0, 'Unpaid');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.close_billing_month(TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_cash_withdrawal(UUID, TEXT, NUMERIC, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.add_recurring_biller(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_billing_month(TEXT, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_cash_withdrawal(UUID, TEXT, NUMERIC, TEXT, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_recurring_biller(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

COMMIT;
