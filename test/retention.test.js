// WP-123 (build spec §32.2 as changed by A-024; A-008, A-010): the start-up clean-ups. A task's chats,
// AI turns, photos and files go 60 days after the later of its being marked submitted or done and a chat
// on it being used; never while it's active; chats with no task 60 days after last use; photos and files
// with no task 60 days after they arrived. Tasks, plans, drafts and Learn answers stay. Real public
// examples only (the Holderness coast).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, unlink, readdir, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { runRetention, taskClock } from '../server/retention.js';
import { applyTaskChanges } from '../server/domain/tasks.js';
import { conversationPath } from '../server/domain/conversations.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const DAY = 24 * 60 * 60 * 1000;
const quiet = { log() {}, error() {} };

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp123-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async remove(rel) { await unlink(path.join(dir, rel)).catch(() => {}); },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: () => JSON.stringify({ reply: 'Invented reply about Mappleton.', replyType: 'other', taskSpecific: false, sources: [], wellbeingLevel: 0, question: { prompt: 'What is a groyne?', marks: 1 } }),
      [MODELS.light]: () => 'not a layout',
      [MODELS.checker]: () => JSON.stringify({ leak: false, reason: 'fine' }),
    },
  });
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => ({ qualifications: new Map(), topics: new Map() }),
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const files = async () => {
    const out = [];
    const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) { const p = path.join(d, e.name); if (e.isDirectory()) await walk(p); else out.push(path.relative(dir, p)); } };
    await walk(dir);
    return out.sort();
  };
  // set a record's dates directly, as if time had passed
  const age = async (rel, fields) => s.store.put(rel, { ...(await s.store.read(rel)), ...fields });
  const s = { dir, store, call, files, age, done: () => rm(dir, { recursive: true, force: true }) };
  return s;
}

const iso = (ms) => new Date(ms).toISOString();
const run = (s, ms) => runRetention(s.store, { now: new Date(ms), log: quiet });

test('the clock (A-024): marked submitted or done starts it; reopening clears it; marking done again restarts it', () => {
  const t0 = new Date('2026-12-01T10:00:00Z');
  let task = { id: 't_x', stage: 'drafting', completedAt: null, createdAt: iso(t0), updatedAt: iso(t0) };
  task = applyTaskChanges(task, { stage: 'submitted' }, { now: t0 }).task;
  assert.ok(task.completedAt);
  const first = task.completedAt;
  task = applyTaskChanges(task, { stage: 'drafting' }, { now: new Date(t0.getTime() + 5 * DAY) }).task;
  assert.equal(task.completedAt, null, 'active again: no countdown');
  assert.equal(taskClock(task, []), null);
  task = applyTaskChanges(task, { stage: 'done' }, { now: new Date(t0.getTime() + 10 * DAY) }).task;
  assert.ok(task.completedAt > first, 'restarts from the new date');
  task = applyTaskChanges(task, { title: 'Renamed' }, { now: new Date(t0.getTime() + 20 * DAY) }).task;
  assert.equal(Date.parse(task.completedAt), t0.getTime() + 10 * DAY, 'other edits leave it alone');
  // using a chat on the task counts too
  const used = t0.getTime() + 40 * DAY;
  assert.equal(taskClock(task, [{ taskId: 't_x', updatedAt: iso(used) }, { taskId: 'other', updatedAt: iso(used + DAY) }]), used);
});

test("a task's chats and other AI turns go 60 days after the later of done and last use; the task, plan and drafts stay", async () => {
  const s = await setup();
  try {
    const task = (await s.call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess the success of coastal management along the Holderness coast.' })).body.task;
    const conv = (await s.call('POST', '/api/conversations', { route: 'research', taskId: task.id })).body.conversation;
    await s.call('POST', `/api/conversations/${conv.id}/messages`, { text: 'What happened at Mappleton?' });
    await s.call('PATCH', `/api/tasks/${task.id}/plan`, { sections: { mainPoint: 'Worked for the towns' } });
    await s.call('POST', `/api/tasks/${task.id}/drafts`, { text: 'At Mappleton two rock groynes were built in 1991.' });
    const start = Date.now();
    // active: nothing goes, however long
    assert.deepEqual(await run(s, start + 400 * DAY), { chats: 0, turns: 0, uploads: 0, unlinked: 0 });
    assert.ok(await s.store.read(conversationPath(conv.id)));
    assert.equal(s.store.events.filter((e) => e.type === 'retention.run').length, 0, 'no event when nothing goes');

    await s.call('PATCH', `/api/tasks/${task.id}`, { stage: 'done' });
    const done = Date.parse((await s.store.read(`tasks/${task.id}/task.json`)).completedAt);
    await s.age(conversationPath(conv.id), { updatedAt: iso(done - DAY) });
    assert.equal((await run(s, done + 59 * DAY)).chats, 0, 'day 59: kept');
    // he uses the chat on day 30, so the 60 days start again
    await s.age(conversationPath(conv.id), { updatedAt: iso(done + 30 * DAY) });
    assert.equal((await run(s, done + 61 * DAY)).chats, 0, 'used since: kept');
    const r = await run(s, done + 91 * DAY);
    assert.equal(r.chats, 1);
    const left = await s.files();
    assert.ok(!left.some((f) => f.startsWith('conversations/')), 'the chat has gone');
    for (const f of left.filter((x) => x.startsWith('ai-turns/'))) assert.notEqual((await s.store.read(f)).taskId, task.id, 'and its AI turns');
    assert.ok(left.includes(`tasks/${task.id}/task.json`) && left.includes(`tasks/${task.id}/plan.json`), 'task and plan stay');
    assert.ok(left.some((f) => f.startsWith(`tasks/${task.id}/drafts/`)), 'drafts stay');
    const ev = s.store.events.filter((e) => e.type === 'retention.run').at(-1);
    assert.equal(ev.payload.chats, 1);
    assert.ok(!JSON.stringify(ev).includes('Mappleton'), 'counts only');
  } finally { await s.done(); }
});

test('reopened tasks keep everything; chats with no task go 60 days after last use; Learn answers stay', async () => {
  const s = await setup();
  try {
    const task = (await s.call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess coastal management.' })).body.task;
    const onTask = (await s.call('POST', '/api/conversations', { route: 'research', taskId: task.id })).body.conversation;
    await s.call('PATCH', `/api/tasks/${task.id}`, { stage: 'submitted' });
    await s.call('PATCH', `/api/tasks/${task.id}`, { stage: 'drafting' });
    const loose = (await s.call('POST', '/api/conversations', { route: 'learn' })).body.conversation;
    const q = (await s.call('POST', `/api/conversations/${loose.id}/messages`, { text: 'Teach me about groynes.' })).body.turn.question;
    await s.call('POST', `/api/conversations/${loose.id}/messages`, { text: 'A wall across the beach', answerTo: q.id, confidence: 'unsure' });
    const recent = (await s.call('POST', '/api/conversations', { route: 'learn' })).body.conversation;
    const now = Date.now();
    await s.age(conversationPath(loose.id), { updatedAt: iso(now - 61 * DAY) });
    await s.age(conversationPath(recent.id), { updatedAt: iso(now - 59 * DAY) });
    await s.age(conversationPath(onTask.id), { updatedAt: iso(now - 300 * DAY) });
    const r = await run(s, now);
    assert.equal(r.chats, 1);
    assert.equal(await s.store.read(conversationPath(loose.id)), null, 'unused for 61 days: gone');
    assert.ok(await s.store.read(conversationPath(recent.id)), '59 days: kept');
    assert.ok(await s.store.read(conversationPath(onTask.id)), 'its task is active again: kept');
    const left = await s.files();
    assert.ok(left.some((f) => f.startsWith('questions/')) && left.some((f) => f.startsWith('answers/')), 'questions and answers stay (A1)');
  } finally { await s.done(); }
});

test('photos and files: by their task, by their source, or 60 days after arriving; drafts keep theirs; links cleared', async () => {
  const s = await setup();
  try {
    const done = (await s.call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess coastal management.' })).body.task;
    const active = (await s.call('POST', '/api/tasks', { title: 'Tectonic hazards', questionText: 'Assess the impacts of the 2011 Tōhoku earthquake.' })).body.task;
    const now = Date.now();
    const old = iso(now - 100 * DAY);
    const up = (id, extra = {}) => s.store.put(`uploads/${id}.json`, { id, createdAt: old, file: `uploads/${id}.jpg`, ...extra });
    await up('up_brief-00000000001', { taskId: done.id });
    await up('up_brief-00000000002', { taskId: active.id });
    await up('up_scopy-00000000001', { contentKind: 'source' });
    await up('up_loose-00000000001');
    await up('up_loose-00000000002', { createdAt: iso(now - 10 * DAY) });
    await up('up_draft-00000000001', { taskId: done.id });
    await s.store.put('sources/src_src0000001.json', { id: 'src_src0000001', taskId: done.id, uploadIds: ['up_scopy-00000000001'] });
    await s.store.put(`tasks/${done.id}/drafts/draft_d0000001.json`, { id: 'draft_d0000001', uploadIds: ['up_draft-00000000001'] });
    await s.call('PATCH', `/api/tasks/${done.id}`, { stage: 'done' });
    await s.age(`tasks/${done.id}/task.json`, { completedAt: old, sourceUploads: ['up_brief-00000000001'] });
    const r = await run(s, now);
    assert.equal(r.uploads, 3);
    const gone = async (id) => (await s.store.read(`uploads/${id}.json`)) === null;
    assert.ok(await gone('up_brief-00000000001'), "a done task's brief");
    assert.ok(!(await gone('up_brief-00000000002')), "an active task's brief stays");
    assert.ok(await gone('up_scopy-00000000001'), "a copy attached to the done task's source");
    assert.ok(await gone('up_loose-00000000001'), 'no task, 100 days old');
    assert.ok(!(await gone('up_loose-00000000002')), 'no task, 10 days old');
    assert.ok(!(await gone('up_draft-00000000001')), 'a draft keeps the file it was read from');
    assert.deepEqual((await s.store.read(`tasks/${done.id}/task.json`)).sourceUploads, [], 'the task stays, without the link');
    assert.deepEqual((await s.store.read('sources/src_src0000001.json')).uploadIds, [], 'the source stays, without the copy');
  } finally { await s.done(); }
});

test('it runs when the server starts, after the start event and before the inbox', () => {
  const src = readFileSync(new URL('../server/storage/index.js', import.meta.url), 'utf8');
  const at = src.indexOf('await runRetention(store');
  assert.ok(at > src.indexOf("await store.logEvent('system.start')") && at < src.indexOf('startInboxPoller({'));
});
