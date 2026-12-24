# Vehicle Vault for Android

See [CONTEXT.md](./CONTEXT.md) for how it works.

## Run it

Needs JDK 17 or 21 (`JAVA_HOME`), the Android SDK, Docker, and an emulator that is running.

```bash
pnpm --filter @vehicle-vault/mobile maestro --keep
```

This starts a throwaway database, the API, and Metro, seeds an account, builds and installs the app, and prints the sign-in. Ctrl-C stops all of it. It never uses `apps/api/.env`. With more than one emulator running, set `ANDROID_SERIAL`.

Against a backend you run yourself: copy `.env.example` to `.env`, then `pnpm --filter @vehicle-vault/mobile android`.

## Check it

```bash
pnpm --filter @vehicle-vault/mobile test       # Jest; the store and sync run on real SQLite
pnpm --filter @vehicle-vault/mobile maestro    # flows in maestro/flows, on an emulator
```

After changing `app.json`, `plugins/` or a native dependency, delete `android/` so it is generated again.

## Before it can be released

- **Deploy the API first.** The app needs the `offline_sync`, `reminder_sync` and `service_record_sync` migrations and `/api/sync/changes`.
- **Google sign-in** needs an Android OAuth client (package `app.vehiclevault.mobile`, the signing key's SHA-1) in the same Google Cloud project as the web client, and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` set to the web client's id.
- **A signing key**, and `EXPO_PUBLIC_API_BASE_URL` over https. Release builds have no default and refuse plain http.
