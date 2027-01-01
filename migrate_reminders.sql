-- Step 3 of 3. Run once in the Supabase SQL editor, after migrate_reliability.sql and before
-- deploying this app version. It is safe to run again.
BEGIN;

-- 1. Reminders and notes. A row without a date is a note.
CREATE TABLE IF NOT EXISTS public.reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  notes TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 10000),
  amount NUMERIC CHECK (amount >= 0),
  due_on DATE,
  repeats TEXT NOT NULL DEFAULT 'none'
    CHECK (repeats IN ('none', 'weekly', 'monthly', 'quarterly', 'yearly')),
  anchor_day SMALLINT CHECK (anchor_day BETWEEN 1 AND 31),
  notify_days_before SMALLINT NOT NULL DEFAULT 3 CHECK (notify_days_before BETWEEN 0 AND 60),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (repeats = 'none' OR due_on IS NOT NULL)
);

-- Notes could hold only 500 characters before.
ALTER TABLE public.reminders
  DROP CONSTRAINT IF EXISTS reminders_notes_check,
  ADD CONSTRAINT reminders_notes_check CHECK (char_length(notes) <= 10000);

CREATE INDEX IF NOT EXISTS idx_reminders_user_due ON public.reminders (user_id, due_on);

ALTER TABLE public.reminders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage their own reminders" ON public.reminders;
CREATE POLICY "Users can manage their own reminders" ON public.reminders
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.reminders FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reminders TO authenticated;
-- The daily Telegram job reads reminders with the service role.
GRANT SELECT ON public.reminders TO service_role;

-- 2. Month-end close: a channel counts as a credit card only when "CC" is not
-- followed by another letter, so "Savings Account" is no longer left out.
-- Same rule as isCreditCardChannel in src/lib/money.js. The rest is unchanged.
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
    AND UPPER(COALESCE(channel, '')) !~ 'CC([^A-Z]|$)';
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

REVOKE EXECUTE ON FUNCTION public.close_billing_month(TEXT, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_billing_month(TEXT, NUMERIC) TO authenticated;

COMMIT;

-- Make the new table available to the app right away.
NOTIFY pgrst, 'reload schema';
