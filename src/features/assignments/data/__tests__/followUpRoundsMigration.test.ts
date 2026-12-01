import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DRIZZLE_DIR = join(__dirname, '../../../../../drizzle');
const read = (file: string) => readFileSync(join(DRIZZLE_DIR, file), 'utf8');

describe('0051 follow-up case rounds migration', () => {
  it('keeps cached rows, drops the one-per-report index and allows a second round', () => {
    const native = new DatabaseSync(':memory:');
    const files = readFileSync(join(DRIZZLE_DIR, 'meta/_journal.json'), 'utf8');
    const tags: string[] = (JSON.parse(files) as { entries: { tag: string }[] }).entries.map((entry) => entry.tag);
    const target = tags.indexOf('0051_follow_up_case_rounds');
    expect(target).toBeGreaterThan(0);
    for (const tag of tags.slice(0, target)) native.exec(read(`${tag}.sql`));

    native.exec(`INSERT INTO field_validation_assignments
      (id, owner_identity, report_uuid, report_client_uuid, reference_code, submitter_uuid, submitter_name,
       assignee_uuid, assignee_name, submitter_is_assignee, field_validation_state, assigned_at, updated_at,
       cached_at, barangay, captured_at, submitted_at, predicted_label, confidence)
      VALUES ('a1','o','r1','c1','CG-1','s','S','a','A',0,'assigned','t','t','t','B','t','t','rust',0.9)`);
    native.exec("INSERT INTO sync_checkpoints (owner_identity, feed, version, total, page_count, sync_before, fetched_at) VALUES ('o','assignments','v1',1,1,'t','t')");

    native.exec(read('0051_follow_up_case_rounds.sql'));

    expect(native.prepare('SELECT id, round_number, purpose FROM field_validation_assignments').all()).toEqual([
      { id: 'a1', round_number: 1, purpose: 'initial_validation' },
    ]);
    // The held feed version is cleared so the next refresh downloads the full set.
    expect(native.prepare("SELECT version FROM sync_checkpoints WHERE feed = 'assignments'").get()).toEqual({ version: null });
    expect(() => native.exec(`INSERT INTO field_validation_assignments
      (id, owner_identity, report_uuid, report_client_uuid, reference_code, submitter_uuid, submitter_name,
       assignee_uuid, assignee_name, submitter_is_assignee, field_validation_state, assigned_at, updated_at,
       cached_at, barangay, captured_at, submitted_at, predicted_label, confidence, round_number)
      VALUES ('a2','o','r1','c1','CG-1','s','S','a','A',0,'assigned','t','t','t','B','t','t','rust',0.9,2)`)).not.toThrow();
    native.close();
  });
});
