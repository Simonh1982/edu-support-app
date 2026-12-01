// WP-126a (build spec §57, A-025, A-026): the automated phase 1 acceptance rows that run in npm test.
//   - "Personal data is stored appropriately": every work route refuses a request without a pass, with a
//     bad pass, or from the parent role (scripts/privacy-scan.js covers the public-repository half).
//   - "The app can record meaningful engagement" (A-025): every tutor reply records his message, the
//     reply and the kind of help it gave; Learn answers record his confidence.
// Invented data and real public examples only (the Holderness coast).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createServer } from '../server/index.js';
import { passSettings, mintPass } from '../server/auth.js';
import { makeEvent } from '../server/storage/records.js';
import { API_ROUTES } from '../server/api.js';
import { createMockAi } from '../server/ai/mock.js';
import { REPLY_TYPES } from '../server/domain/work.js';

const silent = { error() {}, log() {}, warn() {} };
const { settings } = passSettings({
  PASS_SIGNING_KEY: 'k'.repeat(40),
  PASS_VERSION: '1',
  ALLOWED_ACCOUNTS: JSON.stringify({ 'test-learner': 'learner', 'test-parent': 'parent' }),
});
const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });

async function fakeStore() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp126-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async remove() {},
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  return store;
}

async function withServer(fn) {
  const store = await fakeStore();
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: () => JSON.stringify({ reply: 'Which two places on the Holderness coast will you compare?', replyType: 'clarification', taskSpecific: true, sources: [], wellbeingLevel: 0, question: { prompt: 'What is a groyne?', marks: 1 } }),
      [MODELS.checker]: () => JSON.stringify({ leak: false, reason: 'fine' }),
    },
  });
  const config = loadConfig({ PORT: '0', HOST: '127.0.0.1' });
  const { server } = createServer(config, undefined, silent, {
    authSettings: settings, getStore: () => store, getCurriculum: () => ({ qualifications: new Map(), topics: new Map() }),
    getAi: () => ({ ai, models: MODELS }),
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const learner = await mintPass({ login: 'test-learner', settings });
  const parent = await mintPass({ login: 'test-parent', settings });
  const call = async (method, url, { pass = learner, body } = {}) => {
    const headers = pass ? { Authorization: `Bearer ${pass}` } : {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  try {
    await fn({ call, parent, store });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(store.dir, { recursive: true, force: true });
  }
}

// A concrete address for a route pattern: each ID group becomes an invented ID.
const sample = (route) => route.path.source.replace(/^\^/, '').replace(/\$$/, '').replace(/\(\[A-Za-z0-9\]\[A-Za-z0-9_-\]\{0,99\}\)/g, 'x1').replace(/\\\//g, '/');

test('§57 personal data: every work route refuses no pass, a bad pass and the parent role', async () => {
  await withServer(async ({ call, parent }) => {
    assert.ok(API_ROUTES.length >= 40, 'all the work routes are listed');
    for (const route of API_ROUTES) {
      const url = sample(route);
      assert.match(url, /^\/api\/[a-z0-9/-]+$/, `${route.name}: a plain address (${url})`);
      const body = route.method === 'GET' || route.method === 'DELETE' ? undefined : {};
      assert.equal((await call(route.method, url, { pass: null, body })).status, 401, `${route.name}: no pass`);
      assert.equal((await call(route.method, url, { pass: 'not.a-pass', body })).status, 401, `${route.name}: bad pass`);
      assert.deepEqual(route.roles, ['learner'], `${route.name}: learner only`);
      assert.equal((await call(route.method, url, { pass: parent, body })).status, 403, `${route.name}: parent refused`);
    }
  });
});

test('§57 engagement (A-025): each reply records his message, the reply and the kind of help; Learn answers record confidence', async () => {
  await withServer(async ({ call, store }) => {
    const task = (await call('POST', '/api/tasks', { body: { title: 'Holderness coast essay', questionText: 'Assess the success of coastal management along the Holderness coast.' } })).body.task;
    const conv = (await call('POST', '/api/conversations', { body: { route: 'research', taskId: task.id } })).body.conversation;
    assert.equal((await call('POST', `/api/conversations/${conv.id}/messages`, { body: { text: 'What happened at Mappleton after 1991?' } })).status, 201);
    const learn = (await call('POST', '/api/conversations', { body: { route: 'learn' } })).body.conversation;
    const q = (await call('POST', `/api/conversations/${learn.id}/messages`, { body: { text: 'Teach me about groynes.' } })).body.turn.question;
    await call('POST', `/api/conversations/${learn.id}/messages`, { body: { text: 'A barrier across the beach that traps sand', answerTo: q.id, confidence: 'fairly-sure' } });

    const files = [];
    const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) { const p = path.join(d, e.name); if (e.isDirectory()) await walk(p); else files.push(path.relative(store.dir, p)); } };
    await walk(store.dir);
    const turns = [];
    for (const f of files.filter((x) => x.startsWith('ai-turns/'))) turns.push(await store.read(f));
    const replies = turns.filter((t) => t.role === 'conversation');
    assert.equal(replies.length, 3, 'one record per reply');
    for (const t of replies) {
      assert.ok(t.learnerText?.value && t.text?.value, 'his message and the reply');
      assert.ok(REPLY_TYPES.includes(t.replyType), 'the kind of help');
      assert.ok(t.createdAt);
    }
    assert.equal(replies.find((t) => t.feature === 'research').taskId, task.id, 'linked to the task');
    const answer = await store.read(files.find((f) => f.startsWith('answers/')));
    assert.equal(answer.confidence, 'fairly-sure');
  });
});
