import { act, renderHook } from '@testing-library/react-native';

import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { ARCHIVE_UNDO_MS, useArchiveUndo } from '@/features/notifications/hooks/useArchiveUndo';

function item(id: string): MobileNotification {
  return { id } as MobileNotification;
}

describe('useArchiveUndo', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('archives every item of the row at once and offers Undo for five seconds', async () => {
    const archive = jest.fn();
    const unarchive = jest.fn();
    const { result } = await renderHook(() => useArchiveUndo({ archive, unarchive }));

    await act(async () => result.current.archiveItems([item('a'), item('b')]));
    expect(archive.mock.calls).toEqual([['a'], ['b']]);
    expect(result.current.undoable).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(ARCHIVE_UNDO_MS);
    });
    expect(result.current.undoable).toBe(false);
    expect(unarchive).not.toHaveBeenCalled();
  });

  it('Undo brings every archived item back and hides the snackbar', async () => {
    const archive = jest.fn();
    const unarchive = jest.fn();
    const { result } = await renderHook(() => useArchiveUndo({ archive, unarchive }));

    await act(async () => result.current.archiveItems([item('a'), item('b')]));
    await act(async () => result.current.undo());

    expect(unarchive.mock.calls).toEqual([['a'], ['b']]);
    expect(result.current.undoable).toBe(false);
  });

  it('makes an earlier archive final when another follows, offering Undo for the new one only', async () => {
    const archive = jest.fn();
    const unarchive = jest.fn();
    const { result } = await renderHook(() => useArchiveUndo({ archive, unarchive }));

    await act(async () => result.current.archiveItems([item('a')]));
    await act(async () => result.current.archiveItems([item('b')]));
    await act(async () => result.current.undo());

    expect(unarchive.mock.calls).toEqual([['b']]);
  });
});
