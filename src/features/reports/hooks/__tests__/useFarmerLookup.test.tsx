import { act, renderHook } from '@testing-library/react-native';

import { useFarmerLookup } from '@/features/reports/hooks/useFarmerLookup';

const ANA = { uuid: '0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b10', name: 'Ana Reyes', barangay: 'Wawa' };

type Props = { barangay?: string; isOnline?: boolean | null; query: string; token?: string | null };

async function setup(lookup: jest.Mock, initial: Props) {
  const view = await renderHook(
    (props: Props) =>
      useFarmerLookup({
        barangay: props.barangay ?? 'Wawa',
        debounceMs: 300,
        isOnline: props.isOnline ?? true,
        lookup,
        query: props.query,
        token: props.token === undefined ? 'tok' : props.token,
      }),
    { initialProps: initial },
  );
  return view;
}

describe('useFarmerLookup', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('sends nothing below 3 characters, counting trimmed text only', async () => {
    const lookup = jest.fn(async () => [ANA]);
    const { result, rerender } = await setup(lookup, { query: 'An' });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(lookup).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');

    await rerender({ query: ' An ' });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('debounces typing into one request for the final text, scoped to the barangay', async () => {
    const lookup = jest.fn(async () => [ANA]);
    const { result, rerender } = await setup(lookup, { query: 'Ana' });
    await rerender({ query: 'Ana ' });
    await rerender({ query: 'Ana R' });
    expect(result.current.status).toBe('loading');
    await act(async () => {
      jest.advanceTimersByTime(299);
    });
    expect(lookup).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith(
      expect.objectContaining({ barangay: 'Wawa', query: 'Ana R', token: 'tok' }),
    );
    expect(result.current).toEqual({ status: 'results', farmers: [ANA] });
  });

  it('asks again, for the new barangay, when the barangay changes', async () => {
    const lookup = jest.fn(async () => [ANA]);
    const { rerender } = await setup(lookup, { query: 'Ana' });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await rerender({ query: 'Ana', barangay: 'Lumbangan' });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(lookup.mock.calls.map((call) => (call as unknown as [{ barangay: string }])[0].barangay)).toEqual(['Wawa', 'Lumbangan']);
  });

  it('does not search without a barangay', async () => {
    const lookup = jest.fn(async () => [ANA]);
    const { result } = await setup(lookup, { query: 'Ana', barangay: '  ' });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(lookup).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  it('never replaces a newer query with a slower older answer', async () => {
    let resolveOld: (value: typeof ANA[]) => void = () => undefined;
    const lookup = jest
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockImplementationOnce(async () => [{ ...ANA, name: 'Ana Reyes (new)' }]);
    const { result, rerender } = await setup(lookup, { query: 'Ana' });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await rerender({ query: 'Anab' });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await act(async () => {
      resolveOld([ANA]);
    });
    expect(result.current).toEqual({ status: 'results', farmers: [{ ...ANA, name: 'Ana Reyes (new)' }] });
  });

  it('reports empty results and errors', async () => {
    const empty = jest.fn(async () => []);
    const first = await setup(empty, { query: 'Zed' });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(first.result.current.status).toBe('empty');

    const failing = jest.fn(async () => {
      throw new Error('boom');
    });
    const second = await setup(failing, { query: 'Zed' });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(second.result.current).toEqual({ status: 'error', reason: 'unavailable' });
  });

  it('does not call the server while offline or without a token', async () => {
    const lookup = jest.fn(async () => [ANA]);
    const offline = await setup(lookup, { query: 'Ana', isOnline: false });
    const signedOut = await setup(lookup, { query: 'Ana', token: null });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(lookup).not.toHaveBeenCalled();
    expect(offline.result.current.status).toBe('offline');
    expect(signedOut.result.current.status).toBe('offline');
  });
});
