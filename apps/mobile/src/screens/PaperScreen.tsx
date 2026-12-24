import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useLayoutEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { type Palette, radius, usePalette } from '../components/theme';
import { canEdit } from '../lib/access';
import type { NewFile } from '../lib/db/paperFiles';
import type { LocalPaper } from '../lib/db/paperRow';
import type { LocalVehicle } from '../lib/db/localStore';
import { kilometres, money, shortDate } from '../lib/format';
import { WARRANTY_TYPES } from '../lib/paperForm';
import { PAPER_WORDS, validityOf } from '../lib/papers';
import { choosePdf, choosePhotos, PickError, takePhoto } from '../lib/pickFiles';
import { reportError } from '../lib/sentry';
import type { RootParams } from '../navigation/types';
import { usePaper, usePaperFiles, useVehicle } from '../state/account';
import { PaperFile } from './PaperFile';
import { PaperNotice } from './PaperNotice';
import { useSave } from './useSave';

type Props = NativeStackScreenProps<RootParams, 'Paper'>;

export function PaperScreen({ route, navigation }: Props) {
  const { data: paper } = usePaper(route.params.paperId);
  const { data: vehicle } = useVehicle(paper?.vehicleId ?? '');
  const title = paper ? PAPER_WORDS[paper.kind].title : '';
  useLayoutEffect(() => navigation.setOptions({ title }), [navigation, title]);

  if (paper === null) {
    return (
      <Screen>
        <Text>This paper was deleted.</Text>
      </Screen>
    );
  }
  if (!paper || !vehicle) return null;
  return <PaperView paper={paper} vehicle={vehicle} navigation={navigation} />;
}

/** One paper, to be read at arm's length: whether it is valid, its number, then the page itself. */
function PaperView({
  paper,
  vehicle,
  navigation,
}: {
  paper: LocalPaper;
  vehicle: LocalVehicle;
  navigation: Props['navigation'];
}) {
  const { data: files } = usePaperFiles(paper.id);
  const { isSaving, save } = useSave();
  const [isPicking, setIsPicking] = useState(false);
  const words = PAPER_WORDS[paper.kind];
  const mayEdit = canEdit(vehicle);

  const add = async (pick: () => Promise<NewFile[]>) => {
    setIsPicking(true);
    try {
      const picked = await pick();
      if (picked.length) {
        await save(async (store) => {
          for (const file of picked) await store.files.add(paper.id, file);
        });
      }
    } catch (error) {
      if (!(error instanceof PickError)) reportError('pick', error);
      Alert.alert(
        'Not added',
        error instanceof PickError ? error.message : 'That file could not be read. Try another.',
      );
    } finally {
      setIsPicking(false);
    }
  };

  const isBusy = isSaving || isPicking;
  const photoName = `${words.title}.jpg`;

  return (
    <Screen>
      <View style={styles.vehicle}>
        <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      </View>
      <ValidityBanner paper={paper} />
      <PaperNotice paper={paper} />

      <View style={styles.facts}>
        <Fact label={words.number} value={paper.number} isLarge />
        <Fact label={words.issuer} value={paper.provider} />
        {paper.startDate ? <Fact label="From" value={shortDate(paper.startDate)} /> : null}
        {detailFacts(paper).map(([label, value]) => (
          <Fact key={label} label={label} value={value} />
        ))}
        {paper.notes ? <Fact label="Notes" value={paper.notes} /> : null}
      </View>

      {files?.map((file) => (
        <PaperFile
          key={file.id}
          file={file}
          // One that was never sent can always be thrown away.
          onRemove={
            mayEdit || file.isUnsent
              ? () => void save((store) => store.files.delete(file.id))
              : undefined
          }
        />
      ))}
      {files?.length === 0 ? (
        <Text tone="fg2">
          {mayEdit
            ? 'No photo or PDF yet. Add one to show it when you have no signal.'
            : 'No photo or PDF.'}
        </Text>
      ) : null}

      {mayEdit ? (
        <View style={styles.actions}>
          <Button busy={isBusy} onPress={() => void add(() => takePhoto(photoName))}>
            Take a photo
          </Button>
          <Button
            kind="secondary"
            busy={isBusy}
            onPress={() => void add(() => choosePhotos(photoName))}
          >
            Choose photos
          </Button>
          <Button kind="secondary" busy={isBusy} onPress={() => void add(choosePdf)}>
            Choose a PDF
          </Button>
        </View>
      ) : null}
      {mayEdit || paper.isUnsent ? (
        <Button
          kind="secondary"
          onPress={() =>
            navigation.navigate('PaperForm', { vehicleId: vehicle.id, paperId: paper.id })
          }
        >
          Edit details
        </Button>
      ) : null}
    </Screen>
  );
}

const BANNER: Record<string, { ground: keyof Palette; ink: keyof Palette }> = {
  valid: { ground: 'brandTint', ink: 'brand' },
  soon: { ground: 'soonTint', ink: 'soon' },
  expired: { ground: 'lateTint', ink: 'late' },
};

function ValidityBanner({ paper }: { paper: LocalPaper }) {
  const palette = usePalette();
  const { state, words } = validityOf(paper);
  const { ground, ink } = BANNER[state]!;
  return (
    <View style={[styles.banner, { backgroundColor: palette[ground] }]}>
      <Text variant="heading" tone={ink}>
        {words}
      </Text>
    </View>
  );
}

function Fact({
  label,
  value,
  isLarge,
}: {
  label: string;
  value: string | null;
  isLarge?: boolean;
}) {
  return (
    <View>
      <Text variant="small" tone="fg3">
        {label}
      </Text>
      <Text variant={isLarge ? 'heading' : 'body'} tone={value ? 'fg' : 'fg3'} selectable>
        {value ?? 'Not recorded'}
      </Text>
    </View>
  );
}

function detailFacts({ details }: LocalPaper): [string, string][] {
  const facts: [string, string][] = [];
  if (details.type) {
    const known = WARRANTY_TYPES.find(
      ({ value }) => value.toLowerCase() === details.type?.toLowerCase(),
    );
    facts.push(['Type', known?.label ?? details.type]);
  }
  if (details.endOdometer != null) facts.push(['Until', kilometres(details.endOdometer)]);
  if (details.insuredValue != null) facts.push(['Insured value', money(details.insuredValue)]);
  if (details.premiumAmount != null) facts.push(['Premium', money(details.premiumAmount)]);
  if (details.amount != null) facts.push(['Amount paid', money(details.amount)]);
  return facts;
}

const styles = StyleSheet.create({
  vehicle: { alignItems: 'flex-start' },
  banner: { borderRadius: radius.card, padding: 16 },
  facts: { gap: 12 },
  actions: { gap: 8 },
});
