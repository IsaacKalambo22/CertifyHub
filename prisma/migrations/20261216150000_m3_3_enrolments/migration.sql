-- M3.3 Enrolments: participants in programmes, with their status history.
-- Additive only: no existing table, column or row is changed.

-- CreateEnum
CREATE TYPE "EnrolmentStatus" AS ENUM ('REGISTERED', 'ENROLLED', 'IN_PROGRESS', 'COMPLETED', 'WITHDRAWN', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EnrolmentSource" AS ENUM ('SELF', 'ADMIN', 'IMPORT');

-- CreateTable
CREATE TABLE "enrolment" (
    "id" TEXT NOT NULL,
    "organisation_id" TEXT NOT NULL,
    "enrolment_number" TEXT NOT NULL,
    "participant_id" TEXT NOT NULL,
    "programme_id" TEXT NOT NULL,
    "source" "EnrolmentSource" NOT NULL,
    "status" "EnrolmentStatus" NOT NULL,
    "registered_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ,
    "created_by_id" TEXT,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "enrolment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrolment_history" (
    "id" TEXT NOT NULL,
    "enrolment_id" TEXT NOT NULL,
    "previous_status" "EnrolmentStatus",
    "new_status" "EnrolmentStatus" NOT NULL,
    "reason" TEXT,
    "changed_by_id" TEXT,
    "changed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enrolment_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "enrolment_organisation_id_programme_id_status_idx" ON "enrolment"("organisation_id", "programme_id", "status");

-- CreateIndex
CREATE INDEX "enrolment_organisation_id_participant_id_idx" ON "enrolment"("organisation_id", "participant_id");

-- CreateIndex
CREATE INDEX "enrolment_organisation_id_status_idx" ON "enrolment"("organisation_id", "status");

-- CreateIndex
CREATE INDEX "enrolment_created_by_id_idx" ON "enrolment"("created_by_id");

-- CreateIndex
CREATE INDEX "enrolment_updated_by_id_idx" ON "enrolment"("updated_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrolment_organisation_id_id_key" ON "enrolment"("organisation_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "enrolment_organisation_id_enrolment_number_key" ON "enrolment"("organisation_id", "enrolment_number");

-- CreateIndex
CREATE INDEX "enrolment_history_enrolment_id_changed_at_idx" ON "enrolment_history"("enrolment_id", "changed_at");

-- CreateIndex
CREATE INDEX "enrolment_history_changed_by_id_idx" ON "enrolment_history"("changed_by_id");

-- AddForeignKey
ALTER TABLE "enrolment" ADD CONSTRAINT "enrolment_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolment" ADD CONSTRAINT "enrolment_organisation_id_participant_id_fkey" FOREIGN KEY ("organisation_id", "participant_id") REFERENCES "participant"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolment" ADD CONSTRAINT "enrolment_organisation_id_programme_id_fkey" FOREIGN KEY ("organisation_id", "programme_id") REFERENCES "programme"("organisation_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolment" ADD CONSTRAINT "enrolment_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolment" ADD CONSTRAINT "enrolment_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolment_history" ADD CONSTRAINT "enrolment_history_enrolment_id_fkey" FOREIGN KEY ("enrolment_id") REFERENCES "enrolment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolment_history" ADD CONSTRAINT "enrolment_history_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- BR-004: one active enrolment per participant and programme. A withdrawn or
-- cancelled enrolment stays as history and doesn't block enrolling again.
CREATE UNIQUE INDEX "enrolment_active_unique"
    ON "enrolment" ("participant_id", "programme_id")
    WHERE "status" NOT IN ('WITHDRAWN', 'CANCELLED');

-- Check constraints (Prisma can't express these).
ALTER TABLE "enrolment"
    ADD CONSTRAINT "enrolment_number_format" CHECK ("enrolment_number" ~ '^E-[0-9]{6,}$'),
    ADD CONSTRAINT "enrolment_completed_at_status" CHECK (("completed_at" IS NOT NULL) = ("status" = 'COMPLETED'));

ALTER TABLE "enrolment_history"
    ADD CONSTRAINT "enrolment_history_reason_present" CHECK (btrim("reason") <> ''),
    -- Leaving a programme is always explained.
    ADD CONSTRAINT "enrolment_history_exit_reason" CHECK ("new_status" NOT IN ('WITHDRAWN', 'CANCELLED') OR "reason" IS NOT NULL),
    ADD CONSTRAINT "enrolment_history_changed" CHECK ("previous_status" IS DISTINCT FROM "new_status");
