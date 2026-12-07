import type { SQLiteDatabase } from 'expo-sqlite';

export function configureDatabaseJournal(sqlite: SQLiteDatabase): void {
  sqlite.execSync('PRAGMA journal_mode = WAL');
}
