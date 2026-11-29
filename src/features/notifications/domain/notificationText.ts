import type { FarmerCopyBlock } from '@/constants/copy';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { formatDate } from '@/lib/formatters';

type OfficeUpdatesCopy = FarmerCopyBlock['officeUpdates'];

const PLACEHOLDER = /\{([a-z][a-z0-9_]*)\}/g;

function fill(template: string, params: Record<string, string>): string | null {
  let complete = true;
  const text = template.replace(PLACEHOLDER, (_match, name: string) => {
    const value = params[name];
    if (!value) {
      complete = false;
      return '';
    }
    // Dates arrive as ISO strings; show them the way the rest of the app does.
    return name.endsWith('_date') ? formatDate(value, value) : value;
  });
  return complete ? text : null;
}

/**
 * What a row shows as title and message. A known `title_key` with every
 * parameter its wording needs renders in the farmer's language; anything else,
 * including a known key missing a parameter, shows the office's own text exactly
 * as sent. A wording without a message template keeps the office's message.
 */
export function notificationText(
  notification: Pick<MobileNotification, 'title' | 'message' | 'titleKey' | 'params'>,
  copy: Pick<OfficeUpdatesCopy, 'eventText'>,
): { title: string; message: string } {
  const key = notification.titleKey;
  const wording = key && Object.hasOwn(copy.eventText, key) ? copy.eventText[key] : null;
  const params = notification.params ?? {};
  const title = wording ? fill(wording.title, params) : null;
  if (!wording || title === null) {
    return { title: notification.title, message: notification.message };
  }
  const message = wording.message ? fill(wording.message, params) : null;
  return { title, message: message ?? notification.message };
}
