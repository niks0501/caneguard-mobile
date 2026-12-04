import { fireEvent, render, screen } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';

import FieldGuideEntryScreen from '@/app/field-guide/[entryId]/index';
import FieldGuideGuideScreen from '@/app/field-guide/[entryId]/guide';
import FieldGuideIndexScreen from '@/app/field-guide';
import { FIELD_GUIDE_UI } from '@/constants/copy';
import {
  fieldGuideEntries,
  findFieldGuideEntry,
} from '@/features/field-guide/constants/fieldGuideEntries';
import { fieldGuideEntryContentTl } from '@/features/field-guide/constants/fieldGuideEntryContentTl';
import { FIELD_GUIDE_LAUNCH_ENTRY_IDS } from '@/features/field-guide/domain/fieldGuideTypes';

let mockLanguage: 'en' | 'tl' = 'tl';
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useOptionalLanguage: () => mockLanguage,
}));

const mockUseLocalSearchParams = jest.mocked(useLocalSearchParams);

function showEntry(entryId: string) {
  mockUseLocalSearchParams.mockReturnValue({ entryId });
}

const LEAKED_NOTE = /researcher|brochure|booklet|requested|not supplied|this build|awaiting|incomplete/i;

beforeEach(() => {
  mockLanguage = 'tl';
});

describe('field guide in Tagalog', () => {
  it.each(FIELD_GUIDE_LAUNCH_ENTRY_IDS)(
    'mirrors the English %s entry: same chapters, same bullet counts',
    (id) => {
      const en = findFieldGuideEntry(id, 'en');
      const tl = findFieldGuideEntry(id, 'tl');

      expect(en).not.toBeNull();
      expect(tl).not.toBeNull();
      expect(tl?.guide.sections.map((section) => section.id)).toEqual(
        en?.guide.sections.map((section) => section.id),
      );
      expect(tl?.signs.length).toBe(en?.signs.length);
      expect(tl?.prevention.length).toBeGreaterThan(0);
      expect(tl?.management.length).toBeGreaterThan(0);
      // Same photos, same order, only the caption language differs.
      expect(tl?.images.map((image) => image.assetKey)).toEqual(
        en?.images.map((image) => image.assetKey),
      );
      expect(tl?.images.every((image) => image.caption.length > 0)).toBe(true);
      // The facts that are not words stay as they are.
      expect(tl?.scientificName).toBe(en?.scientificName);
      expect(tl?.modelLabel).toBe(en?.modelLabel);
    },
  );

  it('carries no developer, researcher or supply notes in either language', () => {
    for (const language of ['en', 'tl'] as const) {
      for (const entry of fieldGuideEntries.map((e) => findFieldGuideEntry(e.id, language))) {
        const text = [
          entry?.summary,
          entry?.whereToLook,
          entry?.impact,
          entry?.detail,
          entry?.guide.intro,
          ...(entry?.guide.sections.flatMap((section) => [section.heading, ...section.paragraphs]) ??
            []),
        ].join(' ');
        expect(text).not.toMatch(LEAKED_NOTE);
      }
    }
  });

  it('gives no product, active ingredient or dose in Tagalog either', () => {
    for (const content of Object.values(fieldGuideEntryContentTl)) {
      const text = [
        ...content.management,
        ...content.prevention,
        content.guide.intro,
        ...content.guide.sections.flatMap((section) => section.paragraphs),
      ]
        .join(' ')
        .toLowerCase();
      expect(text).not.toMatch(/\b\d+\s?(ml|kg|litro|hektarya|ha)\b/);
      expect(text).not.toMatch(/recommended dose|dosage|dami ng gamot/);
    }
  });

  it('says RSSI the same way in the intro and in "what the app reports"', () => {
    for (const language of ['en', 'tl'] as const) {
      const guide = findFieldGuideEntry('rssi', language)?.guide;
      expect(guide?.intro).not.toMatch(/not a disease the app can detect|hindi sakit na kayang/i);
      const appChapter = guide?.sections.find((section) => section.id === 'what-the-app-reports');
      expect(appChapter?.paragraphs.join(' ')).toMatch(/RSSI/);
      expect(guide?.sections.some((section) => section.id === 'life-stages')).toBe(false);
    }
  });

  it('renders the gallery chrome and cards in Tagalog', async () => {
    await render(<FieldGuideIndexScreen />);

    expect(screen.getByText(FIELD_GUIDE_UI.tl.title)).toBeOnTheScreen();
    expect(screen.getByText(FIELD_GUIDE_UI.tl.intro)).toBeOnTheScreen();
    expect(screen.getByText(FIELD_GUIDE_UI.tl.categoryHeadings.pest)).toBeOnTheScreen();
    expect(
      screen.getByLabelText(FIELD_GUIDE_UI.tl.openEntryLabel('RSSI (pulang-guhit na kaliskis na insekto)')),
    ).toBeOnTheScreen();
    expect(screen.queryByText(FIELD_GUIDE_UI.en.intro)).not.toBeOnTheScreen();
  });

  it('keeps English for an English reader', async () => {
    mockLanguage = 'en';
    await render(<FieldGuideIndexScreen />);

    expect(screen.getByText(FIELD_GUIDE_UI.en.intro)).toBeOnTheScreen();
    expect(screen.queryByText(FIELD_GUIDE_UI.tl.intro)).not.toBeOnTheScreen();
  });

  it('renders the entry page in Tagalog with the plain-words observation line', async () => {
    showEntry('smut');
    await render(<FieldGuideEntryScreen />);

    const tl = fieldGuideEntryContentTl.smut;
    expect(screen.getByTestId('field-guide.detail.smut.summary')).toHaveTextContent(tl.summary);
    expect(screen.getByText(FIELD_GUIDE_UI.tl.sectionSigns)).toBeOnTheScreen();
    expect(screen.getByText(FIELD_GUIDE_UI.tl.appObservationLabel)).toBeOnTheScreen();
    expect(screen.getByText(tl.appObservation as string)).toBeOnTheScreen();
    expect(screen.getByText(FIELD_GUIDE_UI.tl.readFullGuide)).toBeOnTheScreen();
    expect(screen.queryByText(FIELD_GUIDE_UI.en.sectionSigns)).not.toBeOnTheScreen();
  });

  it('renders the full guide in Tagalog and its sources disclosure', async () => {
    showEntry('rssi');
    await render(<FieldGuideGuideScreen />);

    const tl = fieldGuideEntryContentTl.rssi;
    expect(screen.getByTestId('field-guide.guide.intro')).toHaveTextContent(tl.guide.intro);
    expect(screen.getByTestId('field-guide.guide.disclaimer')).toHaveTextContent(
      FIELD_GUIDE_UI.tl.disclaimer,
    );

    await fireEvent.press(screen.getByLabelText(`Show ${FIELD_GUIDE_UI.tl.sectionSourcesAndCredits}`));
    expect(screen.getByText(FIELD_GUIDE_UI.tl.guideSourcesTitle)).toBeOnTheScreen();
    expect(screen.getAllByText(FIELD_GUIDE_UI.tl.creditMissing).length).toBeGreaterThan(0);
  });
});
