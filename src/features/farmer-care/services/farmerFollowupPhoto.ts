import { Directory, File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

import { requireOwnerIdentity } from '@/database/ownerIdentity';
import { holdLiveScanImage, releaseLiveScanImage } from '@/features/records/services/liveScanImages';

function directory(owner: string): Directory {
  return new Directory(Paths.document, 'caneguard', 'followup-photos', requireOwnerIdentity(owner));
}

/** Copy a picker asset into private app storage as a bounded, metadata-free JPEG. */
export async function saveFarmerFollowupPhoto(owner: string, sourceUri: string): Promise<string> {
  const resized = await manipulateAsync(sourceUri, [{ resize: { width: 1600 } }], { compress: 0.75, format: SaveFormat.JPEG });
  const folder = directory(owner);
  folder.create({ intermediates: true, idempotent: true });
  const destination = new File(folder, `${randomUUID()}.jpg`);
  holdLiveScanImage(destination.uri);
  try {
    await new File(resized.uri).copy(destination);
    if (!destination.exists || !destination.size || destination.size > 5 * 1024 * 1024) throw new Error('Photo is too large.');
    return destination.uri;
  } catch (error) {
    releaseLiveScanImage(destination.uri);
    if (destination.exists) destination.delete();
    throw error;
  } finally {
    if (resized.uri !== sourceUri) {
      try {
        const temporary = new File(resized.uri);
        if (temporary.exists) temporary.delete();
      } catch { /* The operating system may clear its temporary image later. */ }
    }
  }
}

/** Remove this owner's dedicated photo directory when their local data is cleared. */
export function clearFarmerFollowupPhotos(owner: string): void {
  const folder = directory(owner);
  if (folder.exists) folder.delete();
}

export function isFarmerFollowupPhotoUri(owner: string, uri: string): boolean {
  const prefix = `${directory(owner).uri.replace(/\/+$/, '')}/`;
  const name = uri.startsWith(prefix) ? uri.slice(prefix.length) : '';
  return /^[0-9a-f-]{36}\.jpg$/i.test(name);
}

export function farmerFollowupPhotoExists(owner: string, uri: string): boolean {
  return isFarmerFollowupPhotoUri(owner, uri) && new File(uri).exists;
}

export function listFarmerFollowupPhotoUris(owner: string): string[] {
  const folder = directory(owner);
  if (!folder.exists) return [];
  return folder.list().filter((entry): entry is File => entry instanceof File)
    .map((entry) => entry.uri).filter((uri) => isFarmerFollowupPhotoUri(owner, uri));
}

/** Only delete a direct child of this account's dedicated photo directory. */
export function deleteFarmerFollowupPhoto(owner: string, uri: string | null): void {
  if (!uri || !isFarmerFollowupPhotoUri(owner, uri)) return;
  const file = new File(uri);
  if (file.exists) file.delete();
}
