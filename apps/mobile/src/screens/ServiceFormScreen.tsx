import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Choice } from '../components/Choice';
import { DateField } from '../components/DateField';
import { Field } from '../components/Field';
import { Notice } from '../components/Notice';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { canEdit } from '../lib/access';
import { billAdvice, itemOf, linesOff, type ServiceBill } from '../lib/billReading';
import type { NewFile } from '../lib/db/files';
import type { LocalVehicle } from '../lib/db/localStore';
import type { LocalReminder } from '../lib/db/reminderRow';
import type { LocalService } from '../lib/db/serviceRow';
import { dayAsUtc, kilometres, money, vehicleName } from '../lib/format';
import { parseNumber } from '../lib/fuelForm';
import { newId } from '../lib/id';
import {
  emptyService,
  readServiceForm,
  type ServiceFormErrors,
  serviceFormFrom,
  type ServiceFormValues,
} from '../lib/serviceForm';
import { itemWords, serviceAskedFor, serviceOptions } from '../lib/services';
import { withReading } from '../lib/withReading';
import type { RootParams } from '../navigation/types';
import { useCanReadBill, useReminder, useService, useSync, useVehicle } from '../state/account';
import { addSharedFile } from './addSharedFile';
import { FormFile } from './FormFile';
import { Fact } from './ServiceScreen';
import { useSave } from './useSave';

type Props = NativeStackScreenProps<RootParams, 'ServiceForm'>;

export function ServiceFormScreen({ route, navigation }: Props) {
  const { vehicleId, serviceId, reminderId, file } = route.params;
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: service } = useService(serviceId);
  const { data: reminder } = useReminder(reminderId);
  const title = service?.details.isDraft
    ? 'Confirm service'
    : serviceId
      ? 'Edit service'
      : 'Add a service';
  useLayoutEffect(() => navigation.setOptions({ title }), [navigation, title]);

  if (vehicle === undefined || service === undefined || reminder === undefined) return null;
  if (!vehicle || !canEdit(vehicle) || (serviceId && !service)) {
    return (
      <Screen>
        <Text>
          {vehicle && canEdit(vehicle)
            ? 'This service was deleted.'
            : 'You can no longer add to this vehicle.'}
        </Text>
      </Screen>
    );
  }
  return (
    <ServiceForm
      vehicle={vehicle}
      service={service ?? undefined}
      reminder={reminder ?? undefined}
      file={file}
      navigation={navigation}
    />
  );
}

function ServiceForm({
  vehicle,
  service,
  reminder,
  file,
  navigation,
}: {
  vehicle: LocalVehicle;
  service?: LocalService;
  /** What this service is done for. */
  reminder?: LocalReminder;
  /** To go with a new service. */
  file?: NewFile;
  navigation: Props['navigation'];
}) {
  const { isSaving, save } = useSave();
  const [values, setValues] = useState<ServiceFormValues>(() =>
    service
      ? serviceFormFrom(service)
      : emptyService(dayAsUtc(new Date()), reminder && serviceAskedFor(reminder)),
  );
  const [errors, setErrors] = useState<ServiceFormErrors>({});
  const [showAll, setShowAll] = useState(false);
  const [added, setAdded] = useState<NewFile | null>(file ?? null);
  const [bill, setBill] = useState<ServiceBill | null>(null);
  const beforeReading = useRef(values);
  const { readBill } = useSync();
  const canRead = useCanReadBill();
  const isDraft = service?.details.isDraft ?? false;

  const set = <Name extends keyof ServiceFormValues>(
    name: Name,
    value: ServiceFormValues[Name],
  ) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };
  const field = (name: Exclude<keyof ServiceFormValues, 'category' | 'date' | 'nextDueDate'>) => ({
    value: values[name],
    onChangeText: (value: string) => set(name, value),
    error: errors[name],
    testID: name,
  });

  const submit = () => {
    const read = readServiceForm(values, service, bill);
    if ('errors' in read) return setErrors(read.errors);
    if (service) {
      return void save(
        (store) => store.services.edit(service.id, read.entry),
        () => navigation.goBack(),
      );
    }
    const id = newId();
    const reminderId = reminder?.completedAt === null ? reminder.id : null;
    // On to the service itself, which is where more photos of its bill are added.
    return void save(
      async (store) => {
        await store.services.add(id, vehicle.id, { ...read.entry, reminderId });
        await addSharedFile(store, id, added);
      },
      () => navigation.replace('Service', { serviceId: id }),
    );
  };

  return (
    <Screen
      footer={
        <Button onPress={submit} busy={isSaving}>
          {isDraft ? 'Confirm' : 'Save'}
        </Button>
      }
    >
      <View style={styles.vehicle}>
        <Text variant="heading" style={styles.name}>
          {vehicleName(vehicle)}
        </Text>
        <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      </View>

      {reminder?.completedAt === null ? (
        <Notice tone="info">{`Saving this marks “${reminder.title}” as done.`}</Notice>
      ) : null}

      {isDraft ? (
        <Notice tone="info">
          Read from a bill. Check it before you confirm: it counts as done from then on.
        </Notice>
      ) : null}
      {service ? null : (
        <FormFile
          record="service"
          invitation="Fill in from the bill"
          photoName="Bill.jpg"
          canRead={canRead}
          file={added}
          onFile={(next) => {
            setAdded(next);
            if (!next) setBill(null);
          }}
          onStart={() => {
            beforeReading.current = values;
          }}
          read={async (picked) => {
            const reading = await readBill(picked);
            if (!reading) return null;
            const { category, ...rest } = reading.fields;
            // A service done for a reminder is of the kind the reminder asked for.
            const fields = category && !reminder ? { ...rest, category } : rest;
            setValues((current) => withReading(current, beforeReading.current, fields));
            setBill(reading.bill);
            setErrors({});
            return billAdvice(reading.fields);
          }}
        />
      )}
      {bill?.lines.length ? <BillLines bill={bill} totalCost={values.totalCost} /> : null}

      <Choice
        label="What was done"
        options={serviceOptions(vehicle.vehicleType, values.category, showAll)}
        value={values.category}
        onChange={(category) => set('category', category)}
      />
      {showAll ? null : (
        <Button kind="secondary" onPress={() => setShowAll(true)}>
          More kinds of work
        </Button>
      )}
      <DateField
        label="Date"
        value={values.date}
        maximumDate={new Date()}
        onChange={(value) => set('date', value)}
      />
      <Field
        label="Odometer"
        unit="km"
        keyboardType="number-pad"
        hint={`Last reading ${kilometres(vehicle.latestOdometer)}`}
        {...field('odometer')}
      />
      <Field
        label="Total on the bill"
        unit="₹"
        keyboardType="decimal-pad"
        {...field('totalCost')}
      />
      <Field label="Workshop" autoCapitalize="words" {...field('workshop')} />
      <DateField
        label="Next service due on"
        value={values.nextDueDate}
        onChange={(value) => set('nextDueDate', value)}
        onClear={() => set('nextDueDate', null)}
      />
      <Field
        label="Or due at"
        unit="km"
        keyboardType="number-pad"
        hint="With either, a reminder is added when this phone syncs"
        {...field('nextDueOdometer')}
      />
      <Field label="Notes" multiline {...field('notes')} />
    </Screen>
  );
}

/** What else was read, to be checked with the rest. */
function BillLines({ bill, totalCost }: { bill: ServiceBill; totalCost: string }) {
  const off = linesOff(bill.lines, parseNumber(totalCost));
  if (off !== null) {
    return (
      <Notice tone="soon">
        {`The lines read off the bill come to ${money(off)}, not the total, so they are left out. The bill itself is kept.`}
      </Notice>
    );
  }
  return (
    <View>
      <Text variant="label">On the bill</Text>
      {bill.lines.map(itemOf).map((item, index) => (
        <Fact
          key={index}
          label={itemWords(item)}
          value={item.total === null ? '' : money(item.total)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  vehicle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { flexShrink: 1 },
});
