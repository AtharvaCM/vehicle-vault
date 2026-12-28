# Mobile

Android app (Expo SDK 54, React Native 0.81). Vehicles, fuel logs, service history, reminders, papers and costs, usable with no signal, a full-screen view of the papers, and a home screen widget for logging a fill-up. Android only: there is no iOS project.

## Language

- **Fill-up**: a fuel log, in the app's words. "Charge" for an electric vehicle.
- **Service**: a service record (`MaintenanceRecord`): one visit to a workshop, or one job done at home. All of a vehicle's are its **service history**. The lines of its bill and its invoice number are shown here but changed only on the web: they are sent once, with a new service that was filled in from its bill, and never with an edit. A **draft** is one read from a bill on the web; saving it here confirms it. Its **files** are photos and PDFs of the bill.
- **Paper**: a vehicle document: insurance, PUC, road tax, RC or warranty. Its **files** are photos and PDFs.
- **Current paper**: the one of its kind that counts now, by the API's rule (latest start, then latest end). The rest are **earlier**.
- **Show papers**: a vehicle's current papers over the whole screen, to hold out to whoever asks for them, as on the web. Read only.
- **Upcoming**: every open reminder and every current paper that ends, across the garage. A reminder that follows a paper is shown once, as the paper.
- **Alert**: a notification this phone schedules for itself. Not the API's notifications, which are the web app's bell and email.
- **Unsent**: saved on the phone (`dirty`), not confirmed by the server.
- **Refused**: the server said no and always will as it stands (`error`). Held back until the user edits, undoes or deletes it.
- **Conflict**: a record changed here and on another device (`server_copy`). Neither is overwritten; the user picks.
- **Access lost**: a vehicle that was deleted or unshared, kept only while it has something unsent.

## Architecture

- **Screens never call the API.** They read and write `LocalStore` (SQLite); `SyncEngine` carries changes both ways. Seven things need a signal. Six are in `state/account.tsx`: deleting a vehicle or the account (`deleteVehicle`, `deleteAccount`: the server first, then the phone, so a refusal or no answer removes nothing here), reading a photo of a pump (`readPump`), reading a paper (`readPaper`), reading a service's bill (`readBill`), adding a vehicle (`addVehicle`, with the catalog's makes and models from `useCatalog`), and changing its details (`editVehicle`, which sends only the fields that changed and no version). TanStack Query caches the SQLite reads, and everything is read again after a write or a sync.
- **`SyncedTable`** holds the offline rules once, for fuel logs, reminders, services and papers alike. A new kind of record is a `TableShape` and a `Route`.
- **Files** belong to a paper or a service, their owner. They never change, so they are only added and deleted (`Files`). Contents are in the app's private folder, one per account; `reconcile` makes folder and rows agree after each sync. Files of current papers are fetched ahead, those of earlier ones and of services when asked for.
- **A file shared from another app** comes in as a link, `vehiclevault://shared?uri=…`, made by `plugins/withShareTarget.js`, and is copied in before anything is asked, because the leave to read it ends with the screen. Only `content://` addresses of other apps are read: any app can open such a link.
- **Photos are rewritten** before they are kept: JPEG, 2400 px at most, no location. PDFs go as they are, up to the API's 5 MB.
- **Sync** is push, then pull (server side: `apps/api/docs/adr/0006-offline-sync.md`). Creates carry a UUID made here, so sending one twice is safe. Updates carry `If-Match`; deletes do not, because a delete wins over an edit made elsewhere.
- **Sync runs** at start, on return to the app, on reconnect, after a save, and on pull to refresh. With the app closed, Android runs it about hourly when there is a network (`state/backgroundSync.ts`); it decides when, and a force-stopped app gets no runs.
- **One database file per account** (`vv-<userId>.db`). Signing out empties it, unless something in it is unsent.
- **One account per process** (`state/currentAccount.ts`), shared by the screens and the background sync. A second client would spend the same refresh token, which ends the session.
- **Only the server ends a session.** A refresh that cannot get through leaves the user signed in.
- **The widget draws from a snapshot** in `expo-sqlite/kv-store`, not from the account's database. A tap opens `vehiclevault://fuel/new?vehicleId=…`.
- **Show papers** (`ShowPapersScreen`) reads only what is on the phone and keeps the screen lit. It is one tap from each garage card and from the vehicle, and on a long press of the app's icon: `plugins/withPapersShortcut.js` makes a shortcut that opens `vehiclevault://show-papers`, which asks for the vehicle if there is more than one.
- **Sharing** (`SharingScreen`, `lib/sharing.ts`) is the seventh: who has access and who is invited is asked of the server each time and never stored. The owner invites, sends the link through Android's share sheet, changes roles and removes people; anyone else can leave. Accepting an invite and handing over ownership stay on the web.
- **Due dates are judged on the phone** (`src/lib/due.ts`) by the API's rules in `reminder-status.ts` and `due-items.ts`. Change them together.
- **Only the server makes the next of a repeating reminder**, so it appears after the sync that sends the completion, never twice.
- **Only the server makes a reminder of a service's next due date**, so that too appears after the sync that sends the service.
- **A photo of a pump is read by the server** (`POST /fuel-logs/scan`, Gemini) and only fills the form in: nothing is saved until the user has checked it, and the photo is kept nowhere. The button goes when the server says it cannot read photos.
- **A paper is read by the server too** (`POST /vehicles/:id/documents/scan`, Gemini), into a form that is not saved yet. Unlike the pump's photo, the file is kept: it is saved with the paper, read or not. One that another app shared is sent only when the user asks.
- **A bill is read by the server as well** (`POST /maintenance-records/scan`, Gemini), into a new service that is not saved yet, and is kept with it like a paper. Its lines go along only if they add up to the total (`linesOff`): the web works a service's cost out from its lines, and would replace the total at the next save. An API too old for it answers 404, and the button goes.
- **A service logged from a reminder** carries its id (`services.reminder_id`) and the server completes the reminder, counting the next from that service. Until then `LocalStore` shows the reminder as done.
- **A reading entered by itself** waits in `vehicles.new_odometer`, apart from the server's copy in `data`, which the feed overwrites. It only ever moves the odometer on: one the server refuses is out of date, so it is dropped, not shown as refused.
- **Costs and economy are worked out on the phone** (`src/lib/costs.ts`, `economy.ts`) by the API's rules in `analytics.service.ts` and `fuel-economy.ts`. Change them together. Costs cover fuel, services and insurance premiums only: accessories, claims and loans are not synced, and the screen says so.
- **Alerts** (`src/lib/alerts.ts`) are set again after each write and sync that changes them, and at each start: a week before and on the day, at 9:00. They need no signal, but know only what the last sync brought, in the background or not. A reminder due only at a reading has none.
- **Native projects are generated** (`expo prebuild`) and not committed. Change `app.json` or `plugins/`, never `android/`.
- **A newly synced kind of record** needs a migration that clears the cursor, or phones already past it never receive what was there before.
- **Local schema changes** are appended to `MIGRATIONS` in `src/lib/db/database.ts`; one that has shipped is never edited.
