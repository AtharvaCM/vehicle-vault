import { registerRootComponent } from 'expo';
import {
  registerWidgetConfigurationScreen,
  registerWidgetTaskHandler,
} from 'react-native-android-widget';

import { App } from './src/App';
import { showAlertsInApp } from './src/lib/alerts';
import { initSentry, wrapRoot } from './src/lib/sentry';
import { defineBackgroundSync } from './src/state/backgroundSync';
import { WidgetSetupScreen } from './src/widget/WidgetSetupScreen';
import { widgetTaskHandler } from './src/widget/widgetTaskHandler';

// First, so that a crash in anything below is reported.
initSentry();
showAlertsInApp();
defineBackgroundSync();

registerRootComponent(wrapRoot(App));
registerWidgetTaskHandler(widgetTaskHandler);
registerWidgetConfigurationScreen(WidgetSetupScreen);
