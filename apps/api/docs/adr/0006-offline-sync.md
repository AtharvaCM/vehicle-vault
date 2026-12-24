# Offline sync: client ids, one revision number, soft deletes

**Status**: accepted

The Android app saves fuel logs with no signal and sends them later. That needs four things the API did not have: creates that are safe to repeat, a way to say "this was deleted", a way to ask "what changed since", and a way to notice that two devices edited one record.

**Client ids.** Creating a vehicle, fuel log, reminder, service record, vehicle document or loan takes an optional `id` (UUID), and an upload takes `ids`, one per file. Sending a create again answers with the stored record (`createOnce`). An id held by another parent is a 409, a deleted one a 410. What is stored wins: a retry's fields are not applied.

**One revision number.** Every synced table has `revision`, stamped by a database trigger from one sequence on every write. It is both the version `If-Match` checks (412 when stale) and the position in the sync feed. `If-Match` is optional, so the web keeps last-write-wins.

**Soft deletes.** Vehicle, FuelLog, Reminder, MaintenanceRecord, InsurancePolicy, Warranty, ComplianceDocument, VehicleLoan and Attachment get `deletedAt`. `common/prisma/soft-delete.ts` wraps the Prisma client so no ordinary query sees a deleted row, or anything under a deleted vehicle. `prisma.withDeleted` is the way past it. Deleting an account still really deletes everything.

**The feed.** `GET /sync/changes?cursor=&limit=` returns vehicles, fuel logs, reminders, service records with their line items, vehicle documents and their files, tombstones, and `vehicleIds`: every vehicle the user can open now. A client drops any vehicle not in that list, which is how it learns that sharing ended. A row counts as changed when it was written or when the user's membership began, so a newly shared vehicle arrives whole.

**Completing offline.** `PATCH /reminders/:id` takes `completedAt`, so an edit and a completion made with no signal go out as one versioned write. The next occurrence of a repeating reminder is made by the server only, counted from the day it was done; two devices completing the same reminder therefore make one successor, since the second gets a 412.

**Line items.** They have no revision of their own. They are only ever replaced through their record, whose row is always written with them (`updatedAt` is set by hand, since Prisma skips a parent with no change of its own), so the record's revision covers them.

## Why the advisory lock

Sequence numbers are taken in one order and committed in another. A reader that took the latest number as its cursor could pass a write still in flight and never see it. So the trigger holds a shared advisory lock until commit, and the feed reads the sequence only in a moment when it can take the exclusive one. It tries rather than waits: a queued exclusive lock would stall every writer.

## Rejected alternatives

- **`updatedAt` as the cursor.** Two rows can share a millisecond, clocks step back, and the in-flight problem above stays.
- **Filtering `deletedAt` at each call site.** Over a hundred of them; one forgotten filter shows a deleted record again.
- **A change-log table.** A second write for every write, to be pruned, for what the row can say itself.

## Consequences

- Raw SQL does not go through the filter. A `$queryRaw` on a synced table must check `deletedAt` itself.
- Soft-deleted rows are kept for good. Stored files are still removed at once. Purging old rows needs a rule for clients that have been offline longer than that.
- The unique index on a plate is partial (live rows only). Prisma cannot express it, so it lives in the migration only.
- Loans take client ids and versions but are not in the feed: what a loan shows is computed from its prepayments, and only the owner may see it. The files of service records are not in it yet either.
