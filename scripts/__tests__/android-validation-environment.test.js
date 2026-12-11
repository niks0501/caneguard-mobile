/* global describe, expect, it */

const { buildValidationEnv } = require('../live-up');

describe('approved local Android validation environment', () => {
  it('uses the approved emulator host alias without inheriting public API configuration', () => {
    const env = buildValidationEnv({
      apiBaseUrl: 'http://10.0.2.2:8210',
      today: '2026-11-01',
      baseEnv: { PATH: '/usr/bin', EXPO_PUBLIC_API_BASE_URL: 'https://example.com', EXPO_PUBLIC_AUTH_LINK_HOST: 'example.com' },
    });
    expect(env.EXPO_PUBLIC_API_BASE_URL).toBe('http://10.0.2.2:8210');
    expect(env.REACT_NATIVE_PACKAGER_HOSTNAME).toBe('10.0.2.2');
    expect(env.EXPO_PUBLIC_AUTH_LINK_HOST).toBeUndefined();
    expect(env.EXPO_NO_DOTENV).toBe('1');
    expect(env.CANEGUARD_ANDROID_VALIDATION).toBe('1');
  });

  it('refuses nonlocal and malformed API origins', () => {
    for (const apiBaseUrl of ['https://example.com', 'http://127.0.0.1:8210/path', 'http://user@127.0.0.1:8210']) {
      expect(() => buildValidationEnv({ apiBaseUrl, today: '2026-11-01', baseEnv: {} })).toThrow();
    }
  });
});
