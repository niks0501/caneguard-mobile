/* global describe, expect, it */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DEFAULT_AVD, resolveValidationAvd } = require('../validation-avd');

describe('captain-requested dedicated validation AVD', () => {
  it('keeps the default and requires an owned, local dedicated AVD definition', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-avd-'));
    const name = 'caneguard-validation-isolated';
    const dir = path.join(home, name + '.avd');
    const ini = path.join(home, name + '.ini');
    try {
      fs.mkdirSync(dir);
      fs.writeFileSync(ini, `avd.ini.encoding=UTF-8\npath=${dir}\n`);
      expect(resolveValidationAvd({})).toBe(DEFAULT_AVD);
      expect(resolveValidationAvd({ CANEGUARD_VALIDATION_AVD: name, ANDROID_AVD_HOME: home })).toBe(name);
      expect(() => resolveValidationAvd({ CANEGUARD_VALIDATION_AVD: '../shared', ANDROID_AVD_HOME: home })).toThrow();
      expect(() => resolveValidationAvd({ CANEGUARD_VALIDATION_AVD: name })).toThrow();
      fs.writeFileSync(ini, 'path=/another/avd\n');
      expect(() => resolveValidationAvd({ CANEGUARD_VALIDATION_AVD: name, ANDROID_AVD_HOME: home })).toThrow(/outside/);
    } finally { fs.rmSync(home, { recursive: true, force: true }); }
  });
});
