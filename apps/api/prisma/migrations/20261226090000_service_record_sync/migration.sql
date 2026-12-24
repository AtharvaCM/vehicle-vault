-- Service records join the offline sync: a soft delete and a revision, as
-- reminders got in 20261225090000_reminder_sync. Additive. Line items have
-- neither: they change only with their record, whose row is written each time.

-- AlterTable
ALTER TABLE "MaintenanceRecord" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "MaintenanceRecord_revision_idx" ON "MaintenanceRecord"("revision");

-- Those of a vehicle deleted since went with it; now they say so themselves.
UPDATE "MaintenanceRecord" r SET "deletedAt" = v."deletedAt"
  FROM "Vehicle" v WHERE v."id" = r."vehicleId" AND v."deletedAt" IS NOT NULL;

-- The trigger first: numbering through it takes the lock that keeps a reader
-- from passing these rows by.
CREATE TRIGGER "stamp_sync_revision" BEFORE INSERT OR UPDATE ON "MaintenanceRecord"
  FOR EACH ROW EXECUTE FUNCTION "stamp_sync_revision"();

UPDATE "MaintenanceRecord" SET "revision" = 0;
