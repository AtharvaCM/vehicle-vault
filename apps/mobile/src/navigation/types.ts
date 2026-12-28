import type { NavigatorScreenParams } from '@react-navigation/native';

import type { NewFile } from '../lib/db/files';
import type { SharedFile } from '../lib/pickFiles';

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
  DeleteAccount: undefined;
  EditVehicle: { vehicleId: string };
  Sharing: { vehicleId: string };
  History: { vehicleId: string };
  Odometer: { vehicleId: string };
  VehicleCosts: { vehicleId: string };
  Papers: { vehicleId: string };
  Paper: { paperId: string };
  /** No vehicle asks which one. */
  ShowPapers: { vehicleId?: string } | undefined;
  /** No paper adds a new one, with a file if one was shared to the app. */
  PaperForm: { vehicleId: string; paperId?: string; file?: NewFile };
  Reminders: { vehicleId: string };
  Reminder: { reminderId: string };
  /** No reminder adds a new one. */
  ReminderForm: { vehicleId: string; reminderId?: string };
  Services: { vehicleId: string };
  Service: { serviceId: string };
  /** No service adds a new one, which can be the work a reminder asked for. */
  ServiceForm: { vehicleId: string; serviceId?: string; reminderId?: string; file?: NewFile };
  /** What another app shared, from the link `plugins/withShareTarget.js` makes of it. */
  Shared: Partial<SharedFile> | undefined;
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
