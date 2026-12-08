import type { SQLiteDatabase } from 'expo-sqlite';

// Preserve the web worker's existing journal configuration.
export function configureDatabaseJournal(_sqlite: SQLiteDatabase): void {}
