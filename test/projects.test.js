// WP-162a (A-040 §1; owner's choices 1A, 2A, 3A, 4A, 6A): the project page and log, server side.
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
  LOG_HEADINGS, LOG_FALLBACK_QUESTIONS, PROJECT_STAGES, PROJECT_TOPIC_PATTERN, parseQuestions,
} from '../server/domain/projects.js';

const curriculum = {
  qualifications: new Map([
    ['demo-epq', { id: 'demo-epq', title: 'Extended Project', record: { project: true }, units: [], topics: [], aos: [], commandWords: [] }],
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
  assert.deepEqual((await call('GET', '/api/projects')).body.projects, [{ id: 'demo-epq', title: 'Extended Project' }]);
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

test('project topics: made, renamed, no duplicates; delete only while nothing uses them', async () => {
  const { call, done } = await setup();
  const made = await call('POST', '/api/projects/demo-epq/topics', { title: 'Flood defences after 1953' });
  assert.equal(made.status, 201);
  const topic = made.body.topic;
  assert.match(topic.id, PROJECT_TOPIC_PATTERN);
  assert.equal((await call('POST', '/api/projects/demo-epq/topics', { title: 'flood  defences after 1953' })).status, 409);
  const other = (await call('POST', '/api/projects/demo-epq/topics', { title: 'Storm surges' })).body.topic;
  assert.equal((await call('PATCH', `/api/projects/demo-epq/topics/${other.id}`, { title: 'Flood defences after 1953' })).status, 409);
  assert.equal((await call('PATCH', `/api/projects/demo-epq/topics/${other.id}`, { title: 'North Sea storm surges' })).body.topic.title, 'North Sea storm surges');

  // a note and a task can carry it, like a curriculum topic
  const note = await call('POST', '/api/notebook/notes', { title: 'Canvey Island', text: 'Canvey Island flooded and 58 people died there.', topicIds: [topic.id] });
  assert.equal(note.status, 201);
  assert.deepEqual(note.body.note?.topicIds ?? note.body.entry?.topicIds ?? note.body.topicIds, [topic.id]);
  const task = await call('POST', '/api/tasks', { title: 'Project proposal', qualificationId: 'demo-epq', topicIds: [topic.id] });
  assert.equal(task.status, 201);
  assert.equal((await call('POST', '/api/notebook/notes', { text: 'x', topicIds: ['pt_abc_12345678'] })).status, 400, 'an unknown project topic');

  const blocked = await call('DELETE', `/api/projects/demo-epq/topics/${topic.id}`);
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error, /used by 2 items/);
  assert.equal((await call('DELETE', `/api/projects/demo-epq/topics/${other.id}`)).status, 200);
  const page = (await call('GET', '/api/projects/demo-epq')).body;
  assert.deepEqual(page.topics.map((t) => t.title), ['Flood defences after 1953']);
  assert.deepEqual(page.tasks.map((t) => t.title), ['Project proposal']);
  await done();
});

test('log entries: his words, dated (today by default, never the future), edited only when what it says changes', async () => {
  const { call, store, done } = await setup();
  const made = await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: ENTRY, topicIds: ['demo-epq-log'] });
  assert.equal(made.status, 201);
  const entry = made.body.entry;
  assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(entry.text, ENTRY);
  assert.equal(entry.editedAt, null);
  assert.equal((await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: 'x', date: '2999-01-01' })).status, 400);
  assert.equal((await call('POST', '/api/projects/demo-epq/log', { heading: 'diary', text: 'x' })).status, 400);
  assert.equal((await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: { value: 'x', author: 'ai' } })).status, 400, 'his words only');
  assert.equal((await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: 'x', topicIds: ['demo-geo-coasts'] })).status, 400, 'another subject’s topic');
  const older = (await call('POST', '/api/projects/demo-epq/log', { heading: 'advice', text: 'First meeting: check the Met Office archive.', date: '2026-11-02' })).body.entry;

  const relinked = (await call('PATCH', `/api/projects/demo-epq/log/${entry.id}`, { topicIds: [] })).body.entry;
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
  assert.ok(!JSON.stringify(store.events).includes('Canvey'));
  await done();
});

test('the snapshot holds headings, dates and topic titles, never entry text', async () => {
  const { call, dir, done } = await setup();
  await call('POST', '/api/projects/demo-epq/topics', { title: 'Flood defences after 1953' });
  await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: ENTRY, date: '2026-12-01' });
  const snap = await buildSnapshot({ dir, curriculum });
  const [project] = snap.learner.projects;
  assert.equal(project.qualificationId, 'demo-epq');
  assert.deepEqual(project.topics.map((t) => t.title), ['Flood defences after 1953']);
  assert.deepEqual(project.log.map((e) => [e.heading, e.date, e.edited]), [['aims', '2026-12-01', false]]);
  assert.ok(!JSON.stringify(snap).includes('Thames Barrier'));
  assert.ok(!JSON.stringify(snap.parent).includes('Flood defences'));
  await done();
});

test('parseQuestions keeps up to three short questions', () => {
  assert.deepEqual(parseQuestions('{"questions": ["Why England?", " ", "What did you narrow?", "A", "B"]}'), ['Why England?', 'What did you narrow?', 'A']);
  assert.equal(parseQuestions('no json'), null);
});

function mockTutor(checks) {
  const verdicts = [...checks];
  const ai = createMockAi({
    replies: {
      tutor: () => '{"questions": ["Why did you choose England rather than the Netherlands?", "What did your supervisor mean by narrowing it?"]}',
      checker: () => `{"leak": ${verdicts.length ? verdicts.shift() : false}}`,
    },
  });
  return { ai, models: { conversation: 'tutor', checker: 'checker' } };
}

test('Ask me about this entry: questions shown once, entry text in tags, only an AI turn with no text saved', async () => {
  const handle = mockTutor([false]);
  const { call, dir, done } = await setup({ ai: handle });
  const entry = (await call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: ENTRY })).body.entry;
  const res = await call('POST', `/api/projects/demo-epq/log/${entry.id}/questions`);
  assert.equal(res.status, 200);
  assert.equal(res.body.checkResult, 'passed');
  assert.equal(res.body.questions.length, 2);
  const asked = handle.ai.calls.find((c) => c.model === 'tutor');
  assert.match(asked.prompt, /<learner_writing>[\s\S]*Thames Barrier[\s\S]*<\/learner_writing>/);
  assert.match(asked.system, /Never write, complete, suggest or reword/);
  const months = await readdir(path.join(dir, 'ai-turns'));
  const turns = [];
  for (const m of months) for (const f of await readdir(path.join(dir, 'ai-turns', m))) turns.push(JSON.parse(await readFile(path.join(dir, 'ai-turns', m, f), 'utf8')));
  const turn = turns.find((t) => t.feature === 'log-questions');
  assert.ok(turn);
  assert.ok(!JSON.stringify(turns).includes('Netherlands'), 'the questions are not stored');
  const again = (await call('GET', '/api/projects/demo-epq')).body.log[0];
  assert.equal(again.text, ENTRY, 'the entry is unchanged');
  await done();
});

test('questions that fail the check twice become the fixed questions; no AI means 503', async () => {
  const { call, done } = await setup({ ai: mockTutor([true, true]) });
  const entry = (await call('POST', '/api/projects/demo-epq/log', { heading: 'review', text: ENTRY })).body.entry;
  const res = await call('POST', `/api/projects/demo-epq/log/${entry.id}/questions`);
  assert.equal(res.body.checkResult, 'fallback');
  assert.deepEqual(res.body.questions, [...LOG_FALLBACK_QUESTIONS]);
  await done();
  const off = await setup();
  const e2 = (await off.call('POST', '/api/projects/demo-epq/log', { heading: 'aims', text: ENTRY })).body.entry;
  assert.equal((await off.call('POST', `/api/projects/demo-epq/log/${e2.id}/questions`)).status, 503);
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
