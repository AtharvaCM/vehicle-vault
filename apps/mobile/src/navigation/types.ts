import type { NavigatorScreenParams } from '@react-navigation/native';

export type TabParams = { Garage: undefined; Account: undefined };

export type RootParams = {
  SignIn: undefined;
  Tabs: NavigatorScreenParams<TabParams> | undefined;
  Vehicle: { vehicleId: string };
  /** No vehicle asks which one; a fuel log opens that one to change it. */
  Fuel: { vehicleId?: string; fuelLogId?: string } | undefined;
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootParams {}
  }
}
