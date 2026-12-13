import { Asset } from 'expo-asset';
import { File, Paths } from 'expo-file-system';

const FIXTURE_SHA256 = '78246cb2aa94c2528ae23aa125289956668aef533405e446d9942f072c52f499';

function fixtureFile() {
  return new File(Paths.cache, 'android-validation-mosaic.jpg');
}

export async function localValidationImage(): Promise<string> {
  const file = fixtureFile();
  if (!file.exists || await file.digest('SHA-256') !== FIXTURE_SHA256) {
    throw new Error('Prepare the validation image while online before creating reports.');
  }
  return file.uri;
}

export async function prepareValidationImage(): Promise<void> {
  const destination = fixtureFile();
  if (destination.exists) {
    await localValidationImage();
    return;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asset = Asset.fromModule(require('../../dev-assets/model-fixtures/v1-mosaic.jpg'));
  await asset.downloadAsync();
  if (!asset.localUri?.startsWith('file://')) throw new Error('The validation image is not a local file.');
  const source = new File(asset.localUri);
  if (await source.digest('SHA-256') !== FIXTURE_SHA256) throw new Error('The validation image does not match the fixture.');
  await source.copy(destination);
  await localValidationImage();
}
