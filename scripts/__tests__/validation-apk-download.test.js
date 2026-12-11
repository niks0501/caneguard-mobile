/* global describe, expect, it */
const { assetResponse } = require('../validation-apk-download');

describe('approved public validation APK download boundary', () => {
  it('rejects HTTP, local hosts, credential-bearing URLs and lookalike hosts before a request', async () => {
    for (const url of [
      'http://github.com/niks0501/caneguard-mobile/releases/download/example/metadata.json',
      'https://127.0.0.1/metadata.json',
      'https://name@github.com/metadata.json',
      'https://github.com.example.invalid/metadata.json',
    ]) {
      await expect(assetResponse(url, AbortSignal.timeout(1000))).rejects.toThrow('outside the trusted release hosts');
    }
  });
});
