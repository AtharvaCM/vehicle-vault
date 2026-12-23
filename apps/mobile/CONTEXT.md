# Mobile

Android app (Expo SDK 54, React Native 0.81). Vehicles and fuel logs, usable with no signal, and a home screen widget for logging a fill-up. Android only: there is no iOS project.

## Language

- **Fill-up**: a fuel log, in the app's words. "Charge" for an electric vehicle.
- **Unsent**: saved on the phone (`dirty`), not confirmed by the server.
- **Refused**: the server said no and always will as it stands (`error`). Held back until the user edits, undoes or deletes it.
- **Conflict**: a fill-up changed here and on another device (`server_copy`). Neither is overwritten; the user picks.
- **Access lost**: a vehicle that was deleted or unshared, kept only while it has unsent fill-ups.

## Architecture

- **Screens never call the API.** They read and write `LocalStore` (SQLite); `SyncEngine` carries changes both ways. TanStack Query caches the SQLite reads, and everything is read again after a write or a sync.
- **Sync** is push, then pull (server side: `apps/api/docs/adr/0006-offline-sync.md`). Creates carry a UUID made here, so sending one twice is safe. Updates carry `If-Match`; deletes do not, because a delete wins over an edit made elsewhere.
- **Sync runs** at start, on return to the app, on reconnect, after a save, and on pull to refresh. Not in the background.
- **One database file per account** (`vv-<userId>.db`). Signing out empties it, unless something in it is unsent.
- **Only the server ends a session.** A refresh that cannot get through leaves the user signed in.
- **The widget draws from a snapshot** in `expo-sqlite/kv-store`, not from the account's database. A tap opens `vehiclevault://fuel/new?vehicleId=…`.
- **Native projects are generated** (`expo prebuild`) and not committed. Change `app.json` or `plugins/`, never `android/`.
- **Local schema changes** are appended to `MIGRATIONS` in `src/lib/db/database.ts`; one that has shipped is never edited.
