import {
  fieldGuideEntries,
  findFieldGuideEntry,
} from '@/features/field-guide/constants/fieldGuideEntries';
import {
  fieldGuideSources,
  findFieldGuideSource,
  sourcesForEntry,
} from '@/features/field-guide/constants/fieldGuideSources';
import type { FieldGuideEntry } from '@/features/field-guide/domain/fieldGuideTypes';

describe('field guide sources', () => {
  it('publishes only https sources', () => {
    const ids = fieldGuideSources.map((source) => source.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const source of fieldGuideSources) {
      expect(source.publisher.length).toBeGreaterThan(0);
      expect(source.supports.length).toBeGreaterThan(0);

      if (source.availability === 'published') {
        expect(source.url).toMatch(/^https:\/\//);
      } else {
        expect(source.url).toBeNull();
      }
    }
  });

  it('cites no document the app does not have, so no reader sees a "not supplied" row', () => {
    expect(fieldGuideSources.filter((source) => source.availability === 'awaiting-supply')).toEqual([]);
    for (const entry of fieldGuideEntries) {
      expect(entry.sourceIds).not.toEqual(expect.arrayContaining(['sra-booklet-smut']));
      expect(entry.sourceIds.join(' ')).not.toMatch(/brochure/);
    }
  });

  it('resolves every source id an entry cites', () => {
    for (const entry of fieldGuideEntries) {
      expect(entry.sourceIds.length).toBeGreaterThan(0);
      expect(sourcesForEntry(entry.sourceIds)).toHaveLength(entry.sourceIds.length);
    }
  });

  it('returns null for an unknown source id instead of inventing a citation', () => {
    expect(findFieldGuideSource('not-a-real-source')).toBeNull();
    expect(sourcesForEntry(['not-a-real-source'])).toEqual([]);
  });

  it('cites the local SRA sources on the pest entry and a published source on smut', () => {
    const pest = findFieldGuideEntry('rssi');
    const smut = findFieldGuideEntry('smut');

    expect(pest?.sourceIds).toEqual(
      expect.arrayContaining(['sra-rssi-profile', 'sra-rssi-awareness', 'fpa-registered-products']),
    );
    expect(smut?.sourceIds).toEqual(expect.arrayContaining(['lsu-idm']));
  });

  it('keeps rust at the model condition level without claiming a rust species', () => {
    const rust = findFieldGuideEntry('rust');
    expect(rust).not.toBeNull();
    expect(rust?.modelLabel).toBe('rust');
    expect(rust?.scientificName).toBeNull();
    expect(rust?.conditionLabel).toBe('Fungal disease');
    expect(rust?.category).toBe('disease');
  });

  it('keeps mosaic classified as a viral disease', () => {
    const mosaic = findFieldGuideEntry('mosaic');
    expect(mosaic).not.toBeNull();
    expect(mosaic?.conditionLabel).toBe('Viral disease');
    expect(mosaic?.category).toBe('disease');
  });

  it('keeps the healthy entry classified as a baseline, not a diagnosis', () => {
    const healthy = findFieldGuideEntry('healthy');
    expect(healthy).not.toBeNull();
    expect(healthy?.conditionLabel).toBe('Healthy baseline');
    expect(healthy?.category).toBe('healthy');
  });

  it('names smut and RSSI with their scientific names', () => {
    expect(findFieldGuideEntry('smut')?.scientificName).toBe('Sporisorium scitamineum');
    expect(findFieldGuideEntry('rssi')?.scientificName).toBe('Pulvinaria tenuivalvata');
  });

  it('gives the pest entry no pesticide, active ingredient or dose', () => {
    const pest = findFieldGuideEntry('rssi') as FieldGuideEntry;
    const text = [pest.conditionLabel, ...pest.prevention, ...pest.management, pest.guide.intro]
      .join(' ')
      .toLowerCase();

    expect(text).not.toMatch(/\b\d+\s?(ml|kg|g|litre|liter|hectare|ha)\b/);
    expect(text).not.toMatch(/spray (this|with)/);
    expect(text).not.toMatch(/recommended dose|dosage/);
  });
});
