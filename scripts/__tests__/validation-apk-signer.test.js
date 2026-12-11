/* global describe, expect, it */
const { verifiedSigner } = require('../validation-apk-cache');

// Both formats are readings from Android build-tools verifying a disposable debug APK.
const digest = 'd5e7f8cc62c07eb64acc41e0b9d1960a82d9d0ee6b40994a5638f586f73e7eb6';
const legacy = `Number of signers: 1\nSigner #1 certificate SHA-256 digest: ${digest}\n`;
const current = `Number of signers: 1\nV2 Signer: certificate SHA-256 digest: ${digest}\n`;

describe('validation APK verified signer identity', () => {
  // The paired-journey requirement accepts both installed build-tools formats, but only one signer.
  it('accepts the legacy and current single-signer readings', () => {
    expect(verifiedSigner(legacy)).toBe(digest);
    expect(verifiedSigner(current)).toBe(digest);
  });

  it('rejects multiple, missing or ambiguous signer readings', () => {
    expect(verifiedSigner(current.replace('signers: 1', 'signers: 2'))).toBeNull();
    expect(verifiedSigner(current.replace('Number of signers: 1\n', ''))).toBeNull();
    expect(verifiedSigner(current + `V2 Signer: certificate SHA-256 digest: ${digest}\n`)).toBeNull();
    expect(verifiedSigner(current.replace('V2 Signer:', 'V2 Signer #2:'))).toBeNull();
  });
});
