
-- CreateEnum
CREATE TYPE "ImportType" AS ENUM ('PARTICIPANTS', 'ENROLMENTS');

-- CreateEnum
CREATE TYPE "ImportFormat" AS ENUM ('CSV', 'XLSX');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('UPLOADED', 'AWAITING_REVIEW', 'READY', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('VALID', 'INVALID', 'DUPLICATE', 'UNMATCHED', 'COMMITTED', 'SKIPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "ImportRowAction" AS ENUM ('SKIP', 'UPDATE', 'CREATE');

-- AlterTable
ALTER TABLE "enrolment" ADD COLUMN     "import_batch_id" TEXT;

-- CreateTable
CREATE TABLE "import_batch" (
    "id" TEXT NOT NULL,
    "organisation_id" TEXT NOT NULL,
    "type" "ImportType" NOT NULL,
    "programme_id" TEXT,
    "file_name" TEXT NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "format" "ImportFormat" NOT NULL,
    "row_count" INTEGER NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'UPLOADED',
    "options" JSONB NOT NULL DEFAULT '{}',
    "summary" JSONB,
    "uploaded_by_id" TEXT,
    "confirmed_by_id" TEXT,
    "idempotency_key" TEXT,
    "confirmed_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "data_expires_at" TIMESTAMPTZ NOT NULL,
    "data_purged_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "import_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_row" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "row_number" INTEGER NOT NULL,
    "raw_data" JSONB,
    "normalised_data" JSONB,
    "status" "ImportRowStatus",
    "errors" JSONB NOT NULL DEFAULT '[]',
    "matches" JSONB,
    "action" "ImportRowAction",
    "target_entity_id" TEXT,
    "processed_at" TIMESTAMPTZ,

    CONSTRAINT "import_row_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_column_mapping" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "column_index" INTEGER NOT NULL,
    "header" TEXT NOT NULL,
    "target_field" TEXT,

    CONSTRAINT "import_column_mapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "import_batch_organisation_id_created_at_idx" ON "import_batch"("organisation_id", "created_at");

-- CreateIndex
CREATE INDEX "import_batch_organisation_id_file_sha256_idx" ON "import_batch"("organisation_id", "file_sha256");

-- CreateIndex
CREATE INDEX "import_batch_programme_id_idx" ON "import_batch"("programme_id");

-- CreateIndex
CREATE INDEX "import_batch_uploaded_by_id_idx" ON "import_batch"("uploaded_by_id");

-- CreateIndex
CREATE INDEX "import_batch_confirmed_by_id_idx" ON "import_batch"("confirmed_by_id");

-- CreateIndex
CREATE INDEX "import_batch_data_expires_at_idx" ON "import_batch"("data_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "import_batch_organisation_id_id_key" ON "import_batch"("organisation_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "import_batch_organisation_id_idempotency_key_key" ON "import_batch"("organisation_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "import_row_batch_id_status_idx" ON "import_row"("batch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "import_row_batch_id_row_number_key" ON "import_row"("batch_id", "row_number");

-- CreateIndex
CREATE UNIQUE INDEX "import_column_mapping_batch_id_column_index_key" ON "import_column_mapping"("batch_id", "column_index");

-- CreateIndex
CREATE UNIQUE INDEX "import_column_mapping_batch_id_target_field_key" ON "import_column_mapping"("batch_id", "target_field");

-- CreateIndex
CREATE INDEX "enrolment_import_batch_id_idx" ON "enrolment"("import_batch_id");

-- AddForeignKey
ALTER TABLE "enrolment" ADD CONSTRAINT "enrolment_organisation_id_import_batch_id_fkey" FOREIGN KEY ("organisation_id", "import_batch_id") REFERENCES "import_batch"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_programme_id_fkey" FOREIGN KEY ("programme_id") REFERENCES "programme"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batch" ADD CONSTRAINT "import_batch_confirmed_by_id_fkey" FOREIGN KEY ("confirmed_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_row" ADD CONSTRAINT "import_row_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "import_batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_column_mapping" ADD CONSTRAINT "import_column_mapping_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "import_batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Checks (M3.4). Limits match docs/SECURITY.md §5: 2 MB and 1,000 rows.
ALTER TABLE "import_batch"
  ADD CONSTRAINT "import_batch_file_sha256_format" CHECK ("file_sha256" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "import_batch_file_size_range" CHECK ("file_size" BETWEEN 1 AND 2097152),
  ADD CONSTRAINT "import_batch_row_count_range" CHECK ("row_count" BETWEEN 1 AND 1000),
  ADD CONSTRAINT "import_batch_file_name_present" CHECK (length(btrim("file_name")) BETWEEN 1 AND 255),
  ADD CONSTRAINT "import_batch_programme_type" CHECK ("programme_id" IS NULL OR "type" = 'ENROLMENTS'),
  ADD CONSTRAINT "import_batch_confirmed" CHECK (("idempotency_key" IS NULL) = ("confirmed_at" IS NULL));

ALTER TABLE "import_row"
  ADD CONSTRAINT "import_row_number_after_header" CHECK ("row_number" >= 2),
  ADD CONSTRAINT "import_row_errors_array" CHECK (jsonb_typeof("errors") = 'array');
