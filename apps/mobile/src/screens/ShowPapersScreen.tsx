import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { VehicleDocumentKind } from '@vehicle-vault/shared';
import { useKeepAwake } from 'expo-keep-awake';
import { type ReactNode, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { NumberPlate } from '../components/NumberPlate';
import { Text } from '../components/Text';
import { plateColors, radius, usePalette } from '../components/theme';
import { VehicleRow } from '../components/VehicleRow';
import { canEdit } from '../lib/access';
import type { LocalFile } from '../lib/db/files';
import type { LocalVehicle } from '../lib/db/localStore';
import type { LocalPaper } from '../lib/db/paperRow';
import { shortDate, vehicleName } from '../lib/format';
import { PAPER_WORDS, splitPapers, validityOf } from '../lib/papers';
import type { RootParams } from '../navigation/types';
import { useFiles, usePapers, useVehicles } from '../state/account';
import { FilePhoto } from './FilePhoto';
import { useFileActions } from './useFileActions';

type Props = NativeStackScreenProps<RootParams, 'ShowPapers'>;

/**
 * A vehicle's papers the way they are shown when someone asks for them: over the
 * whole screen, large, one at a time, with nothing to change by mistake. All of it
 * comes from this phone. The screen stays lit while it is up.
 */
export function ShowPapersScreen({ route, navigation }: Props) {
  useKeepAwake();
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { data: vehicles } = useVehicles();
  const asked = route.params?.vehicleId;
  const vehicle = asked
    ? vehicles?.find(({ id }) => id === asked)
    : vehicles?.length === 1
      ? vehicles[0]
      : undefined;

  const close = () =>
    navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Tabs', undefined);

  let body: ReactNode = null;
  if (vehicle) {
    body = <Papers key={vehicle.id} vehicle={vehicle} navigation={navigation} />;
  } else if (vehicles && asked) {
    body = <Text>This vehicle was deleted, or is no longer shared with you.</Text>;
  } else if (vehicles?.length === 0) {
    body = <Text>There are no vehicles here yet. Add one from the Garage.</Text>;
  } else if (vehicles) {
    body = (
      <>
        <Text variant="title" accessibilityRole="header">
          Which vehicle?
        </Text>
        {vehicles.map((one) => (
          <VehicleRow
            key={one.id}
            name={vehicleName(one)}
            registration={one.registrationNumber}
            fuelType={one.fuelType}
            onPress={() => navigation.setParams({ vehicleId: one.id })}
          />
        ))}
      </>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: palette.page, paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={close}
          style={styles.close}
        >
          <Icon name="close" size={28} color={palette.fg} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        {body}
      </ScrollView>
    </View>
  );
}

function Papers({
  vehicle,
  navigation,
}: {
  vehicle: LocalVehicle;
  navigation: Props['navigation'];
}) {
  const { data: papers } = usePapers(vehicle.id);
  const [chosen, setChosen] = useState<VehicleDocumentKind>();
  if (!papers) return null;

  const { current } = splitPapers(papers);
  const paper = current.find(({ kind }) => kind === chosen) ?? current[0];
  return (
    <>
      <View style={styles.vehicle}>
        <NumberPlate
          registration={vehicle.registrationNumber}
          fuelType={vehicle.fuelType}
          isLarge
        />
        <Text tone="fg2">{vehicleName(vehicle)}</Text>
      </View>
      {paper ? (
        <>
          {current.length > 1 ? (
            <Tabs papers={current} open={paper.kind} onOpen={setChosen} />
          ) : null}
          <PaperPanel key={paper.id} paper={paper} />
        </>
      ) : (
        <>
          <Text tone="fg2">No papers for this vehicle yet.</Text>
          {canEdit(vehicle) ? (
            <Button
              kind="secondary"
              onPress={() => navigation.replace('PaperForm', { vehicleId: vehicle.id })}
            >
              Add a paper
            </Button>
          ) : null}
        </>
      )}
    </>
  );
}

function Tabs({
  papers,
  open,
  onOpen,
}: {
  papers: LocalPaper[];
  open: VehicleDocumentKind;
  onOpen: (kind: VehicleDocumentKind) => void;
}) {
  const palette = usePalette();
  return (
    <View accessibilityRole="tablist" style={styles.tabs}>
      {papers.map(({ kind }) => {
        const selected = kind === open;
        return (
          <Pressable
            key={kind}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onOpen(kind)}
            style={[
              styles.tab,
              {
                backgroundColor: selected ? palette.fg : palette.card,
                borderColor: selected ? palette.fg : palette.line,
              },
            ]}
          >
            <Text variant="strong" tone={selected ? 'page' : 'fg'}>
              {PAPER_WORDS[kind].short}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const STATUS = { valid: 'VALID', soon: 'ENDS SOON', expired: 'EXPIRED' } as const;

function PaperPanel({ paper }: { paper: LocalPaper }) {
  const palette = usePalette();
  const { data: files } = useFiles(paper.id);
  const words = PAPER_WORDS[paper.kind];
  const { state, words: until } = validityOf(paper);
  const [ground, ink] = {
    valid: [palette.brand, palette.onBrand],
    // Amber is light in both themes, so its ink is dark in both.
    soon: [palette.soonDot, plateColors.ink],
    expired: [palette.late, palette.onBrand],
  }[state] as [string, string];

  return (
    <>
      <View accessible style={[styles.status, { backgroundColor: ground }]}>
        <Text variant="label" style={{ color: ink }}>
          {words.title}
        </Text>
        <Text variant="title" style={{ color: ink }}>
          {STATUS[state]}
        </Text>
        <Text variant="strong" style={{ color: ink }}>
          {until}
        </Text>
      </View>

      <View style={styles.facts}>
        <Fact label={words.number} value={paper.number} variant="title" />
        <Fact label={words.issuer} value={paper.provider} variant="heading" />
        {paper.startDate ? (
          <Fact label="From" value={shortDate(paper.startDate)} variant="heading" />
        ) : null}
      </View>

      {files?.map((file) => (
        <ShownFile key={file.id} file={file} />
      ))}
      {files?.length === 0 ? <Text tone="fg2">No photo or PDF of it.</Text> : null}
    </>
  );
}

function Fact({
  label,
  value,
  variant,
}: {
  label: string;
  value: string | null;
  variant: 'title' | 'heading';
}) {
  return (
    <View>
      <Text variant="label" tone="fg3">
        {label}
      </Text>
      <Text variant={variant} tone={value ? 'fg' : 'fg3'}>
        {value ?? 'Not recorded'}
      </Text>
    </View>
  );
}

/** A photo in place; a PDF, or anything not on this phone yet, behind a button. */
function ShownFile({ file }: { file: LocalFile }) {
  const palette = usePalette();
  const { open, fetch, isFetching } = useFileActions(file);
  if (!file.uri) {
    return (
      <View style={styles.missing}>
        <Text tone="fg2">{`${file.name} is not on this phone yet.`}</Text>
        <Button kind="secondary" busy={isFetching} onPress={() => void fetch()}>
          Download
        </Button>
      </View>
    );
  }
  if (file.mimeType.startsWith('image/')) {
    return (
      <View style={[styles.photo, { borderColor: palette.line }]}>
        <FilePhoto uri={file.uri} name={file.name} onPress={open} />
      </View>
    );
  }
  return (
    <Button
      kind="secondary"
      style={styles.document}
      icon={<Icon name="paper" color={palette.fg} />}
      onPress={open}
    >
      {`Open ${file.name}`}
    </Button>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 8 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, gap: 20 },
  vehicle: { alignItems: 'center', gap: 8 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tab: {
    minHeight: 48,
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
  },
  status: { borderRadius: radius.card, paddingHorizontal: 20, paddingVertical: 16, gap: 2 },
  facts: { gap: 16 },
  missing: { gap: 8 },
  photo: { borderWidth: 1, borderRadius: radius.card, overflow: 'hidden' },
  document: { minHeight: 56 },
});
