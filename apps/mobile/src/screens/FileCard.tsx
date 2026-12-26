import { useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Text } from '../components/Text';
import { radius, usePalette } from '../components/theme';
import { ApiError } from '../lib/api/errors';
import type { LocalFile } from '../lib/db/files';
import { openFile } from '../lib/openFile';
import { reportError } from '../lib/sentry';
import { shareFile } from '../lib/shareFile';
import { useSync } from '../state/account';

/** One photo or PDF: shown if it can be, opened in the phone's viewer on a tap. */
export function FileCard({ file, onRemove }: { file: LocalFile; onRemove?: () => void }) {
  const palette = usePalette();
  const { fetchFile } = useSync();
  const [ratio, setRatio] = useState(4 / 3);
  const [isFetching, setIsFetching] = useState(false);
  const { uri } = file;

  const open = () => {
    if (!uri) return;
    openFile(uri, file.mimeType).catch(() =>
      Alert.alert('Cannot open it', 'This phone has no app that shows this kind of file.'),
    );
  };

  const share = () => {
    if (!uri) return;
    shareFile(uri, file.name, file.mimeType).catch((error: unknown) => {
      reportError('share', error);
      Alert.alert('Not shared', 'This phone could not hand the file over. Try again.');
    });
  };

  const fetch = async () => {
    setIsFetching(true);
    try {
      await fetchFile(file);
    } catch (error) {
      Alert.alert(
        'Not downloaded',
        error instanceof ApiError
          ? 'The server could not send this file. Try again later.'
          : 'Connect to the internet, then try again.',
      );
    }
    setIsFetching(false);
  };

  const askToRemove = () =>
    Alert.alert('Remove this file?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: onRemove },
    ]);

  return (
    <View style={[styles.file, { backgroundColor: palette.card, borderColor: palette.line }]}>
      {uri && file.mimeType.startsWith('image/') ? (
        <Pressable accessibilityRole="imagebutton" accessibilityLabel={file.name} onPress={open}>
          <Image
            source={{ uri }}
            style={{ width: '100%', aspectRatio: ratio }}
            resizeMode="contain"
            onLoad={({ nativeEvent: { source } }) => setRatio(source.width / source.height)}
          />
        </Pressable>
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
