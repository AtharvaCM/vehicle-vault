import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RefreshControl, View } from 'react-native';

import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { ListRow } from '../components/ListRow';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { usePalette } from '../components/theme';
import { canEdit } from '../lib/access';
import type { LocalPaper } from '../lib/db/paperRow';
import { PAPER_WORDS, splitPapers, validityOf } from '../lib/papers';
import type { RootParams } from '../navigation/types';
import { usePapers, useSync, useVehicle } from '../state/account';
import { recordStatus } from './recordStatus';

const VALIDITY_TONES = { valid: 'fg2', soon: 'soon', expired: 'late' } as const;

/** A vehicle's papers: those that count now, then those they replaced. */
export function PapersScreen({ route, navigation }: NativeStackScreenProps<RootParams, 'Papers'>) {
  const { vehicleId } = route.params;
  const palette = usePalette();
  const { isSyncing, sync } = useSync();
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: papers } = usePapers(vehicleId);
  if (vehicle === undefined || papers === undefined) return null;
  if (vehicle === null) {
    return (
      <Screen>
        <Text>This vehicle was deleted, or is no longer shared with you.</Text>
      </Screen>
    );
  }

  const { current, earlier } = splitPapers(papers);
  const row = (paper: LocalPaper, isCurrent: boolean) => {
    const { state, words } = validityOf(paper);
    return (
      <ListRow
        key={paper.id}
        title={PAPER_WORDS[paper.kind].title}
        // One that was replaced is allowed to have run out.
        lines={[{ words, tone: isCurrent ? VALIDITY_TONES[state] : 'fg3' }, recordStatus(paper)]}
        onPress={() => navigation.navigate('Paper', { paperId: paper.id })}
      />
    );
  };

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={isSyncing} onRefresh={() => void sync()} />}
      footer={
        canEdit(vehicle) ? (
          <Button
            icon={<Icon name="plus" size={20} color={palette.onBrand} />}
            onPress={() => navigation.navigate('PaperForm', { vehicleId })}
          >
            Add a paper
          </Button>
        ) : undefined
      }
    >
      <View style={{ gap: 8 }}>
        <Text variant="title" accessibilityRole="header">
          Papers
        </Text>
        <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      </View>
      {papers.length === 0 ? (
        <Text tone="fg2">
          No papers yet. Once added, they open here with no signal, photos and all.
        </Text>
      ) : null}
      {current.map((paper) => row(paper, true))}
      {earlier.length ? (
        <Text variant="heading" accessibilityRole="header">
          Earlier
        </Text>
      ) : null}
      {earlier.map((paper) => row(paper, false))}
    </Screen>
  );
}
