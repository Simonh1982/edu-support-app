// WP-162a (A-040 §1; owner's choices 1A, 2A, 4A) and WP-162b (17 Dec 2026: no project topics; Check this
// entry gives feedback against the heading's assessment objective and mark bands): the project and log, server side.
// Real public examples only (an extended project on the 1953 North Sea flood).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { buildSnapshot } from '../server/storage/snapshot.js';
import { openZip } from '../server/zip.js';
import { createMockAi } from '../server/ai/mock.js';
import {
  LOG_HEADINGS, LOG_FALLBACK_QUESTIONS, PROJECT_STAGES, parseEntryCheck, aoForHeading, suggestionsFor,
} from '../server/domain/projects.js';

const curriculum = {
  qualifications: new Map([
    ['demo-epq', {
      id: 'demo-epq', title: 'Extended Project', record: { project: true }, units: [], topics: [], commandWords: [],
      aos: [{ id: 'demo-ao2', record: { code: 'AO2', description: 'Use resources', marks: 10, bands: [{ marks: '1-3', descriptor: 'Few sources, mostly described' }, { marks: '8-10', descriptor: 'A wide range of sources, critically selected and linked' }] } }],
    }],
    ['demo-geo', { id: 'demo-geo', title: 'Geography', record: {}, units: [], topics: [], aos: [], commandWords: [] }],
  ]),
  topics: new Map([
    ['demo-epq-log', { id: 'demo-epq-log', qualId: 'demo-epq', title: 'Keeping the log' }],
    ['demo-geo-coasts', { id: 'demo-geo-coasts', qualId: 'demo-geo', title: 'Coasts' }],
  ]),
};

const ENTRY = 'Chose to focus on the 1953 North Sea flood because it led to the Thames Barrier. My supervisor said to narrow it to England.';

async function setup({ ai = null } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp162a-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async remove(rel) { await rm(path.join(dir, rel), { force: true }); },
    async list(rel) { try { return await readdir(path.join(dir, rel)); } catch { return []; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => curriculum,
    getAi: () => ai, settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  return { dir, store, call, done: () => rm(dir, { recursive: true, force: true }) };
}

test('only qualifications marked as a project are listed; others are refused', async () => {
  const { call, done } = await setup();
  assert.deepEqual((await call('GET', '/api/projects')).body.projects, [{ id: 'demo-epq', title: 'Extended Project', stage: 'proposal', entries: 0, lastDate: null }]);
  assert.equal((await call('GET', '/api/projects/demo-geo')).status, 404);
  assert.equal((await call('GET', '/api/projects/nope')).status, 404);
  await done();
});

test('the project is made the first time it is opened, once; he sets the stage', async () => {
  const { call, store, done } = await setup();
  const first = (await call('GET', '/api/projects/demo-epq')).body;
  assert.equal(first.project.stage, 'proposal');
  assert.deepEqual(first.stages.map((s) => s.key), PROJECT_STAGES);
  assert.deepEqual(first.headings.map((h) => h.key), LOG_HEADINGS.map((h) => h.key));
  assert.ok(first.headings.every((h) => h.prompt && h.entries === 0));
  await call('GET', '/api/projects/demo-epq');
  assert.equal(store.events.filter((e) => e.type === 'project.created').length, 1);
  assert.equal((await call('PATCH', '/api/projects/demo-epq', { stage: 'research' })).body.stage, 'research');
  assert.equal((await call('GET', '/api/projects/demo-epq')).body.project.stage, 'research');
  assert.equal((await call('PATCH', '/api/projects/demo-epq', { stage: 'finished' })).status, 400);
  await done();
});

test('log entries: his words, dated (today by default, never the future), edited only when what it says changes', async () => {
  const { call, store, done } = await setup();
  const made = await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: ENTRY });
  assert.equal(made.status, 201);
  const entry = made.body.entry;
  assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(entry.text, ENTRY);
  assert.equal(entry.editedAt, null);
  assert.equal((await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: 'x', date: '2999-01-01' })).status, 400);
  assert.equal((await call('POST', '/api/projects/demo-epq/log', { heading: 'diary', text: 'x' })).status, 400);
  assert.equal((await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: { value: 'x', author: 'ai' } })).status, 400, 'his words only');
  assert.equal((await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: 'x', topicIds: ['demo-epq-log'] })).status, 400, 'entries carry no topics');
  const older = (await call('POST', '/api/projects/demo-epq/log', { heading: 'advice', text: 'First meeting: check the Met Office archive.', date: '2026-11-02' })).body.entry;

  const task = (await call('POST', '/api/tasks', { title: 'Project proposal', qualificationId: 'demo-epq' })).body.task;
  const relinked = (await call('PATCH', `/api/projects/demo-epq/log/${entry.id}`, { taskId: task.id })).body.entry;
  assert.equal(relinked.editedAt, null, 'changing links only is not an edit');
  const edited = (await call('PATCH', `/api/projects/demo-epq/log/${entry.id}`, { text: `${ENTRY} Narrowed to Essex and Lincolnshire.` })).body.entry;
  assert.ok(edited.editedAt);

  const page = (await call('GET', '/api/projects/demo-epq')).body;
  assert.deepEqual(page.log.map((e) => e.id), [older.id, entry.id], 'date order');
  assert.equal(page.headings.find((h) => h.key === 'aims').entries, 1);
  assert.equal((await call('DELETE', `/api/projects/demo-epq/log/${older.id}`)).status, 200);
  assert.equal((await call('DELETE', `/api/projects/demo-epq/log/${older.id}`)).status, 404);
  // events never hold his words
  assert.ok(!JSON.stringify(store.events).includes('Met Office'));
  assert.deepEqual(page.tasks.map((t) => t.title), ['Project proposal']);
  await done();
});

test('the snapshot holds the stage and the log\'s headings and dates, never entry text', async () => {
  const { call, dir, done } = await setup();
  await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: ENTRY, date: '2026-12-01' });
  const snap = await buildSnapshot({ dir, curriculum });
  const [project] = snap.learner.projects;
  assert.equal(project.qualificationId, 'demo-epq');
  assert.equal(project.stage, 'proposal');
  assert.equal(project.topics, undefined);
  assert.deepEqual(project.log.map((e) => [e.heading, e.date, e.edited]), [['aims', '2026-12-01', false]]);
  assert.ok(!JSON.stringify(snap).includes('Thames Barrier'));
  assert.ok(!JSON.stringify(snap.parent).includes('demo-epq'));
  await done();
});

test('parseEntryCheck keeps a strength, up to the heading’s suggestions and two questions', () => {
  const reply = '{"strength": "Clear reason for the choice.", "suggestions": ["Say why England.", "Name the source.", "Link it to your aims.", "Extra"], "questions": ["Why 1953?", "What changed?", "Third?"]}';
  assert.deepEqual(parseEntryCheck(reply, 2), { strength: 'Clear reason for the choice.', suggestions: ['Say why England.', 'Name the source.'], questions: ['Why 1953?', 'What changed?'] });
  assert.equal(parseEntryCheck(reply, 3).suggestions.length, 3);
  assert.equal(parseEntryCheck('no json'), null);
  assert.equal(suggestionsFor('research'), 3);
  assert.equal(suggestionsFor('aims'), 2);
});

test('the heading\'s assessment objective and mark bands come from the curriculum', () => {
  const qual = curriculum.qualifications.get('demo-epq');
  const text = aoForHeading(qual, 'research');
  assert.match(text, /^AO2: Use resources \(10 marks\)/);
  assert.match(text, /8-10 marks: A wide range of sources/);
  assert.equal(aoForHeading(qual, 'aims'), '', 'no AO1 record in this curriculum');
});

function mockTutor(checks) {
  const verdicts = [...checks];
  const ai = createMockAi({
    replies: {
      tutor: () => '{"strength": "You give a clear reason for choosing the 1953 flood.", "suggestions": ["Say which sources showed you the link to the Thames Barrier.", "Note what you did after your supervisor\'s advice."], "questions": ["Why England rather than the Netherlands?"]}',
      checker: () => `{"leak": ${verdicts.length ? verdicts.shift() : false}}`,
    },
  });
  return { ai, models: { conversation: 'tutor', checker: 'checker' } };
}

test('Check this entry: feedback against the heading, entry text in tags, shown once and not stored', async () => {
  const handle = mockTutor([false]);
  const { call, dir, done } = await setup({ ai: handle });
  const entry = (await call('POST', '/api/projects/demo-epq/log', { heading: 'research', text: ENTRY })).body.entry;
  const res = await call('POST', `/api/projects/demo-epq/log/${entry.id}/check`);
  assert.equal(res.status, 200);
  assert.equal(res.body.checkResult, 'passed');
  assert.match(res.body.strength, /clear reason/);
  assert.equal(res.body.suggestions.length, 2);
  assert.equal(res.body.questions.length, 1);
  assert.equal(res.body.message, null);
  const asked = handle.ai.calls.find((c) => c.model === 'tutor');
  assert.match(asked.prompt, /<learner_writing>[\s\S]*Thames Barrier[\s\S]*<\/learner_writing>/);
  assert.match(asked.prompt, /<curriculum>[\s\S]*AO2[\s\S]*8-10 marks/);
  assert.match(asked.prompt, /two or three suggestions/, 'fuller for research');
  assert.match(asked.system, /Never write, complete, suggest or reword/);
  const turns = [];
  for (const m of await readdir(path.join(dir, 'ai-turns'))) for (const f of await readdir(path.join(dir, 'ai-turns', m))) turns.push(JSON.parse(await readFile(path.join(dir, 'ai-turns', m, f), 'utf8')));
  assert.ok(turns.find((t) => t.feature === 'log-check'));
  assert.ok(!JSON.stringify(turns).includes('Netherlands'), 'the feedback is not stored');
  assert.equal((await call('GET', '/api/projects/demo-epq')).body.log[0].text, ENTRY, 'the entry is unchanged');
  await done();
});

test('short feedback for the log-keeping headings', async () => {
  const handle = mockTutor([false]);
  const { call, done } = await setup({ ai: handle });
  const entry = (await call('POST', '/api/projects/demo-epq/log', { heading: 'advice', text: ENTRY })).body.entry;
  await call('POST', `/api/projects/demo-epq/log/${entry.id}/check`);
  assert.match(handle.ai.calls.find((c) => c.model === 'tutor').prompt, /Keep it short/);
  await done();
});

test('feedback that fails the check twice becomes the fixed questions; no AI means 503', async () => {
  const { call, done } = await setup({ ai: mockTutor([true, true]) });
  const entry = (await call('POST', '/api/projects/demo-epq/log', { heading: 'review', text: ENTRY })).body.entry;
  const res = await call('POST', `/api/projects/demo-epq/log/${entry.id}/check`);
  assert.equal(res.body.checkResult, 'fallback');
  assert.deepEqual(res.body.questions, [...LOG_FALLBACK_QUESTIONS]);
  assert.deepEqual(res.body.suggestions, []);
  assert.match(res.body.message, /held it back/);
  await done();
  const off = await setup();
  const e2 = (await off.call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: ENTRY })).body.entry;
  assert.equal((await off.call('POST', `/api/projects/demo-epq/log/${e2.id}/check`)).status, 503);
  await off.done();
});

test('the Word download: every heading in order, his dated entries under each, his words only', async () => {
  const { call, done } = await setup();
  await call('POST', '/api/projects/demo-epq/log', { heading: 'research', text: 'Read the Environment Agency history of the Thames Barrier.', date: '2026-12-03' });
  await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: ENTRY, date: '2026-12-01' });
  const res = await call('GET', '/api/projects/demo-epq/log/download');
  assert.equal(res.status, 200);
  assert.match(res.body.log.filename, /log\.docx$/);
  const zip = openZip(Buffer.from(res.body.log.base64, 'base64'));
  const xml = zip.read('word/document.xml').toString('utf8');
  const order = LOG_HEADINGS.map((h) => xml.indexOf(h.label.replace('&', '&amp;')));
  assert.ok(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])), 'headings in order');
  assert.ok(xml.includes('1 December 2026') && xml.includes('Thames Barrier'));
  assert.ok(xml.indexOf('1 December 2026') < xml.indexOf('3 December 2026'));
  assert.ok(xml.includes('Nothing logged yet.'));
  await done();
});
