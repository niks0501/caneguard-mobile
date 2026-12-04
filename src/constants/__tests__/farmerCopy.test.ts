import { FARMER_COPY, FIELD_GUIDE_UI, PUSH_COPY } from '@/constants/copy';

function collectStrings(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) =>
      collectStrings(child, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

const BANNED: Record<'en' | 'tl', RegExp> = {
  en: /\b(validated?|confirm(ed|s)?|resolved?|diagnos(is|es|ed))\b/i,
  tl: /(napatunayan|pinatunayan|nakumpirma|kumpirmado|kinumpirma|nalutas|naresolba|resolbado|diagnosis|diyagnosis|diagnos)/i,
};

describe('FARMER_COPY', () => {
  it('has identical keys in en and tl', () => {
    const keys = (lang: 'en' | 'tl') => collectStrings(FARMER_COPY[lang]).map(([k]) => k).sort();
    expect(keys('tl')).toEqual(keys('en'));
  });

  it('has no empty strings', () => {
    for (const lang of ['en', 'tl'] as const) {
      for (const [path, text] of collectStrings(FARMER_COPY[lang])) {
        expect([lang, path, text.trim().length > 0]).toEqual([lang, path, true]);
      }
    }
  });

  it.each(['en', 'tl'] as const)('contains no banned words in %s', (lang) => {
    for (const [path, text] of collectStrings(FARMER_COPY[lang])) {
      expect([path, BANNED[lang].test(text)]).toEqual([path, false]);
    }
  });
});

describe('Field guide and push copy for farmers', () => {
  it('keeps FIELD_GUIDE_UI keys identical in en and tl, with no empty strings', () => {
    const keys = (lang: 'en' | 'tl') => collectStrings(FIELD_GUIDE_UI[lang]).map(([k]) => k).sort();
    expect(keys('tl')).toEqual(keys('en'));
    for (const lang of ['en', 'tl'] as const) {
      for (const [path, text] of collectStrings(FIELD_GUIDE_UI[lang])) {
        expect([lang, path, text.trim().length > 0]).toEqual([lang, path, true]);
      }
    }
    expect(FIELD_GUIDE_UI.tl.photoOpenLabel('x')).toContain('x');
    expect(FIELD_GUIDE_UI.tl.openEntryLabel('x')).toContain('x');
  });

  it('keeps the farmer push words in both languages, free of inspector wording', () => {
    const keys = (lang: 'en' | 'tl') => collectStrings(PUSH_COPY[lang].farmer).map(([k]) => k).sort();
    expect(keys('tl')).toEqual(keys('en'));
    for (const lang of ['en', 'tl'] as const) {
      const text = collectStrings(PUSH_COPY[lang].farmer).map(([, value]) => value).join(' ');
      expect(text).not.toMatch(/field visit|follow-up|assignment|bisita|atas/i);
    }
  });

  it('writes the Step 2 checklist in plain words, with no pustules or whip-like jargon', () => {
    for (const lang of ['en', 'tl'] as const) {
      const text = collectStrings(FARMER_COPY[lang].checklist).map(([, value]) => value).join(' ');
      expect(text).not.toMatch(/pustule|whip-like|honeydew|\bmodel\b|draft/i);
    }
  });
});
