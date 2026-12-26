import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { reportError } from '../lib/sentry';
import { currentAccount, updateOutside } from './currentAccount';

const TASK = 'background-sync';
/** The least Android waits between runs. It decides when, and only with a network. */
const EVERY_MINUTES = 60;

/**
 * Sends what is unsent and fetches what changed with the app closed, so that the
 * alerts and the widget know of what was done elsewhere. False if it should have
 * worked and did not.
 */
export async function syncInBackground(): Promise<boolean> {
  const account = await currentAccount();
  if (!account) return true;
  const outcome = await account.engine.sync();
  // The user may have signed out meanwhile, which cleared the widget and the alerts.
  if (outcome === 'signed-out' || (await currentAccount()) !== account) return true;
  await updateOutside(account.store);
  return outcome === 'done';
}

/** At every start of the process, also one Android makes only to run the task. */
export function defineBackgroundSync() {
  TaskManager.defineTask(TASK, async () => {
    try {
      const { Success, Failed } = BackgroundTask.BackgroundTaskResult;
      return (await syncInBackground()) ? Success : Failed;
    } catch (error) {
      reportError('background', error);
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export const startBackgroundSync = () =>
  BackgroundTask.registerTaskAsync(TASK, { minimumInterval: EVERY_MINUTES });
export const stopBackgroundSync = () => BackgroundTask.unregisterTaskAsync(TASK);
