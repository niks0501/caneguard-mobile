import { requireOptionalNativeModule } from 'expo';

import { prepareNativeGuardPhoto } from '../nativeGuardPhoto.android';

jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));

it('reports a rejected native photo read as invalid input', async () => {
  jest.mocked(requireOptionalNativeModule).mockReturnValueOnce({
    prepareImage: () => Promise.reject(new Error('Unable to open the photo')),
  });

  await expect(prepareNativeGuardPhoto('file:///photo.jpg')).resolves.toEqual({
    status: 'invalid',
    message: 'Unable to open the photo',
  });
});
