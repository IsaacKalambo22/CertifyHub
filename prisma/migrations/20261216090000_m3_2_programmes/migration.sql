-- M3.2 Programmes: programmes and their grading configuration.
-- Additive only: no existing table, column or row is changed.
-- CreateEnum
CREATE TYPE "ProgrammeStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'IN_PROGRESS', 'COMPLETED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DeliveryMode" AS ENUM ('IN_PERSON', 'ONLINE', 'BLENDED');

-- CreateEnum
CREATE TYPE "GradingMode" AS ENUM ('NUMERICAL', 'PASS_FAIL');

-- CreateTable
CREATE TABLE "programme" (
    "id" TEXT NOT NULL,
    "organisation_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "provider" TEXT,
    "start_date" DATE,
    "end_date" DATE,
    "registration_deadline" DATE,
    "completion_date" DATE,
    "capacity" INTEGER,
    "delivery_mode" "DeliveryMode" NOT NULL,
    "location" TEXT,
    "self_enrolment_enabled" BOOLEAN NOT NULL DEFAULT false,
    "certificate_validity_months" INTEGER,
    "status" "ProgrammeStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_id" TEXT,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "programme_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "programme_grading" (
    "programme_id" TEXT NOT NULL,
    "mode" "GradingMode" NOT NULL,
    "minimum_score" DECIMAL(7,2),
    "maximum_score" DECIMAL(7,2),
    "passing_score" DECIMAL(7,2),
    "decimal_places" INTEGER NOT NULL DEFAULT 0,
    "grade_boundaries" JSONB,

    CONSTRAINT "programme_grading_pkey" PRIMARY KEY ("programme_id")
);

-- CreateIndex
CREATE INDEX "programme_organisation_id_status_start_date_idx" ON "programme"("organisation_id", "status", "start_date");

-- CreateIndex
CREATE INDEX "programme_created_by_id_idx" ON "programme"("created_by_id");

-- CreateIndex
CREATE INDEX "programme_updated_by_id_idx" ON "programme"("updated_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "programme_organisation_id_id_key" ON "programme"("organisation_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "programme_organisation_id_code_key" ON "programme"("organisation_id", "code");

-- AddForeignKey
ALTER TABLE "programme" ADD CONSTRAINT "programme_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "programme" ADD CONSTRAINT "programme_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "programme" ADD CONSTRAINT "programme_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "programme_grading" ADD CONSTRAINT "programme_grading_programme_id_fkey" FOREIGN KEY ("programme_id") REFERENCES "programme"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Check constraints (Prisma can't express these).
-- Codes are stored upper-case, so the (organisation_id, code) unique index is case-insensitive.
ALTER TABLE "programme"
    ADD CONSTRAINT "programme_code_format" CHECK ("code" ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'),
    ADD CONSTRAINT "programme_text_present" CHECK (
        btrim("title") <> '' AND btrim("description") <> '' AND btrim("provider") <> '' AND btrim("location") <> ''
    ),
    ADD CONSTRAINT "programme_dates_ordered" CHECK ("end_date" >= "start_date" AND "registration_deadline" <= "end_date"),
    ADD CONSTRAINT "programme_capacity_positive" CHECK ("capacity" >= 1),
    ADD CONSTRAINT "programme_validity_range" CHECK ("certificate_validity_months" BETWEEN 1 AND 600),
    -- A completion date exactly when the programme has been completed (archiving keeps it).
    ADD CONSTRAINT "programme_completion_date_status" CHECK (
        ("completion_date" IS NOT NULL) = ("status" IN ('COMPLETED', 'ARCHIVED'))
    );

-- A draft's numerical scores may be missing; whatever is present must be consistent.
-- Publishing needs all three, which the application checks.
ALTER TABLE "programme_grading"
    ADD CONSTRAINT "programme_grading_decimal_places" CHECK ("decimal_places" BETWEEN 0 AND 2),
    ADD CONSTRAINT "programme_grading_scores_mode" CHECK (
        "mode" = 'NUMERICAL'
        OR ("minimum_score" IS NULL AND "maximum_score" IS NULL AND "passing_score" IS NULL AND "grade_boundaries" IS NULL)
    ),
    ADD CONSTRAINT "programme_grading_scores_ordered" CHECK (
        "minimum_score" >= 0
        AND "minimum_score" < "maximum_score"
        AND "passing_score" BETWEEN "minimum_score" AND "maximum_score"
    );
