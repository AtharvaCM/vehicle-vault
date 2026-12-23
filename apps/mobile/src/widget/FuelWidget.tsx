import { FuelType } from '@vehicle-vault/shared';
import { FlexWidget, TextWidget, type WidgetInfo } from 'react-native-android-widget';

import { fonts, type Palette, palettes, plateColors } from '../components/theme';
import { plate } from '../lib/format';
import type { WidgetContent, WidgetVehicle } from './widgetData';

export const WIDGET_NAME = 'FuelEntry';

/** Handled by Android itself, so the form opens without waking the app's code first. */
export const fuelEntryUrl = (vehicleId?: string) =>
  `vehiclevault://fuel/new${vehicleId ? `?vehicleId=${vehicleId}` : ''}`;

type Size = Pick<WidgetInfo, 'width' | 'height'>;

export const renderFuelWidget = (content: WidgetContent, size: Size) => ({
  light: <FuelWidget content={content} size={size} palette={palettes.light} />,
  dark: <FuelWidget content={content} size={size} palette={palettes.dark} />,
});

/** The whole widget is one button, so a tap at the pump cannot miss. */
export function FuelWidget({
  content,
  size,
  palette,
}: {
  content: WidgetContent;
  size: Size;
  palette: Palette;
}) {
  const vehicle = content.state === 'vehicle' ? content.vehicle : null;
  const isCharge = vehicle?.fuelType === FuelType.Electric;
  const action =
    content.state === 'signed-out'
      ? 'Sign in'
      : vehicle
        ? isCharge
          ? 'Add charge'
          : 'Add fuel'
        : 'Choose vehicle';
  const isTall = size.height >= 100;

  return (
    <FlexWidget
      {...(content.state === 'signed-out'
        ? { clickAction: 'OPEN_APP' }
        : { clickAction: 'OPEN_URI', clickActionData: { uri: fuelEntryUrl(vehicle?.id) } })}
      accessibilityLabel={
        vehicle
          ? `${action}, ${vehicle.name}, ${plate(vehicle.registration)}`
          : `Vehicle Vault. ${action}`
      }
      style={{
        width: 'match_parent',
        height: 'match_parent',
        backgroundColor: palette.card,
        borderRadius: 16,
        padding: 12,
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      <FlexWidget style={{ flexDirection: 'column', width: 'match_parent', flexGap: 4 }}>
        {vehicle ? (
          <Plate vehicle={vehicle} />
        ) : (
          <Line palette={palette} text="Vehicle Vault" strong />
        )}
        {isTall && vehicle ? <Line palette={palette} text={vehicle.name} strong /> : null}
        {isTall && vehicle?.lastFill && size.height >= 130 ? (
          <Line palette={palette} text={`${isCharge ? 'Charged' : 'Filled'} ${vehicle.lastFill}`} />
        ) : null}
      </FlexWidget>
      <FlexWidget
        style={{
          width: 'match_parent',
          height: isTall ? 40 : 32,
          backgroundColor: palette.brand,
          borderRadius: 20,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <TextWidget
          text={action}
          maxLines={1}
          style={{ color: palette.onBrand, fontSize: 15, fontFamily: fonts.semibold }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}

function Plate({ vehicle }: { vehicle: WidgetVehicle }) {
  const isElectric = vehicle.fuelType === FuelType.Electric;
  const ink = isElectric ? plateColors.ground : plateColors.ink;
  return (
    <FlexWidget
      style={{
        backgroundColor: isElectric ? plateColors.evGround : plateColors.ground,
        borderColor: ink,
        borderWidth: 1,
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 1,
      }}
    >
      <TextWidget
        text={plate(vehicle.registration)}
        maxLines={1}
        style={{ color: ink, fontSize: 14, fontFamily: fonts.plate }}
      />
    </FlexWidget>
  );
}

function Line({ palette, text, strong }: { palette: Palette; text: string; strong?: boolean }) {
  return (
    <TextWidget
      text={text}
      maxLines={1}
      truncate="END"
      style={{
        color: strong ? palette.fg : palette.fg3,
        fontSize: strong ? 14 : 13,
        fontFamily: strong ? fonts.medium : fonts.regular,
      }}
    />
  );
}
