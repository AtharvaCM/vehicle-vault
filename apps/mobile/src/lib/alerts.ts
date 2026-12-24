import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';

import type { LocalStore } from './db/localStore';
import { upcoming, type UpcomingItem } from './due';
import { dayAsLocal, shortDate } from './format';
import { reportError } from './sentry';

/** A week ahead, while there is time to act, and on the day itself. */
const DAYS_BEFORE = [7, 0];
const HOUR = 9;
/** Android lets an app have 500 alarms waiting. The nearest matter; the rest get their turn. */
const MOST = 100;
const CHANNEL = 'due';

export type Alert = { id: string; at: number; title: string; body: string; url: string };

/** What the phone should say, and when. Pure, so that it can be compared and tested. */
export function alertsFor(items: readonly UpcomingItem[], now = Date.now()): Alert[] {
  return items
    .flatMap(({ kind, id, title, vehicle, dueDate }) =>
      dueDate === null
        ? []
        : DAYS_BEFORE.map((days) => {
            const at = dayAsLocal(dueDate);
            at.setDate(at.getDate() - days);
            at.setHours(HOUR);
            const verb = kind === 'paper' ? 'Ends' : 'Due';
            const when = days === 0 ? 'today' : `in ${days} days, ${shortDate(dueDate)}`;
            return {
              id: `${kind}/${id}/${days}`,
              at: at.getTime(),
              title,
              body: `${vehicle}. ${verb} ${when}`,
              url: `vehiclevault://${kind}/${id}`,
            };
          }),
    )
    .filter(({ at }) => at > now)
    .sort((a, b) => a.at - b.at)
    .slice(0, MOST);
}

/** One at a time, so that signing out always has the last word. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn(work: () => Promise<void>): Promise<void> {
  const result = queue.then(work);
  queue = result.catch(() => undefined);
  return result;
}

/**
 * What this process last scheduled. Not kept on disk: Android drops an app's
 * alarms when it is force-stopped, so each start sets them again.
 */
let scheduled: string | null = null;

/** Sets the phone's alerts to match the store. They fire with no signal and the app closed. */
export const updateAlerts = (store: LocalStore) =>
  inTurn(async () => {
    const alerts = alertsFor(
      upcoming(
        await store.listVehicles(),
        await store.reminders.listAll(),
        await store.papers.listAll(),
      ),
    );
    const next = JSON.stringify(alerts);
    if (next === scheduled) return;
    scheduled = null;
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Due dates',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
    await Notifications.cancelAllScheduledNotificationsAsync();
    for (const { id, at, title, body, url } of alerts) {
      await Notifications.scheduleNotificationAsync({
        identifier: id,
        content: { title, body, data: { url } },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: at,
          channelId: CHANNEL,
        },
      });
    }
    scheduled = next;
  });

/** For signing out: nothing more is said about vehicles that are not on the phone. */
export const clearAlerts = () =>
  inTurn(async () => {
    scheduled = null;
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.dismissAllNotificationsAsync();
  });

/** Shown while the app is open too: it may be open on something else. */
export const showAlertsInApp = () =>
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });

const urlOf = (response: Notifications.NotificationResponse | null) => {
  const url = response?.notification.request.content.data?.url;
  return typeof url === 'string' ? url : null;
};

/** The link of the alert that opened the app, once. */
export function openedAlertUrl(): string | null {
  const url = urlOf(Notifications.getLastNotificationResponse());
  if (url) Notifications.clearLastNotificationResponse();
  return url;
}

/** Calls back with the link of each alert tapped while the app is running. */
export function onAlertTapped(open: (url: string) => void): () => void {
  const listener = Notifications.addNotificationResponseReceivedListener((response) => {
    const url = urlOf(response);
    Notifications.clearLastNotificationResponse();
    if (url) open(url);
  });
  return () => listener.remove();
}

/** Whether the phone lets the app show alerts, and the way to turn them on. Null until known. */
export function useAlertsAllowed() {
  const [permission, setPermission] = useState<Notifications.NotificationPermissionsStatus | null>(
    null,
  );

  useEffect(() => {
    const read = () =>
      void Notifications.getPermissionsAsync().then(setPermission, (error: unknown) =>
        reportError('alerts', error),
      );
    read();
    // The user may have been to the phone's settings and back.
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') read();
    });
    return () => appState.remove();
  }, []);

  const turnOn = useCallback(async () => {
    const asked = await Notifications.requestPermissionsAsync();
    setPermission(asked);
    // Android asks only so often; after that the answer is in its settings.
    if (!asked.granted && !asked.canAskAgain) await Linking.openSettings();
  }, []);

  return { isAllowed: permission?.granted ?? null, turnOn };
}
