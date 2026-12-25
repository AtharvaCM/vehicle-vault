import { useState } from 'react';
import { Image, Keyboard, StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Notice } from '../components/Notice';
import { radius, usePalette } from '../components/theme';
import { ApiError, OfflineError } from '../lib/api/errors';
import type { NewFile } from '../lib/db/files';
import { choosePhoto, PickError, takePhoto } from '../lib/pickFiles';
import { doesNotAddUp, type PumpReading } from '../lib/pumpPhoto';
import { reportError } from '../lib/sentry';
import { useSync } from '../state/account';

type Outcome = { tone: 'info' | 'soon' | 'late'; words: string; canRetry?: boolean };

/** Reads a fill-up off a photo of the pump's display, or of the receipt. */
export function PumpPhoto({
  source,
  onStart,
  onRead,
}: {
  source: 'pump' | 'charger';
  onStart: () => void;
  onRead: (reading: PumpReading) => void;
}) {
  const palette = usePalette();
  const { readPump } = useSync();
  const [photo, setPhoto] = useState<NewFile | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const read = async (file: NewFile) => {
    onStart();
    setOutcome(null);
    setPhoto(file);
    const reading = await readPump(file);
    if (!reading) {
      setOutcome({
        tone: 'soon',
        words:
          'No amount or quantity could be read. Take it closer, straight on and without glare, or type them in.',
      });
      return;
    }
    // Android brings it back after the camera, over the numbers to be checked.
    Keyboard.dismiss();
    onRead(reading);
    setOutcome(
      doesNotAddUp(reading)
        ? {
            tone: 'soon',
            words: 'Quantity times price is not the amount here. Check each against the photo.',
          }
        : { tone: 'info', words: 'Filled in from the photo. Check it, then add the odometer.' },
    );
  };

  const run = async (work: () => Promise<void>) => {
    setIsBusy(true);
    try {
      await work();
    } catch (error) {
      if (!(error instanceof PickError || error instanceof OfflineError)) {
        reportError('read-pump', error);
      }
      setOutcome(outcomeOf(error));
    } finally {
      setIsBusy(false);
    }
  };

  const pick = (choose: (name: string) => Promise<NewFile[]>) =>
    run(async () => {
      const [file] = await choose(`${source}.jpg`);
      if (file) await read(file);
    });

  return (
    <View style={styles.section}>
      <View style={styles.actions}>
        <Button
          kind="secondary"
          style={styles.action}
          busy={isBusy}
          onPress={() => void pick(takePhoto)}
        >
          {`Photo of the ${source}`}
        </Button>
        <Button
          kind="secondary"
          style={styles.action}
          busy={isBusy}
          onPress={() => void pick(choosePhoto)}
        >
          From gallery
        </Button>
      </View>
      {photo ? (
        <Image
          accessibilityLabel={`Your photo of the ${source}`}
          source={{ uri: photo.uri }}
          style={[styles.photo, { backgroundColor: palette.card }]}
          resizeMode="contain"
        />
      ) : null}
      {isBusy && photo && !outcome ? <Notice tone="info">Reading the photo…</Notice> : null}
      {outcome ? (
        <Notice
          tone={outcome.tone}
          actions={
            outcome.canRetry && photo ? (
              <Button kind="secondary" busy={isBusy} onPress={() => void run(() => read(photo))}>
                Try again
              </Button>
            ) : undefined
          }
        >
          {outcome.words}
        </Notice>
      ) : null}
    </View>
  );
}

function outcomeOf(error: unknown): Outcome {
  if (error instanceof PickError) return { tone: 'late', words: error.message };
  if (error instanceof OfflineError) {
    return {
      tone: 'soon',
      words: 'Reading a photo needs a signal. Type the numbers in, or try again when you have one.',
      canRetry: true,
    };
  }
  return {
    tone: 'late',
    words: 'The photo could not be read. Try again, or type the numbers in.',
    canRetry: error instanceof ApiError,
  };
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1 },
  photo: { width: '100%', height: 180, borderRadius: radius.card },
});
