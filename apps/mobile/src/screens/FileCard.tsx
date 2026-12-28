import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Text } from '../components/Text';
import { radius, usePalette } from '../components/theme';
import type { LocalFile } from '../lib/db/files';
import { reportError } from '../lib/sentry';
import { shareFile } from '../lib/shareFile';
import { FilePhoto } from './FilePhoto';
import { useFileActions } from './useFileActions';

/** One photo or PDF: shown if it can be, opened in the phone's viewer on a tap. */
export function FileCard({ file, onRemove }: { file: LocalFile; onRemove?: () => void }) {
  const palette = usePalette();
  const { open, fetch, isFetching } = useFileActions(file);
  const { uri } = file;

  const share = () => {
    if (!uri) return;
    shareFile(uri, file.name, file.mimeType).catch((error: unknown) => {
      reportError('share', error);
      Alert.alert('Not shared', 'This phone could not hand the file over. Try again.');
    });
  };

  const askToRemove = () =>
    Alert.alert('Remove this file?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: onRemove },
    ]);

  return (
    <View style={[styles.file, { backgroundColor: palette.card, borderColor: palette.line }]}>
      {uri && file.mimeType.startsWith('image/') ? (
        <FilePhoto uri={uri} name={file.name} onPress={open} />
      ) : null}
      <View style={styles.words}>
        <Text variant="label" numberOfLines={2}>
          {file.name}
        </Text>
        {file.error ? (
          <Text variant="small" tone="late">{`Not sent. ${file.error}`}</Text>
        ) : file.isUnsent ? (
          <Text variant="small" tone="fg3">
            Saved on this phone, not sent yet
          </Text>
        ) : uri ? null : (
          <Text variant="small" tone="fg3">
            Not on this phone yet
          </Text>
        )}
        <View style={styles.actions}>
          {uri ? (
            <>
              <Button kind="secondary" style={styles.action} onPress={open}>
                Open
              </Button>
              <Button kind="secondary" style={styles.action} onPress={share}>
                Share
              </Button>
            </>
          ) : (
            <Button
              kind="secondary"
              style={styles.action}
              busy={isFetching}
              onPress={() => void fetch()}
            >
              Download
            </Button>
          )}
          {onRemove ? (
            <Button kind="danger" style={styles.action} onPress={askToRemove}>
              Remove
            </Button>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  file: { borderWidth: 1, borderRadius: radius.card, overflow: 'hidden' },
  words: { padding: 12, gap: 4 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  action: { flex: 1 },
});
