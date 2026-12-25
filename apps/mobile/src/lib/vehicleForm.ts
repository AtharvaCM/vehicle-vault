import {
  compactRegistrationNumber,
  FuelType,
  INVALID_REGISTRATION_MESSAGE,
  isValidRegistrationNumber,
  VehicleType,
} from '@vehicle-vault/shared';
import { z } from 'zod';

import { parseNumber } from './fuelForm';
import { kilometres } from './format';

export type VehicleFormValues = {
  vehicleType: VehicleType;
  registrationNumber: string;
  make: string;
  model: string;
  year: string;
  fuelType: FuelType;
  odometer: string;
  nickname: string;
};
export type VehicleFormErrors = Partial<Record<keyof VehicleFormValues, string>>;

export const emptyVehicle: VehicleFormValues = {
  vehicleType: VehicleType.Car,
  registrationNumber: '',
  make: '',
  model: '',
  year: '',
  fuelType: FuelType.Petrol,
  odometer: '',
  nickname: '',
};

/** As the web app calls them. */
export const VEHICLE_TYPES: { value: VehicleType; label: string }[] = [
  { value: VehicleType.Car, label: 'Car' },
  { value: VehicleType.SUV, label: 'SUV' },
  { value: VehicleType.Motorcycle, label: 'Motorcycle' },
  { value: VehicleType.Van, label: 'Van' },
  { value: VehicleType.Truck, label: 'Truck' },
  { value: VehicleType.Other, label: 'Other' },
];
export const FUEL_TYPES: { value: FuelType; label: string }[] = [
  { value: FuelType.Petrol, label: 'Petrol' },
  { value: FuelType.Diesel, label: 'Diesel' },
  { value: FuelType.Electric, label: 'Electric' },
  { value: FuelType.CNG, label: 'CNG' },
  { value: FuelType.Hybrid, label: 'Hybrid' },
  { value: FuelType.LPG, label: 'LPG' },
  { value: FuelType.Other, label: 'Other' },
];

const reading = z
  .number({ error: 'Enter the odometer reading' })
  .int('Enter the reading in whole kilometres')
  .max(2_147_483_647, 'Check the odometer reading');

const named = (missing: string) =>
  z.string().trim().min(1, missing).max(80, 'Keep it under 80 characters');

const schema = z.object({
  vehicleType: z.enum(VehicleType),
  registrationNumber: z
    .string()
    .transform(compactRegistrationNumber)
    .refine(isValidRegistrationNumber, INVALID_REGISTRATION_MESSAGE),
  make: named('Enter the make'),
  model: named('Enter the model'),
  year: z
    .number({ error: 'Enter the year it was made' })
    .int('Enter the year it was made')
    .min(1900, 'Check the year'),
  fuelType: z.enum(FuelType),
  odometer: reading,
  nickname: z
    .string()
    .trim()
    .max(80, 'Keep it under 80 characters')
    .transform((text) => text || undefined),
});

export type NewVehicle = z.output<typeof schema>;

export function readVehicleForm(
  values: VehicleFormValues,
  now = new Date(),
): { vehicle: NewVehicle } | { errors: VehicleFormErrors } {
  const result = schema.safeParse({
    ...values,
    year: parseNumber(values.year),
    odometer: parseNumber(values.odometer),
  });
  if (!result.success) {
    const errors: VehicleFormErrors = {};
    for (const { path, message } of result.error.issues) {
      errors[path[0] as keyof VehicleFormValues] ??= message;
    }
    return { errors };
  }
  // Next year's models are sold from the autumn before.
  if (result.data.year > now.getFullYear() + 1) return { errors: { year: 'Check the year' } };
  return { vehicle: result.data };
}

/** A new reading for a vehicle, which can only move on from the last one. */
export function readOdometer(
  typed: string,
  latest: number,
): { reading: number } | { error: string } {
  const result = reading.safeParse(parseNumber(typed));
  if (!result.success) return { error: result.error.issues[0]!.message };
  if (result.data < latest) {
    return {
      error: `It already reads ${kilometres(latest)}. To correct a mistake, change the entry it came from, or edit the vehicle on the web.`,
    };
  }
  return { reading: result.data };
}
