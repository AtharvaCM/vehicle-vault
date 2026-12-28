import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { canEdit } from '../lib/access';
import type { LocalVehicle } from '../lib/db/localStore';
import type { LocalService } from '../lib/db/serviceRow';
import { kilometres, money, shortDate, vehicleName } from '../lib/format';
import { itemWords, nextDueWords, SERVICE_NAMES, serviceLine } from '../lib/services';
import type { RootParams } from '../navigation/types';
import { useService, useVehicle } from '../state/account';
import { FilesSection } from './FilesSection';
import { SyncNotice } from './SyncNotice';
import { useSave } from './useSave';

type Props = NativeStackScreenProps<RootParams, 'Service'>;

export function ServiceScreen({ route, navigation }: Props) {
  const { data: service } = useService(route.params.serviceId);
  const { data: vehicle } = useVehicle(service?.vehicleId ?? '');
  if (service === null) {
    return (
      <Screen>
        <Text>This service was deleted.</Text>
      </Screen>
    );
  }
  if (!service || !vehicle) return null;
  return <ServiceView service={service} vehicle={vehicle} navigation={navigation} />;
}

/** One service: what was done, where, and what it cost. */
function ServiceView({
  service,
  vehicle,
  navigation,
}: {
  service: LocalService;
  vehicle: LocalVehicle;
  navigation: Props['navigation'];
}) {
  const { isSaving, save } = useSave();
  const { id } = service;
  const { isDraft, invoiceNumber, items } = service.details;
  const mayEdit = canEdit(vehicle);
  const nextDue = nextDueWords(service);

  const remove = () =>
    Alert.alert('Delete this service?', 'Its photos and PDFs go too. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void save(
            (store) => store.services.delete(id),
            () => navigation.goBack(),
          ),
      },
    ]);

  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        {SERVICE_NAMES[service.category]}
      </Text>
      <View style={styles.vehicle}>
        <Text tone="fg2" style={styles.name}>
          {vehicleName(vehicle)}
        </Text>
        <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      </View>
      <SyncNotice
        record={service}
        theirs={
          service.serverCopy
            ? `${SERVICE_NAMES[service.serverCopy.category]}, ${serviceLine(service.serverCopy)}`
            : ''
        }
        keep={(store) => store.services.edit(id, service)}
        undo={(store) => store.services.undo(id)}
      />
      {isDraft ? (
        <Notice tone="soon">
          {mayEdit
            ? 'This is a draft read from a bill. Check it against the bill, then confirm it.'
            : 'This is a draft read from a bill. It is not confirmed yet.'}
        </Notice>
      ) : null}

      <View>
        <Fact label="Date" value={shortDate(service.date)} />
        <Fact label="Odometer" value={kilometres(service.odometer)} />
        <Fact label="Total" value={money(service.totalCost)} />
        <Fact label="Workshop" value={service.workshop} />
        <Fact label="Invoice" value={invoiceNumber} />
        <Fact label="Next due" value={nextDue} />
      </View>
      {service.notes ? <Text selectable>{service.notes}</Text> : null}

      {items.length ? (
        <View>
          <Text variant="heading" accessibilityRole="header">
            On the bill
          </Text>
          {items.map((item, index) => (
            <Fact
              key={index}
              label={itemWords(item)}
              value={item.total === null ? '' : money(item.total)}
            />
          ))}
        </View>
      ) : null}

      <FilesSection
        ownerId={id}
        photoName="Bill.jpg"
        mayEdit={mayEdit}
        invitation="No photo of the bill yet. Add one to keep it with the service."
      />

      {mayEdit ? (
        <Button
          kind={isDraft ? 'primary' : 'secondary'}
          onPress={() =>
            navigation.navigate('ServiceForm', { vehicleId: vehicle.id, serviceId: id })
          }
        >
          {isDraft ? 'Check and confirm' : 'Edit'}
        </Button>
      ) : null}
      {/* One that was never sent can always be thrown away. */}
      {mayEdit || service.isUnsent ? (
        <Button kind="danger" busy={isSaving} onPress={remove}>
          Delete
        </Button>
      ) : null}
    </Screen>
  );
}

export function Fact({ label, value }: { label: string; value: string | null }) {
  if (value === null) return null;
  return (
    <View style={styles.fact}>
      <Text tone="fg2" style={styles.name}>
        {label}
      </Text>
      <Text variant="strong" selectable style={styles.value}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  vehicle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { flexShrink: 1 },
  fact: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 6 },
  value: { flexShrink: 1, textAlign: 'right' },
});
