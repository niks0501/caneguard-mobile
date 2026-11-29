/* global describe, expect, it */

const appConfig = require('../../app.config');

const KEYS = [
  'GOOGLE_SERVICES_JSON',
  'EXPO_PUBLIC_QA_MODE',
  'EAS_BUILD_PROFILE',
  'SENTRY_ORG',
  'SENTRY_PROJECT',
  'SENTRY_AUTH_TOKEN',
];

function resolveConfig(values) {
  const previous = new Map();
  for (const key of KEYS) {
    previous.set(key, process.env[key]);
    delete process.env[key];
  }
  Object.assign(process.env, values);
  try {
    return appConfig({ config: { android: { package: 'com.example.app' } } });
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe('android.googleServicesFile', () => {
  it('is left unset without the EAS file variable (local development and CI)', () => {
    const config = resolveConfig({});
    expect(config.android).not.toHaveProperty('googleServicesFile');
    expect(config.android.package).toBe('com.example.app');
  });

  it('is left unset for a blank variable', () => {
    expect(resolveConfig({ GOOGLE_SERVICES_JSON: '  ' }).android).not.toHaveProperty(
      'googleServicesFile',
    );
  });

  it('uses the file path EAS provides', () => {
    const config = resolveConfig({ GOOGLE_SERVICES_JSON: '/build/tmp/google-services.json' });
    expect(config.android.googleServicesFile).toBe('/build/tmp/google-services.json');
  });

  it('does not change existing non-production profiles', () => {
    for (const profile of ['development', 'preview']) {
      const config = resolveConfig({ EAS_BUILD_PROFILE: profile });
      expect(config.android).not.toHaveProperty('googleServicesFile');
    }
  });

  it('rejects inline JSON without echoing it', () => {
    expect(() => resolveConfig({ GOOGLE_SERVICES_JSON: '{"private_key":"secret"}' })).toThrow(
      /EAS file variable/,
    );
    try {
      resolveConfig({ GOOGLE_SERVICES_JSON: '{"private_key":"secret"}' });
    } catch (error) {
      expect(error.message).not.toContain('secret');
    }
  });
});
