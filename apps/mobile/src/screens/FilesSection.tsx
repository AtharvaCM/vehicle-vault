import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Text } from '../components/Text';
import type { NewFile } from '../lib/db/files';
import { choosePdf, choosePhotos, PickError, takePhoto } from '../lib/pickFiles';
import { reportError } from '../lib/sentry';
import { useFiles } from '../state/account';
import { FileCard } from './FileCard';
import { useSave } from './useSave';

type Props = {
  /** The paper or the service. */
  ownerId: string;
  /** What to call a photo taken here. */
  photoName: string;
  mayEdit: boolean;
  /** Shown to someone who can add the first one. */
  invitation: string;
};

/** The photos and PDFs of one record, and the ways to add more. */
export function FilesSection({ ownerId, photoName, mayEdit, invitation }: Props) {
  const { data: files } = useFiles(ownerId);
  const { isSaving, save } = useSave();
  const [isPicking, setIsPicking] = useState(false);
  const isBusy = isSaving || isPicking;

  const add = async (pick: () => Promise<NewFile[]>) => {
    setIsPicking(true);
    try {
      const picked = await pick();
      if (picked.length) {
        await save(async (store) => {
          for (const file of picked) await store.files.add(ownerId, file);
        });
      }
    } catch (error) {
      if (!(error instanceof PickError)) reportError('pick', error);
      Alert.alert(
        'Not added',
        error instanceof PickError ? error.message : 'That file could not be read. Try another.',
      );
    } finally {
      setIsPicking(false);
    }
  };

  return (
    <>
      {files?.map((file) => (
        <FileCard
          key={file.id}
          file={file}
          // One that was never sent can always be thrown away.
          onRemove={
            mayEdit || file.isUnsent
              ? () => void save((store) => store.files.delete(file.id))
              : undefined
          }
        />
      ))}
      {files?.length === 0 ? (
        <Text tone="fg2">{mayEdit ? invitation : 'No photo or PDF.'}</Text>
      ) : null}
      {mayEdit ? (
        <View style={styles.actions}>
          <Button busy={isBusy} onPress={() => void add(() => takePhoto(photoName))}>
            Take a photo
          </Button>
          <Button
            kind="secondary"
            busy={isBusy}
            onPress={() => void add(() => choosePhotos(photoName))}
          >
            Choose photos
          </Button>
          <Button kind="secondary" busy={isBusy} onPress={() => void add(choosePdf)}>
            Choose a PDF
          </Button>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({ actions: { gap: 8 } });
