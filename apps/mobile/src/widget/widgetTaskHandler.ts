import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

import { renderFuelWidget } from './FuelWidget';
import { forgetWidget, widgetContent } from './widgetData';

/** Runs in the background when Android adds, resizes, refreshes or removes a widget. */
export async function widgetTaskHandler({
  widgetInfo,
  widgetAction,
  renderWidget,
}: WidgetTaskHandlerProps) {
  if (widgetAction === 'WIDGET_DELETED') return forgetWidget(widgetInfo.widgetId);
  renderWidget(renderFuelWidget(await widgetContent(widgetInfo.widgetId), widgetInfo));
}
