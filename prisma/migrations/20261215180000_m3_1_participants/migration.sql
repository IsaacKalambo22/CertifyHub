-- M3.1 Participants: participant records and organisation-scoped number sequences.
-- Additive only: no existing table, column or row is changed.

-- Fast "contains" search on names, email and number. A trusted extension since
-- PostgreSQL 13: the database owner can create it, a superuser isn't needed.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateEnum
CREATE TYPE "ParticipantStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('FEMALE', 'MALE', 'OTHER');

-- CreateTable
CREATE TABLE "participant" (
    "id" TEXT NOT NULL,
    "organisation_id" TEXT NOT NULL,
    "participant_number" TEXT NOT NULL,
    "first_name" TEXT NOT NULL,
    "middle_name" TEXT,
    "last_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "gender" "Gender",
    "date_of_birth" DATE,
    "nationality" TEXT,
    "address" TEXT,
    "status" "ParticipantStatus" NOT NULL DEFAULT 'ACTIVE',
    "name_key" TEXT NOT NULL,
    "last_name_key" TEXT NOT NULL,
    "search_text" TEXT NOT NULL,
    "created_by_id" TEXT,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "participant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "number_sequence" (
    "organisation_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "next_value" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "number_sequence_pkey" PRIMARY KEY ("organisation_id","key")
);

-- CreateIndex
CREATE INDEX "participant_organisation_id_status_last_name_key_idx" ON "participant"("organisation_id", "status", "last_name_key");

-- CreateIndex
CREATE INDEX "participant_organisation_id_last_name_key_idx" ON "participant"("organisation_id", "last_name_key");

-- CreateIndex
CREATE INDEX "participant_organisation_id_date_of_birth_idx" ON "participant"("organisation_id", "date_of_birth");

-- CreateIndex
CREATE INDEX "participant_search_text_idx" ON "participant" USING GIN ("search_text" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "participant_created_by_id_idx" ON "participant"("created_by_id");

-- CreateIndex
CREATE INDEX "participant_updated_by_id_idx" ON "participant"("updated_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "participant_organisation_id_id_key" ON "participant"("organisation_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "participant_organisation_id_participant_number_key" ON "participant"("organisation_id", "participant_number");

-- CreateIndex
CREATE UNIQUE INDEX "participant_organisation_id_email_key" ON "participant"("organisation_id", "email");

-- AddForeignKey
ALTER TABLE "participant" ADD CONSTRAINT "participant_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participant" ADD CONSTRAINT "participant_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "participant" ADD CONSTRAINT "participant_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "number_sequence" ADD CONSTRAINT "number_sequence_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Check constraints (Prisma can't express these).
-- Lower-case email makes the (organisation_id, email) unique index case-insensitive.
ALTER TABLE "participant"
    ADD CONSTRAINT "participant_number_format" CHECK ("participant_number" ~ '^P-[0-9]{6,}$'),
    ADD CONSTRAINT "participant_email_normalised" CHECK ("email" = lower("email") AND "email" ~ '^[^[:space:]]+@[^[:space:]]+$'),
    ADD CONSTRAINT "participant_phone_normalised" CHECK ("phone" ~ '^\+?[0-9]{6,15}$'),
    ADD CONSTRAINT "participant_nationality_code" CHECK ("nationality" ~ '^[A-Z]{2}$'),
    ADD CONSTRAINT "participant_date_of_birth_range" CHECK ("date_of_birth" >= DATE '1900-01-01'),
    ADD CONSTRAINT "participant_names_present" CHECK (btrim("first_name") <> '' AND btrim("last_name") <> '' AND btrim("middle_name") <> '');

ALTER TABLE "number_sequence"
    ADD CONSTRAINT "number_sequence_next_value_positive" CHECK ("next_value" >= 1);
