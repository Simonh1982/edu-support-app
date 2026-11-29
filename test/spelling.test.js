// WP-118 (§9.3, A-001; owner's choices A1, B1, C1, D1): Check my spelling. Code keeps only word- or
// phrase-level suggestions in UK spelling, leaves the task's names alone, groups repeats, and stores
// nothing but an AI turn with no text. Real public examples only (the Holderness coast).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { filterSpelling, keepWords, chunks, SPELLING_LIMITS, SPELLING_SYSTEM } from '../server/domain/spelling.js';
import { SPELL_MAX, SPELL_TEXT, suggestionLine } from '../web/shared/spelling.js';
import { createSpellCheck } from '../web/spelling.js';
import { noteForm } from '../web/notebook-parts.js';
import { buildJobPrompt } from '../evals/run.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const TEXT = 'At Mapleton two rock groines were built in 1991. The groines trapped sand so the beach got wider. '
  + 'Its clear that the scheme had alot of effects, however the cliffs further south eroded faster. This shows the scheme was a sucess.';

test('the code filter: small fixes only, UK spelling, names left alone, repeats grouped with their surroundings', () => {
  const items = [
    { original: 'groines', suggestion: 'groynes', type: 'spelling' },
    { original: 'Its', suggestion: "It's", type: 'punctuation' },
    { original: 'alot', suggestion: 'a lot', type: 'spelling' },
    { original: 'however the', suggestion: 'however, the', type: 'punctuation' },
    { original: 'sucess', suggestion: 'success', type: 'spelling' },
    { original: 'Mapleton', suggestion: 'Mappleton', type: 'spelling' },
    { original: 'sucess', suggestion: 'success', type: 'spelling' },
    { original: 'This shows the scheme was a sucess.', suggestion: 'Overall, the evidence suggests the scheme largely succeeded.', type: 'grammar' },
    { original: 'eroded faster', suggestion: 'eroded more quickly than before', type: 'grammar' },
    { original: 'scheme', suggestion: 'program', type: 'spelling' },
    { original: 'colour', suggestion: 'color', type: 'spelling' },
    { original: 'not in the text', suggestion: 'not here', type: 'spelling' },
    { original: 'wider', suggestion: 'wider' },
    'junk',
  ];
  const out = filterSpelling(items, TEXT, keepWords({ title: 'Holderness coast essay', anchors: [{ type: 'location', text: { value: 'Mapleton, Holderness' } }] }));
  assert.deepEqual(out.map((s) => [s.original, s.suggestion, s.type, s.count]), [
    ['groines', 'groynes', 'spelling', 2],
    ['Its', "It's", 'punctuation', 1],
    ['alot', 'a lot', 'spelling', 1],
    ['however the', 'however, the', 'punctuation', 1],
    ['sucess', 'success', 'spelling', 1],
  ]);
  assert.equal(out[0].context, 'At Mapleton two rock groines were built in 1991. The groines…');
  assert.equal(suggestionLine(out[0]), '‘groynes’ instead of ‘groines’ (2 times)');
  assert.ok(!out.some((s) => s.original === 'Mapleton'), 'a name from the task is left alone (D1)');
  // live check (29 Nov): his main point is kept on the task as a thesis anchor; it is his writing, never a name to keep
  const sentence = 'The groines at Mappleton trapped sand, but its clear the cliffs at Cowden eroded faster then before.';
  const task = { title: 'Coastal management along the Holderness coast', anchors: [
    { type: 'question', text: { value: 'Assess the success of coastal management.' } }, { type: 'location', text: { value: 'Holderness coast' } },
    { type: 'thesis', text: { value: sentence } }] };
  assert.deepEqual(keepWords(task), ['Holderness coast', 'Coastal management along the Holderness coast']);
  const found = filterSpelling([
    { original: 'groines', suggestion: 'groynes' }, { original: 'its', suggestion: "it's" }, { original: 'then', suggestion: 'than' },
    { original: 'Cowden', suggestion: 'Cowdon' }, { original: 'coast', suggestion: 'coasts' },
  ], `${sentence} The coast is visits.`, keepWords(task));
  assert.deepEqual(found.map((x) => x.suggestion), ['groynes', "it's", 'than'], 'whole words: "its" is not hidden by "visits"; title words and mid-sentence names are kept');
  assert.deepEqual(filterSpelling([{ original: 'Its', suggestion: "It's" }], 'Its clear.', []).length, 1, 'a capital at the start of a sentence is still checked');
  assert.equal(buildJobPrompt({ role: 'spelling', instruction: 'x', turns: ['recieve <it>'] }), '<learner_writing>recieve ‹it›</learner_writing>', 'evals use the app\'s own spelling prompt');
  for (const rule of ['at most three words', 'never rewrite, reorder or restructure', 'UK spellings', '<keep_words>']) assert.ok(SPELLING_SYSTEM.includes(rule), rule);
});

test('long writing is checked in paragraph-sized parts, within the limits', () => {
  const para = 'word '.repeat(1000).trim();
  const parts = chunks([para, para, para].join('\n\n'));
  assert.ok(parts.length >= 2 && parts.every((p) => p.length <= SPELLING_LIMITS.chunk));
  assert.equal(parts.join('').replace(/\s+/g, ''), [para, para, para].join('').replace(/\s+/g, ''));
  assert.ok(chunks('x'.repeat(SPELLING_LIMITS.chunk * 20)).length <= SPELLING_LIMITS.chunks);
});

async function setup(reply = () => JSON.stringify({ items: [{ original: 'groines', suggestion: 'groynes', type: 'spelling' }] })) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp118-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const prompts = [];
  const ai = createMockAi({ replies: { [MODELS.spelling]: ({ system, prompt }) => { prompts.push({ system, prompt }); return reply(prompts.length); } } });
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => null,
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const task = (await call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess the success of coastal management along the Holderness coast.', anchors: [{ type: 'location', text: 'Mappleton' }] })).body.task;
  const files = async () => {
    const out = [];
    const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) await walk(p); else out.push(await readFile(p, 'utf8')); } };
    await walk(dir);
    return out.join('\n');
  };
  return { store, call, task, prompts, files, done: () => rm(dir, { recursive: true, force: true }) };
}

test('the route: his text (or a saved draft) in tags, the task names to keep, results returned and never stored', async () => {
  const s = await setup();
  try {
    const eventsBefore = s.store.events.length;
    const r = await s.call('POST', '/api/spelling', { text: TEXT, taskId: s.task.id });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.suggestions.map((x) => [x.original, x.count]), [['groines', 2]]);
    assert.equal(r.body.checked, 'all');
    assert.match(s.prompts[0].prompt, /^<keep_words>Mappleton; Holderness coast essay<\/keep_words>\n<learner_writing>At Mapleton/);
    const saved = await s.files();
    assert.ok(!saved.includes('groines') && !saved.includes('groynes'), 'neither his writing nor the suggestions are stored');
    assert.match(saved, /"feature":"spelling"/);
    assert.equal(s.store.events.length, eventsBefore, 'no event');
    const draft = (await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: TEXT })).body.draft;
    const d = await s.call('POST', '/api/spelling', { taskId: s.task.id, draftId: draft.id });
    assert.equal(d.body.suggestions[0].suggestion, 'groynes');
    assert.ok(s.prompts[1].prompt.includes('At Mapleton two rock groines'));
    assert.equal((await s.call('POST', '/api/spelling', { text: '   ' })).status, 400);
    assert.equal((await s.call('POST', '/api/spelling', { text: 'x'.repeat(SPELLING_LIMITS.text + 1) })).status, 400);
    assert.equal((await s.call('POST', '/api/spelling', { text: TEXT, extra: 1 })).status, 400);
    assert.equal((await s.call('POST', '/api/spelling', { draftId: draft.id })).status, 400);
  } finally { await s.done(); }
  const broken = await setup(() => 'not json');
  try {
    assert.equal((await broken.call('POST', '/api/spelling', { text: TEXT })).status, 502);
  } finally { await broken.done(); }
});

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, dataset: {}, listeners: {}, value: '', ownText: '', open: false, disabled: false }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  set className(v) { this.attributes.class = v; }
  get className() { return this.attributes.class ?? ''; }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  append(...n) { this.children.push(...n); }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  find(match) { for (const c of this.children) { if (match(c)) return c; const f = c.find(match); if (f) return f; } return null; }
}
const doc = { createElement: (t) => new El(t) };

test('on the page: Check my spelling, then each suggestion with its surroundings and Copy; the note form has it', async () => {
  assert.equal(SPELL_MAX, SPELLING_LIMITS.text);
  const bodies = [];
  const copied = [];
  const check = createSpellCheck({
    api: { checkSpelling: async (b) => { bodies.push(b); return { kind: 'ok', body: { suggestions: [{ original: 'alot', suggestion: 'a lot', type: 'spelling', count: 1, context: 'had alot of effects' }], checked: 'part' } }; } },
    copy: async (t) => copied.push(t),
  });
  let box = check.render(doc, 'k', { body: () => ({ text: 'It had alot of effects.' }) });
  assert.equal(box.textContent, SPELL_TEXT.button);
  await box.find((e) => e.tagName === 'BUTTON').listeners.click();
  assert.deepEqual(bodies, [{ text: 'It had alot of effects.' }]);
  box = check.render(doc, 'k', {});
  for (const bit of ['Check again', 'Suggestions only', 'Spelling: ‘a lot’ instead of ‘alot’', 'had alot of effects', 'Copy', SPELL_TEXT.part]) assert.ok(box.textContent.includes(bit), bit);
  await box.find((e) => e.attributes.id === 'k-copy-0').listeners.click();
  assert.deepEqual(copied, ['a lot']);
  assert.ok(check.render(doc, 'k', {}).textContent.includes(SPELL_TEXT.copied));
  const empty = createSpellCheck({ api: { checkSpelling: async () => assert.fail('nothing sent') } });
  await empty.run({ text: '  ' });
  assert.equal(empty.state.message, SPELL_TEXT.needText);
  const form = noteForm(doc, { key: 'n', form: { text: 'My note', taskId: 'task_1' }, spell: check });
  assert.ok(form.find((e) => e.className === 'spelling-check'), 'the note form has Check my spelling');
  assert.equal(noteForm(doc, { key: 'n', form: {} }).find((e) => e.className === 'spelling-check'), null);
});
