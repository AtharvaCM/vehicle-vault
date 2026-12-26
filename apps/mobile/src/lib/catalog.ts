import { VehicleType } from '@vehicle-vault/shared';
import { z } from 'zod';

/** A make or model, and the type the catalog has it under. */
export type CatalogName = { name: string; vehicleType: VehicleType };

const OptionsSchema = z.array(z.object({ name: z.string() }));

/**
 * Where to look for a type. Many people call an SUV a car, but the catalog has
 * each model under one of the two, so both are searched, as the web form does.
 */
export function catalogTypes(type: VehicleType): VehicleType[] {
  if (type === VehicleType.Car) return [VehicleType.Car, VehicleType.SUV];
  if (type === VehicleType.SUV) return [VehicleType.SUV, VehicleType.Car];
  return [type];
}

/** The answers for each type as one list, each name once, under the first type that has it. */
export function catalogNames(
  lists: { vehicleType: VehicleType; answer: unknown }[],
): CatalogName[] {
  const names = new Map<string, CatalogName>();
  for (const { vehicleType, answer } of lists) {
    for (const { name } of OptionsSchema.parse(answer)) {
      if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), { name, vehicleType });
    }
  }
  return [...names.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const SHOWN = 6;

/** The names that fit what was typed, those that start with it first. None once one is chosen. */
export function suggestions(names: CatalogName[], typed: string): CatalogName[] {
  const text = typed.trim().toLowerCase();
  if (names.some(({ name }) => name.toLowerCase() === text)) return [];
  const starts = names.filter(({ name }) => name.toLowerCase().startsWith(text));
  const contains = names.filter(({ name }) => name.toLowerCase().indexOf(text) > 0);
  return [...starts, ...contains].slice(0, SHOWN);
}
