// WP-162b (A-040 §1): the project page's copies of server values, and the page's rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOG_HEADINGS, STAGE_LABELS } from '../server/domain/projects.js';
import { HEADINGS_FALLBACK, PROJECT_STAGE_NAMES, PROJECT_TEXT, longDay } from '../web/project.js';
import { BACK_TO } from '../web/shared/menu.js';

test('the page’s heading and stage names match the server’s', () => {
  assert.deepEqual(HEADINGS_FALLBACK.map((h) => [h.key, h.label]), LOG_HEADINGS.map((h) => [h.key, h.label]));
  assert.deepEqual({ ...PROJECT_STAGE_NAMES }, { ...STAGE_LABELS });
});

test('the card is named after the subject; back goes to Tasks', () => {
  assert.equal(PROJECT_TEXT.cardTitle('EPQ'), 'Your EPQ project');
  assert.equal(BACK_TO.project, 'tasks');
  assert.equal(longDay('2026-12-01'), '1 December 2026');
  assert.equal(longDay('2026-12-17T09:00:00+00:00'), '17 December 2026');
});

test('the page confirms with a dialog and never builds HTML from text', () => {
  const src = readFileSync(new URL('../web/project.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|\bconfirm\s*\(|localStorage\./);
  assert.match(src, /make\(doc, "dialog"/);
  assert.match(src, /showModal/);
});
