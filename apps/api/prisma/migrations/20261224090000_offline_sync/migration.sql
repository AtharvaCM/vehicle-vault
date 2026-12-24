-- Offline sync groundwork: soft deletes, a revision on every synced row, and a
-- grace window for refresh tokens. Additive, apart from the plate index, which
-- becomes partial.

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "VehicleMember" ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "AuthSession" ADD COLUMN     "previousRefreshTokenHash" CHAR(64),
ADD COLUMN     "rotatedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "FuelLog" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "InsurancePolicy" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Warranty" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ComplianceDocument" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "VehicleLoan" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "Vehicle_revision_idx" ON "Vehicle"("revision");

-- CreateIndex
CREATE UNIQUE INDEX "AuthSession_previousRefreshTokenHash_key" ON "AuthSession"("previousRefreshTokenHash");

-- CreateIndex
CREATE INDEX "Attachment_revision_idx" ON "Attachment"("revision");

-- CreateIndex
CREATE INDEX "FuelLog_revision_idx" ON "FuelLog"("revision");

-- CreateIndex
CREATE INDEX "InsurancePolicy_revision_idx" ON "InsurancePolicy"("revision");

-- CreateIndex
CREATE INDEX "Warranty_revision_idx" ON "Warranty"("revision");

-- CreateIndex
CREATE INDEX "ComplianceDocument_revision_idx" ON "ComplianceDocument"("revision");

-- CreateIndex
CREATE INDEX "VehicleLoan_revision_idx" ON "VehicleLoan"("revision");

-- Attachments had no updatedAt; the upload is the last time each one changed.
UPDATE "Attachment" SET "updatedAt" = "uploadedAt";

-- A deleted vehicle's plate can be added again. Prisma cannot express a partial
-- index, so this one lives here only and the schema carries a comment.
DROP INDEX "Vehicle_userId_registrationNumber_key";
CREATE UNIQUE INDEX "Vehicle_userId_registrationNumber_key"
  ON "Vehicle"("userId", "registrationNumber") WHERE "deletedAt" IS NULL;

-- One increasing number across every synced table.
CREATE SEQUENCE "sync_revision_seq" AS INTEGER;

-- Writers hold a shared advisory lock from before they take a number until they
-- commit. A reader that briefly gets the exclusive lock therefore knows that
-- every number handed out so far is committed or gone, and none will turn up
-- behind its cursor later. The key is repeated in sync-revision.ts.
CREATE FUNCTION "stamp_sync_revision"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = ''
AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock_shared(728146001);
  NEW."revision" := pg_catalog.nextval('public.sync_revision_seq'::pg_catalog.regclass);
  RETURN NEW;
END;
$$;

-- Number the existing rows before the triggers exist.
UPDATE "VehicleMember" SET "revision" = nextval('"sync_revision_seq"');
UPDATE "Vehicle" SET "revision" = nextval('"sync_revision_seq"');
UPDATE "FuelLog" SET "revision" = nextval('"sync_revision_seq"');
UPDATE "InsurancePolicy" SET "revision" = nextval('"sync_revision_seq"');
UPDATE "Warranty" SET "revision" = nextval('"sync_revision_seq"');
UPDATE "ComplianceDocument" SET "revision" = nextval('"sync_revision_seq"');
UPDATE "VehicleLoan" SET "revision" = nextval('"sync_revision_seq"');
UPDATE "Attachment" SET "revision" = nextval('"sync_revision_seq"');

CREATE TRIGGER "stamp_sync_revision" BEFORE INSERT OR UPDATE ON "Vehicle"
  FOR EACH ROW EXECUTE FUNCTION "stamp_sync_revision"();
CREATE TRIGGER "stamp_sync_revision" BEFORE INSERT OR UPDATE ON "FuelLog"
  FOR EACH ROW EXECUTE FUNCTION "stamp_sync_revision"();
CREATE TRIGGER "stamp_sync_revision" BEFORE INSERT OR UPDATE ON "InsurancePolicy"
  FOR EACH ROW EXECUTE FUNCTION "stamp_sync_revision"();
CREATE TRIGGER "stamp_sync_revision" BEFORE INSERT OR UPDATE ON "Warranty"
  FOR EACH ROW EXECUTE FUNCTION "stamp_sync_revision"();
CREATE TRIGGER "stamp_sync_revision" BEFORE INSERT OR UPDATE ON "ComplianceDocument"
  FOR EACH ROW EXECUTE FUNCTION "stamp_sync_revision"();
CREATE TRIGGER "stamp_sync_revision" BEFORE INSERT OR UPDATE ON "VehicleLoan"
  FOR EACH ROW EXECUTE FUNCTION "stamp_sync_revision"();
CREATE TRIGGER "stamp_sync_revision" BEFORE INSERT OR UPDATE ON "Attachment"
  FOR EACH ROW EXECUTE FUNCTION "stamp_sync_revision"();
-- Only what changes what a member may see, not every touch of the row.
CREATE TRIGGER "stamp_sync_revision" BEFORE INSERT OR UPDATE OF "role" ON "VehicleMember"
  FOR EACH ROW EXECUTE FUNCTION "stamp_sync_revision"();
