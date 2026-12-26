// Native modules have no implementation under Jest. Where a package ships its
// own mock, that is used, so the mock moves with the library.
jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock.js'),
);
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-secure-store', () => {
  const items = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => items.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => void items.set(key, value)),
    deleteItemAsync: jest.fn(async (key: string) => void items.delete(key)),
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => require('node:crypto').randomUUID() }));
jest.mock('expo-haptics', () => ({
  AndroidHaptics: { Confirm: 'confirm' },
  performAndroidHapticsAsync: jest.fn(async () => undefined),
}));
jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
  init: jest.fn(),
  wrap: (component: unknown) => component,
}));
jest.mock('@react-native-community/datetimepicker', () => ({
  DateTimePickerAndroid: { open: jest.fn() },
}));
jest.mock('react-native-android-widget', () => ({
  FlexWidget: () => null,
  TextWidget: () => null,
  requestWidgetUpdate: jest.fn(async () => undefined),
}));

jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => undefined) }));
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  copyAsync: jest.fn(async () => undefined),
  deleteAsync: jest.fn(async () => undefined),
  downloadAsync: jest.fn(),
  getContentUriAsync: jest.fn(async (uri: string) => uri.replace('file:', 'content:')),
  getInfoAsync: jest.fn(async () => ({ exists: true, size: 1000 })),
}));
jest.mock('expo-notifications', () => {
  const granted = { granted: true, canAskAgain: true };
  return {
    AndroidImportance: { DEFAULT: 5 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    getPermissionsAsync: jest.fn(async () => granted),
    requestPermissionsAsync: jest.fn(async () => granted),
    setNotificationChannelAsync: jest.fn(async () => null),
    scheduleNotificationAsync: jest.fn(async () => ''),
    cancelAllScheduledNotificationsAsync: jest.fn(async () => undefined),
    dismissAllNotificationsAsync: jest.fn(async () => undefined),
  };
});
jest.mock('expo-background-task', () => ({
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  registerTaskAsync: jest.fn(async () => undefined),
  unregisterTaskAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: jest.fn(async () => undefined) }));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-image-manipulator', () => {
  const context = {
    resize: jest.fn(),
    renderAsync: async () => ({
      width: 1200,
      height: 1600,
      saveAsync: async () => ({ uri: 'file:///cache/small.jpg' }),
    }),
  };
  return { ImageManipulator: { manipulate: () => context }, SaveFormat: { JPEG: 'jpeg' } };
});

// TanStack Query puts cache notifications on a timer, which lands outside act()
// and makes React warn. Running them at once keeps each inside its cause.
require('@tanstack/react-query').notifyManager.setScheduler((callback: () => void) => callback());

// A `findBy…` waits a second by default. The first screen a file opens is also
// transformed in that time, which a busy CI machine does not always manage.
require('@testing-library/react-native').configure({ asyncUtilTimeout: 8_000 });
