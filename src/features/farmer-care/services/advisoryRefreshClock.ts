/** When each owner's guidance was last downloaded in this app session. */
export const lastAdvisoryRefreshAt = new Map<string, number>();

/** Forgets every owner's refresh time so the next open downloads guidance again. */
export function resetAdvisoryRefreshClock(): void {
  lastAdvisoryRefreshAt.clear();
}
