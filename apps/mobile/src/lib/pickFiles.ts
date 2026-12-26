import * as DocumentPicker from 'expo-document-picker';
import { cacheDirectory, copyAsync, getInfoAsync } from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import type { NewFile } from './db/files';
import { newId } from './id';

/** The API's limit for one file. */
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_NAME = 180;
/** What this app's own content providers are named after. */
const APP_ID = 'app.vehiclevault.mobile';
/**
 * A file of an app's content provider, perhaps in another user profile (`10@`). The
 * name must be written plainly: Android would decode `%61pp…` to `app…` after the check.
 */
const CONTENT_URI = /^content:\/\/(?:\d+@)?([\w.-]+)\//;
/** Enough to read small print on a photographed page. */
const MAX_EDGE = 2400;

/** A reason to tell the user, in words for them. */
export class PickError extends Error {}

/** A photo from the camera; none if the user changed their mind. */
export async function takePhoto(name: string): Promise<NewFile[]> {
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  if (!granted) {
    throw new PickError(
      'Allow the camera for Vehicle Vault in your phone’s settings, or choose a photo instead.',
    );
  }
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'] });
  return photos(result, name);
}

export async function choosePhotos(name: string): Promise<NewFile[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: 10,
  });
  return photos(result, name);
}

/** One photo from the gallery. */
export async function choosePhoto(name: string): Promise<NewFile[]> {
  return photos(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] }), name);
}

export async function choosePdf(): Promise<NewFile[]> {
  const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf' });
  const [pdf] = result.assets ?? [];
  if (!pdf) return [];
  const size = await sizeOf(pdf.uri);
  if (size > MAX_BYTES) throw new PickError('Choose a PDF of 5 MB or less.');
  return [
    {
      id: newId(),
      name: named(pdf.name, 'pdf'),
      mimeType: 'application/pdf',
      size,
      uri: pdf.uri,
    },
  ];
}

export type SharedFile = { uri: string; name: string; type: string };

/**
 * A file another app shared, brought into this one. Only what Android hands over from
 * other apps: anything can open the link it comes by, and must not be able to name one
 * of this app's own files.
 */
export async function takeShared({ uri, name, type }: SharedFile): Promise<NewFile> {
  const isPdf = type === 'application/pdf';
  if (!isPdf && !type.startsWith('image/')) {
    throw new PickError('Only photos and PDFs can be added.');
  }
  const provider = CONTENT_URI.exec(uri)?.[1];
  if (!provider || provider.startsWith(APP_ID)) {
    throw new PickError('That file could not be read. Save it to your phone and add it from here.');
  }
  const id = newId();
  const copy = `${cacheDirectory}shared-${id}`;
  try {
    await copyAsync({ from: uri, to: copy });
  } catch {
    // The leave to read it ends with the screen it came to.
    throw new PickError('That file could not be read. Share it again.');
  }
  if (!isPdf) {
    const image = await ImageManipulator.manipulate(copy).renderAsync();
    const { width, height } = image;
    return asJpeg({ uri: copy, width, height }, named(name || 'photo', 'jpg'));
  }
  const size = await sizeOf(copy);
  if (size > MAX_BYTES) throw new PickError('Choose a PDF of 5 MB or less.');
  return { id, name: named(name, 'pdf'), mimeType: type, size, uri: copy };
}

async function photos({ assets }: ImagePicker.ImagePickerResult, name: string) {
  const files: NewFile[] = [];
  for (const asset of assets ?? []) {
    // Not by the photo's own name: Android's picker gives only a number, "19.jpg".
    files.push(await asJpeg(asset, name));
  }
  return files;
}

/**
 * Any photo as an upright JPEG of a size worth sending on a weak signal. Written
 * anew, it also loses where and when it was taken.
 */
async function asJpeg(
  { uri, width, height }: Pick<ImagePicker.ImagePickerAsset, 'uri' | 'width' | 'height'>,
  name: string,
): Promise<NewFile> {
  const context = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > MAX_EDGE) {
    context.resize(width > height ? { width: MAX_EDGE } : { height: MAX_EDGE });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  const size = await sizeOf(saved.uri);
  if (size > MAX_BYTES) throw new PickError('That photo is too large to send.');
  return { id: newId(), name, mimeType: 'image/jpeg', size, uri: saved.uri };
}

async function sizeOf(uri: string) {
  const info = await getInfoAsync(uri);
  if (!info.exists) throw new PickError('That file could not be read.');
  return info.size;
}

/** The API checks that the name's extension fits what the file is. */
export function named(original: string, extension: string) {
  const base = original.replace(/\.[^.]*$/, '').trim() || 'file';
  return `${base.slice(0, MAX_NAME - extension.length - 1)}.${extension}`;
}
