import { useNavigation } from '@react-navigation/native';
import { Fragment } from 'react';
import { RefreshControl } from 'react-native';

import { Button } from '../components/Button';
import { ListRow } from '../components/ListRow';
import { Notice } from '../components/Notice';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { useAlertsAllowed } from '../lib/alerts';
import { DUE_GROUPS } from '../lib/due';
import { reportError } from '../lib/sentry';
import { useSync, useUpcoming } from '../state/account';
import { recordStatus } from './recordStatus';

/** Everything with a date or a reading to act by, across the garage. */
export function UpcomingScreen() {
  const navigation = useNavigation();
  const { isSyncing, sync } = useSync();
  const { data: items } = useUpcoming();
  const { isAllowed, turnOn } = useAlertsAllowed();

  return (
    <Screen
      padTop
      refreshControl={<RefreshControl refreshing={isSyncing} onRefresh={() => void sync()} />}
    >
      <Text variant="title" accessibilityRole="header">
        Upcoming
      </Text>

      {isAllowed === false && items?.length ? (
        <Notice
          tone="info"
          actions={
            <Button
              kind="secondary"
              onPress={() => void turnOn().catch((error: unknown) => reportError('alerts', error))}
            >
              Turn on notifications
            </Button>
          }
        >
          This phone can tell you a week before something is due, and on the day, with no signal.
        </Notice>
      ) : null}

      {DUE_GROUPS.map(({ group, title }) => {
        const mine = items?.filter(({ due }) => due.group === group) ?? [];
        if (mine.length === 0) return null;
        return (
          <Fragment key={group}>
            <Text variant="heading" accessibilityRole="header">
              {title}
            </Text>
            {mine.map(({ kind, id, title: name, vehicle, due, record }) => (
              <ListRow
                key={id}
                title={name}
                lines={[
                  { words: vehicle, tone: 'fg3' },
                  { words: due.words, tone: due.tone },
                  recordStatus(record),
                ]}
                onPress={() =>
                  kind === 'paper'
                    ? navigation.navigate('Paper', { paperId: id })
                    : navigation.navigate('Reminder', { reminderId: id })
                }
              />
            ))}
          </Fragment>
        );
      })}

      {items?.length === 0 ? (
        <Text tone="fg2">
          Nothing to come. Reminders you add to a vehicle, and papers that end, show up here.
        </Text>
      ) : null}
    </Screen>
  );
}
