import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { decode } from 'jpeg-js';

import { preprocessGuardImage } from '@/features/detection/preprocessing/guardPreprocess';
import { prepareNativeGuardPhoto } from '@/features/detection/preprocessing/nativeGuardPhoto';

jest.mock('@/features/detection/preprocessing/nativeGuardPhoto', () => ({
  prepareNativeGuardPhoto: jest.fn(),
}));
jest.mock('expo-file-system', () => ({
  File: function File() {
    throw new Error('The native result should not need a second image read');
  },
}));
jest.mock('expo-image-manipulator', () => ({ manipulateAsync: jest.fn(), SaveFormat: { JPEG: 'jpeg' } }));

it('uses native RGB pixels to build the Guard tensor without rereading the photo', async () => {
  const fixture = readFileSync(join(process.cwd(), 'qa/guard-v1/cane-like-accept.jpg'));
  const decoded = decode(fixture, { useTArray: true });
  const rgb = new Uint8Array(224 * 224 * 3);
  for (let y = 0; y < 224; y += 1) {
    for (let x = 0; x < 224; x += 1) {
      const source = (y * decoded.width + x) * 4;
      const target = (y * 224 + x) * 3;
      rgb[target] = decoded.data[source];
      rgb[target + 1] = decoded.data[source + 1];
      rgb[target + 2] = decoded.data[source + 2];
    }
  }
  jest.mocked(prepareNativeGuardPhoto).mockResolvedValueOnce({ status: 'ok', rgb });

  const tensor = new Float32Array(await preprocessGuardImage('file:///fixture.jpg'));

  expect(tensor).toHaveLength(rgb.length);
  expect(Array.from(tensor.slice(0, 3))).toEqual([86, 111, 57]);
  expect(Array.from(tensor.slice((100 * 224 + 100) * 3, (100 * 224 + 100) * 3 + 3))).toEqual([89, 212, 110]);
});
