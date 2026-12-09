import { FARMER_COPY } from '@/constants/copy';
import { notificationReason } from '@/features/notifications/domain/notificationReason';

const EVENT_TYPES = Object.keys(FARMER_COPY.en.officeUpdates.why.reasons);

describe('notificationReason', () => {
  for (const language of ['en', 'tl'] as const) {
    const why = FARMER_COPY[language].officeUpdates.why;

    describe(language, () => {
      it.each(EVENT_TYPES)('words %s for a field reporter and a farmer', (eventType) => {
        for (const audience of ['inspector', 'farmer'] as const) {
          const text = notificationReason({ eventType, referenceCode: 'CG-2026-0142' }, audience, why);
          expect(text.length).toBeGreaterThan(0);
          expect(text).not.toContain('{');
        }
        const reporter = notificationReason({ eventType, referenceCode: 'CG-2026-0142' }, 'inspector', why);
        // Inquiry replies belong to the farmer's request, not necessarily a case (CAW-132).
        if (!['weekly_report_reminder', 'farmer_inquiry_reply'].includes(eventType)) expect(reporter).toContain('CG-2026-0142');
      });

      it('explains an inquiry reply without a linked case (CAW-132)', () => {
        const text = notificationReason({ eventType: 'farmer_inquiry_reply', referenceCode: null }, 'farmer', why);
        expect(text).toBe(why.reasons.farmer_inquiry_reply.farmer);
        expect(text).not.toContain(why.thisCase);
      });

      it('falls back for an unknown event type, per role', () => {
        const unknown = { eventType: 'something_new', referenceCode: 'CG-1' };
        expect(notificationReason(unknown, 'inspector', why)).toBe(why.fallback.inspector);
        expect(notificationReason(unknown, 'farmer', why)).toBe(why.fallback.farmer);
      });

      it('uses the farmer fallback for a farmer when the event has no farmer wording', () => {
        expect(
          notificationReason({ eventType: 'field_validation_assigned', referenceCode: 'CG-1' }, 'farmer', why),
        ).toBe(why.fallback.farmer);
      });

      it('names "this case" when there is no reference code', () => {
        const text = notificationReason({ eventType: 'field_validation_assigned', referenceCode: null }, 'inspector', why);
        expect(text).toContain(why.thisCase);
      });
    });
  }

  it('reads naturally in English', () => {
    const why = FARMER_COPY.en.officeUpdates.why;
    expect(
      notificationReason({ eventType: 'field_validation_assigned', referenceCode: 'CG-2026-0142' }, 'inspector', why),
    ).toBe("You're assigned to visit CG-2026-0142.");
    expect(
      notificationReason({ eventType: 'advisory_available', referenceCode: 'CG-2026-0142' }, 'farmer', why),
    ).toBe("Advice for CG-2026-0142, a case you're linked to as the farmer.");
  });

  it('does not treat inherited object keys as event types', () => {
    const why = FARMER_COPY.en.officeUpdates.why;
    expect(notificationReason({ eventType: 'constructor', referenceCode: null }, 'inspector', why)).toBe(
      why.fallback.inspector,
    );
  });
});
