// WP-166 (A-040 §5): independence counts from what is already recorded; counts only, by UK week.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ukWeek, independenceCounts, independenceTable, HELP_TYPES } from '../server/derived/independence.js';
import { SUPPORT_TYPES } from '../server/domain/work.js';

test('a UK week starts on Monday, in UK time', () => {
  assert.equal(ukWeek('2026-12-17T10:00:00Z'), '2026-12-14'); // Thursday
  assert.equal(ukWeek('2026-12-14T00:30:00Z'), '2026-12-14'); // Monday
  assert.equal(ukWeek('2026-12-13T23:30:00Z'), '2026-12-07'); // Sunday night
  assert.equal(ukWeek('2026-06-14T23:30:00Z'), '2026-06-15', 'BST: already Monday in the UK');
  assert.equal(ukWeek('nonsense'), null);
  assert.deepEqual([...HELP_TYPES], [...SUPPORT_TYPES], 'help means the four kinds of help');
});

test('revisions, challenges and help per chat are counted by week; nothing earlier than `since`', () => {
  const events = [
    { type: 'draft.reviewed', time: '2026-12-15T10:00:00Z', payload: { version: 2, compared: 1, addressed: 2, partly: 1, notYet: 0 } },
    { type: 'draft.reviewed', time: '2026-12-15T11:00:00Z', payload: { version: 1 } }, // a first draft: not a revision
    { type: 'draft.reviewed', time: '2026-12-22T10:00:00Z', payload: { version: 3, compared: 2, addressed: 1, partly: 0, notYet: 2 } },
    { type: 'draft.challenged', time: '2026-12-16T10:00:00Z', payload: { outcome: 'kept' } },
    { type: 'draft.challenged', time: '2026-12-23T10:00:00Z', payload: { outcome: 'withdrawn' } },
    { type: 'draft.reviewed', time: '2026-12-01T10:00:00Z', payload: { version: 2, compared: 1, addressed: 5 } },
  ];
  const conversations = [
    { createdAt: '2026-12-15T09:00:00Z', turns: [{ turnId: 'a', action: 'message' }, { turnId: 'b', action: 'support', type: 'hint' }, { turnId: 'c', action: 'message' }] },
    { createdAt: '2026-12-16T09:00:00Z', turns: [{ turnId: 'd', action: 'message' }] },
    { createdAt: '2026-12-16T09:00:00Z', turns: [] }, // never used: not a chat
    { createdAt: '2026-12-16T09:00:00Z', deletedAt: '2026-12-17T09:00:00Z', turns: [{ turnId: 'e', action: 'support' }] },
  ];
  const replyTypes = new Map([['a', 'explanation'], ['c', 'clarification'], ['d', 'pointer']]);
  const rows = independenceCounts({ events, conversations, replyTypes, since: '2026-12-10' });
  assert.deepEqual(rows, [
    { week: '2026-12-14', revisions: 1, addressed: 2, partly: 1, notYet: 0, challenged: 1, kept: 1, withdrawn: 0, chats: 2, helpSteps: 3, helpPerChat: 1.5 },
    { week: '2026-12-21', revisions: 1, addressed: 1, partly: 0, notYet: 2, challenged: 1, kept: 0, withdrawn: 1, chats: 0, helpSteps: 0, helpPerChat: null },
  ]);
  const table = independenceTable(rows);
  assert.match(table, /^Week from\s+Revisions\s+Addressed/);
  assert.match(table, /2026-12-21 .* -$/m);
  assert.equal(independenceTable([]), 'Nothing to count yet.');
  assert.equal(independenceCounts({ events }).length, 3);
});

test('the command is wired, reads only counts and prints no text', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.independence, 'node scripts/independence.js');
  assert.equal(pkg.overrides?.zod, '4.6.7');
  const src = readFileSync(new URL('../scripts/independence.js', import.meta.url), 'utf8');
  assert.ok(!/learnerText|\.text\b|reason/.test(src.replace(/console\.log\([^)]*\)/g, '')), 'no learner or tutor text is used');
});
