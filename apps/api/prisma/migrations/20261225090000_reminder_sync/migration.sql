-- Reminders join the offline sync: a soft delete and a revision, as the other
-- synced tables got in 20261224090000_offline_sync. Additive.

-- AlterTable
ALTER TABLE "Reminder" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "Reminder_revision_idx" ON "Reminder"("revision");

-- Those of a vehicle deleted since went with it; now they say so themselves.
UPDATE "Reminder" r SET "deletedAt" = v."deletedAt"
  FROM "Vehicle" v WHERE v."id" = r."vehicleId" AND v."deletedAt" IS NOT NULL;

-- The trigger first: numbering through it takes the lock that keeps a reader
-- from passing these rows by.
CREATE TRIGGER "stamp_sync_revision" BEFORE INSERT OR UPDATE ON "Reminder"
  FOR EACH ROW EXECUTE FUNCTION "stamp_sync_revision"();
UPDATE "Reminder" SET "revision" = 0;
