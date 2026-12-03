/**
 * Managed scan images the app is showing right now but no record or checkpoint names yet
 * (a photo the Guard rejected, kept so "Use this photo anyway" still has a file). The
 * orphan sweep skips these, so a sweep during the session cannot delete a photo on screen.
 * In memory only: after a restart the photo is a plain orphan and the sweep removes it.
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
