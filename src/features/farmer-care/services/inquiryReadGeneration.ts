import type { CaneGuardDatabase } from '@/database/database';

// Invalidating an owner prevents outstanding reads from restoring removed local data.
const generations = new WeakMap<CaneGuardDatabase, Map<string, number>>();
const clearing = new WeakMap<CaneGuardDatabase, Set<string>>();

export function inquiryReadIsCurrent(database: CaneGuardDatabase, owner: string): () => boolean {
  const version = generations.get(database)?.get(owner) ?? 0;
  const startedDuringClear = clearing.get(database)?.has(owner) ?? false;
  return () => !startedDuringClear && !clearing.get(database)?.has(owner) && (generations.get(database)?.get(owner) ?? 0) === version;
}

export function invalidateInquiryReads(database: CaneGuardDatabase, owner: string): void {
  let owners = generations.get(database);
  if (!owners) {
    owners = new Map();
    generations.set(database, owners);
  }
  owners.set(owner, (owners.get(owner) ?? 0) + 1);
}

export function beginInquiryClear(database: CaneGuardDatabase, owner: string): void {
  invalidateInquiryReads(database, owner);
  let owners = clearing.get(database);
  if (!owners) { owners = new Set(); clearing.set(database, owners); }
  owners.add(owner);
}

export function endInquiryClear(database: CaneGuardDatabase, owner: string): void {
  invalidateInquiryReads(database, owner);
  clearing.get(database)?.delete(owner);
}
