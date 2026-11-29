import { FARMER_COPY } from '@/constants/copy';

// The server ships this wording in farmer-case-link-v1; the app must match it.
const SERVER_NOTICE = {
  en: "Your inspector or the office may connect your account to a visit. When they do, you get the office's advice and review updates for that visit. You can ask the office to remove the connection.",
  tl: 'Maaaring ikonekta ng inyong inspektor o ng opisina ang inyong account sa isang pagbisita. Kapag nagawa nila ito, matatanggap ninyo ang mga payo at update ng opisina para sa pagbisitang iyon. Maaari ninyong hilingin sa opisina na alisin ang koneksyon.',
};

describe('farmer case-link copy', () => {
  it.each(['en', 'tl'] as const)('matches the server privacy notice in %s', (language) => {
    expect(FARMER_COPY[language].caseLinkNotice.body).toBe(SERVER_NOTICE[language]);
  });

  it.each(['en', 'tl'] as const)('has every new farmer inbox string in %s', (language) => {
    const copy = FARMER_COPY[language];
    const strings = [
      copy.home.updatesEntry,
      copy.home.updatesEntryUnread(3),
      copy.home.updatesEntryHint,
      copy.officeUpdates.farmerEmpty,
      ...Object.values(copy.officeUpdates.farmerFilterEmpty),
      ...Object.values(copy.farmerAdvice),
      copy.caseLinkNotice.title,
    ];
    for (const text of strings) expect(text.trim().length).toBeGreaterThan(0);
  });

  it('keeps visit wording out of the farmer inbox copy', () => {
    for (const language of ['en', 'tl'] as const) {
      const copy = FARMER_COPY[language];
      const inboxText = [
        copy.officeUpdates.farmerEmpty,
        ...Object.values(copy.officeUpdates.farmerFilterEmpty),
        ...Object.values(copy.farmerAdvice),
        copy.home.updatesEntry,
        copy.home.updatesEntryHint,
      ].join(' ');
      expect(inboxText).not.toMatch(/visit|bisita/i);
    }
  });
});
