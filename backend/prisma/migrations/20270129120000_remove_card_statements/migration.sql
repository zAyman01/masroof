-- A paid statement may be the only record of a channel debit or payment allocation.
-- Require reconciliation before removing any live statements.
DO $$
BEGIN
  IF to_regclass('public.card_statements') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.card_statements) THEN
      RAISE EXCEPTION 'Reconcile and archive existing card statements before retiring statement tables';
    END IF;
  END IF;
END $$;
DROP TABLE IF EXISTS statement_requests;
DROP TABLE IF EXISTS card_statements;
