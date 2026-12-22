-- The link between a Ledger expense and a schedule row now says where the expense came from:
-- the plan created it, or the user linked an expense that was already recorded.
--
-- The column is added with a default, so the existing links stay plan payments and no row is
-- rewritten.
--
-- The rollout is safe before this migration is applied: the ordinary reads name the columns they
-- need and leave this one out, the ordinary payment path writes its link without it, and the paths
-- that write or read it ask the catalog first. Linking an expense is refused until the column is
-- here, so a link never exists without the column that says what it is.

-- AlterTable
ALTER TABLE "installment_payments" ADD COLUMN "origin" TEXT NOT NULL DEFAULT 'payment';
