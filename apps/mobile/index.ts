import { registerRootComponent } from 'expo';
import {
  registerWidgetConfigurationScreen,
  registerWidgetTaskHandler,
} from 'react-native-android-widget';

import { App } from './src/App';
import { initSentry, wrapRoot } from './src/lib/sentry';
import { WidgetSetupScreen } from './src/widget/WidgetSetupScreen';
import { widgetTaskHandler } from './src/widget/widgetTaskHandler';

// First, so that a crash in anything below is reported.
initSentry();

registerRootComponent(wrapRoot(App));
registerWidgetTaskHandler(widgetTaskHandler);
registerWidgetConfigurationScreen(WidgetSetupScreen);
