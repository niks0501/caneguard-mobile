import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';

import { saveLocalDraft } from '@/database/localDraftRepository';
import { AuthContext } from '@/features/auth/providers/AuthProvider';
import {
  ScanSessionProvider,
  useScanDraft,
} from '@/features/detection/context/ScanSessionProvider';
import { isLiveScanImage } from '@/features/records/services/liveScanImages';
import { useScanSession } from '@/features/detection/context/useScanSession';
import type { MobileSession } from '@/features/auth/types';

const OWNER_A = 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17';
const OWNER_B = '51214146-7439-48e0-aef4-d0e003f194b4';
const ORIGINAL_ID = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
const NOTE = 'Tips look yellow.';

let mockUuidCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () =>
    `00000000-0000-4000-8000-${String(++mockUuidCounter).padStart(12, '0')}`,
}));

const mockDraftRows = new Map<string, { payload: unknown; updatedAt: string; version: number }>();
const mockCopyScanImageToManagedStorage = jest.fn();
const mockDeleteManagedScanImage = jest.fn();

jest.mock('@/database/DatabaseProvider', () => {
  const stableDatabase = {};
  return {
    EMPTY_DATABASE: {},
    useCaneGuardDatabase: () => stableDatabase,
  };
});

jest.mock('@/database/localDraftRepository', () => ({
  deleteLocalDraft: jest.fn((_db, owner: string, kind: string, key: string) =>
    mockDraftRows.delete(`${owner}:${kind}:${key}`),
  ),
  readLocalDraft: jest.fn(
    (_db, owner: string, kind: string, key: string, version: number) => {
      const row = mockDraftRows.get(`${owner}:${kind}:${key}`);
      if (!row || row.version !== version) return null;
      return { ...row, draftKey: key, kind, ownerIdentity: owner };
    },
  ),
  saveLocalDraft: jest.fn(async (_db, input: {
    draftKey: string;
    kind: string;
    ownerIdentity: string;
    payload: unknown;
    version: number;
  }) => {
    const updatedAt = new Date().toISOString();
    mockDraftRows.set(`${input.ownerIdentity}:${input.kind}:${input.draftKey}`, {
      payload: input.payload,
      updatedAt,
      version: input.version,
    });
    return { ...input, updatedAt };
  }),
}));

jest.mock('@/features/records/services/scanImageStorage', () => ({
  copyScanImageToManagedStorage: (...args: unknown[]) =>
    mockCopyScanImageToManagedStorage(...args),
  deleteManagedScanImage: (...args: unknown[]) =>
    mockDeleteManagedScanImage(...args),
  isManagedScanImageUri: (uri: string) =>
    uri.startsWith('file:///managed/scan-images/'),
  managedImageExists: (uri: string) =>
    uri.startsWith('file:///managed/scan-images/'),
}));

function authValue(uuid: string | null) {
  return {
    status: uuid ? 'authenticated' : 'unauthenticated',
    user: uuid ? { uuid } : null,
    session: uuid ? ({ user: { uuid } } as MobileSession) : null,
  } as never;
}

function SessionProbe() {
  const { state, dispatch } = useScanSession();
  const draft = useScanDraft();
  const [flushResult, setFlushResult] = useState('none');

  return (
    <>
      <Text>{state.status}</Text>
      <Text>{state.sourceUri ?? 'no image'}</Text>
      <Text>{`draft:${draft.draftStatus}`}</Text>
      <Text>{`owner:${draft.ownerIdentity ?? 'none'}`}</Text>
      <Text>{`symptoms:${state.selectedSymptoms.join(',')}`}</Text>
      <Text>{`followUp:${state.followUpOf ?? 'none'}`}</Text>
      <Text>{`note:${state.personalNote ?? 'none'}`}</Text>
      <Text>{`flush:${flushResult}`}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Flush saved draft"
        onPress={() => {
          void draft.flushSavedDraft().then((saved) => {
            setFlushResult(saved ? 'true' : 'false');
          });
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Select test image"
        onPress={() =>
          dispatch({
            type: 'SELECT_IMAGE',
            payload: {
              sourceUri: 'file:///picker/leaf.jpg',
              sourceWidth: 640,
              sourceHeight: 480,
              sourceType: 'camera',
            },
          })
        }
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Select second test image"
        onPress={() =>
          dispatch({
            type: 'SELECT_IMAGE',
            payload: {
              sourceUri: 'file:///picker/second-leaf.jpg',
              sourceWidth: 800,
              sourceHeight: 600,
              sourceType: 'gallery',
            },
          })
        }
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Reject test photo"
        onPress={() =>
          dispatch({ type: 'SET_ERROR', payload: 'not sugarcane', guardFailure: 'rejected' })
        }
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Override guard"
        onPress={() => dispatch({ type: 'OVERRIDE_GUARD' })}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Change test symptoms"
        onPress={() =>
          dispatch({ type: 'SET_SYMPTOMS', payload: ['rust'] })
        }
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Finalize saved draft"
        onPress={() => draft.finalizeSavedDraft()}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Reset test scan"
        onPress={() => dispatch({ type: 'RESET_SCAN' })}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Start check again"
        onPress={() =>
          dispatch({ type: 'START_FOLLOW_UP', payload: { scanId: ORIGINAL_ID } })
        }
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Write note"
        onPress={() => dispatch({ type: 'SET_PERSONAL_NOTE', payload: NOTE })}
      />
    </>
  );
}

function Harness({ owner }: { owner: string | null }) {
  return (
    <AuthContext.Provider value={authValue(owner)}>
      <ScanSessionProvider>
        <SessionProbe />
      </ScanSessionProvider>
    </AuthContext.Provider>
  );
}

describe('ScanSessionProvider', () => {
  beforeEach(() => {
    mockDraftRows.clear();
    mockCopyScanImageToManagedStorage.mockReset();
    mockDeleteManagedScanImage.mockReset();
    mockCopyScanImageToManagedStorage.mockImplementation(
      async (input: {
        ownerIdentity: string;
        recordId: string;
        sourceHeight: number | null;
        sourceType: 'camera' | 'gallery';
        sourceWidth: number | null;
      }) => ({
        extension: 'jpg',
        managedUri: `file:///managed/scan-images/${input.ownerIdentity}/${input.recordId}.jpg`,
        mimeType: 'image/jpeg',
        sizeBytes: 4096,
        sourceHeight: input.sourceHeight,
        sourceType: input.sourceType,
        sourceWidth: input.sourceWidth,
      }),
    );
  });

  it('owns one scan session and exposes reducer actions through the hook', async () => {
    await render(<Harness owner={OWNER_A} />);

    expect(screen.getByText('idle')).toBeOnTheScreen();
    expect(screen.getByText('no image')).toBeOnTheScreen();

    await fireEvent.press(screen.getByLabelText('Select test image'));

    expect(screen.getByText('image-selected')).toBeOnTheScreen();
    expect(screen.getByText('file:///picker/leaf.jpg')).toBeOnTheScreen();

    await fireEvent.press(screen.getByLabelText('Reset test scan'));

    expect(screen.getByText('idle')).toBeOnTheScreen();
    expect(screen.getByText('no image')).toBeOnTheScreen();
  });

  it('checkpoints the selected image and result for the same owner only', async () => {
    const rendered = await render(<Harness owner={OWNER_A} />);

    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());

    const checkpoint = mockDraftRows.get(`${OWNER_A}:scan:current`);
    expect(checkpoint).toBeDefined();
    expect(checkpoint?.payload).toMatchObject({
      managedImageUri: expect.stringContaining(`/scan-images/${OWNER_A}/`),
      selectedSymptoms: [],
      status: 'image-selected',
    });

    // Inspector B signs in on the same process: A's image and draft must not
    // appear, and A's checkpoint must still exist for A.
    rendered.rerender(<Harness owner={OWNER_B} />);
    await waitFor(() => expect(screen.getByText('idle')).toBeOnTheScreen());
    expect(screen.queryByText('file:///picker/leaf.jpg')).not.toBeOnTheScreen();
    expect(screen.getByText('owner:51214146-7439-48e0-aef4-d0e003f194b4')).toBeOnTheScreen();
    expect(screen.getByText('draft:idle')).toBeOnTheScreen();
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)).toBeDefined();
    expect(mockDraftRows.get(`${OWNER_B}:scan:current`)).toBeUndefined();
    expect(mockDeleteManagedScanImage).not.toHaveBeenCalled();

    // A returns: only A's persisted draft is recovered.
    rendered.rerender(<Harness owner={OWNER_A} />);
    await waitFor(() =>
      expect(
        screen.getByText(
          new RegExp(`^file:///managed/scan-images/${OWNER_A}/.+\\.jpg$`),
        ),
      ).toBeOnTheScreen(),
    );
    expect(screen.getByText('draft:saved')).toBeOnTheScreen();
  });

  // Proves: a guard-rejected photo's checkpoint is dropped (never restored on restart) but its image stays until replaced.
  it('drops the checkpoint but keeps the image when the guard rejects the photo, until it is replaced', async () => {
    await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());
    const keptUri = (mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload as { managedImageUri: string }).managedImageUri;

    await fireEvent.press(screen.getByLabelText('Reject test photo'));
    await waitFor(() => expect(screen.getByText('draft:idle')).toBeOnTheScreen());
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)).toBeUndefined();
    expect(mockDeleteManagedScanImage).not.toHaveBeenCalledWith(keptUri, OWNER_A);
    // The kept photo is marked live so a cleanup sweep cannot remove it from under the screen.
    expect(isLiveScanImage(keptUri)).toBe(true);

    // A new photo clears the rejection, checkpoints normally and removes the replaced image.
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)).toBeDefined();
    await waitFor(() => expect(mockDeleteManagedScanImage).toHaveBeenCalledWith(keptUri, OWNER_A));
    expect(isLiveScanImage(keptUri)).toBe(false);
  });

  // Proves: "Use this photo anyway" re-saves the kept image without copying the photo again.
  it('saves the kept image again when the guard rejection is overridden', async () => {
    await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());
    const keptUri = (mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload as { managedImageUri: string }).managedImageUri;
    await fireEvent.press(screen.getByLabelText('Reject test photo'));
    await waitFor(() => expect(screen.getByText('draft:idle')).toBeOnTheScreen());
    const copies = mockCopyScanImageToManagedStorage.mock.calls.length;

    await fireEvent.press(screen.getByLabelText('Override guard'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload).toMatchObject({ managedImageUri: keptUri });
    expect(mockCopyScanImageToManagedStorage.mock.calls.length).toBe(copies);
  });

  it('keeps the newest selection when an older image copy settles later', async () => {
    let resolveFirstCopy!: (value: unknown) => void;
    mockCopyScanImageToManagedStorage.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirstCopy = resolve;
      }),
    );

    await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await fireEvent.press(screen.getByLabelText('Select second test image'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());

    const [firstCall, secondCall] = mockCopyScanImageToManagedStorage.mock.calls;
    const firstManagedUri = `file:///managed/scan-images/${OWNER_A}/${
      (firstCall[0] as { recordId: string }).recordId
    }.jpg`;
    const secondManagedUri = `file:///managed/scan-images/${OWNER_A}/${
      (secondCall[0] as { recordId: string }).recordId
    }.jpg`;

    resolveFirstCopy({
      extension: 'jpg',
      managedUri: firstManagedUri,
      mimeType: 'image/jpeg',
      sizeBytes: 4096,
      sourceHeight: 480,
      sourceType: 'camera',
      sourceWidth: 640,
    });
    await waitFor(() =>
      expect(mockDeleteManagedScanImage).toHaveBeenCalledWith(
        firstManagedUri,
        OWNER_A,
      ),
    );

    const checkpoint = mockDraftRows.get(`${OWNER_A}:scan:current`);
    expect(checkpoint?.payload).toMatchObject({
      managedImageUri: secondManagedUri,
    });
    expect(screen.getByText('file:///picker/second-leaf.jpg')).toBeOnTheScreen();

    await fireEvent.press(screen.getByLabelText('Flush saved draft'));
    await waitFor(() => expect(screen.getByText('flush:true')).toBeOnTheScreen());
  });

  it('does not pair a stored draft image with a newer failed selection', async () => {
    await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());
    const storedCheckpoint = mockDraftRows.get(`${OWNER_A}:scan:current`);
    const storedImageUri = (
      storedCheckpoint?.payload as { managedImageUri: string }
    ).managedImageUri;

    mockCopyScanImageToManagedStorage.mockRejectedValue(
      new Error('The device is out of space.'),
    );
    await fireEvent.press(screen.getByLabelText('Select second test image'));
    await waitFor(() =>
      expect(screen.getByText('draft:failed')).toBeOnTheScreen(),
    );

    await fireEvent.press(screen.getByLabelText('Change test symptoms'));
    await waitFor(() => expect(screen.getByText('symptoms:rust')).toBeOnTheScreen());

    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload).toMatchObject({
      managedImageUri: storedImageUri,
      selectedSymptoms: [],
    });

    await fireEvent.press(screen.getByLabelText('Flush saved draft'));
    await waitFor(() => expect(screen.getByText('flush:false')).toBeOnTheScreen());
    expect(mockCopyScanImageToManagedStorage).toHaveBeenCalledTimes(3);
  });

  it('reports a kept draft as unsaved when the image copy keeps failing', async () => {
    mockCopyScanImageToManagedStorage.mockRejectedValue(
      new Error('The device is out of space.'),
    );

    await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() =>
      expect(screen.getByText('draft:failed')).toBeOnTheScreen(),
    );
    expect(screen.getByText('file:///picker/leaf.jpg')).toBeOnTheScreen();

    await fireEvent.press(screen.getByLabelText('Flush saved draft'));

    await waitFor(() => expect(screen.getByText('flush:false')).toBeOnTheScreen());
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)).toBeUndefined();
  });

  it('keeps the superseded image and checkpoint until the replacement is written', async () => {
    await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());
    const storedImageUri = (
      mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload as {
        managedImageUri: string;
      }
    ).managedImageUri;

    jest
      .mocked(saveLocalDraft)
      .mockRejectedValueOnce(new Error('The checkpoint write failed.'));
    await fireEvent.press(screen.getByLabelText('Select second test image'));
    await waitFor(() =>
      expect(screen.getByText('draft:failed')).toBeOnTheScreen(),
    );

    const replacementImageUri = `file:///managed/scan-images/${OWNER_A}/${
      (
        mockCopyScanImageToManagedStorage.mock.calls[1][0] as {
          recordId: string;
        }
      ).recordId
    }.jpg`;
    expect(mockDeleteManagedScanImage).not.toHaveBeenCalledWith(
      storedImageUri,
      OWNER_A,
    );
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload).toMatchObject({
      managedImageUri: storedImageUri,
    });

    await fireEvent.press(screen.getByLabelText('Flush saved draft'));
    await waitFor(() => expect(screen.getByText('flush:true')).toBeOnTheScreen());
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload).toMatchObject({
      managedImageUri: replacementImageUri,
    });
  });

  it('waits for the in-flight image copy before answering Keep draft', async () => {
    let resolveCopy!: (value: unknown) => void;
    mockCopyScanImageToManagedStorage.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCopy = resolve;
      }),
    );

    await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await fireEvent.press(screen.getByLabelText('Flush saved draft'));
    expect(screen.queryByText('flush:false')).not.toBeOnTheScreen();

    const managedUri = `file:///managed/scan-images/${OWNER_A}/${
      (mockCopyScanImageToManagedStorage.mock.calls[0][0] as { recordId: string })
        .recordId
    }.jpg`;
    resolveCopy({
      extension: 'jpg',
      managedUri,
      mimeType: 'image/jpeg',
      sizeBytes: 4096,
      sourceHeight: 480,
      sourceType: 'camera',
      sourceWidth: 640,
    });

    await waitFor(() => expect(screen.getByText('flush:true')).toBeOnTheScreen());
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload).toMatchObject({
      managedImageUri: managedUri,
    });
  });

  it('retries a failed image copy when the draft is kept', async () => {
    mockCopyScanImageToManagedStorage.mockRejectedValueOnce(
      new Error('The device is out of space.'),
    );

    await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select second test image'));
    await waitFor(() =>
      expect(screen.getByText('draft:failed')).toBeOnTheScreen(),
    );
    expect(mockCopyScanImageToManagedStorage).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByLabelText('Flush saved draft'));

    await waitFor(() => expect(screen.getByText('flush:true')).toBeOnTheScreen());
    expect(mockCopyScanImageToManagedStorage).toHaveBeenCalledTimes(2);
    expect(screen.getByText('draft:saved')).toBeOnTheScreen();
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload).toMatchObject({
      managedImageUri: expect.stringContaining(`/scan-images/${OWNER_A}/`),
    });
  });

  it('does not confirm a kept draft that permanent removal deleted', async () => {
    const managedImageUri = `file:///managed/scan-images/${OWNER_A}/restored.jpg`;
    mockDraftRows.set(`${OWNER_A}:scan:current`, {
      payload: {
        draftId: '00000000-0000-4000-8000-000000000777',
        imageMimeType: 'image/jpeg',
        imageSizeBytes: 4096,
        managedImageUri,
        preprocessMs: null,
        qualityAssessment: null,
        reportedSeverity: null,
        result: null,
        savedAt: '2026-10-23T08:00:00.000Z',
        selectedSymptoms: [],
        sourceHeight: 480,
        sourceType: 'camera',
        sourceWidth: 640,
        status: 'image-selected',
      },
      updatedAt: '2026-10-23T08:00:00.000Z',
      version: 1,
    });

    await render(<Harness owner={OWNER_A} />);
    expect(screen.getByText('draft:saved')).toBeOnTheScreen();

    await fireEvent.press(screen.getByLabelText('Flush saved draft'));
    await waitFor(() => expect(screen.getByText('flush:true')).toBeOnTheScreen());

    mockDraftRows.clear();

    await fireEvent.press(screen.getByLabelText('Flush saved draft'));
    await waitFor(() => expect(screen.getByText('flush:false')).toBeOnTheScreen());
  });

  it('reports a kept draft as saved once the checkpoint is written', async () => {
    await render(<Harness owner={OWNER_A} />);

    await fireEvent.press(screen.getByLabelText('Flush saved draft'));
    await waitFor(() => expect(screen.getByText('flush:true')).toBeOnTheScreen());

    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());

    await fireEvent.press(screen.getByLabelText('Flush saved draft'));
    await waitFor(() => expect(screen.getByText('flush:true')).toBeOnTheScreen());
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)).toBeDefined();
  });

  it('resumes a follow-up with its note after a restart', async () => {
    mockDraftRows.set(`${OWNER_A}:scan:current`, {
      payload: {
        draftId: '00000000-0000-4000-8000-000000000888',
        followUpOf: ORIGINAL_ID,
        imageMimeType: 'image/jpeg',
        imageSizeBytes: 4096,
        managedImageUri: `file:///managed/scan-images/${OWNER_A}/restored.jpg`,
        personalNote: NOTE,
        preprocessMs: null,
        qualityAssessment: null,
        reportedSeverity: null,
        result: null,
        savedAt: '2026-10-23T08:00:00.000Z',
        selectedSymptoms: [],
        sourceHeight: 480,
        sourceType: 'camera',
        sourceWidth: 640,
        status: 'image-selected',
      },
      updatedAt: '2026-10-23T08:00:00.000Z',
      version: 1,
    });

    await render(<Harness owner={OWNER_A} />);

    expect(screen.getByText(`followUp:${ORIGINAL_ID}`)).toBeOnTheScreen();
    expect(screen.getByText(`note:${NOTE}`)).toBeOnTheScreen();
  });

  it('checkpoints a follow-up started on the result screen and the note written for it', async () => {
    await render(<Harness owner={OWNER_A} />);

    await fireEvent.press(screen.getByLabelText('Start check again'));
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload).toMatchObject({
      followUpOf: ORIGINAL_ID,
      personalNote: null,
    });

    await fireEvent.press(screen.getByLabelText('Write note'));
    await waitFor(() => expect(screen.getByText(`note:${NOTE}`)).toBeOnTheScreen());
    await waitFor(() =>
      expect(mockDraftRows.get(`${OWNER_A}:scan:current`)?.payload).toMatchObject({
        followUpOf: ORIGINAL_ID,
        personalNote: NOTE,
      }),
    );
  });

  it('keeps a saved scan out of the resumable draft checkpoint', async () => {
    await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() => expect(screen.getByText('draft:saved')).toBeOnTheScreen());
    const checkpoint = mockDraftRows.get(`${OWNER_A}:scan:current`);
    const managedImageUri = (checkpoint?.payload as { managedImageUri: string })
      .managedImageUri;

    await fireEvent.press(screen.getByLabelText('Finalize saved draft'));

    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)).toBeUndefined();
    expect(mockDeleteManagedScanImage).not.toHaveBeenCalled();
    expect(screen.getByText('file:///picker/leaf.jpg')).toBeOnTheScreen();

    await fireEvent.press(screen.getByLabelText('Change test symptoms'));
    await waitFor(() => expect(screen.getByText('symptoms:rust')).toBeOnTheScreen());
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)).toBeUndefined();

    await fireEvent.press(screen.getByLabelText('Reset test scan'));
    await waitFor(() =>
      expect(mockDeleteManagedScanImage).toHaveBeenCalledWith(
        managedImageUri,
        OWNER_A,
      ),
    );
  });

  it('removes a selected draft image that never reached a checkpoint', async () => {
    jest
      .mocked(saveLocalDraft)
      .mockRejectedValueOnce(new Error('The checkpoint write failed.'));

    await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select test image'));
    await waitFor(() =>
      expect(screen.getByText('draft:failed')).toBeOnTheScreen(),
    );
    expect(mockDraftRows.get(`${OWNER_A}:scan:current`)).toBeUndefined();

    await fireEvent.press(screen.getByLabelText('Reset test scan'));

    await waitFor(() =>
      expect(mockDeleteManagedScanImage).toHaveBeenCalledWith(
        expect.stringContaining(`/scan-images/${OWNER_A}/`),
        OWNER_A,
      ),
    );
  });

  it('drops a delayed image copy started by the previous owner', async () => {
    let resolveCopy!: (value: unknown) => void;
    mockCopyScanImageToManagedStorage.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCopy = resolve;
      }),
    );

    const rendered = await render(<Harness owner={OWNER_A} />);
    await fireEvent.press(screen.getByLabelText('Select test image'));

    rendered.rerender(<Harness owner={OWNER_B} />);
    await waitFor(() => expect(screen.getByText('owner:51214146-7439-48e0-aef4-d0e003f194b4')).toBeOnTheScreen());

    resolveCopy({
      extension: 'jpg',
      managedUri: `file:///managed/scan-images/${OWNER_A}/late.jpg`,
      mimeType: 'image/jpeg',
      sizeBytes: 10,
      sourceHeight: 480,
      sourceType: 'camera',
      sourceWidth: 640,
    });
    await waitFor(() => expect(mockDeleteManagedScanImage).toHaveBeenCalledWith(
      `file:///managed/scan-images/${OWNER_A}/late.jpg`,
      OWNER_A,
    ));

    expect(screen.getByText('idle')).toBeOnTheScreen();
    expect(screen.getByText('no image')).toBeOnTheScreen();
    expect(mockDraftRows.get(`${OWNER_B}:scan:current`)).toBeUndefined();
  });
});
