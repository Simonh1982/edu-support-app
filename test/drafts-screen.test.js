// WP-117b (A-019): Review my work on the page, and drafts sent as files. A small fake DOM; real public
// examples only (the Holderness coast).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DRAFT_MAX, DRAFT_FILES, DRAFT_TEXT, REASON_MAX, draftInput, draftLine, feedbackParts, markedPieces } from '../web/shared/drafts.js';
import { DRAFT_LIMITS, settleDraft, draftPath } from '../server/domain/drafts.js';
import { createChatCards } from '../web/chat-cards.js';
import { createTaskDrafts, feedbackCard, pinnedFor, challengeFor } from '../web/task-drafts.js';
import { makeEvent } from '../server/storage/records.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { uploadIdFor } from '../server/storage/inbox.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const FEEDBACK = {
  id: 'feedback_x', draftId: 'draft_x', version: 2, title: 'Draft 2: Judge how far it worked', outcome: 'reviewed',
  strength: 'Precise evidence from Mappleton.',
  items: [{ id: 'fi_1', priority: 1, title: 'Judge how far it worked', detail: '"the beach got wider" describes an effect.', action: 'Add a judgement on success.', ao: 'AO3' }],
  illustration: 'On a different topic: the congestion charge cut traffic, but unevenly.',
  message: null,
  pasteMatches: [{ excerpt: 'The Holderness coast is made of soft…', from: 'a tutor reply' }],
};

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, dataset: {}, listeners: {}, value: '', ownText: '', hidden: false, disabled: false, open: false }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  set className(v) { this.attributes.class = v; }
  get className() { return this.attributes.class ?? ''; }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  append(...n) { this.children.push(...n); }
  replaceChildren(...n) { this.children = [...n]; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
  find(match) { return this.all(match)[0]; }
}
const doc = (ids = []) => {
  const els = Object.fromEntries(ids.map((id) => [id, new El('div')]));
  return { els, createElement: (t) => new El(t), getElementById: (id) => els[id] ?? null };
};
const flush = async () => { for (let i = 0; i < 6; i += 1) await new Promise((r) => setImmediate(r)); };

test('the page copies the server limits; what he gives is checked before anything is sent', () => {
  assert.equal(DRAFT_MAX, DRAFT_LIMITS.text);
  assert.equal(DRAFT_FILES, DRAFT_LIMITS.files);
  assert.deepEqual(draftInput({ text: '  My paragraph.  ' }), { text: 'My paragraph.' });
  assert.equal(draftInput({}).error, DRAFT_TEXT.needSomething);
  assert.equal(draftInput({ text: 'x', files: [{}] }).error, DRAFT_TEXT.bothGiven);
  assert.equal(draftInput({ files: Array.from({ length: 11 }, () => ({})) }).error, DRAFT_TEXT.tooMany);
  assert.equal(draftInput({ text: 'x'.repeat(DRAFT_MAX + 1) }).error, DRAFT_TEXT.tooLong);
  assert.equal(draftInput({ files: [{ name: 'a.pptx' }] }).files.length, 1);
  assert.equal(draftLine({ title: 'Draft 2', wordCount: 640, createdAt: '2026-11-29T10:00:00Z' }, new Date('2026-11-29T12:00:00Z')), 'Draft 2 · 640 words · Today');
  const parts = feedbackParts(FEEDBACK);
  assert.deepEqual([parts.heading, parts.items[0].title, parts.items[0].action], ['Feedback on draft 2', 'Judge how far it worked (AO3)', 'Try this: Add a judgement on success.']);
  assert.deepEqual(parts.close, ['“The Holderness coast is made of soft…” (close to a tutor reply)']);
});

test('the feedback card shows the strength, each point with its action, the other-topic idea and close matches', () => {
  const card = feedbackCard(doc(), FEEDBACK);
  const text = card.textContent;
  for (const bit of ["What's working", 'Precise evidence', 'What to work on', 'Judge how far it worked (AO3)', 'Try this:', 'The idea, shown on a different topic', 'Close to text the tutor wrote', 'Put them in your own words']) assert.ok(text.includes(bit), bit);
  const held = feedbackCard(doc(), { version: 1, items: [], message: 'That answer got too close…', pasteMatches: [] }).textContent;
  assert.ok(held.includes('too close') && !held.includes('What to work on'));
});

test('the chat card: pasted draft → saved → reviewed → feedback, with Submit a revised version', async () => {
  const calls = [];
  const api = {
    addDraft: async (taskId, body) => { calls.push(['add', taskId, body]); return { kind: 'ok', body: { draft: { id: 'draft_x', version: 2, state: 'ready' } } }; },
    reviewDraft: async (taskId, id) => { calls.push(['review', taskId, id]); return { kind: 'ok', body: { feedback: FEEDBACK } }; },
    checkSpelling: async (body) => { calls.push(['spelling', body]); return { kind: 'ok', body: { suggestions: [{ original: 'groines', suggestion: 'groynes', type: 'spelling', count: 2, context: 'two rock groines were' }], checked: 'all' } }; },
  };
  const reviewed = [];
  const cards = createChatCards({ doc: doc(), api, workerUrl: 'https://w.example', getToken: () => 't', onReviewed: (id) => reviewed.push(id) });
  const card = cards.addDraft('task_1');
  let li = cards.render(card);
  assert.ok(li.textContent.includes('Paste your draft') && li.textContent.includes('PowerPoint'));
  const area = li.find((e) => e.tagName === 'TEXTAREA');
  assert.equal(area.attributes.maxlength, String(DRAFT_MAX));
  const form = li.find((e) => e.tagName === 'FORM');
  await form.listeners.submit({ preventDefault() {} });
  assert.match(cards.render(card).textContent, /Paste your draft, or choose a file or photos, first/);
  area.value = 'At Mappleton two rock groynes were built in 1991.';
  area.listeners.input();
  await cards.render(card).find((e) => e.tagName === 'FORM').listeners.submit({ preventDefault() {} });
  assert.deepEqual(calls, [['add', 'task_1', { text: 'At Mappleton two rock groynes were built in 1991.' }], ['spelling', { taskId: 'task_1', draftId: 'draft_x' }], ['review', 'task_1', 'draft_x']], 'the spelling check runs beside the review (WP-118, B1)');
  const panel = cards.render(card).find((e) => e.tagName === 'DETAILS' && e.className.includes('spelling-panel'));
  assert.equal(panel.open, false, 'the panel starts closed');
  assert.match(panel.textContent, /Spelling and punctuation \(1\)[\s\S]*‘groynes’ instead of ‘groines’ \(2 times\)/);
  assert.deepEqual(reviewed, ['task_1']);
  li = cards.render(card);
  assert.ok(li.textContent.includes('Draft 2') && li.textContent.includes('Judge how far it worked') && li.textContent.includes(DRAFT_TEXT.revise));
  li.find((e) => e.attributes.id === `${card.key}-revise`).listeners.click();
  const next = cards.list().at(-1);
  assert.deepEqual([next.kind, next.revised, next.state], ['draft', true, 'form']);
  assert.match(cards.render(next).textContent, /Your revised version/);
});

test('the chat card waits while a file is read, and says so plainly when it could not be read', async () => {
  let reads = 0;
  const api = {
    addDraft: async () => ({ kind: 'ok', body: { draft: { id: 'draft_y', version: 1, state: 'reading' } } }),
    listDrafts: async () => ({ kind: 'ok', body: { drafts: [{ id: 'draft_y', state: (reads += 1) < 2 ? 'reading' : 'failed' }] } }),
    reviewDraft: async () => assert.fail('never reviewed'),
  };
  const cards = createChatCards({ doc: doc(), api, workerUrl: 'https://w.example', getToken: () => 't', sleep: async () => {} });
  const card = cards.addDraft('task_1');
  card.values.text = 'pasted, but the server says it is reading (as for files)';
  await cards.render(card).find((e) => e.tagName === 'FORM').listeners.submit({ preventDefault() {} });
  assert.equal(reads, 2);
  assert.equal(card.state, 'form');
  assert.match(cards.render(card).textContent, /couldn't be read\. Try photos of the pages, or paste it instead/);
});

test('the task panel lists each version newest first, with Get feedback or the feedback, and Submit a revised version', async () => {
  const d = doc(['task-panel-drafts', 'task-panel-drafts-label', 'task-panel-drafts-status', 'task-panel-drafts-body']);
  const reviewedIds = [];
  let reviewed = false;
  const api = {
    listDrafts: async () => ({ kind: 'ok', body: {
      drafts: [{ id: 'draft_a', version: 1, title: 'Draft 1', wordCount: 300, state: 'ready', createdAt: '2026-11-29T10:00:00Z' }, { id: 'draft_b', version: 2, title: 'Draft 2', wordCount: 410, state: 'reading', createdAt: '2026-11-29T11:00:00Z' }],
      feedback: reviewed ? [{ ...FEEDBACK, draftId: 'draft_a', version: 1 }] : [],
    } }),
    reviewDraft: async (taskId, id) => { reviewedIds.push(id); reviewed = true; return { kind: 'ok', body: { feedback: FEEDBACK } }; },
  };
  const added = [];
  const part = createTaskDrafts({ api, doc: d, onAdd: (id) => added.push(id), now: () => new Date('2026-11-29T12:00:00Z') });
  part.setTutor(true);
  part.show('task_1');
  await flush();
  const body = d.els['task-panel-drafts-body'];
  assert.equal(d.els['task-panel-drafts-label'].textContent, 'Your drafts for this task (2)');
  const lines = body.all((e) => e.className === 'draft-line').map((e) => e.textContent);
  assert.deepEqual(lines, ['Draft 2 · 410 words · Today', 'Draft 1 · 300 words · Today']);
  assert.ok(body.textContent.includes(DRAFT_TEXT.stateReading));
  body.find((e) => e.tagName === 'BUTTON' && e.textContent === DRAFT_TEXT.getFeedback).listeners.click();
  await flush();
  assert.deepEqual(reviewedIds, ['draft_a']);
  assert.ok(body.textContent.includes(DRAFT_TEXT.showFeedback) && body.textContent.includes('Judge how far it worked'));
  body.find((e) => e.tagName === 'BUTTON' && e.textContent === DRAFT_TEXT.revise).listeners.click();
  assert.deepEqual(added, ['task_1']);
});

test('the page has the drafts part and Add my draft; Add my draft opens a Review my work chat', () => {
  const html = read('web/index.html');
  for (const id of ['task-panel-drafts', 'task-panel-drafts-label', 'task-panel-drafts-status', 'task-panel-drafts-body']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /data-add="draft">Add my draft</);
  const app = read('web/chat-app.js');
  assert.match(app, /startConversation\(\{ route: "review", taskId \}\)/);
  assert.match(app, /else if \(what === "draft"\) startDraft\(taskContext\(\)\)/);
  assert.doesNotMatch(read('web/task-drafts.js') + read('web/shared/drafts.js'), /innerHTML|confirm\(/);
});

// ---------- the server: a draft sent as files ----------

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp117b-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => null, getAi: () => null, settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const task = (await call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess the success of coastal management along the Holderness coast.' })).body.task;
  return { dir, store, call, task, done: () => rm(dir, { recursive: true, force: true }) };
}

test('a draft from files: reading until every file is read, then its text joined in order; a failed file says so', async () => {
  const s = await setup();
  try {
    const ids = ['p20261129-page0001', 'p20261129-page0002'];
    const r = await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { files: ids });
    assert.equal(r.status, 201);
    assert.deepEqual([r.body.draft.state, r.body.draft.files, r.body.draft.wordCount], ['reading', 2, null]);
    const up = (clientId, extra) => s.store.put(`uploads/${uploadIdFor(clientId)}.json`, { id: uploadIdFor(clientId), contentKind: 'own', ...extra });
    await up(ids[0], { status: 'done', extractedText: { value: 'At Mappleton two rock groynes were built.', author: 'learner' } });
    assert.equal((await s.call('GET', `/api/tasks/${s.task.id}/drafts`)).body.drafts[0].state, 'reading');
    assert.equal((await s.call('POST', `/api/tasks/${s.task.id}/drafts/${r.body.draft.id}/review`)).status, 409);
    await up(ids[1], { status: 'done', extractedText: { value: 'The beach got wider.', author: 'learner' } });
    const list = (await s.call('GET', `/api/tasks/${s.task.id}/drafts`)).body.drafts;
    assert.deepEqual([list[0].state, list[0].wordCount], ['ready', 11]);
    const saved = await s.store.read(draftPath(s.task.id, r.body.draft.id));
    assert.deepEqual(saved.text, { value: 'At Mappleton two rock groynes were built.\n\nThe beach got wider.', author: 'learner' });
    assert.ok(!('state' in saved), 'the state is worked out, never stored');
    assert.ok(!JSON.stringify(s.store.events).includes('Mappleton'));
    // a brief sent by mistake, or a file that failed, can't become a draft
    const bad = await settleDraft(s.store, { taskId: s.task.id, id: 'draft_z', uploadIds: [uploadIdFor('p20261129-brief001')] });
    assert.equal(bad.state, 'reading');
    await s.store.put(`uploads/${uploadIdFor('p20261129-brief001')}.json`, { id: uploadIdFor('p20261129-brief001'), contentKind: 'brief', status: 'done' });
    assert.deepEqual([(await settleDraft(s.store, { taskId: s.task.id, id: 'draft_z', uploadIds: [uploadIdFor('p20261129-brief001')] })).state], ['failed']);
    for (const files of [[], ['bad id!'], Array.from({ length: 11 }, (_, i) => `p20261129-many${String(i).padStart(4, '0')}`)]) {
      assert.equal((await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { files })).status, 400);
    }
  } finally { await s.done(); }
});

// ---------- WP-163 (A-040 §2) ----------

test('his text is cut into plain and marked pieces; bad or overlapping marks are skipped', () => {
  const text = 'The groynes trapped sand and the beach got wider.';
  assert.deepEqual(markedPieces(text, [{ n: 2, start: 4, end: 11 }, { n: 1, start: 8, end: 20 }, { n: 3, start: 29, end: 48 }]),
    [{ text: 'The ' }, { text: 'groynes', n: 2 }, { text: ' trapped sand and ' }, { text: 'the beach got wider', n: 3 }, { text: '.' }]);
  assert.deepEqual(markedPieces(text, [{ n: 1, start: 40, end: 99 }]), [{ text }], 'a mark past the end is skipped');
  assert.deepEqual(markedPieces('', []), [{ text: '' }]);
  assert.deepEqual(markedPieces(text, [{ n: 1, start: 4, end: 11 }, { n: 2, start: 8, end: 20 }]).filter((p) => p.n).map((p) => p.n), [1]);
});

test('the feedback card lists several strengths, and pins each improvement to his words, both ways', async () => {
  const d = doc();
  const calls = [];
  const state = {};
  let redraws = 0;
  const api = { call: async (p) => { calls.push(p); return p.endsWith('/marked') ? { kind: 'ok', body: { text: 'The groynes trapped sand.', marks: [{ n: 1, itemId: 'fi_1', start: 4, end: 11 }] } } : { kind: 'ok', body: { file: { filename: 'x.docx', contentType: 'x', base64: '' } } }; } };
  const pinned = pinnedFor({ api, doc: d, taskId: 'task_1', draftId: 'draft_x', id: 'p', state, redraw: () => { redraws += 1; } });
  const fb = { ...FEEDBACK, strength: undefined, strengths: ['Precise evidence.', 'A clear order.'], items: [...FEEDBACK.items, { id: 'fi_2', title: 'Weigh the costs', detail: 'd', action: 'a' }] };
  let card = feedbackCard(d, fb, { id: 'p-fb', pinned });
  assert.equal(card.find((e) => e.className === 'feedback-strengths').children.length, 2);
  const show = card.all((e) => e.tagName === 'BUTTON' && e.textContent === DRAFT_TEXT.showInDraft);
  assert.equal(show.length, 2);
  assert.equal(card.find((e) => e.tagName === 'DETAILS').find((e) => e.tagName === 'SUMMARY').textContent, DRAFT_TEXT.showMarked);
  await show[0].listeners.click();
  assert.deepEqual(calls, ['api/tasks/task_1/drafts/draft_x/marked']);
  assert.ok(state.open && state.result && redraws >= 2);
  card = feedbackCard(d, fb, { id: 'p-fb', pinned });
  const mark = card.find((e) => e.tagName === 'MARK');
  assert.deepEqual([mark.textContent, mark.attributes.id], ['groynes', 'p-m1']);
  const num = card.find((e) => e.tagName === 'A');
  assert.deepEqual([num.textContent, num.attributes.href, num.attributes['aria-label']], ['1', '#p-i1', 'Improvement 1: Judge how far it worked (AO3)']);
  assert.equal(card.find((e) => e.tagName === 'LI' && e.attributes.id === 'p-i1').attributes.tabindex, '-1');
  assert.ok(card.textContent.includes(DRAFT_TEXT.notPlaced), 'the second has no marker, and says so');
  assert.equal(card.find((e) => e.className === 'draft-marked').children.filter((e) => e.tagName !== 'A').map((e) => e.textContent).join(''), 'The groynes trapped sand.', 'his words, unchanged');
  const held = feedbackCard(d, { version: 1, items: [], message: 'Held back.' }, { pinned });
  assert.ok(!held.find((e) => e.tagName === 'DETAILS'), 'no draft fold without improvements');
});

// ---------- WP-164 (A-040 §3) ----------

test('the feedback shows the count against the limit and, first, what happened to the earlier improvements', () => {
  assert.equal(draftLine({ title: 'Draft 3', wordCount: 1180, wordLimit: 1000, createdAt: '2026-11-29T10:00:00Z' }, new Date('2026-11-29T12:00:00Z')), 'Draft 3 · 1,180 words (limit 1,000) · Today');
  const fb = { ...FEEDBACK, version: 3, wordCount: 1180, wordLimit: 1000, wordNote: { kind: 'over', text: "You're 180 words over your limit of 1,000." },
    since: { fromVersion: 1, verdicts: [{ n: 1, title: 'Judge how far it worked', verdict: 'addressed', why: 'You now judge it.' }, { n: 2, title: 'Weigh the costs', verdict: 'not-yet', why: '' }, { n: 3, title: 'Bad', verdict: 'maybe', why: '' }], changes: 'You tightened the conclusion.' } };
  const parts = feedbackParts(fb);
  assert.deepEqual(parts.since.verdicts.map((v) => [v.label, v.title]), [['Addressed', 'Judge how far it worked'], ['Not yet', 'Weigh the costs']]);
  const card = feedbackCard(doc(), fb);
  const text = card.textContent;
  for (const bit of ['1,180 words (limit 1,000)', "You're 180 words over", 'Since your last draft (draft 1)', 'Addressed Judge how far it worked', 'You now judge it.', 'Not yet Weigh the costs', 'What changed', 'You tightened the conclusion.']) assert.ok(text.includes(bit), bit);
  assert.ok(text.indexOf('Since your last draft') < text.indexOf("What's working"), 'the verdicts come first');
  assert.ok(!feedbackCard(doc(), FEEDBACK).textContent.includes('Since your last draft'));
});

// ---------- WP-165 (A-040 §4) ----------

test("I don't agree: once per point, his reason sent, the outcome shown; level 3 shows the helplines", async () => {
  assert.equal(REASON_MAX, DRAFT_LIMITS.reason);
  assert.equal(DRAFT_TEXT.yourCall, "Your call. It's worth asking your teacher too.");
  const d = doc();
  const calls = [];
  let answer = { kind: 'ok', body: { feedback: { ...FEEDBACK, items: [{ ...FEEDBACK.items[0], challenge: { outcome: 'kept', reason: 'It is fine.', reply: 'The question asks how far it worked.' } }] }, disclosure: null } };
  const api = { challengeItem: async (...a) => { calls.push(a); return answer; } };
  let fb = FEEDBACK;
  const state = {};
  const ch = challengeFor({ api, doc: d, taskId: 'task_1', feedbackId: 'feedback_x', id: 'c', state, onFeedback: (v) => { fb = v; } });
  let card = feedbackCard(d, fb, { challenge: ch });
  const link = card.find((e) => e.tagName === 'BUTTON' && e.textContent === DRAFT_TEXT.disagree);
  link.listeners.click();
  card = feedbackCard(d, fb, { challenge: ch });
  const form = card.find((e) => e.tagName === 'FORM');
  assert.ok(form.textContent.includes('What makes you think so?'));
  const area = form.find((e) => e.tagName === 'TEXTAREA');
  assert.deepEqual([area.attributes.id, area.attributes.maxlength], ['c-r1', '1000']);
  await form.listeners.submit({ preventDefault() {} });
  assert.equal(state.error, DRAFT_TEXT.disagreeNeed);
  area.value = 'It is fine.';
  area.listeners.input();
  await form.listeners.submit({ preventDefault() {} });
  assert.deepEqual(calls, [['task_1', 'feedback_x', { itemId: 'fi_1', reason: 'It is fine.' }]]);
  card = feedbackCard(d, fb, { challenge: ch });
  const text = card.textContent;
  for (const bit of ['You questioned this', 'You said: “It is fine.”', 'The question asks how far it worked.', DRAFT_TEXT.yourCall]) assert.ok(text.includes(bit), bit);
  assert.ok(!card.find((e) => e.tagName === 'BUTTON' && e.textContent === DRAFT_TEXT.disagree), 'once per point');
  // withdrawn: labelled, struck through
  const w = feedbackCard(d, { ...FEEDBACK, items: [{ ...FEEDBACK.items[0], challenge: { outcome: 'withdrawn', reason: 'r', reply: 'Fair point.' } }] }, { challenge: ch });
  assert.ok(w.textContent.includes('Withdrawn') && w.find((e) => e.tagName === 'LI').className === 'is-withdrawn');
  // level 3: the reply once, with the helplines; the point stays open
  answer = { kind: 'ok', body: { feedback: FEEDBACK, disclosure: { reply: 'Please tell a trusted adult now.', wellbeingLevel: 3 } } };
  fb = FEEDBACK;
  ch.start('fi_1', 1);
  state.text = 'something personal';
  await ch.send('fi_1');
  card = feedbackCard(d, fb, { challenge: ch });
  assert.ok(card.textContent.includes('Please tell a trusted adult now.') && card.textContent.includes('Childline'));
  assert.ok(card.find((e) => e.tagName === 'BUTTON' && e.textContent === DRAFT_TEXT.disagree), 'still open');
  // without a controller (older feedback), no link
  assert.ok(!feedbackCard(d, FEEDBACK).find((e) => e.tagName === 'BUTTON' && e.textContent === DRAFT_TEXT.disagree));
});
