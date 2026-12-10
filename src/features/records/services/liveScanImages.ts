/**
 * Images still in use but not yet named by a record or checkpoint: displayed scan photos
 * and follow-up photo copies awaiting draft persistence. The orphan sweep skips them.
 * In memory only: after a restart an unreferenced file is an orphan and may be removed.
 */
const liveUris = new Set<string>();

export function holdLiveScanImage(uri: string): void {
  liveUris.add(uri);
}

export function releaseLiveScanImage(uri: string): void {
  liveUris.delete(uri);
}

export function isLiveScanImage(uri: string): boolean {
  return liveUris.has(uri);
}
