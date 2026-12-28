import { useState } from 'react';
import { Image, Keyboard, StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { Text } from '../components/Text';
import { radius, usePalette } from '../components/theme';
import { OfflineError } from '../lib/api/errors';
import type { NewFile } from '../lib/db/files';
import { choosePdf, choosePhoto, PickError, takePhoto } from '../lib/pickFiles';
import { reportError } from '../lib/sentry';
import { failedReading, type Outcome } from './readOutcome';

/**
 * The photo or PDF that goes with a new record, and the reading of it into the form.
 * One picked here is picked to be read; one another app shared waits for a tap,
 * because reading sends it to the server before the record is saved.
 */
export function FormFile({
  record,
  invitation,
  photoName,
  canRead,
  file,
  onFile,
  onStart,
  read,
}: {
  record: 'paper' | 'service';
  invitation: string;
  /** What a photo is called once it is added. */
  photoName: string;
  canRead: boolean;
  file: NewFile | null;
  onFile: (file: NewFile | null) => void;
  onStart: () => void;
  /** Fills the form in and says what to check, or null if nothing could be read. */
  read: (file: NewFile) => Promise<string | null>;
}) {
  const palette = usePalette();
  const [isBusy, setIsBusy] = useState(false);
  const [isReading, setIsReading] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const fillIn = async (picked: NewFile) => {
    onStart();
    setOutcome(null);
    setIsReading(true);
    const advice = await read(picked);
    if (!advice) {
      setOutcome({
        tone: 'soon',
        words: `No details could be read. Type them in; the file is still added with the ${record}.`,
      });
      return;
    }
    // Android brings it back after the camera, over the details to be checked.
    Keyboard.dismiss();
    setOutcome({ tone: 'info', words: advice });
  };

  const run = async (work: () => Promise<void>) => {
    setIsBusy(true);
    try {
      await work();
    } catch (error) {
      if (!(error instanceof PickError || error instanceof OfflineError)) {
        reportError(`read-${record}`, error);
      }
      setOutcome(failedReading(error, 'file', 'details'));
    } finally {
      setIsBusy(false);
      setIsReading(false);
    }
  };

  const pick = (choose: () => Promise<NewFile[]>) =>
    void run(async () => {
      const [picked] = await choose();
      if (!picked) return;
      onFile(picked);
      await fillIn(picked);
    });

  const isRead = outcome?.tone === 'info';
  return (
    <View style={styles.section}>
      {file ? (
        <>
          {file.mimeType === 'image/jpeg' ? (
            <Image
              accessibilityLabel={file.name}
              source={{ uri: file.uri }}
              style={[styles.photo, { backgroundColor: palette.card }]}
              resizeMode="contain"
            />
          ) : null}
          <Text variant="small" tone="fg2">
            {`${file.name} is added with this ${record}.`}
          </Text>
          <View style={styles.actions}>
            {canRead && !isRead && (!outcome || outcome.canRetry) ? (
              <Button
                kind="secondary"
                style={styles.action}
                busy={isBusy}
                onPress={() => void run(() => fillIn(file))}
              >
                {outcome ? 'Try again' : 'Fill in from this file'}
              </Button>
            ) : null}
            <Button
              kind="secondary"
              style={styles.action}
              busy={isBusy}
              onPress={() => {
                onFile(null);
                setOutcome(null);
              }}
            >
              Leave it out
            </Button>
          </View>
        </>
      ) : canRead ? (
        <>
          <Text variant="label">{invitation}</Text>
          <View style={styles.actions}>
            <Button
              kind="secondary"
              style={styles.action}
              busy={isBusy}
              onPress={() => pick(() => takePhoto(photoName))}
            >
              Take a photo
            </Button>
            <Button
              kind="secondary"
              style={styles.action}
              busy={isBusy}
              onPress={() => pick(() => choosePhoto(photoName))}
            >
              From gallery
            </Button>
            <Button
              kind="secondary"
              style={styles.action}
              busy={isBusy}
              onPress={() => pick(choosePdf)}
            >
              PDF
            </Button>
          </View>
        </>
      ) : null}
      {isReading && !outcome ? <Notice tone="info">Reading the file…</Notice> : null}
      {outcome ? <Notice tone={outcome.tone}>{outcome.words}</Notice> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1 },
  photo: { width: '100%', height: 180, borderRadius: radius.card },
});
