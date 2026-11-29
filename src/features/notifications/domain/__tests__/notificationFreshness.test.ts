import { FARMER_COPY } from '@/constants/copy';
import { describeFreshness } from '@/features/notifications/domain/notificationFreshness';
import { formatTime } from '@/lib/formatters';

const copy = FARMER_COPY.en.officeUpdates.freshness;
const NOW = Date.parse('2026-11-29T06:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const base = { now: NOW, online: true, failed: false };

describe('describeFreshness', () => {
  it('says just now under a minute', () => {
    expect(describeFreshness({ ...base, lastSuccessfulAt: ago(20_000) }, copy)).toEqual({
      kind: 'fresh',
      text: 'Updated just now',
    });
  });

  it('counts minutes, hours and days', () => {
    expect(describeFreshness({ ...base, lastSuccessfulAt: ago(5 * 60_000 + 10_000) }, copy).text).toBe('Updated 5m ago');
    expect(describeFreshness({ ...base, lastSuccessfulAt: ago(3 * 3_600_000) }, copy).text).toBe('Updated 3h ago');
    expect(describeFreshness({ ...base, lastSuccessfulAt: ago(2 * 86_400_000) }, copy).text).toBe('Updated 2d ago');
  });

  it('treats a future sync time as just now', () => {
    expect(describeFreshness({ ...base, lastSuccessfulAt: ago(-60_000) }, copy).text).toBe('Updated just now');
  });

  it('reports offline with the saved time', () => {
    const lastSuccessfulAt = ago(30 * 60_000);
    const result = describeFreshness({ ...base, online: false, lastSuccessfulAt }, copy);
    expect(result.kind).toBe('offline');
    expect(result.text).toBe(`Offline · showing saved updates from ${formatTime(lastSuccessfulAt)}`);
  });

  it('reports a failed refresh and offline without a time', () => {
    const lastSuccessfulAt = ago(60_000);
    expect(describeFreshness({ ...base, failed: true, lastSuccessfulAt }, copy)).toEqual({
      kind: 'failed',
      text: `Couldn't refresh · showing saved updates from ${formatTime(lastSuccessfulAt)}`,
    });
    expect(describeFreshness({ ...base, online: false, lastSuccessfulAt: null }, copy).text).toBe(
      'Offline · showing saved updates',
    );
  });

  it('says not updated yet when nothing ever synced', () => {
    expect(describeFreshness({ ...base, lastSuccessfulAt: null }, copy).kind).toBe('never');
    expect(describeFreshness({ ...base, lastSuccessfulAt: 'garbage' }, copy).kind).toBe('never');
  });

  it('has Tagalog wording for every state', () => {
    const tl = FARMER_COPY.tl.officeUpdates.freshness;
    expect(describeFreshness({ ...base, lastSuccessfulAt: ago(5 * 60_000) }, tl).text).toBe('Na-update 5m ang nakalipas');
  });
});
