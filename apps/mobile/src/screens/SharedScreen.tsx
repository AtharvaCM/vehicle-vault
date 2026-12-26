import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { Image, StyleSheet } from 'react-native';

import { ListRow } from '../components/ListRow';
import { Notice } from '../components/Notice';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { VehicleRow } from '../components/VehicleRow';
import { canEdit } from '../lib/access';
import type { NewFile } from '../lib/db/files';
import type { LocalVehicle } from '../lib/db/localStore';
import { vehicleName } from '../lib/format';
import { PAPER_WORDS, splitPapers, validityOf } from '../lib/papers';
import { PickError, takeShared } from '../lib/pickFiles';
import { reportError } from '../lib/sentry';
import { SERVICE_NAMES, serviceLine } from '../lib/services';
import type { RootParams } from '../navigation/types';
import { usePapers, useServices, useVehicles } from '../state/account';
import { useSave } from './useSave';

type Props = NativeStackScreenProps<RootParams, 'Shared'>;

/** A bill is shared soon after the work; an older one is found in the service history. */
const RECENT_SERVICES = 3;

/** Where a photo or PDF that another app shared should go. */
export function SharedScreen({ route, navigation }: Props) {
  const { uri = '', name = '', type = '' } = route.params ?? {};
  // A second file can be shared while this is still open on the first.
  return <Shared key={uri} shared={{ uri, name, type }} navigation={navigation} />;
}

function Shared({
  shared,
  navigation,
}: {
  shared: Parameters<typeof takeShared>[0];
  navigation: Props['navigation'];
}) {
  const [{ uri, name, type }] = useState(shared);
  const [file, setFile] = useState<NewFile | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const { data: vehicles } = useVehicles();

  useEffect(() => {
    let isHere = true;
    takeShared({ uri, name, type }).then(
      (taken) => isHere && setFile(taken),
      (error: unknown) => {
        if (!(error instanceof PickError)) reportError('shared', error);
        if (!isHere) return;
        setFailure(error instanceof PickError ? error.message : 'That file could not be read.');
      },
    );
    return () => {
      isHere = false;
    };
  }, [uri, name, type]);

  if (failure) {
    return (
      <Screen>
        <Notice tone="late">{failure}</Notice>
      </Screen>
    );
  }
  if (!file || !vehicles) {
    return (
      <Screen>
        <Text tone="fg2">Reading the file…</Text>
      </Screen>
    );
  }

  const open = vehicles.filter(canEdit);
  const vehicle = open.length === 1 ? open[0] : open.find(({ id }) => id === chosen);
  return (
    <Screen>
      {file.mimeType === 'image/jpeg' ? (
        <Image
          source={{ uri: file.uri }}
          style={styles.photo}
          resizeMode="contain"
          accessibilityLabel={file.name}
        />
      ) : null}
      <Text variant="label">{file.name}</Text>
      {vehicle ? (
        <Places file={file} vehicle={vehicle} navigation={navigation} />
      ) : open.length === 0 ? (
        <Text>
          There is no vehicle to add this to yet. Add one from the Garage, then share it again.
        </Text>
      ) : (
        <>
          <Text variant="title" accessibilityRole="header">
            Which vehicle?
          </Text>
          {open.map((one) => (
            <VehicleRow
              key={one.id}
              name={vehicleName(one)}
              registration={one.registrationNumber}
              fuelType={one.fuelType}
              onPress={() => setChosen(one.id)}
            />
          ))}
        </>
      )}
    </Screen>
  );
}

/** What of the vehicle's it can be added to: something new, or what is there. */
function Places({
  file,
  vehicle,
  navigation,
}: {
  file: NewFile;
  vehicle: LocalVehicle;
  navigation: Props['navigation'];
}) {
  const { save } = useSave();
  const { data: papers } = usePapers(vehicle.id);
  const { data: services } = useServices(vehicle.id);
  if (!papers || !services) return null;
  const vehicleId = vehicle.id;
  const { current } = splitPapers(papers);
  const recent = services.slice(0, RECENT_SERVICES);

  const addTo = (ownerId: string, after: () => void) =>
    void save((store) => store.files.add(ownerId, file), after);

  return (
    <>
      <Text variant="title" accessibilityRole="header">
        {`Add to ${vehicleName(vehicle)}`}
      </Text>
      <ListRow
        title="A new paper"
        lines={[{ words: 'Insurance, PUC, RC, road tax or warranty', tone: 'fg2' }]}
        onPress={() => navigation.replace('PaperForm', { vehicleId, file })}
      />
      <ListRow
        title="A new service"
        lines={[{ words: 'The bill for work done', tone: 'fg2' }]}
        onPress={() => navigation.replace('ServiceForm', { vehicleId, file })}
      />
      {current.length + recent.length ? (
        <Text variant="heading" accessibilityRole="header">
          Or one you have
        </Text>
      ) : null}
      {current.map((paper) => (
        <ListRow
          key={paper.id}
          title={PAPER_WORDS[paper.kind].title}
          lines={[{ words: validityOf(paper).words, tone: 'fg2' }]}
          onPress={() => addTo(paper.id, () => navigation.replace('Paper', { paperId: paper.id }))}
        />
      ))}
      {recent.map((service) => (
        <ListRow
          key={service.id}
          title={SERVICE_NAMES[service.category]}
          lines={[{ words: serviceLine(service), tone: 'fg2' }]}
          onPress={() =>
            addTo(service.id, () => navigation.replace('Service', { serviceId: service.id }))
          }
        />
      ))}
    </>
  );
}

const styles = StyleSheet.create({ photo: { width: '100%', height: 200 } });
