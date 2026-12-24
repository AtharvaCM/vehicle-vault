import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { VehicleDocumentKind } from '@vehicle-vault/shared';
import { useLayoutEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { DateField } from '../components/DateField';
import { Field } from '../components/Field';
import { ListRow } from '../components/ListRow';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { radius, usePalette } from '../components/theme';
import { canEdit } from '../lib/access';
import type { LocalPaper } from '../lib/db/paperRow';
import type { LocalVehicle } from '../lib/db/localStore';
import { dayAsUtc, vehicleName } from '../lib/format';
import { newId } from '../lib/id';
import {
  emptyPaper,
  kindsToAdd,
  type PaperFormErrors,
  paperFormFrom,
  type PaperFormValues,
  readPaperForm,
  WARRANTY_TYPES,
} from '../lib/paperForm';
import { PAPER_WORDS } from '../lib/papers';
import type { RootParams } from '../navigation/types';
import { usePaper, useVehicle } from '../state/account';
import { PaperNotice } from './PaperNotice';
import { useSave } from './useSave';

type Props = NativeStackScreenProps<RootParams, 'PaperForm'>;

export function PaperFormScreen({ route, navigation }: Props) {
  const { vehicleId, paperId } = route.params;
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: paper } = usePaper(paperId);
  const [chosen, setChosen] = useState<VehicleDocumentKind | null>(null);
  const kind = paper?.kind ?? chosen;
  const title = kind ? PAPER_WORDS[kind].title : '';
  useLayoutEffect(() => navigation.setOptions({ title }), [navigation, title]);

  if (vehicle === undefined || paper === undefined) return null;
  const mayOpen = vehicle && (canEdit(vehicle) || paper?.isUnsent);
  if (!mayOpen || (paperId && !paper)) {
    return (
      <Screen>
        <Text>
          {mayOpen ? 'This paper was deleted.' : 'You can no longer add to this vehicle.'}
        </Text>
      </Screen>
    );
  }
  if (!kind) {
    return (
      <Screen>
        <Text variant="title" accessibilityRole="header">
          Which paper?
        </Text>
        {kindsToAdd(vehicle.fuelType).map((choice) => (
          <ListRow
            key={choice}
            title={PAPER_WORDS[choice].title}
            onPress={() => setChosen(choice)}
          />
        ))}
      </Screen>
    );
  }
  return (
    <PaperForm kind={kind} vehicle={vehicle} paper={paper ?? undefined} navigation={navigation} />
  );
}

function PaperForm({
  kind,
  vehicle,
  paper,
  navigation,
}: {
  kind: VehicleDocumentKind;
  vehicle: LocalVehicle;
  paper?: LocalPaper;
  navigation: Props['navigation'];
}) {
  const { isSaving, save } = useSave();
  const [values, setValues] = useState<PaperFormValues>(() =>
    paper ? paperFormFrom(paper) : emptyPaper(dayAsUtc(new Date())),
  );
  const [errors, setErrors] = useState<PaperFormErrors>({});
  const words = PAPER_WORDS[kind];

  const set = (field: keyof PaperFormValues) => (value: string | null) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };
  const field = (name: Exclude<keyof PaperFormValues, 'startDate' | 'endDate'>) => ({
    value: values[name],
    onChangeText: set(name),
    error: errors[name],
    testID: name,
  });
  const date = (name: 'startDate' | 'endDate') => ({
    value: values[name],
    onChange: set(name),
    onClear: () => set(name)(null),
    error: errors[name],
  });

  const submit = () => {
    const read = readPaperForm(kind, values);
    if ('errors' in read) return setErrors(read.errors);
    if (paper) {
      return void save(
        (store) => store.papers.edit(paper.id, read.entry),
        () => navigation.goBack(),
      );
    }
    const id = newId();
    // On to the paper itself, which is where its photo is added.
    return void save(
      (store) => store.papers.add(id, vehicle.id, read.entry),
      () => navigation.replace('Paper', { paperId: id }),
    );
  };

  const remove = (id: string) =>
    Alert.alert('Delete this paper?', 'Its photos and PDFs go too. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void save(
            (store) => store.papers.delete(id),
            () => navigation.popTo('Papers', { vehicleId: vehicle.id }),
          ),
      },
    ]);

  return (
    <Screen
      footer={
        vehicle.accessLost ? undefined : (
          <Button onPress={submit} busy={isSaving}>
            {paper?.serverCopy ? 'Keep this version' : 'Save'}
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
      {paper?.error ? <PaperNotice paper={paper} onDone={() => navigation.goBack()} /> : null}

      <DateField
        label={kind === 'insurance' ? 'End date' : 'End date (leave empty if it has none)'}
        {...date('endDate')}
      />
      <DateField label="Start date" {...date('startDate')} />
      <Field label={words.number} autoCapitalize="characters" {...field('number')} />
      <Field label={words.issuer} autoCapitalize="words" {...field('provider')} />

      {kind === 'warranty' ? (
        <>
          <TypeChoice value={values.type} onChange={set('type')} />
          <Field label="Ends at" unit="km" keyboardType="number-pad" {...field('endOdometer')} />
        </>
      ) : kind === 'insurance' ? (
        <>
          <Field
            label="Insured value (IDV)"
            unit="₹"
            keyboardType="decimal-pad"
            {...field('insuredValue')}
          />
          <Field label="Premium" unit="₹" keyboardType="decimal-pad" {...field('premiumAmount')} />
        </>
      ) : (
        <Field label="Amount paid" unit="₹" keyboardType="decimal-pad" {...field('amount')} />
      )}
      <Field label="Notes" multiline {...field('notes')} />

      {paper ? (
        <Button kind="danger" onPress={() => remove(paper.id)}>
          Delete
        </Button>
      ) : null}
    </Screen>
  );
}

function TypeChoice({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const palette = usePalette();
  const isKnown = WARRANTY_TYPES.some((type) => type.value.toLowerCase() === value.toLowerCase());
  // A scan can write a type of its own; it stays a choice.
  const types = isKnown ? WARRANTY_TYPES : [...WARRANTY_TYPES, { value, label: value }];
  return (
    <View style={styles.choice}>
      <Text variant="label" tone="fg2">
        Type
      </Text>
      <View accessibilityRole="radiogroup" style={styles.types}>
        {types.map((type) => {
          const checked = type.value.toLowerCase() === value.toLowerCase();
          return (
            <Pressable
              key={type.value}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              onPress={() => onChange(type.value)}
              style={[
                styles.type,
                {
                  backgroundColor: checked ? palette.brandTint : palette.card,
                  borderColor: checked ? palette.brand : palette.line,
                },
              ]}
            >
              <Text variant="label" tone={checked ? 'brand' : 'fg'}>
                {type.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  vehicle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { flexShrink: 1 },
  choice: { gap: 4 },
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  type: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
});
