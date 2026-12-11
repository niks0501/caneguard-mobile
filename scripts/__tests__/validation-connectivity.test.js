/* global describe, expect, it */
const { validProbeResponse } = require('../validation-connectivity');

describe('CAW-189 device-to-stub probe', () => {
  // The captain requires both HTTP 200 and the validation-stub service identity.
  it('accepts the owned health response and refuses errors, malformed data, and other services', () => {
    expect(validProbeResponse('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{"service":"caneguard-validation-stub"}')).toBe(true);
    expect(validProbeResponse('HTTP/1.1 503 Service Unavailable\r\n\r\n{"service":"caneguard-validation-stub"}')).toBe(false);
    expect(validProbeResponse('HTTP/1.1 200 OK\r\n\r\n{"service":"other"}')).toBe(false);
    expect(validProbeResponse('HTTP/1.1 200 OK\r\n\r\nnot-json')).toBe(false);
  });
});
