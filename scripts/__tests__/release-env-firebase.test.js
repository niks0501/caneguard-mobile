/* global afterAll, beforeAll, describe, expect, it, jest */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  isRemoteProductionAndroidBuild,
  main,
  validateFirebaseConfig,
} = require('../release-env');

const PACKAGE = 'com.niks0501.caneguard';
const SECRET = 'AIzaSECRET-KEY-VALUE-1234567890';

function clientConfig(packageName = PACKAGE) {
  return {
    project_info: { project_number: '1', project_id: 'caneguard-test' },
    client: [
      {
        client_info: {
          mobilesdk_app_id: '1:1:android:abc',
          android_client_info: { package_name: packageName },
        },
        api_key: [{ current_key: SECRET }],
      },
    ],
    configuration_version: '1',
  };
}

describe('production Android Firebase gate', () => {
  let dir;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'firebase-gate-'));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  function write(name, content) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
    return file;
  }
  const check = (file) => validateFirebaseConfig({ GOOGLE_SERVICES_JSON: file });

  it('defaults to the Android package in app.json', () => {
    expect(require('../../app.json').expo.android.package).toBe(PACKAGE);
    expect(check(write('ok.json', clientConfig()))).toEqual([]);
  });

  it('accepts a config where one of several clients matches', () => {
    const config = clientConfig('com.other.app');
    config.client.push(clientConfig().client[0]);
    expect(check(write('multi.json', config))).toEqual([]);
  });

  it.each([undefined, '', '   '])('requires the variable (%p)', (value) => {
    expect(validateFirebaseConfig({ GOOGLE_SERVICES_JSON: value }).join(' ')).toMatch(
      /GOOGLE_SERVICES_JSON is required/,
    );
  });

  it('rejects a missing file and a directory', () => {
    expect(check(path.join(dir, 'nope.json')).join(' ')).toMatch(/readable file/);
    expect(check(dir).join(' ')).toMatch(/google-services\.json file/);
  });

  it('rejects invalid JSON and non-object JSON', () => {
    expect(check(write('bad.json', `{ not json ${SECRET}`)).join(' ')).toMatch(/not valid JSON/);
    expect(check(write('arr.json', '[]')).join(' ')).toMatch(/not a Firebase client/);
  });

  it.each([
    ['no clients', { ...clientConfig(), client: [] }],
    ['no project id', { ...clientConfig(), project_info: {} }],
    ['no api key', (() => { const c = clientConfig(); c.client[0].api_key = []; return c; })()],
    ['no app id', (() => { const c = clientConfig(); delete c.client[0].client_info.mobilesdk_app_id; return c; })()],
  ])('rejects an invalid client config: %s', (name, config) => {
    expect(check(write(`${name}.json`, config)).join(' ')).toMatch(/valid Firebase client configuration/);
  });

  it('rejects a package mismatch', () => {
    const problems = check(write('mismatch.json', clientConfig('com.other.app')));
    expect(problems.join(' ')).toMatch(/no Firebase client for the Android package "com\.niks0501\.caneguard"/);
    expect(problems.join(' ')).not.toContain('com.other.app');
  });

  it('rejects service account key files, even mixed into a client config', () => {
    const account = {
      type: 'service_account',
      project_id: 'caneguard-test',
      private_key_id: 'abc',
      private_key: '-----BEGIN PRIVATE KEY-----\nSECRETKEY\n-----END PRIVATE KEY-----\n',
      client_email: 'x@caneguard-test.iam.gserviceaccount.com',
    };
    expect(check(write('sa.json', account)).join(' ')).toMatch(/service account key/);
    const mixed = { ...clientConfig(), private_key: 'x' };
    expect(check(write('mixed.json', mixed)).join(' ')).toMatch(/service account key/);
  });

  it('rejects inline JSON and never echoes contents, paths or secrets', () => {
    const inline = validateFirebaseConfig({ GOOGLE_SERVICES_JSON: `{"private_key":"${SECRET}"}` });
    expect(inline.join(' ')).toMatch(/not inline JSON/);
    const outputs = [
      ...inline,
      ...check(write('leak1.json', `{ bad ${SECRET}`)),
      ...check(write('leak2.json', { ...clientConfig('com.other.app') })),
      ...check(write('leak3.json', { type: 'service_account', private_key: SECRET })),
    ];
    for (const message of outputs) {
      expect(message).not.toContain(SECRET);
      expect(message).not.toContain(dir);
    }
  });

  describe('when it applies', () => {
    const base = {
      EAS_BUILD_PROFILE: 'production',
      EXPO_PUBLIC_API_BASE_URL: 'https://api.caneguard.ph',
      EXPO_PUBLIC_SENTRY_DSN: 'https://0123456789abcdef0123456789abcdef@o123456.ingest.sentry.io/7654321',
      SENTRY_ORG: 'o',
      SENTRY_PROJECT: 'p',
      SENTRY_AUTH_TOKEN: 't',
    };
    const remote = { ...base, EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android' };

    function run(args, env) {
      const error = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        return { code: main(args, env), log: error.mock.calls.flat().join('\n') };
      } finally {
        error.mockRestore();
      }
    }

    it('fails the remote production Android build when the file variable is missing', () => {
      expect(isRemoteProductionAndroidBuild(remote)).toBe(true);
      const result = run([], remote);
      expect(result.code).toBe(1);
      expect(result.log).toMatch(/GOOGLE_SERVICES_JSON is required/);
    });

    it('fails the remote production Android build on a mismatched file', () => {
      const file = write('remote-mismatch.json', clientConfig('com.other.app'));
      const result = run([], { ...remote, GOOGLE_SERVICES_JSON: file });
      expect(result.code).toBe(1);
      expect(result.log).toMatch(/Android package/);
    });

    it('passes the remote production Android build with a valid file', () => {
      const file = write('remote-ok.json', clientConfig());
      expect(run([], { ...remote, GOOGLE_SERVICES_JSON: file }).code).toBe(0);
    });

    it('does not require it for Actions preflight, OTA, local or non-production runs', () => {
      expect(run(['--require-production', '--skip-upload'], base).code).toBe(0);
      expect(run([], base).code).toBe(0); // local EAS CLI resolution with the profile set
      expect(run([], { ...remote, EAS_BUILD_PLATFORM: 'ios' }).code).toBe(0);
      expect(run([], { ...remote, EAS_BUILD_PROFILE: 'preview' }).code).toBe(0);
      expect(run([], { EAS_BUILD: 'true', EAS_BUILD_PROFILE: 'development', EAS_BUILD_PLATFORM: 'android' }).code).toBe(0);
    });

    it('can be demanded explicitly with --require-firebase', () => {
      expect(run(['--require-production', '--require-firebase'], base).code).toBe(1);
    });
  });
});
