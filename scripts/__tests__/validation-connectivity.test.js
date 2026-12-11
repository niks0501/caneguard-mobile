/* global describe, expect, it */
const { setConnectivity, validProbeResponse } = require('../validation-connectivity');

describe('CAW-189 device-to-stub probe', () => {
  // The captain requires both HTTP 200 and the validation-stub service identity.
  // CAW-190 observed mobile data settling after the service command returns.
  it('waits for the requested radio settings rather than failing on the first stale read', async () => {
    let dataReads = 0;
    const run = (_command, args) => {
      const setting = args.at(-1);
      const value = setting === 'airplane_mode_on' ? '0' : setting === 'wifi_on' ? '1' : setting === 'mobile_data' && ++dataReads === 1 ? '0' : '1';
      return { ok: true, stdout: value + '\n' };
    };
    await expect(setConnectivity(run, 'emulator-5554', { airplane: false, wifi: true, data: true }, { timeoutMs: 2000 })).resolves.toBeUndefined();
    expect(dataReads).toBe(2);
  });

  it('accepts the owned health response and refuses errors, malformed data, and other services', () => {
    expect(validProbeResponse('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{"service":"caneguard-validation-stub"}')).toBe(true);
    expect(validProbeResponse('HTTP/1.1 503 Service Unavailable\r\n\r\n{"service":"caneguard-validation-stub"}')).toBe(false);
    expect(validProbeResponse('HTTP/1.1 200 OK\r\n\r\n{"service":"other"}')).toBe(false);
    expect(validProbeResponse('HTTP/1.1 200 OK\r\n\r\nnot-json')).toBe(false);
  });
});
