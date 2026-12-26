import NetInfo from '@react-native-community/netinfo';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import { type AuthUser, VehicleRole, VehicleSchema, type VehicleType } from '@vehicle-vault/shared';

import { clearAlerts, updateAlerts } from '../lib/alerts';
import { download } from '../lib/api/download';
import { SessionClient } from '../lib/api/sessionClient';
import { forgetGoogleAccount } from '../lib/auth/google';
import { type Session, sessionStore } from '../lib/auth/session';
import type { LocalFile, NewFile } from '../lib/db/files';
import type { LocalStore } from '../lib/db/localStore';
import { openStore } from '../lib/db/openStore';
import { upcoming } from '../lib/due';
import { type CatalogName, catalogNames, catalogTypes } from '../lib/catalog';
import { apiBaseUrl } from '../lib/env';
import { dayAsUtc } from '../lib/format';
import { type PumpReading, readingFrom } from '../lib/pumpPhoto';
import { reportError } from '../lib/sentry';
import { SyncEngine, type SyncOutcome } from '../lib/sync/syncEngine';
import type { NewVehicle } from '../lib/vehicleForm';
import { clearWidgets, updateWidgets } from '../widget/widgetData';

type Account = { user: AuthUser; store: LocalStore; client: SessionClient; engine: SyncEngine };

type AccountState = {
  status: 'loading' | 'signed-out' | 'signed-in';
  account: Account | null;
  /** Why the user was signed out, if it was not their doing. */
  endedMessage: string | null;
  signIn: (session: Session) => Promise<void>;
  signOut: () => Promise<void>;
};

const AccountContext = createContext<AccountState | null>(null);

/**
 * Reads come from SQLite, not the network, so they run offline, never go stale
 * by themselves, and are read again after each write and each sync.
 */
const newQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { networkMode: 'always', staleTime: Infinity, retry: false } },
  });

export function AccountProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(newQueryClient);
  const [state, setState] = useState<Pick<AccountState, 'status' | 'account' | 'endedMessage'>>({
    status: 'loading',
    account: null,
    endedMessage: null,
  });
  const current = useRef<Account | null>(null);

  const leave = useCallback(
    async (endedMessage: string | null) => {
      current.current = null;
      queryClient.clear();
      setState({ status: 'signed-out', account: null, endedMessage });
      await Promise.all([sessionStore.clear(), clearWidgets(), clearAlerts()]);
    },
    [queryClient],
  );

  const enter = useCallback(
    async (session: Session) => {
      const store = await openStore(session.user.id);
      const hooks = {
        onRefreshed: sessionStore.save,
        // What is on the phone stays: signing in again picks up where it was.
        onExpired: () => void leave('Your session has ended. Sign in again to keep syncing.'),
      };
      const client = new SessionClient(apiBaseUrl(), session, hooks, download);
      const engine = new SyncEngine(client, store, (error) => reportError('sync', error));
      const account = { user: session.user, store, client, engine };
      current.current = account;
      queryClient.clear();
      setState({ status: 'signed-in', account, endedMessage: null });
    },
    [leave, queryClient],
  );

  useEffect(() => {
    sessionStore
      .load()
      .then((session) => (session ? enter(session) : leave(null)))
      .catch((error: unknown) => {
        reportError('start', error);
        return leave(null);
      });
  }, [enter, leave]);

  const value = useMemo<AccountState>(
    () => ({
      ...state,
      signIn: async (session) => {
        await sessionStore.save(session);
        await enter(session);
      },
      signOut: async () => {
        const account = current.current;
        if (!account) return;
        const ended = account.client.signOut();
        // Changes that never got out are kept for the next time this account signs in.
        const { unsent } = await account.store.counts();
        if (unsent === 0) await account.store.wipe();
        await leave(null);
        await Promise.all([ended, forgetGoogleAccount()]);
      },
    }),
    [state, enter, leave],
  );

  return (
    <AccountContext.Provider value={value}>
      <QueryClientProvider client={queryClient}>
        {state.account ? (
          <SyncProvider key={state.account.user.id} account={state.account} client={queryClient}>
            {children}
          </SyncProvider>
        ) : (
          children
        )}
      </QueryClientProvider>
    </AccountContext.Provider>
  );
}

export function useAccountState(): AccountState {
  const value = useContext(AccountContext);
  if (!value) throw new Error('useAccountState needs an AccountProvider above it.');
  return value;
}

type SyncState = {
  account: Account;
  isSyncing: boolean;
  outcome: SyncOutcome | null;
  sync: () => Promise<void>;
  /** Runs a change to the store, shows it at once, and sends it when it can. */
  change: (work: (store: LocalStore) => Promise<void>) => Promise<void>;
  /** Brings a file to this phone now. */
  fetchFile: (file: LocalFile) => Promise<void>;
  /** Has the server read a photo of a pump. Null if it shows no fill-up. */
  readPump: (photo: NewFile) => Promise<PumpReading | null>;
  /** Adds a vehicle on the server, which needs a signal, then here. Safe to repeat with the same id. */
  addVehicle: (id: string, vehicle: NewVehicle) => Promise<void>;
};

const SyncContext = createContext<SyncState | null>(null);

function SyncProvider({
  account,
  client,
  children,
}: {
  account: Account;
  client: QueryClient;
  children: ReactNode;
}) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [outcome, setOutcome] = useState<SyncOutcome | null>(null);

  // A sync can outlast the account it was for; what it brought is then nobody's to show.
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!isHere.current) return;
    await client.invalidateQueries();
    if (!isHere.current) return;
    await Promise.all([
      updateWidgets(account.store).catch((error: unknown) => reportError('widget', error)),
      updateAlerts(account.store).catch((error: unknown) => reportError('alerts', error)),
    ]);
  }, [account, client]);

  const sync = useCallback(async () => {
    setIsSyncing(true);
    const result = await account.engine.sync();
    if (result === 'signed-out') return;
    setOutcome(result);
    setIsSyncing(false);
    await refresh();
  }, [account, refresh]);

  const change = useCallback(
    async (work: (store: LocalStore) => Promise<void>) => {
      await work(account.store);
      await refresh();
      void sync();
    },
    [account, refresh, sync],
  );

  const fetchFile = useCallback(
    async (file: LocalFile) => {
      await account.engine.fetchFile(file);
      await refresh();
    },
    [account, refresh],
  );

  const readPump = useCallback(
    async ({ uri, name, mimeType: type }: NewFile) => {
      const answer = await account.client.call('/fuel-logs/scan', {
        method: 'POST',
        file: { uri, name, type },
        fileField: 'file',
      });
      return readingFrom(answer, dayAsUtc(new Date()));
    },
    [account],
  );

  const addVehicle = useCallback(
    async (id: string, vehicle: NewVehicle) => {
      const answer = await account.client.call('/vehicles', {
        method: 'POST',
        body: { id, ...vehicle },
      });
      await account.store.addVehicle(VehicleSchema.parse(answer), VehicleRole.Owner);
      // A sync that began before it existed would take it for one no longer shared.
      await sync();
    },
    [account, sync],
  );

  useEffect(() => {
    // NetInfo answers at once with the state now, which covers the first sync.
    const stopNet = NetInfo.addEventListener(({ isConnected }) => {
      if (isConnected) void sync();
      else setOutcome('offline');
    });
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') void sync();
    });
    return () => {
      stopNet();
      appState.remove();
    };
  }, [sync]);

  const value = useMemo(
    () => ({ account, isSyncing, outcome, sync, change, fetchFile, readPump, addVehicle }),
    [account, isSyncing, outcome, sync, change, fetchFile, readPump, addVehicle],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncState {
  const value = useContext(SyncContext);
  if (!value) throw new Error('useSync is only for screens behind the sign-in.');
  return value;
}

function useLocal<T>(key: unknown[], read: (store: LocalStore) => Promise<T>) {
  const { account } = useSync();
  return useQuery({ queryKey: [account.user.id, ...key], queryFn: () => read(account.store) });
}

export const useVehicles = () => useLocal(['vehicles'], (store) => store.listVehicles());
export const useVehicle = (id: string) =>
  useLocal(['vehicle', id], (store) => store.getVehicle(id));
export const useFuelLogs = (vehicleId: string) =>
  useLocal(['fuel-logs', vehicleId], (store) => store.listFuelLogs(vehicleId));
export const useFuelLog = (id: string | undefined) =>
  useLocal(['fuel-log', id ?? null], async (store) => (id ? store.getFuelLog(id) : null));
export const usePapers = (vehicleId: string) =>
  useLocal(['papers', vehicleId], (store) => store.listPapers(vehicleId));
export const usePaper = (id: string | undefined) =>
  useLocal(['paper', id ?? null], async (store) => (id ? store.papers.get(id) : null));
/** Of a paper or a service. */
export const useFiles = (ownerId: string) =>
  useLocal(['files', ownerId], (store) => store.files.list(ownerId));
export const useReminders = (vehicleId: string) =>
  useLocal(['reminders', vehicleId], (store) => store.listReminders(vehicleId));
export const useReminder = (id: string | undefined) =>
  useLocal(['reminder', id ?? null], async (store) => (id ? store.getReminder(id) : null));
export const useServices = (vehicleId: string) =>
  useLocal(['services', vehicleId], (store) => store.listServices(vehicleId));
export const useService = (id: string | undefined) =>
  useLocal(['service', id ?? null], async (store) => (id ? store.services.get(id) : null));
/** Whether to offer it: yes, unless the server says it cannot. */
export function useCanReadPump(): boolean {
  const { account } = useSync();
  const { data } = useQuery({
    queryKey: [account.user.id, 'can-read-pump'],
    queryFn: () => account.client.call('/fuel-logs/scan/status'),
  });
  return (data as { available?: boolean } | undefined)?.available !== false;
}
/** The makes the catalog has for a type, or the models of one. Empty with no signal. */
export function useCatalog(type: VehicleType, make?: string): CatalogName[] {
  const { account } = useSync();
  const { data } = useQuery({
    queryKey: [account.user.id, 'catalog', type, make ?? null],
    enabled: make !== '',
    queryFn: async () => {
      const lists = await Promise.all(
        catalogTypes(type).map(async (vehicleType) => {
          const query = new URLSearchParams({ vehicleType, ...(make ? { make } : {}) });
          const path = `/vehicle-catalog/${make ? 'models' : 'makes'}?${query.toString()}`;
          return { vehicleType, answer: await account.client.call(path) };
        }),
      );
      return catalogNames(lists);
    },
  });
  return data ?? [];
}
/** What money went on, across the garage. */
export const useSpending = () =>
  useLocal(['spending'], async (store) => ({
    vehicles: (await store.listVehicles()).filter(({ accessLost }) => !accessLost),
    fuelLogs: await store.fuelLogs.listAll(),
    services: await store.services.listAll(),
    papers: await store.papers.listAll(),
  }));
export const useUpcoming = () =>
  useLocal(['upcoming'], async (store) =>
    upcoming(
      await store.listVehicles(),
      await store.listAllReminders(),
      await store.papers.listAll(),
    ),
  );
export const useSyncStatus = () =>
  useLocal(['status'], async (store) => ({
    ...(await store.counts()),
    onlyFillUps: await store.onlyFillUpsUnsent(),
    lastSyncedAt: await store.lastSyncedAt(),
  }));
