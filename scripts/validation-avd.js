const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_AVD = 'caneguard-api35';
const DEDICATED_AVD = /^caneguard-validation-[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validAvdName(name) {
  return name === DEFAULT_AVD || (typeof name === 'string' && name.length <= 64 && DEDICATED_AVD.test(name));
}

function resolveValidationAvd(env = process.env) {
  const name = env.CANEGUARD_VALIDATION_AVD || DEFAULT_AVD;
  if (!validAvdName(name)) throw new Error('The validation AVD name is not allowed.');
  if (name === DEFAULT_AVD) return name;
  const home = env.ANDROID_AVD_HOME;
  if (!home || !path.isAbsolute(home) || fs.realpathSync(home) !== home) throw new Error('A dedicated validation AVD requires an absolute, non-symlink ANDROID_AVD_HOME.');
  const dir = path.join(home, name + '.avd');
  const ini = path.join(home, name + '.ini');
  for (const [file, directory] of [[home, true], [dir, true], [ini, false]]) {
    const stat = fs.lstatSync(file);
    if (stat.uid !== process.getuid() || (directory ? !stat.isDirectory() : !stat.isFile()) || fs.realpathSync(file) !== file) {
      throw new Error('The dedicated validation AVD must be owned and contain no symlinked paths.');
    }
  }
  const locations = fs.readFileSync(ini, 'utf8').split(/\r?\n/).filter((line) => line.startsWith('path=')).map((line) => line.slice(5));
  if (locations.length !== 1 || locations[0] !== dir) throw new Error('The dedicated validation AVD points outside its selected home.');
  return name;
}

module.exports = { DEFAULT_AVD, resolveValidationAvd, validAvdName };
