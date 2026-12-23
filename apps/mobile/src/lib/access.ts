import { VehicleRole } from '@vehicle-vault/shared';

import type { LocalVehicle } from './db/localStore';

export const canAddFuel = (vehicle: Pick<LocalVehicle, 'role' | 'accessLost'>) =>
  !vehicle.accessLost && vehicle.role !== VehicleRole.Viewer;
