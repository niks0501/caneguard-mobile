import { diseaseCatalog } from '@/features/detection/constants/diseaseCatalog';
import {
  MODEL_V2_LABELS,
  type ModelLabel,
} from '@/features/detection/constants/modelContract';
import { referenceMedia } from '@/features/detection/constants/referenceMedia';

import {
  FIELD_GUIDE_LAUNCH_ENTRY_IDS,
  type FieldGuideCategory,
  type FieldGuideEntry,
  type FieldGuideEntryId,
  type FieldGuideImage,
  type FieldGuideImageCredit,
  type FieldGuideLaunchEntryId,
} from '../domain/fieldGuideTypes';
import type { FarmerLanguage } from '@/constants/copy';

import { fieldGuideEntryContent } from './fieldGuideEntryContent';
import { fieldGuideEntryContentTl, fieldGuideImageCaptionsTl } from './fieldGuideEntryContentTl';

/**
 * The gallery's own content module.
 *
 * It exists because the gallery holds one entry that is a pest guide rather
 * than a leaf-disease class: RSSI is also a reporter-observed concern
 * (`REPORTER_OBSERVED_CONCERN_RSSI`) and a V2 model output with its own
 * `diseaseCatalog` entry, but its gallery page is the pest guide. The four
 * leaf-class entries are *projected* from `referenceMedia` (name and bundled
 * reference photo) and `diseaseCatalog` (the app's own observational wording)
 * instead of being duplicated, and the pest entry lives in its own data block
 * below. Every entry's `images` is that reference photo (where the class ships
 * one) followed by the captain's dropped field photos from
 * `assets/images/field-guide/`.
 */
export const FIELD_GUIDE_PEST_ENTRY_ID = 'rssi';

/** Provenance key for a bundled photo; matches `MANIFEST.csv`'s `local_filename`. */
function bundledImage(
  label: ModelLabel,
  caption: string,
  subject: FieldGuideImage['subject'],
): readonly FieldGuideImage[] {
  const photo = referenceMedia[label].photo;
  if (!photo) {
    return [];
  }
  return [{ source: photo, caption, subject, assetKey: `reference_${label}.jpg`, credit: awaitingCredit() }];
}

/**
 * A photo whose creator, licence and source page are not all recorded yet.
 * The creator is passed only when the provenance file names one; nothing else
 * is filled in by guesswork, and `recorded` stays false until evidence exists.
 */
function awaitingCredit(creator: string | null = null): FieldGuideImageCredit {
  return {
    creator,
    licenseName: null,
    sourcePageUrl: null,
    attribution: null,
    recorded: false,
  };
}

/**
 * The captain's dropped field photos, wired in by an explicit `require` per
 * file: `assets/images/field-guide/` is a drop folder, not a scan, so a file
 * that is not required here never reaches a build. `assetKey` is that file's
 * `local_filename` in `MANIFEST.csv`, and the caption is the label the entry
 * page shows under the photo. Order is reading order.
 */
const FIELD_GUIDE_DROP_PHOTOS: Record<FieldGuideLaunchEntryId, readonly FieldGuideImage[]> = {
  healthy: [
    {
      source: require('../../../../assets/images/field-guide/healthy/01-healthy.jpg'),
      caption: 'Clean, evenly green leaf blades on a healthy stool',
      subject: 'leaf',
      assetKey: 'healthy/01-healthy.jpg',
      credit: awaitingCredit('Nikko'),
    },
  ],
  mosaic: [
    {
      source: require('../../../../assets/images/field-guide/mosaic/01-mosaic.jpg'),
      caption: 'Paler green streaking along an otherwise green leaf blade',
      subject: 'leaf',
      assetKey: 'mosaic/01-mosaic.jpg',
      credit: awaitingCredit('Nikko'),
    },
  ],
  rust: [
    {
      source: require('../../../../assets/images/field-guide/rust/01-rust.jpg'),
      caption: 'Orange-brown rust pustules scattered over the leaf blade',
      subject: 'leaf',
      assetKey: 'rust/01-rust.jpg',
      credit: awaitingCredit('Nikko'),
    },
  ],
  smut: [
    {
      source: require('../../../../assets/images/field-guide/smut/01-smut.jpg'),
      caption: 'A single long whip rising above the cane canopy',
      subject: 'shoot',
      assetKey: 'smut/01-smut.jpg',
      credit: awaitingCredit('Nikko'),
    },
    {
      source: require('../../../../assets/images/field-guide/smut/02-smut.jpg'),
      caption: 'Several whips curling over a smut-affected block',
      subject: 'shoot',
      assetKey: 'smut/02-smut.jpg',
      credit: awaitingCredit('Nikko'),
    },
  ],
  rssi: [
    {
      source: require('../../../../assets/images/field-guide/rssi/01-rssi.jpg'),
      caption: 'Red-striped scale insects clustered along the leaf blade',
      subject: 'insect',
      assetKey: 'rssi/01-rssi.jpg',
      credit: awaitingCredit('Nikko'),
    },
    {
      source: require('../../../../assets/images/field-guide/rssi/02-rssi.jpg'),
      caption: 'A heavy colony of wax-covered scale insects on a leaf',
      subject: 'insect',
      assetKey: 'rssi/02-rssi.jpg',
      credit: awaitingCredit('Nikko'),
    },
  ],
};

const BUNDLED_PHOTO_DESCRIPTIONS: Record<
  Exclude<ModelLabel, 'smut' | 'rssi'>,
  { caption: string; subject: FieldGuideImage['subject'] }
> = {
  healthy: {
    caption: 'A healthy sugarcane stool with evenly green leaves',
    subject: 'whole-plant',
  },
  mosaic: {
    caption: 'Leaf mottling with contrasting light and dark green areas',
    subject: 'leaf',
  },
  rust: {
    caption: 'Orange-brown rust pustules on the leaf underside',
    subject: 'leaf-underside',
  },
};

function projectModelEntry(label: Exclude<ModelLabel, 'rssi'>): FieldGuideEntry {
  const content = fieldGuideEntryContent[label];
  const photoDescription = label === 'smut' ? undefined : BUNDLED_PHOTO_DESCRIPTIONS[label];

  return {
    id: label,
    category: label === 'healthy' ? 'healthy' : 'disease',
    displayName: referenceMedia[label].name,
    shortName: content.shortName,
    modelLabel: label,
    summary: content.summary,
    signs: content.signs,
    whereToLook: content.whereToLook,
    impact: content.impact,
    conditionLabel: content.conditionLabel,
    scientificName: content.scientificName,
    prevention: content.prevention,
    management: content.management,
    detail: content.detail,
    guide: content.guide,
    sourceIds: content.sourceIds,
    images: [
      ...(photoDescription
        ? bundledImage(label, photoDescription.caption, photoDescription.subject)
        : []),
      ...FIELD_GUIDE_DROP_PHOTOS[label],
    ],
    detectableByApp: true,
    contentVersion: content.contentVersion,
    updatedAt: content.updatedAt,
  };
}

function projectPestEntry(): FieldGuideEntry {
  const content = fieldGuideEntryContent[FIELD_GUIDE_PEST_ENTRY_ID];

  return {
    id: FIELD_GUIDE_PEST_ENTRY_ID,
    category: 'pest',
    displayName: 'Red-Striped Soft Scale Insect',
    shortName: content.shortName,
    modelLabel: 'rssi',
    summary: content.summary,
    signs: content.signs,
    whereToLook: content.whereToLook,
    impact: content.impact,
    conditionLabel: content.conditionLabel,
    scientificName: content.scientificName,
    prevention: content.prevention,
    management: content.management,
    detail: content.detail,
    guide: content.guide,
    sourceIds: content.sourceIds,
    images: FIELD_GUIDE_DROP_PHOTOS[FIELD_GUIDE_PEST_ENTRY_ID],
    detectableByApp: true,
    contentVersion: content.contentVersion,
    updatedAt: content.updatedAt,
  };
}

/**
 * The bundled seed: one entry per model label, plus the pest, ordered as
 * `FIELD_GUIDE_LAUNCH_ENTRY_IDS` so a missing or extra entry is visible.
 */
export const fieldGuideEntries: readonly FieldGuideEntry[] = FIELD_GUIDE_LAUNCH_ENTRY_IDS.map(
  (id) => (id === FIELD_GUIDE_PEST_ENTRY_ID ? projectPestEntry() : projectModelEntry(id)),
);

const entriesById = new Map<FieldGuideEntryId, FieldGuideEntry>(
  fieldGuideEntries.map((entry) => [entry.id, entry]),
);

/**
 * The entry with its reading content in the reader's language. English is the
 * bundled seed untouched; Tagalog overlays the same ids, sections and cautious
 * rules from `fieldGuideEntryContentTl.ts`, and a photo falls back to its
 * English caption when no Tagalog caption exists.
 */
export function localizeFieldGuideEntry(
  entry: FieldGuideEntry,
  language: FarmerLanguage,
): FieldGuideEntry {
  if (language !== 'tl') {
    return entry;
  }
  const tl = fieldGuideEntryContentTl[entry.id as FieldGuideLaunchEntryId];
  if (!tl) {
    return entry;
  }
  return {
    ...entry,
    displayName: tl.displayName,
    shortName: tl.shortName,
    summary: tl.summary,
    signs: tl.signs,
    whereToLook: tl.whereToLook,
    impact: tl.impact,
    conditionLabel: tl.conditionLabel,
    prevention: tl.prevention,
    management: tl.management,
    detail: tl.detail,
    guide: tl.guide,
    images: entry.images.map((image) => ({
      ...image,
      caption: fieldGuideImageCaptionsTl[image.assetKey] ?? image.caption,
    })),
  };
}

/** `null` for an unknown id, so the detail screen can render an honest empty state. */
export function findFieldGuideEntry(
  id: FieldGuideEntryId | undefined,
  language: FarmerLanguage = 'en',
): FieldGuideEntry | null {
  if (!id) {
    return null;
  }
  const entry = entriesById.get(id);
  return entry ? localizeFieldGuideEntry(entry, language) : null;
}

/** Entries of one category, in launch-set order. */
export function fieldGuideEntriesForCategory(
  category: FieldGuideCategory,
  language: FarmerLanguage = 'en',
): readonly FieldGuideEntry[] {
  return fieldGuideEntries
    .filter((entry) => entry.category === category)
    .map((entry) => localizeFieldGuideEntry(entry, language));
}

/** The entries the model can produce, for the catalog/gallery drift test. */
export function modelLinkedFieldGuideEntries(): readonly FieldGuideEntry[] {
  return fieldGuideEntries.filter(
    (entry) =>
      entry.modelLabel !== null &&
      (MODEL_V2_LABELS as readonly string[]).includes(entry.modelLabel),
  );
}

/**
 * The app's existing observational wording for a class, kept behind this
 * module so screens never reach into `diseaseCatalog` themselves. Tagalog
 * readers get the plain-words line from the Tagalog content instead.
 */
export function catalogObservationalWording(
  label: ModelLabel,
  language: FarmerLanguage = 'en',
): string {
  if (language === 'tl') {
    const tl = fieldGuideEntryContentTl[label as FieldGuideLaunchEntryId]?.appObservation;
    if (tl) {
      return tl;
    }
  }
  return diseaseCatalog[label].shortDescription;
}
