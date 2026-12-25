import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FuelType } from '@vehicle-vault/shared';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Switch, type TextInput, View } from 'react-native';

import { Button } from '../components/Button';
import { DateField } from '../components/DateField';
import { Field } from '../components/Field';
import { Notice } from '../components/Notice';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { usePalette } from '../components/theme';
import { VehicleRow } from '../components/VehicleRow';
import { canEdit } from '../lib/access';
import type { LocalFuelLog } from '../lib/db/fuelLogRow';
import type { LocalVehicle } from '../lib/db/localStore';
import {
  dayAsUtc,
  kilometres,
  money,
  quantity,
  quantityUnit,
  shortDate,
  vehicleName,
} from '../lib/format';
import {
  computedPrice,
  emptyForm,
  formFrom,
  type FuelFormErrors,
  type FuelFormValues,
  parseNumber,
  readFuelForm,
} from '../lib/fuelForm';
import { newId } from '../lib/id';
import { withReading } from '../lib/pumpPhoto';
import type { RootParams } from '../navigation/types';
import { useCanReadPump, useFuelLog, useVehicles } from '../state/account';
import { PumpPhoto } from './PumpPhoto';
import { useSave } from './useSave';

type Props = NativeStackScreenProps<RootParams, 'Fuel'>;

/** Finds what to fill in, for whom. The widget and links open this too, with any id. */
export function FuelScreen({ route, navigation }: Props) {
  const { vehicleId, fuelLogId } = route.params ?? {};
  const { data: vehicles } = useVehicles();
  const { data: log } = useFuelLog(fuelLogId);
  if (vehicles === undefined || log === undefined) return null;

  if (fuelLogId && !log) return <Message>This fill-up was deleted.</Message>;

  const open = vehicles.filter(canEdit);
  const vehicle = vehicleId
    ? vehicles.find(({ id }) => id === vehicleId)
    : open.length === 1
      ? open[0]
      : undefined;

  if (vehicle && (canEdit(vehicle) || log)) {
    // A new key starts a new form: the widget can open another vehicle's over this one.
    return (
      <FuelForm
        key={`${vehicle.id}/${fuelLogId ?? 'new'}`}
        vehicle={vehicle}
        log={log ?? undefined}
        navigation={navigation}
      />
    );
  }
  if (vehicleId) return <Message>You can no longer add to this vehicle.</Message>;
  if (open.length === 0) {
    return (
      <Message>There is no vehicle to add to yet. Add one on the Vehicle Vault website.</Message>
    );
  }
  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        Which vehicle?
      </Text>
      {open.map((choice) => (
        <VehicleRow
          key={choice.id}
          name={vehicleName(choice)}
          registration={choice.registrationNumber}
          fuelType={choice.fuelType}
          onPress={() => navigation.setParams({ vehicleId: choice.id })}
        />
      ))}
    </Screen>
  );
}

const Message = ({ children }: { children: ReactNode }) => (
  <Screen>
    <Text>{children}</Text>
  </Screen>
);

function FuelForm({
  vehicle,
  log,
  navigation,
}: {
  vehicle: LocalVehicle;
  log?: LocalFuelLog;
  navigation: Props['navigation'];
}) {
  const palette = usePalette();
  const { isSaving, save } = useSave();
  const [values, setValues] = useState<FuelFormValues>(() =>
    log ? formFrom(log) : emptyForm(dayAsUtc(new Date())),
  );
  const [errors, setErrors] = useState<FuelFormErrors>({});
  const [showsMore, setShowsMore] = useState(log !== undefined);
  const canReadPump = useCanReadPump();
  const beforePhoto = useRef(values);
  const quantityInput = useRef<TextInput>(null);
  const odometerInput = useRef<TextInput>(null);

  const isElectric = vehicle.fuelType === FuelType.Electric;
  const noun = isElectric ? 'charge' : 'fuel';
  const unit = quantityUnit(vehicle.fuelType);
  const title = log ? `Edit ${noun}` : `Add ${noun}`;
  useLayoutEffect(() => navigation.setOptions({ title }), [navigation, title]);

  const set = (field: keyof FuelFormValues) => (value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const run = (work: Parameters<typeof save>[0]) => save(work, () => navigation.goBack());

  const submit = () => {
    const read = readFuelForm(values, vehicle.fuelType);
    if ('errors' in read) {
      setErrors(read.errors);
      if (
        read.errors.price ||
        read.errors.density ||
        read.errors.location ||
        read.errors.paymentMethod ||
        read.errors.notes
      ) {
        setShowsMore(true);
      }
      return;
    }
    void run((store) =>
      log
        ? store.editFuelLog(log.id, read.entry)
        : store.addFuelLog(newId(), vehicle.id, read.entry),
    );
  };

  const remove = (id: string) =>
    Alert.alert(`Delete this ${isElectric ? 'charge' : 'fill-up'}?`, 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void run((store) => store.deleteFuelLog(id)),
      },
    ]);

  const price = computedPrice(values);
  const reading = parseNumber(values.odometer);
  const isBehind = !log && reading < vehicle.latestOdometer;
  const theirs = log?.serverCopy;

  return (
    <Screen
      footer={
        vehicle.accessLost ? undefined : (
          <Button onPress={submit} busy={isSaving}>
            {theirs ? 'Keep this version' : 'Save'}
          </Button>
        )
      }
    >
      <View style={styles.vehicle}>
        <Text variant="heading" style={styles.name}>
          {vehicleName(vehicle)}
        </Text>
        <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      </View>

      {log && theirs ? (
        <Notice
          tone="soon"
          actions={
            <Button kind="secondary" onPress={() => void run((store) => store.undoChange(log.id))}>
              Use the other version
            </Button>
          }
        >
          {`This was also changed on another device, to ${money(theirs.totalCost)} for ${quantity(
            theirs.quantity,
            vehicle.fuelType,
          )} at ${kilometres(theirs.odometer)} on ${shortDate(theirs.date)}. Your version is below.`}
        </Notice>
      ) : log?.error ? (
        <Notice
          tone="late"
          actions={
            log.canUndo ? (
              <Button
                kind="secondary"
                onPress={() => void run((store) => store.undoChange(log.id))}
              >
                Undo my change
              </Button>
            ) : undefined
          }
        >
          {`Not sent. ${log.error}`}
        </Notice>
      ) : null}

      {!log && canReadPump ? (
        <PumpPhoto
          source={isElectric ? 'charger' : 'pump'}
          onStart={() => {
            beforePhoto.current = values;
          }}
          onRead={(reading) => {
            setValues((current) => withReading(current, beforePhoto.current, reading));
            setErrors({});
            setShowsMore(true);
          }}
        />
      ) : null}

      <Field
        label="Amount paid"
        unit="₹"
        value={values.totalCost}
        onChangeText={set('totalCost')}
        error={errors.totalCost}
        keyboardType="decimal-pad"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => quantityInput.current?.focus()}
        autoFocus={!log}
        testID="amount"
      />
      <Field
        ref={quantityInput}
        label="Quantity"
        unit={unit}
        value={values.quantity}
        onChangeText={set('quantity')}
        error={errors.quantity}
        hint={
          values.price === null && Number.isFinite(price)
            ? `${money(price)} per ${unit}`
            : undefined
        }
        keyboardType="decimal-pad"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => odometerInput.current?.focus()}
        testID="quantity"
      />
      <Field
        ref={odometerInput}
        label="Odometer"
        unit="km"
        value={values.odometer}
        onChangeText={set('odometer')}
        error={errors.odometer}
        hint={
          isBehind
            ? `Lower than the last reading, ${kilometres(vehicle.latestOdometer)}. You can still save it.`
            : `Last reading ${kilometres(vehicle.latestOdometer)}`
        }
        keyboardType="number-pad"
        returnKeyType="done"
        testID="odometer"
      />

      {isElectric ? null : (
        <View style={styles.toggle}>
          <Text>Full tank</Text>
          <Switch
            accessibilityLabel="Full tank"
            value={values.isFullTank}
            onValueChange={(isFullTank) => setValues((current) => ({ ...current, isFullTank }))}
            trackColor={{ true: palette.brand, false: palette.line }}
            thumbColor={palette.card}
          />
        </View>
      )}

      <DateField
        label="Date"
        isPlain
        value={values.date}
        onChange={set('date')}
        maximumDate={new Date()}
      />

      {showsMore ? (
        <>
          <Field
            label="Price per unit"
            unit={`₹/${unit}`}
            value={values.price ?? (Number.isFinite(price) ? String(price) : '')}
            onChangeText={set('price')}
            error={errors.price}
            keyboardType="decimal-pad"
            testID="price"
          />
          {unit === 'L' ? (
            <Field
              label="Density"
              unit="kg/m³"
              value={values.density}
              onChangeText={set('density')}
              error={errors.density}
              keyboardType="decimal-pad"
              testID="density"
            />
          ) : null}
          <Field
            label="Station"
            value={values.location}
            onChangeText={set('location')}
            error={errors.location}
          />
          <Field
            label="Payment"
            placeholder="UPI, card, cash"
            value={values.paymentMethod}
            onChangeText={set('paymentMethod')}
            error={errors.paymentMethod}
          />
          <Field
            label="Notes"
            value={values.notes}
            onChangeText={set('notes')}
            error={errors.notes}
            multiline
          />
        </>
      ) : (
        <Button kind="secondary" onPress={() => setShowsMore(true)}>
          More details
        </Button>
      )}

      {log ? (
        <Button kind="danger" onPress={() => remove(log.id)}>
          Delete
        </Button>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  vehicle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { flexShrink: 1 },
  toggle: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
