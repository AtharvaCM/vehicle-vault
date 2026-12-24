import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useLayoutEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { type Palette, radius, usePalette } from '../components/theme';
import { canEdit } from '../lib/access';
import type { LocalPaper } from '../lib/db/paperRow';
import type { LocalVehicle } from '../lib/db/localStore';
import { kilometres, money, shortDate } from '../lib/format';
import { WARRANTY_TYPES } from '../lib/paperForm';
import { PAPER_WORDS, validityOf } from '../lib/papers';
import type { RootParams } from '../navigation/types';
import { usePaper, useVehicle } from '../state/account';
import { FilesSection } from './FilesSection';
import { PaperNotice } from './PaperNotice';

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
  const words = PAPER_WORDS[paper.kind];
  const mayEdit = canEdit(vehicle);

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

      <FilesSection
        ownerId={paper.id}
        photoName={`${words.title}.jpg`}
        mayEdit={mayEdit}
        invitation="No photo or PDF yet. Add one to show it when you have no signal."
      />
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
});
