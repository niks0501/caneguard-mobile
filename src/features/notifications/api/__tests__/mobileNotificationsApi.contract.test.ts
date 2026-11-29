import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MOBILE_NOTIFICATIONS_V1_FIXTURE } from '@/features/notifications/api/__fixtures__/mobileNotificationsV1';
import { fetchAllMobileNotifications } from '@/features/notifications/api/mobileNotificationsApi';
import { apiRequest } from '@/features/shared/api/apiClient';

jest.mock('@/features/shared/api/apiClient', () => ({
  apiRequest: jest.fn(),
}));

const request = jest.mocked(apiRequest);

describe('mobile-notifications-v1 producer contract', () => {
  it('evaluates the mobile parser against the web-owned artifact', async () => {
    const artifact = JSON.parse(
      readFileSync(
        join(process.cwd(), 'references/mobile-notifications-v1.json'),
        'utf8',
      ),
    ) as {
      contract: string;
      version: number;
      wire: { method: string; path: string };
      fields: Record<string, unknown>;
    };
    request.mockResolvedValueOnce(MOBILE_NOTIFICATIONS_V1_FIXTURE);

    expect(artifact.contract).toBe('mobile-notifications-v1');
    expect(artifact.version).toBe(1);
    expect(artifact.wire).toMatchObject({
      method: 'GET',
      path: '/api/v1/mobile/notifications',
    });
    expect(Object.keys(MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0])).toEqual(
      Object.keys(artifact.fields),
    );

    await expect(fetchAllMobileNotifications({ token: 'contract-token' })).resolves.toMatchObject({
      notifications: [expect.objectContaining({
        id: MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0].id,
        eventType: MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0].event_type,
        content: MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0].content,
        advisory: {
          uuid: MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0].advisory.uuid,
          code: MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0].advisory.code,
          title: MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0].advisory.title,
          content: MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0].advisory.content,
          status: MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0].advisory.status,
          selectedAt: MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0].advisory.selected_at,
        },
        category: 'action_needed',
        priority: 'high',
        titleKey: 'field_validation_assigned',
        params: { reference_code: 'CG-2026-0001', target_visit_date: '2026-08-20' },
        actions: [
          {
            id: 'open_assignment',
            primary: true,
            target: { type: 'assignment', uuid: '3fbd7f77-7d6b-4eb0-a1c7-b673f5a2f39f' },
          },
        ],
        groupKey: 'case:7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
        archivedAt: null,
        hasArchiveField: true,
      })],
    });
  });
});
