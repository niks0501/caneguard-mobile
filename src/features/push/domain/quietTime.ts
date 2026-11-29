const STEP_MINUTES = 30;
const DAY_MINUTES = 24 * 60;

/** Moves an `HH:MM` time by 30 minutes, wrapping around midnight. */
export function shiftQuietTime(time: string, direction: 1 | -1): string {
  const [hours, minutes] = time.split(':').map(Number);
  const total = (((hours * 60 + minutes + direction * STEP_MINUTES) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** A 12-hour label for display, for example `9:00 PM`. */
export function formatQuietTime(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour}:${String(minutes).padStart(2, '0')} ${suffix}`;
}
