import { useState } from 'react';

import { Choice } from '../components/Choice';
import { Field } from '../components/Field';
import { type CatalogName, suggestions } from '../lib/catalog';
import {
  FUEL_TYPES,
  VEHICLE_TYPES,
  type VehicleFormErrors,
  type VehicleFormValues,
} from '../lib/vehicleForm';
import { useCatalog } from '../state/account';

type Form = ReturnType<typeof useVehicleForm>;

export function useVehicleForm(initial: VehicleFormValues) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<VehicleFormErrors>({});
  const set = (changes: Partial<VehicleFormValues>) => {
    setValues((current) => ({ ...current, ...changes }));
    const cleared = Object.keys(changes).map((name) => [name, undefined]);
    setErrors((current) => ({ ...current, ...Object.fromEntries(cleared) }));
  };
  return { values, errors, set, setErrors };
}

/** What a vehicle is, asked the same way when it is added and when it is changed. */
export function VehicleFields({
  form: { values, errors, set },
  withOdometer = false,
}: {
  form: Form;
  withOdometer?: boolean;
}) {
  const makes = useCatalog(values.vehicleType);
  const make = makes.find(({ name }) => name.toLowerCase() === values.make.trim().toLowerCase());
  const models = useCatalog(values.vehicleType, make?.name ?? '');
  const field = (name: Exclude<keyof VehicleFormValues, 'vehicleType' | 'fuelType'>) => ({
    value: values[name],
    onChangeText: (value: string) => set({ [name]: value }),
    error: errors[name],
    testID: name,
  });

  return (
    <>
      <Field
        label="Registration number"
        autoCapitalize="characters"
        autoCorrect={false}
        hint="As on the plate, like MH 12 AB 1234"
        {...field('registrationNumber')}
      />
      <Choice
        label="Type"
        options={VEHICLE_TYPES}
        value={values.vehicleType}
        onChange={(vehicleType) => set({ vehicleType })}
      />
      <Field label="Make" autoCapitalize="words" autoCorrect={false} {...field('make')} />
      <Suggestions
        label="Makes that match"
        names={values.make.trim() ? suggestions(makes, values.make) : []}
        onPick={({ name }) => set({ make: name })}
      />
      <Field label="Model" autoCapitalize="words" autoCorrect={false} {...field('model')} />
      <Suggestions
        label="Models that match"
        names={suggestions(models, values.model)}
        // The catalog has it under one type, which may not be the one picked.
        onPick={({ name, vehicleType }) => set({ model: name, vehicleType })}
      />
      <Field label="Year" keyboardType="number-pad" maxLength={4} {...field('year')} />
      <Choice
        label="Fuel"
        options={FUEL_TYPES}
        value={values.fuelType}
        onChange={(fuelType) => set({ fuelType })}
      />
      {withOdometer ? (
        <Field label="Odometer" unit="km" keyboardType="number-pad" {...field('odometer')} />
      ) : null}
      <Field
        label="Nickname"
        autoCapitalize="words"
        hint="Optional. Shown instead of the make and model"
        {...field('nickname')}
      />
    </>
  );
}

function Suggestions({
  label,
  names,
  onPick,
}: {
  label: string;
  names: CatalogName[];
  onPick: (name: CatalogName) => void;
}) {
  if (names.length === 0) return null;
  return (
    <Choice
      label={label}
      options={names.map(({ name }) => ({ value: name, label: name }))}
      value=""
      onChange={(picked) => onPick(names.find(({ name }) => name === picked)!)}
    />
  );
}
