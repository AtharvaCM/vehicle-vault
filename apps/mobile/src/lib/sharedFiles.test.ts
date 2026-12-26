import { copyAsync, getInfoAsync } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import { takeShared } from './pickFiles';
import { shareFile } from './shareFile';

const pdf = {
  uri: 'content://com.whatsapp.provider.media/item/7',
  name: 'Policy 2026.pdf',
  type: 'application/pdf',
};

beforeEach(() => jest.clearAllMocks());

describe('takeShared', () => {
  it('copies a PDF in, under the name it came with', async () => {
    const file = await takeShared(pdf);
    expect(file).toMatchObject({ name: 'Policy 2026.pdf', mimeType: 'application/pdf' });
    expect(copyAsync).toHaveBeenCalledWith({ from: pdf.uri, to: file.uri });
  });

  it('writes a photo anew as a JPEG, whatever it was', async () => {
    const file = await takeShared({ ...pdf, name: 'bill.heic', type: 'image/heic' });
    expect(file).toMatchObject({ name: 'bill.jpg', mimeType: 'image/jpeg' });
    expect(file.uri).toBe('file:///cache/small.jpg');
  });

  it.each([
    'file:///data/data/app.vehiclevault.mobile/databases/vv.db',
    'content://app.vehiclevault.mobile.FileSystemFileProvider/files/secret.pdf',
    'content://0@app.vehiclevault.mobile.FileSystemFileProvider/files/secret.pdf',
    'content://%61pp.vehiclevault.mobile.FileSystemFileProvider/files/secret.pdf',
    '',
  ])('does not read %p, which no other app handed over', async (uri) => {
    await expect(takeShared({ ...pdf, uri })).rejects.toThrow('could not be read');
    expect(copyAsync).not.toHaveBeenCalled();
  });

  it('takes no other kind of file, and nothing the API would refuse for its size', async () => {
    await expect(takeShared({ ...pdf, type: 'text/plain' })).rejects.toThrow('Only photos');
    jest.mocked(getInfoAsync).mockResolvedValueOnce({ exists: true, size: 6_000_000 } as never);
    await expect(takeShared(pdf)).rejects.toThrow('5 MB');
  });

  it('says what to do when the leave to read it is gone', async () => {
    jest.mocked(copyAsync).mockRejectedValueOnce(new Error('Permission Denial'));
    await expect(takeShared(pdf)).rejects.toThrow('Share it again');
  });
});

it('shares a copy under its own name, which cannot lead out of the folder', async () => {
  await shareFile('file:///files/papers-a/1.pdf', '../Policy/2026.pdf', 'application/pdf');
  const [uri] = jest.mocked(Sharing.shareAsync).mock.calls[0]!;
  expect(uri).toBe('file:///cache/..-Policy-2026.pdf');
  expect(copyAsync).toHaveBeenCalledWith({ from: 'file:///files/papers-a/1.pdf', to: uri });
});
