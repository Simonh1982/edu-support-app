// WP-122 (build spec §32.2; A-008; owner's choices A1, B1, C2, D1): Delete. The item and what was made
// from it go; links are cleared, not followed; a task takes its plan, drafts, feedback, chats and the
// upload of its brief, but his notes and sources stay; a chat's knowledge-check answers stay. Real public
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
import { DELETED_MESSAGE } from '../server/domain/deletion.js';
import { createDeleter, DELETE_TEXT } from '../web/delete.js';
import { createSideMenu } from '../web/side-menu.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp122-'));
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
  const call = (method, url, body, role = 'learner') => handleApi({
    match: matchApiRoute(method, url), pass: { role }, store, body, getCurriculum: () => ({ qualifications: new Map(), topics: new Map() }),
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const files = async () => {
    const out = [];
    const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) { const p = path.join(d, e.name); if (e.isDirectory()) await walk(p); else out.push(path.relative(dir, p)); } };
    await walk(dir);
    return out.sort();
  };
  return { dir, store, call, files, done: () => rm(dir, { recursive: true, force: true }) };
}

test('a chat: the conversation and its replies go; his knowledge-check answers stay; learner only; the §32.2 words', async () => {
  const s = await setup();
  try {
    const conv = (await s.call('POST', '/api/conversations', { route: 'learn' })).body.conversation;
    const q = (await s.call('POST', `/api/conversations/${conv.id}/messages`, { text: 'Teach me about groynes.' })).body.turn.question;
    await s.call('POST', `/api/conversations/${conv.id}/messages`, { text: 'A wall across the beach', answerTo: q.id, confidence: 'unsure' });
    assert.equal((await s.call('POST', '/api/delete', { type: 'chat', id: conv.id }, 'parent')).status, 403);
    const r = await s.call('POST', '/api/delete', { type: 'chat', id: conv.id });
    assert.equal(r.status, 200);
    assert.equal(r.body.message, DELETED_MESSAGE.replace('{parent}', 'a parent'));
    const left = await s.files();
    assert.ok(!left.some((f) => f.startsWith('conversations/')), 'the chat is gone');
    for (const f of left.filter((x) => x.startsWith('ai-turns/'))) {
      const turn = await s.store.read(f);
      assert.ok(turn.role !== 'conversation' && !turn.learnerText && !turn.text, 'only no-text records remain (such as naming the chat)');
    }
    assert.ok(left.some((f) => f.startsWith('questions/')) && left.some((f) => f.startsWith('answers/')), 'questions and answers stay (B1)');
    assert.deepEqual(s.store.events.at(-1).payload.type, 'chat');
    assert.ok(!JSON.stringify(s.store.events.at(-1)).includes('groyne'), 'the event holds no text');
    assert.equal((await s.call('POST', '/api/delete', { type: 'chat', id: conv.id })).status, 404);
    assert.equal((await s.call('POST', '/api/delete', { type: 'everything', id: conv.id })).status, 400);
  } finally { await s.done(); }
});

test('a task: its plan, drafts, feedback, chats, replies, attempts and brief go; his notes and sources stay, unlinked (A1)', async () => {
  const s = await setup();
  try {
    const task = (await s.call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess the success of coastal management along the Holderness coast.' })).body.task;
    const other = (await s.call('POST', '/api/tasks', { title: 'Another task', questionText: 'Invented other question.' })).body.task;
    const conv = (await s.call('POST', '/api/conversations', { route: 'research', taskId: task.id })).body.conversation;
    await s.call('POST', `/api/conversations/${conv.id}/messages`, { text: 'What happened at Mappleton?' });
    await s.call('PATCH', `/api/tasks/${task.id}/plan`, { sections: { mainPoint: 'Worked for the towns' } });
    await s.call('POST', `/api/tasks/${task.id}/drafts`, { text: 'At Mappleton two rock groynes were built in 1991.' });
    await s.store.put(`uploads/up_tbrief-0000000001.json`, { id: 'up_tbrief-0000000001', taskId: task.id, file: 'uploads/up_tbrief-0000000001.jpg', contentKind: 'brief' });
    await writeFile(path.join(s.dir, 'uploads', 'up_tbrief-0000000001.jpg'), 'jpg');
    await s.store.put('notebook/note_keep00001.json', { id: 'note_keep00001', type: 'note', taskId: task.id, text: { value: 'Groynes trap sand', author: 'learner' } });
    await s.store.put('sources/src_keep000001.json', { id: 'src_keep000001', taskId: task.id, title: 'East Riding coastal change' });
    await s.store.put('notebook/note_other0001.json', { id: 'note_other0001', type: 'note', taskId: other.id, text: { value: 'Other', author: 'learner' } });
    const r = await s.call('POST', '/api/delete', { type: 'task', id: task.id });
    assert.equal(r.status, 200);
    const left = await s.files();
    assert.ok(!left.some((f) => f.startsWith(`tasks/${task.id}/`)), 'task, plan, drafts, feedback');
    assert.ok(!left.some((f) => f.startsWith('conversations/') || f.startsWith('attempts/')));
    assert.ok(!left.some((f) => f.startsWith('uploads/')), 'the brief and its file');
    assert.ok(left.includes(`tasks/${other.id}/task.json`), 'other tasks untouched');
    assert.equal((await s.store.read('notebook/note_keep00001.json')).taskId, null, 'his note stays, unlinked');
    assert.equal((await s.store.read('sources/src_keep000001.json')).taskId, null, 'his source stays, unlinked');
    assert.equal((await s.store.read('notebook/note_other0001.json')).taskId, other.id);
    const ai = left.filter((f) => f.startsWith('ai-turns/'));
    for (const f of ai) assert.notEqual((await s.store.read(f)).taskId, task.id, 'no AI turn on the task is left');
    assert.deepEqual([s.store.events.at(-1).payload.type, s.store.events.at(-1).payload.unlinked], ['task', 2]);
  } finally { await s.done(); }
});

test('a note, a source (its summaries and copies go, quotes stay), a draft (its feedback goes) and an upload (links cleared)', async () => {
  const s = await setup();
  try {
    const task = (await s.call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess coastal management.' })).body.task;
    await s.store.put('notebook/note_mine00001.json', { id: 'note_mine00001', type: 'note' });
    assert.equal((await s.call('POST', '/api/delete', { type: 'note', id: 'note_mine00001' })).status, 200);
    assert.equal(await s.store.read('notebook/note_mine00001.json'), null);
    await s.store.put('sources/src_src0000001.json', { id: 'src_src0000001', taskId: task.id, uploadIds: ['up_scopy-0000000001'] });
    await s.store.put('uploads/up_scopy-0000000001.json', { id: 'up_scopy-0000000001', contentKind: 'source', file: 'uploads/up_scopy-0000000001.pdf' });
    await s.store.put('notebook/sum_sum0000001.json', { id: 'sum_sum0000001', type: 'summary', sourceId: 'src_src0000001' });
    await s.store.put('notebook/quote_q00000001.json', { id: 'quote_q00000001', type: 'quote', sourceId: 'src_src0000001' });
    await s.call('POST', '/api/delete', { type: 'source', id: 'src_src0000001' });
    assert.deepEqual([await s.store.read('sources/src_src0000001.json'), await s.store.read('uploads/up_scopy-0000000001.json'), await s.store.read('notebook/sum_sum0000001.json')], [null, null, null]);
    assert.ok(await s.store.read('notebook/quote_q00000001.json'), 'his quote stays');
    const draft = (await s.call('POST', `/api/tasks/${task.id}/drafts`, { text: 'Groynes were built at Mappleton in 1991.' })).body.draft;
    await s.store.put(`tasks/${task.id}/feedback/feedback_f000001.json`, { id: 'feedback_f000001', draftId: draft.id });
    assert.equal((await s.call('POST', '/api/delete', { type: 'draft', id: draft.id })).status, 400, 'a draft needs its task');
    await s.call('POST', '/api/delete', { type: 'draft', id: draft.id, taskId: task.id });
    assert.deepEqual((await s.files()).filter((f) => f.includes('/drafts/') || f.includes('/feedback/')), []);
    await s.store.put('uploads/up_pphoto-000000001.json', { id: 'up_pphoto-000000001', taskId: task.id, file: 'uploads/up_pphoto-000000001.jpg' });
    await s.store.put(`tasks/${task.id}/task.json`, { ...(await s.store.read(`tasks/${task.id}/task.json`)), sourceUploads: ['up_pphoto-000000001'] });
    await s.call('POST', '/api/delete', { type: 'upload', id: 'up_pphoto-000000001' });
    assert.deepEqual((await s.store.read(`tasks/${task.id}/task.json`)).sourceUploads, [], 'the task stays, without the link');
  } finally { await s.done(); }
});

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, dataset: {}, listeners: {}, ownText: '', open: false, hidden: false, disabled: false, focused: 0 }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  append(...n) { this.children.push(...n); }
  replaceChildren(...n) { this.children = [...n]; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() { this.focused += 1; }
  querySelector() { return null; }
  all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
}

test('the page: one dialog says what goes and what stays, focus starts on Keep it, and Delete sends it; the menu has delete buttons (C2)', async () => {
  const ids = ['delete-dialog', 'delete-heading', 'delete-what', 'delete-extra', 'delete-status', 'delete-confirm', 'delete-cancel'];
  const els = Object.fromEntries(ids.map((id) => [id, new El(id === 'delete-dialog' ? 'dialog' : 'p')]));
  const doc = { getElementById: (id) => els[id] ?? null, createElement: (t) => new El(t), querySelector: () => null };
  const sent = [];
  const done = [];
  const d = createDeleter({ api: { deleteItem: async (b) => { sent.push(b); return { kind: 'ok', body: { message: 'Removed from the app.' } }; } }, doc, onDeleted: (x) => done.push(x) });
  d.ask({ type: 'task', id: 't_1', name: 'Holderness coast essay' });
  assert.equal(els['delete-dialog'].open, true);
  assert.deepEqual([els['delete-heading'].textContent, els['delete-what'].textContent, els['delete-extra'].textContent], [DELETE_TEXT.heading.task, '“Holderness coast essay” will be removed from the app.', DELETE_TEXT.extra.task]);
  assert.equal(els['delete-cancel'].focused, 1, 'the safe choice has the focus');
  els['delete-cancel'].listeners.click();
  assert.deepEqual([els['delete-dialog'].open, sent.length], [false, 0], 'Keep it deletes nothing');
  d.ask({ type: 'chat', id: 'conv_1', name: 'Coasts' });
  await els['delete-confirm'].listeners.click();
  assert.deepEqual(sent, [{ type: 'chat', id: 'conv_1' }]);
  assert.deepEqual(done, [{ type: 'chat', id: 'conv_1', taskId: null, message: 'Removed from the app.' }]);
  // the side menu: a delete button beside each chat (WP-159: tasks have theirs on the Tasks page), never topics
  const root = new El('nav');
  const asked = [];
  const side = createSideMenu({ doc, root, onDelete: (kind, id, title) => asked.push([kind, id, title]), now: () => new Date('2026-12-01T12:00:00Z') });
  side.setMenu({ subjects: [], chats: [{ id: 'conv_1', name: 'Coasts', route: 'research', taskId: null, topicIds: [], updatedAt: '2026-12-01T10:00:00Z' }], tasks: [{ id: 't_1', title: 'Holderness coast essay', stage: 'planning', topicIds: [] }], topics: [] });
  const bins = root.all((e) => e.className === 'menu-delete');
  assert.deepEqual(bins.map((b) => b.attributes['aria-label']), ['Delete Coasts']);
  bins[0].listeners.click();
  assert.deepEqual(asked, [['chat', 'conv_1', 'Coasts']]);
  // WP-159 (owner's choice 4B): the Tasks page keeps a bin beside each task, through the same dialog
  assert.match(readFileSync(new URL('../web/chat-app.js', import.meta.url), 'utf8'), /deleter\?\.ask\(\{ type: "task", id: t\.id, name: t\.title, opener: del \}\)/);
});
