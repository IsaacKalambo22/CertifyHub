-- Email verification by 6-digit code instead of an emailed link.
-- Rows without a code_hash (links issued before this migration) can no longer verify anything.
ALTER TABLE "email_verification_token" ADD COLUMN "code_hash" TEXT,
ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
