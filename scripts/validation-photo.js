const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const ADB = process.env.LIVE_UP_ADB || 'adb';

function photoIdentity(root, session) {
  if (!/^validation-[0-9a-f-]{36}$/.test(session)) throw new Error('Invalid validation photo session.');
  const source = path.join(root, 'dev-assets', 'model-fixtures', 'v1-mosaic.jpg');
  if (!fs.lstatSync(source).isFile() || fs.realpathSync(source) !== source) throw new Error('The validation photo fixture is unavailable.');
  return { source, destination: '/sdcard/Pictures/caneguard-' + session + '.jpg', sha256: crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex') };
}

function photoState(run, serial, photo, session) {
  if (photo.destination !== '/sdcard/Pictures/caneguard-' + session + '.jpg' || !/^validation-[0-9a-f-]{36}$/.test(session) || !/^[0-9a-f]{64}$/.test(photo.sha256 || '')) throw new Error('Invalid validation photo ownership.');
  const result = run(ADB, ['-s', serial, 'shell', `if [ -e '${photo.destination}' ]; then sha256sum '${photo.destination}'; else echo absent; fi`]);
  if (!result.ok) throw new Error('Could not inspect the validation photo.');
  const text = result.stdout.trim();
  if (text === 'absent') return 'absent';
  if (text === `${photo.sha256}  ${photo.destination}`) return 'owned';
  throw new Error('The validation photo was changed or cannot be identified.');
}

function addPhoto(run, serial, photo, session) {
  try {
    if (photoState(run, serial, photo, session) !== 'absent') throw new Error('The validation photo destination already exists.');
  } catch (error) {
    error.code = 'PHOTO_NOT_CREATED';
    throw error;
  }
  if (!run(ADB, ['-s', serial, 'push', photo.source, photo.destination]).ok || photoState(run, serial, photo, session) !== 'owned') throw new Error('The validation photo could not be copied and verified.');
  if (!run(ADB, ['-s', serial, 'shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', 'file://' + photo.destination]).ok) throw new Error('The validation photo could not be indexed.');
}

function removePhoto(run, serial, photo, session) {
  if (photoState(run, serial, photo, session) === 'absent') return;
  if (!run(ADB, ['-s', serial, 'shell', 'rm', '--', photo.destination]).ok || photoState(run, serial, photo, session) !== 'absent') throw new Error('The owned validation photo could not be removed.');
  if (!run(ADB, ['-s', serial, 'shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', 'file://' + photo.destination]).ok) throw new Error('The validation photo removal could not be indexed.');
}

module.exports = { addPhoto, photoIdentity, photoState, removePhoto };
