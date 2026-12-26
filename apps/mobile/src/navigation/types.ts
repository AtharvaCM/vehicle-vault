import type { NavigatorScreenParams } from '@react-navigation/native';

export type TabParams = {
  Garage: undefined;
  Upcoming: undefined;
  Costs: undefined;
  Account: undefined;
};

export type RootParams = {
  SignIn: undefined;
  Tabs: NavigatorScreenParams<TabParams> | undefined;
  Vehicle: { vehicleId: string };
  AddVehicle: undefined;
  EditVehicle: { vehicleId: string };
  History: { vehicleId: string };
  Odometer: { vehicleId: string };
  VehicleCosts: { vehicleId: string };
  Papers: { vehicleId: string };
  Paper: { paperId: string };
  /** No paper adds a new one. */
  PaperForm: { vehicleId: string; paperId?: string };
  Reminders: { vehicleId: string };
  Reminder: { reminderId: string };
  /** No reminder adds a new one. */
  ReminderForm: { vehicleId: string; reminderId?: string };
  Services: { vehicleId: string };
  Service: { serviceId: string };
  /** No service adds a new one, which can be the work a reminder asked for. */
  ServiceForm: { vehicleId: string; serviceId?: string; reminderId?: string };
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
