/* global describe, expect, it */

const config = require('../../app.json').expo;
const resolveConfig = require('../../app.config');

describe('approved Android validation isolation', () => {
  it('keeps the validation package and updates separate from the ordinary app', () => {
    const old = process.env.CANEGUARD_ANDROID_VALIDATION;
    try {
      delete process.env.CANEGUARD_ANDROID_VALIDATION;
      const ordinary = resolveConfig({ config });
      process.env.CANEGUARD_ANDROID_VALIDATION = '1';
      const validation = resolveConfig({ config });
      expect(ordinary.android.package).toBe('com.niks0501.caneguard');
      expect(validation.android.package).toBe('com.niks0501.caneguard.validation');
      expect(validation.slug).toBe('caneguard-mobile-validation');
      expect(validation.scheme).toBe('caneguard-validation');
      expect(validation.updates).toEqual({ enabled: false });
      expect(validation.android.intentFilters).toEqual([]);
      expect(validation.extra.eas).toBeUndefined();
    } finally {
      if (old === undefined) delete process.env.CANEGUARD_ANDROID_VALIDATION;
      else process.env.CANEGUARD_ANDROID_VALIDATION = old;
    }
  });

  it('refuses an EAS build when the local validation variant is requested', () => {
    const oldValidation = process.env.CANEGUARD_ANDROID_VALIDATION;
    const oldEas = process.env.EAS_BUILD;
    try {
      process.env.CANEGUARD_ANDROID_VALIDATION = '1';
      process.env.EAS_BUILD = 'true';
      expect(() => resolveConfig({ config })).toThrow('restricted to local debug builds');
    } finally {
      if (oldValidation === undefined) delete process.env.CANEGUARD_ANDROID_VALIDATION;
      else process.env.CANEGUARD_ANDROID_VALIDATION = oldValidation;
      if (oldEas === undefined) delete process.env.EAS_BUILD;
      else process.env.EAS_BUILD = oldEas;
    }
  });
});
