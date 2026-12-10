/* global afterEach, beforeEach, describe, expect, it */

const config = require('../../app.json').expo;
const resolveConfig = require('../../app.config');

describe('approved Android validation isolation', () => {
  const keys = ['CANEGUARD_ANDROID_VALIDATION', 'CANEGUARD_ANDROID_PAIRED_VALIDATION', 'EXPO_NO_DOTENV', 'EXPO_PUBLIC_API_BASE_URL', 'EAS_BUILD'];
  let previous;
  beforeEach(() => { previous = Object.fromEntries(keys.map((key) => [key, process.env[key]])); });
  afterEach(() => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  it('keeps the validation package and Updates separate from the ordinary app and resolves Android only', () => {
    delete process.env.CANEGUARD_ANDROID_VALIDATION;
    const ordinary = resolveConfig({ config });
    process.env.CANEGUARD_ANDROID_VALIDATION = '1';
    process.env.EXPO_NO_DOTENV = '1';
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://127.0.0.1:8210';
    const validation = resolveConfig({ config });
    expect(ordinary.android.package).toBe('com.niks0501.caneguard');
    expect(ordinary.updates).toEqual(config.updates);
    expect(validation.platforms).toEqual(['android']);
    expect(validation.ios).toBeUndefined();
    expect(validation.web).toBeUndefined();
    expect(validation.android.package).toBe('com.niks0501.caneguard.validation');
    expect(validation.slug).toBe('caneguard-mobile-validation');
    expect(validation.scheme).toBe('caneguard-validation');
    expect(validation.updates).toEqual({ enabled: false });
    expect(validation.android.intentFilters).toEqual([]);
    expect(validation.extra.eas).toBeUndefined();
  });

  it('permits only the paired loopback origin when the isolated paired launcher is selected', () => {
    process.env.CANEGUARD_ANDROID_VALIDATION = '1';
    process.env.CANEGUARD_ANDROID_PAIRED_VALIDATION = '1';
    process.env.EXPO_NO_DOTENV = '1';
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://10.0.2.2:8089';
    expect(resolveConfig({ config }).android.package).toBe('com.niks0501.caneguard.validation');
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://example.org';
    expect(() => resolveConfig({ config })).toThrow('Use the Android validation launcher');
    delete process.env.CANEGUARD_ANDROID_PAIRED_VALIDATION;
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://10.0.2.2:8089';
    expect(() => resolveConfig({ config })).toThrow('Use the Android validation launcher');
  });

  it('refuses EAS and stops validation config resolution without the launcher settings', () => {
    process.env.CANEGUARD_ANDROID_VALIDATION = '1';
    process.env.EAS_BUILD = 'true';
    expect(() => resolveConfig({ config })).toThrow('restricted to local debug builds');
    delete process.env.EAS_BUILD;
    delete process.env.EXPO_NO_DOTENV;
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://example.org';
    expect(() => resolveConfig({ config })).toThrow('Use the Android validation launcher');
  });
});
