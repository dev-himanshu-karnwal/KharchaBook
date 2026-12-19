-- Atomic ledger writes, per-category budgets, server-side aggregates,
-- credit card billing-cycle ledger, and self-service account deletion.
--
-- Every write below runs inside a single Postgres function, so the row change
-- and the account balance changes either all commit or all roll back.
-- Functions are SECURITY INVOKER (RLS still applies) unless noted.

-- ============================================
-- 1. Helpers
-- ============================================

CREATE OR REPLACE FUNCTION public._require_uid()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;
  RETURN v_uid;
END;
$$;

-- Balance effect of a transaction on one account.
-- Asset: expense −, income +, transfer out −, transfer in +.
-- Liability (credit card): every sign flips (outstanding goes up on spend).
CREATE OR REPLACE FUNCTION public._txn_delta(
  p_nature text,
  p_type text,
  p_role text,
  p_amount numeric
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT
    (CASE
      WHEN p_type = 'expense' THEN -p_amount
      WHEN p_type = 'income' THEN p_amount
      WHEN p_type = 'transfer' AND p_role = 'primary' THEN -p_amount
      ELSE p_amount
    END)
    * (CASE WHEN p_nature = 'liability' THEN -1 ELSE 1 END);
$$;

-- Balance effect of a loan (or a repayment of it) on one account.
-- Asset: lending −, borrowing +; repayments reverse that. Liability flips.
CREATE OR REPLACE FUNCTION public._loan_delta(
  p_nature text,
  p_direction text,
  p_amount numeric,
  p_is_repayment boolean
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT
    (CASE WHEN p_direction = 'lent' THEN -p_amount ELSE p_amount END)
    * (CASE WHEN p_is_repayment THEN -1 ELSE 1 END)
    * (CASE WHEN p_nature = 'liability' THEN -1 ELSE 1 END);
$$;

CREATE OR REPLACE FUNCTION public._validate_money(p_amount numeric)
RETURNS void
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero';
  END IF;
  IF p_amount > 999999999999 THEN
    RAISE EXCEPTION 'Amount is too large';
  END IF;
  IF p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'Amount can have at most 2 decimal places';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public._validate_entry_date(p_date date)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'Date is required';
  END IF;
  IF p_date < DATE '1970-01-01' OR p_date > CURRENT_DATE + 366 THEN
    RAISE EXCEPTION 'Date is out of range';
  END IF;
END;
$$;

-- Returns the account's nature; raises if it isn't the caller's.
CREATE OR REPLACE FUNCTION public._owned_account_nature(
  p_uid uuid,
  p_account_id uuid,
  p_require_active boolean
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_nature text;
  v_active boolean;
BEGIN
  SELECT nature, is_active INTO v_nature, v_active
  FROM public.accounts
  WHERE id = p_account_id AND user_id = p_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found';
  END IF;
  IF p_require_active AND NOT v_active THEN
    RAISE EXCEPTION 'Account is inactive. Activate it first.';
  END IF;
  RETURN v_nature;
END;
$$;

-- ============================================
-- 2. Transactions
-- ============================================

CREATE OR REPLACE FUNCTION public._validate_transaction(
  p_uid uuid,
  p_account_id uuid,
  p_category_id uuid,
  p_type text,
  p_amount numeric,
  p_date date,
  p_transfer_to_account_id uuid,
  p_description text,
  p_previous_account_ids uuid[]
)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_category_type text;
BEGIN
  IF p_type IS NULL OR p_type NOT IN ('income', 'expense', 'transfer') THEN
    RAISE EXCEPTION 'Invalid transaction type';
  END IF;

  PERFORM public._validate_money(p_amount);
  PERFORM public._validate_entry_date(p_date);

  IF p_description IS NOT NULL AND length(p_description) > 500 THEN
    RAISE EXCEPTION 'Description must be 500 characters or fewer';
  END IF;

  -- Inactive accounts may stay on an edited transaction, but can't be newly used.
  PERFORM public._owned_account_nature(
    p_uid,
    p_account_id,
    NOT COALESCE(p_account_id = ANY (p_previous_account_ids), false)
  );

  IF p_type = 'transfer' THEN
    IF p_transfer_to_account_id IS NULL THEN
      RAISE EXCEPTION 'Choose an account to transfer to';
    END IF;
    IF p_transfer_to_account_id = p_account_id THEN
      RAISE EXCEPTION 'Transfer accounts must be different';
    END IF;
    IF p_category_id IS NOT NULL THEN
      RAISE EXCEPTION 'Transfers cannot have a category';
    END IF;
    PERFORM public._owned_account_nature(
      p_uid,
      p_transfer_to_account_id,
      NOT COALESCE(p_transfer_to_account_id = ANY (p_previous_account_ids), false)
    );
  ELSE
    IF p_transfer_to_account_id IS NOT NULL THEN
      RAISE EXCEPTION 'Only transfers can have a destination account';
    END IF;
    IF p_category_id IS NOT NULL THEN
      SELECT type INTO v_category_type
      FROM public.categories
      WHERE id = p_category_id
        AND (is_system = true OR user_id = p_uid);

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Category not found';
      END IF;
      IF v_category_type <> p_type THEN
        RAISE EXCEPTION 'Category type does not match the transaction type';
      END IF;
    END IF;
  END IF;
END;
$$;

-- Per-account balance deltas a transaction causes.
CREATE OR REPLACE FUNCTION public._transaction_deltas(p_txn public.transactions)
RETURNS TABLE (account_id uuid, delta numeric)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT a.id, public._txn_delta(a.nature, p_txn.type, 'primary', p_txn.amount)
  FROM public.accounts a
  WHERE a.id = p_txn.account_id
  UNION ALL
  SELECT a.id, public._txn_delta(a.nature, 'transfer', 'destination', p_txn.amount)
  FROM public.accounts a
  WHERE p_txn.type = 'transfer' AND a.id = p_txn.transfer_to_account_id;
$$;

-- Applies the net balance change of going from p_old to p_new (either may be
-- NULL for create/delete). Netting per account means an edit never trips the
-- "outstanding cannot become negative" check halfway through. Accounts are
-- locked in id order to avoid deadlocks.
CREATE OR REPLACE FUNCTION public._apply_transaction_change(
  p_old public.transactions,
  p_new public.transactions
)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_d record;
BEGIN
  FOR v_d IN
    SELECT x.account_id, SUM(x.delta) AS delta
    FROM (
      SELECT d.account_id, -d.delta AS delta
      FROM public._transaction_deltas(p_old) d
      WHERE p_old.id IS NOT NULL
      UNION ALL
      SELECT d.account_id, d.delta
      FROM public._transaction_deltas(p_new) d
      WHERE p_new.id IS NOT NULL
    ) x
    GROUP BY x.account_id
    HAVING SUM(x.delta) <> 0
    ORDER BY x.account_id
  LOOP
    PERFORM public.adjust_account_balance(v_d.account_id, v_d.delta);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_transaction(
  p_account_id uuid,
  p_category_id uuid,
  p_type text,
  p_amount numeric,
  p_description text,
  p_date date,
  p_transfer_to_account_id uuid
)
RETURNS public.transactions
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public._require_uid();
  v_row public.transactions;
BEGIN
  PERFORM public._validate_transaction(
    v_uid, p_account_id, p_category_id, p_type, p_amount, p_date,
    p_transfer_to_account_id, p_description, NULL
  );

  INSERT INTO public.transactions (
    user_id, account_id, category_id, type, amount, description, date,
    transfer_to_account_id
  )
  VALUES (
    v_uid, p_account_id, p_category_id, p_type, p_amount,
    NULLIF(btrim(p_description), ''), p_date, p_transfer_to_account_id
  )
  RETURNING * INTO v_row;

  PERFORM public._apply_transaction_change(NULL, v_row);
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_transaction(
  p_id uuid,
  p_account_id uuid,
  p_category_id uuid,
  p_type text,
  p_amount numeric,
  p_description text,
  p_date date,
  p_transfer_to_account_id uuid
)
RETURNS public.transactions
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public._require_uid();
  v_old public.transactions;
  v_row public.transactions;
BEGIN
  SELECT * INTO v_old
  FROM public.transactions
  WHERE id = p_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  PERFORM public._validate_transaction(
    v_uid, p_account_id, p_category_id, p_type, p_amount, p_date,
    p_transfer_to_account_id, p_description,
    ARRAY[v_old.account_id, v_old.transfer_to_account_id]
  );

  UPDATE public.transactions
  SET account_id = p_account_id,
      category_id = p_category_id,
      type = p_type,
      amount = p_amount,
      description = NULLIF(btrim(p_description), ''),
      date = p_date,
      transfer_to_account_id = p_transfer_to_account_id
  WHERE id = p_id
  RETURNING * INTO v_row;

  PERFORM public._apply_transaction_change(v_old, v_row);
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_transaction(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public._require_uid();
  v_old public.transactions;
BEGIN
  SELECT * INTO v_old
  FROM public.transactions
  WHERE id = p_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaction not found';
  END IF;

  PERFORM public._apply_transaction_change(v_old, NULL);
  DELETE FROM public.transactions WHERE id = p_id;
END;
$$;

-- ============================================
-- 3. Loans and repayments
-- ============================================

CREATE OR REPLACE FUNCTION public.create_loan(
  p_account_id uuid,
  p_person_name text,
  p_direction text,
  p_amount numeric,
  p_date date,
  p_description text
)
RETURNS public.personal_loans
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public._require_uid();
  v_nature text;
  v_row public.personal_loans;
BEGIN
  IF p_direction IS NULL OR p_direction NOT IN ('lent', 'borrowed') THEN
    RAISE EXCEPTION 'Invalid loan direction';
  END IF;
  IF p_person_name IS NULL OR btrim(p_person_name) = '' THEN
    RAISE EXCEPTION 'Person name is required';
  END IF;
  IF length(btrim(p_person_name)) > 100 THEN
    RAISE EXCEPTION 'Person name must be 100 characters or fewer';
  END IF;
  IF p_description IS NOT NULL AND length(p_description) > 500 THEN
    RAISE EXCEPTION 'Description must be 500 characters or fewer';
  END IF;
  PERFORM public._validate_money(p_amount);
  PERFORM public._validate_entry_date(p_date);

  v_nature := public._owned_account_nature(v_uid, p_account_id, true);

  INSERT INTO public.personal_loans (
    user_id, account_id, person_name, direction, amount, date, description
  )
  VALUES (
    v_uid, p_account_id, btrim(p_person_name), p_direction, p_amount, p_date,
    NULLIF(btrim(p_description), '')
  )
  RETURNING * INTO v_row;

  PERFORM public.adjust_account_balance(
    p_account_id,
    public._loan_delta(v_nature, p_direction, p_amount, false)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_loan(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public._require_uid();
  v_loan public.personal_loans;
  v_rep record;
  v_nature text;
BEGIN
  SELECT * INTO v_loan
  FROM public.personal_loans
  WHERE id = p_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan not found';
  END IF;
  IF v_loan.is_written_off THEN
    RAISE EXCEPTION 'Restore this loan before deleting. Written-off loans are kept for your records.';
  END IF;

  FOR v_rep IN
    SELECT r.account_id, r.amount, a.nature
    FROM public.loan_repayments r
    JOIN public.accounts a ON a.id = r.account_id
    WHERE r.loan_id = p_id
  LOOP
    PERFORM public.adjust_account_balance(
      v_rep.account_id,
      -public._loan_delta(v_rep.nature, v_loan.direction, v_rep.amount, true)
    );
  END LOOP;

  SELECT nature INTO v_nature FROM public.accounts WHERE id = v_loan.account_id;
  PERFORM public.adjust_account_balance(
    v_loan.account_id,
    -public._loan_delta(v_nature, v_loan.direction, v_loan.amount, false)
  );

  DELETE FROM public.personal_loans WHERE id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_repayment(
  p_loan_id uuid,
  p_account_id uuid,
  p_amount numeric,
  p_date date,
  p_description text
)
RETURNS public.loan_repayments
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public._require_uid();
  v_loan public.personal_loans;
  v_repaid numeric;
  v_outstanding numeric;
  v_nature text;
  v_row public.loan_repayments;
BEGIN
  SELECT * INTO v_loan
  FROM public.personal_loans
  WHERE id = p_loan_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Loan not found';
  END IF;
  IF v_loan.is_written_off THEN
    RAISE EXCEPTION 'Cannot add repayment to a written-off loan';
  END IF;
  IF p_description IS NOT NULL AND length(p_description) > 500 THEN
    RAISE EXCEPTION 'Description must be 500 characters or fewer';
  END IF;
  PERFORM public._validate_money(p_amount);
  PERFORM public._validate_entry_date(p_date);

  SELECT COALESCE(SUM(amount), 0) INTO v_repaid
  FROM public.loan_repayments
  WHERE loan_id = p_loan_id;

  v_outstanding := v_loan.amount - v_repaid;
  IF p_amount > v_outstanding THEN
    RAISE EXCEPTION 'Repayment exceeds outstanding balance of %', v_outstanding;
  END IF;

  v_nature := public._owned_account_nature(v_uid, p_account_id, true);

  INSERT INTO public.loan_repayments (
    user_id, loan_id, account_id, amount, date, description
  )
  VALUES (
    v_uid, p_loan_id, p_account_id, p_amount, p_date,
    NULLIF(btrim(p_description), '')
  )
  RETURNING * INTO v_row;

  PERFORM public.adjust_account_balance(
    p_account_id,
    public._loan_delta(v_nature, v_loan.direction, p_amount, true)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_repayment(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := public._require_uid();
  v_rep public.loan_repayments;
  v_direction text;
  v_nature text;
BEGIN
  SELECT * INTO v_rep
  FROM public.loan_repayments
  WHERE id = p_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Repayment not found';
  END IF;

  SELECT direction INTO v_direction
  FROM public.personal_loans
  WHERE id = v_rep.loan_id
  FOR UPDATE;

  SELECT nature INTO v_nature FROM public.accounts WHERE id = v_rep.account_id;

  PERFORM public.adjust_account_balance(
    v_rep.account_id,
    -public._loan_delta(v_nature, v_direction, v_rep.amount, true)
  );

  DELETE FROM public.loan_repayments WHERE id = p_id;
END;
$$;

-- ============================================
-- 4. Per-category budgets
-- ============================================

ALTER TABLE public.expense_budgets
  ADD COLUMN IF NOT EXISTS category_id uuid
    REFERENCES public.categories(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_expense_budgets_category
  ON public.expense_budgets(category_id)
  WHERE category_id IS NOT NULL;

-- Speeds up per-category spend sums.
CREATE INDEX IF NOT EXISTS idx_txn_user_type_date
  ON public.transactions(user_id, type, date);

CREATE OR REPLACE FUNCTION public.get_budgets_with_spent()
RETURNS TABLE (
  id uuid,
  user_id uuid,
  amount numeric,
  period_type text,
  name text,
  start_date date,
  end_date date,
  category_id uuid,
  created_at timestamptz,
  updated_at timestamptz,
  spent numeric
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT
    b.id, b.user_id, b.amount, b.period_type, b.name, b.start_date,
    b.end_date, b.category_id, b.created_at, b.updated_at,
    COALESCE((
      SELECT SUM(t.amount)
      FROM public.transactions t
      WHERE t.user_id = b.user_id
        AND t.type = 'expense'
        AND t.date BETWEEN b.start_date AND b.end_date
        AND (b.category_id IS NULL OR t.category_id = b.category_id)
    ), 0) AS spent
  FROM public.expense_budgets b
  WHERE b.user_id = (SELECT auth.uid())
  ORDER BY b.start_date DESC, b.created_at DESC;
$$;

-- ============================================
-- 5. Aggregates (no row cap: totals come from the database)
-- ============================================

CREATE OR REPLACE FUNCTION public.get_cash_flow_by_month(
  p_start date,
  p_end date
)
RETURNS TABLE (
  month date,
  income numeric,
  expense numeric,
  transaction_count bigint
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT
    date_trunc('month', t.date)::date AS month,
    COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0) AS income,
    COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0) AS expense,
    COUNT(*) AS transaction_count
  FROM public.transactions t
  WHERE t.user_id = (SELECT auth.uid())
    AND t.type IN ('income', 'expense')
    AND t.date BETWEEN p_start AND p_end
  GROUP BY 1
  ORDER BY 1;
$$;

CREATE OR REPLACE FUNCTION public.get_category_totals(
  p_start date,
  p_end date
)
RETURNS TABLE (
  category_id uuid,
  type text,
  amount numeric,
  transaction_count bigint
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT t.category_id, t.type, SUM(t.amount), COUNT(*)
  FROM public.transactions t
  WHERE t.user_id = (SELECT auth.uid())
    AND t.type IN ('income', 'expense')
    AND t.date BETWEEN p_start AND p_end
  GROUP BY t.category_id, t.type;
$$;

-- Categories referenced by any transaction or budget (these can't be deleted).
CREATE OR REPLACE FUNCTION public.get_used_category_ids()
RETURNS TABLE (category_id uuid)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT DISTINCT t.category_id
  FROM public.transactions t
  WHERE t.user_id = (SELECT auth.uid()) AND t.category_id IS NOT NULL
  UNION
  SELECT DISTINCT b.category_id
  FROM public.expense_budgets b
  WHERE b.user_id = (SELECT auth.uid()) AND b.category_id IS NOT NULL;
$$;

-- ============================================
-- 6. Credit card ledger for billing cycles
--    Net change to each card's outstanding, per day and kind, since p_since.
--    kind: charge (purchase / cash advance), refund, payment, loan.
-- ============================================

CREATE OR REPLACE FUNCTION public.get_card_ledger(p_since date)
RETURNS TABLE (
  account_id uuid,
  entry_date date,
  kind text,
  delta numeric
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH cards AS (
    SELECT id
    FROM public.accounts
    WHERE user_id = (SELECT auth.uid()) AND nature = 'liability'
  ),
  entries AS (
    SELECT
      t.account_id,
      t.date AS entry_date,
      CASE t.type WHEN 'income' THEN 'refund' ELSE 'charge' END AS kind,
      public._txn_delta('liability', t.type, 'primary', t.amount) AS delta
    FROM public.transactions t
    JOIN cards c ON c.id = t.account_id
    WHERE t.date >= p_since

    UNION ALL

    SELECT
      t.transfer_to_account_id,
      t.date,
      'payment',
      public._txn_delta('liability', 'transfer', 'destination', t.amount)
    FROM public.transactions t
    JOIN cards c ON c.id = t.transfer_to_account_id
    WHERE t.type = 'transfer' AND t.date >= p_since

    UNION ALL

    SELECT
      l.account_id,
      l.date,
      'loan',
      public._loan_delta('liability', l.direction, l.amount, false)
    FROM public.personal_loans l
    JOIN cards c ON c.id = l.account_id
    WHERE l.date >= p_since

    UNION ALL

    SELECT
      r.account_id,
      r.date,
      'loan',
      public._loan_delta('liability', l.direction, r.amount, true)
    FROM public.loan_repayments r
    JOIN public.personal_loans l ON l.id = r.loan_id
    JOIN cards c ON c.id = r.account_id
    WHERE r.date >= p_since
  )
  SELECT account_id, entry_date, kind, SUM(delta)
  FROM entries
  GROUP BY account_id, entry_date, kind
  ORDER BY account_id, entry_date;
$$;

-- ============================================
-- 7. Delete my account (SECURITY DEFINER: removes the auth user)
-- ============================================

CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '28000';
  END IF;

  DELETE FROM public.loan_repayments WHERE user_id = v_uid;
  DELETE FROM public.personal_loans WHERE user_id = v_uid;
  DELETE FROM public.expense_budgets WHERE user_id = v_uid;
  DELETE FROM public.transactions WHERE user_id = v_uid;
  DELETE FROM public.categories WHERE user_id = v_uid AND is_system = false;
  DELETE FROM public.accounts WHERE user_id = v_uid;
  DELETE FROM auth.users WHERE id = v_uid;
END;
$$;

-- ============================================
-- 8. Privileges: app functions for signed-in users only
-- ============================================

DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public._require_uid()',
    'public._txn_delta(text, text, text, numeric)',
    'public._loan_delta(text, text, numeric, boolean)',
    'public._validate_money(numeric)',
    'public._validate_entry_date(date)',
    'public._owned_account_nature(uuid, uuid, boolean)',
    'public._validate_transaction(uuid, uuid, uuid, text, numeric, date, uuid, text, uuid[])',
    'public._transaction_deltas(public.transactions)',
    'public._apply_transaction_change(public.transactions, public.transactions)',
    'public.create_transaction(uuid, uuid, text, numeric, text, date, uuid)',
    'public.update_transaction(uuid, uuid, uuid, text, numeric, text, date, uuid)',
    'public.delete_transaction(uuid)',
    'public.create_loan(uuid, text, text, numeric, date, text)',
    'public.delete_loan(uuid)',
    'public.create_repayment(uuid, uuid, numeric, date, text)',
    'public.delete_repayment(uuid)',
    'public.get_budgets_with_spent()',
    'public.get_cash_flow_by_month(date, date)',
    'public.get_category_totals(date, date)',
    'public.get_used_category_ids()',
    'public.get_card_ledger(date)',
    'public.delete_my_account()'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn);
  END LOOP;
END $$;
