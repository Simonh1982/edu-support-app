// WP-154 (A-027 §8, A-032): flashcards. The tutor's cards from the reviewed quiz banks; his own cards,
// typed or from a notebook note; Got it / Not yet and when a card comes back; edits marked as his;
// Delete (his own goes, a tutor's is hidden). Invented records with real public curriculum topics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent, newRecord } from '../server/storage/records.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { clearBankCache } from '../server/domain/banks.js';
import {
  FLASH_INTERVALS, FLASH_SESSION, cardFromQuestion, schedule, listFlashcards, listFlashcardSet, reviewFlashcard,
} from '../server/domain/flashcards.js';
import { DELETE_TYPES } from '../server/domain/deletion.js';
import { createFlashcardsPage, authorLabel, whenText, FLASH_TEXT } from '../web/flashcards.js';
import { DELETE_TEXT } from '../web/delete.js';
import { ukDate } from '../server/alerts.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const rec = (extra) => ({ createdAt: '2026-11-01T10:00:00+00:00', updatedAt: '2026-11-01T10:00:00+00:00', createdBy: 'system', schemaVersion: 1, author: 'source', ...extra });
const NOW = new Date('2026-12-06T12:00:00Z');
const BANK = {
  schemaVersion: 1, qualificationId: 'geo', unitId: 'geo-2b',
  topics: [{ topicId: 'geo-2b-5', questions: [
    { id: 'geo-2b-5-q01', type: 'mcq', prompt: 'Which landform joins an island to the mainland?', options: ['A spit', 'A tombolo', 'A bar', 'A stack'], answer: 1, marks: 1, explanation: 'A tombolo is a ridge of sediment joining an island to the mainland.' },
    { id: 'geo-2b-5-q02', type: 'true-false', prompt: 'Longshore drift moves sediment along a coast.', answer: true, marks: 1, explanation: 'Waves at an angle move sediment along the coast.' },
    { id: 'geo-2b-5-q03', type: 'calculation', prompt: 'A cliff retreats 7.2 m in 4 years. Mean rate?', answer: { value: 1.8, tolerance: 0.05, unit: 'm per year' }, working: '7.2 ÷ 4', marks: 1, explanation: 'Divide distance by time.' },
    { id: 'geo-2b-5-q04', type: 'recall', prompt: 'Explain how a spit forms.', markingPoints: ['Longshore drift moves sediment', 'Deposition where the coast changes direction'], marks: 2, explanation: 'Two linked steps.' },
    { id: 'geo-2b-5-q05', type: 'apply', prompt: 'Suggest how to protect a spit.', markingPoints: ['A method', 'Its effect'], marks: 2, explanation: 'Name a method and its effect.' },
  ] }],
};

async function setup() {
  clearBankCache();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp154-'));
  const q = path.join(dir, 'curriculum', 'geo');
  await mkdir(path.join(q, 'question-bank'), { recursive: true });
  await writeFile(path.join(q, 'qualification.json'), JSON.stringify(rec({ id: 'geo', title: 'Pearson Edexcel A level Geography', structure: { mandatoryUnits: ['geo-1', 'geo-2b'], optionalUnits: [] }, selectedUnits: ['geo-1', 'geo-2b'], optionalChoiceComplete: true })));
  await writeFile(path.join(q, 'units.json'), JSON.stringify([rec({ id: 'geo-1', qualificationId: 'geo', code: 'Topic 1', title: 'Tectonic Processes and Hazards' }), rec({ id: 'geo-2b', qualificationId: 'geo', code: 'Topic 2B', title: 'Coastal Landscapes and Change' })]));
  await writeFile(path.join(q, 'topics.json'), JSON.stringify([
    rec({ id: 'geo-2b-5', qualificationId: 'geo', unitId: 'geo-2b', title: 'Sediment transport and deposition' }),
    rec({ id: 'geo-1-5', qualificationId: 'geo', unitId: 'geo-1', title: 'Tectonic hazard profiles' }),
  ]));
  await writeFile(path.join(q, 'question-bank', 'geo-2b.json'), JSON.stringify(BANK));
  await mkdir(path.join(dir, 'profile'), { recursive: true });
  await writeFile(path.join(dir, 'profile', 'subjects.json'), JSON.stringify({ subjects: [{ qualificationId: 'geo', label: 'Geography' }] }));
  const { loadCurriculum } = await import('../server/curriculum.js');
  const curriculum = await loadCurriculum({ dir });
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async remove(rel) { await rm(path.join(dir, rel), { force: true }); },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const call = (method, url, body, role = 'learner') => handleApi({
    match: matchApiRoute(method, url.split('?')[0]), pass: { role }, store, body, query: new URLSearchParams(url.split('?')[1] ?? ''),
    getCurriculum: () => curriculum, getAi: () => null, settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const files = async () => (await readdir(path.join(dir, 'flashcards')).catch(() => [])).length;
  return { dir, store, call, curriculum, files, ctx: { curriculum, now: NOW }, done: () => rm(dir, { recursive: true, force: true }) };
}

test('tutor\'s cards come from the bank: one clear answer and the explanation; "apply" questions are left out', () => {
  const [mcq, tf, calc, recall, apply] = BANK.topics[0].questions;
  assert.deepEqual(cardFromQuestion(mcq), { front: 'Which landform joins an island to the mainland?', back: 'A tombolo\n\nA tombolo is a ridge of sediment joining an island to the mainland.' });
  assert.equal(cardFromQuestion(tf).front, 'True or false? Longshore drift moves sediment along a coast.');
  assert.match(cardFromQuestion(tf).back, /^True\./);
  assert.match(cardFromQuestion(calc).back, /^7\.2 ÷ 4 → 1\.8 m per year/);
  assert.match(cardFromQuestion(recall).back, /^• Longshore drift moves sediment\n• Deposition/);
  assert.equal(cardFromQuestion(apply), null);
});

test('when a card comes back: Not yet the next day; each Got it in a row 1, 3, 7, 14, then 30 days', () => {
  assert.deepEqual(FLASH_INTERVALS, [1, 3, 7, 14, 30]);
  assert.equal(FLASH_SESSION, 20);
  const h = (...results) => results.map((result, i) => ({ at: `2026-12-0${i + 1}T10:00:00+00:00`, result }));
  assert.deepEqual(schedule([]), { streak: 0, last: null, due: null, isNew: true });
  assert.equal(schedule(h('not-yet')).due, '2026-12-02');
  assert.equal(schedule(h('got')).due, '2026-12-02');
  assert.equal(schedule(h('got', 'got')).due, '2026-12-05');
  assert.equal(schedule(h('got', 'got', 'got')).due, '2026-12-10');
  assert.equal(schedule(h('got', 'got', 'got', 'got')).due, '2026-12-18');
  assert.equal(schedule(h('got', 'got', 'got', 'got', 'got', 'got')).due, '2027-01-05', '30 days from the fifth Got it on');
  assert.equal(schedule(h('got', 'got', 'not-yet')).due, '2026-12-04', 'a Not yet starts again');
});

test('his cards and the tutor\'s, end to end: add, from a note, a session, Got it / Not yet, edit, delete', async () => {
  const s = await setup();
  try {
    let list = (await s.call('GET', '/api/flashcards?topicId=geo-2b-5')).body;
    assert.equal(list.topic.title, 'Sediment transport and deposition');
    assert.equal(list.cards.length, 4, 'four tutor\'s cards; the "apply" question is left out');
    assert.ok(list.cards.every((c) => c.kind === 'tutor' && c.isNew && c.id.startsWith('bank-')));
    assert.equal(await s.files(), 0, 'nothing is stored until he uses a card');

    // his own card, then one from a note
    const own = await s.call('POST', '/api/flashcards', { topicId: 'geo-2b-5', front: 'What is a tombolo?', back: 'A ridge of sand or shingle joining an island to the mainland, e.g. Chesil Beach.' });
    assert.equal(own.status, 201);
    assert.equal(own.body.card.kind, 'own');
    const note = newRecord('note', { type: 'note', title: 'Spits', text: { value: 'Spurn Head grows by longshore drift.', author: 'learner' }, topicIds: ['geo-2b-5'] }, { createdBy: 'learner', now: NOW });
    await s.store.put(`notebook/${note.id}.json`, note);
    const fromNote = await s.call('POST', '/api/flashcards', { topicId: 'geo-2b-5', front: 'How does Spurn Head grow?', back: note.text.value, noteId: note.id });
    assert.equal(fromNote.body.card.fromNote, true);
    assert.equal((await s.call('POST', '/api/flashcards', { topicId: 'geo-2b-5', front: 'x', back: 'y', noteId: 'note_missing_1' })).status, 404);
    assert.equal((await s.call('POST', '/api/flashcards', { topicId: 'geo-2b-5', front: 'x'.repeat(301), back: 'y' })).status, 400, 'front up to 300');
    assert.equal((await s.call('POST', '/api/flashcards', { topicId: 'geo-2b-5', front: 'x', back: 'y'.repeat(1001) })).status, 400, 'back up to 1,000');
    assert.equal((await s.call('POST', '/api/flashcards', { topicId: 'not-a-topic', front: 'x', back: 'y' })).status, 400);

    list = (await s.call('GET', '/api/flashcards?topicId=geo-2b-5')).body;
    assert.equal(list.cards.length, 6);
    assert.deepEqual(list.counts, { due: 0, new: 6, later: 0 });
    assert.deepEqual(list.session.slice(0, 2), [own.body.card.id, fromNote.body.card.id], 'his own new cards first');

    // marking a tutor's card makes its record
    const tutorId = list.cards.find((c) => c.kind === 'tutor').id;
    const marked = await s.call('POST', `/api/flashcards/${tutorId}/review`, { result: 'not-yet' });
    assert.equal(marked.status, 200);
    assert.ok(!marked.body.card.id.startsWith('bank-'), 'now a record of its own');
    assert.equal(marked.body.card.nextDate, ukDate(new Date(Date.now() + 86_400_000)), 'not yet: tomorrow (the route uses the real clock)');
    assert.equal((await s.call('POST', `/api/flashcards/${tutorId}/review`, { result: 'maybe' })).status, 400);
    await reviewFlashcard(s.store, own.body.card.id, { result: 'got' }, s.ctx);
    list = await listFlashcards(s.store, 'geo-2b-5', { ...s.ctx, now: new Date(`${marked.body.card.nextDate}T09:00:00Z`) });
    assert.deepEqual(list.counts, { due: 2, new: 4, later: 0 }, 'both due the next day');
    assert.equal(list.cards.filter((c) => c.id === marked.body.card.id).length, 1, 'no duplicate of the bank card');

    // editing a tutor's card marks it as his
    const edited = await s.call('PATCH', `/api/flashcards/${marked.body.card.id}`, { back: 'A tombolo: a ridge joining an island to the land.' });
    assert.equal(edited.body.card.edited, true);
    assert.equal(edited.body.card.backAuthor, 'learner');
    assert.equal(edited.body.card.frontAuthor, 'ai');

    // Delete: his own card goes; a tutor's card is hidden
    assert.ok(DELETE_TYPES.includes('flashcard'));
    assert.equal((await s.call('POST', '/api/delete', { type: 'flashcard', id: own.body.card.id })).status, 200);
    const hideId = list.cards.find((c) => c.id.startsWith('bank-')).id;
    assert.equal((await s.call('POST', '/api/delete', { type: 'flashcard', id: hideId })).status, 200);
    list = (await s.call('GET', '/api/flashcards?topicId=geo-2b-5')).body;
    assert.equal(list.cards.length, 4);
    assert.ok(!list.cards.some((c) => c.id === own.body.card.id || c.id === hideId));

    // card text never goes into events
    assert.ok(!JSON.stringify(s.store.events).includes('tombolo'));
    // learner only
    assert.equal((await s.call('GET', '/api/flashcards?topicId=geo-2b-5', null, 'parent')).status, 403);
    const topics = (await s.call('GET', '/api/flashcards/topics')).body.topics;
    assert.deepEqual(topics.map((t) => t.group), ['Geography · Topic 2B: Coastal Landscapes and Change', 'Geography · Topic 1: Tectonic Processes and Hazards']);
  } finally { await s.done(); }
});

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, listeners: {}, value: '', ownText: '', disabled: false, className: '' }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  append(...n) { this.children.push(...n); }
  replaceChildren(...n) { this.children = [...n]; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
}
const doc = { createElement: (t) => new El(t) };
const buttons = (el) => el.all((e) => e.tagName === 'BUTTON');
const press = (el, text) => buttons(el).find((b) => b.textContent === text).listeners.click();
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };

test('WP-160 (owner\'s choice 1A): one session across a whole unit or subject, by the same rules', async () => {
  const s = await setup();
  try {
    // a card of his own on a topic in another unit, already due
    const own = await s.call('POST', '/api/flashcards', { topicId: 'geo-1-5', front: 'What is the Hazard Management Cycle?', back: 'Response, recovery, mitigation and preparedness.' });
    await reviewFlashcard(s.store, own.body.card.id, { result: 'not-yet' }, { ...s.ctx, now: new Date('2026-12-01T12:00:00Z') });
    let set = (await s.call('GET', '/api/flashcards?unitId=geo-2b')).body;
    assert.deepEqual(set.set, { scope: 'unit', id: 'geo-2b', title: 'Topic 2B: Coastal Landscapes and Change' });
    assert.equal(set.cards.length, 4);
    assert.ok(set.cards.every((c) => c.topicTitle === 'Sediment transport and deposition'), 'each card says its topic');
    set = await listFlashcardSet(s.store, 'subject', 'geo', s.ctx);
    assert.equal(set.set.title, 'Geography', 'his subject label');
    assert.equal(set.session[0], own.body.card.id, 'due cards first');
    assert.deepEqual(set.counts, { due: 1, new: 4, later: 0 });
    assert.equal(set.session.length, 5);
    assert.ok(set.session.length <= FLASH_SESSION);
    assert.equal((await s.call('GET', '/api/flashcards?unitId=nope')).status, 404);
    assert.equal((await s.call('GET', '/api/flashcards?qualId=bad id')).status, 400);
    // new cards are taken from each topic in turn
    assert.ok(read('server/domain/flashcards.js').includes('for (const list of freshByTopic) if (i < list.length) fresh.push(list[i]);'));
  } finally { await s.done(); }
});

test('WP-160: the flashcards screen for a whole unit: no adding or listing, each card says its topic', async () => {
  const api = {
    listFlashcardSet: async (scope, id) => ({ kind: 'ok', body: { set: { scope, id, title: 'Topic 2B: Coastal Landscapes and Change' }, cards: [{ id: 'bank-q1', kind: 'tutor', front: 'F', back: 'B', isNew: true, topicTitle: 'Sediment transport' }], session: ['bank-q1'], counts: { due: 0, new: 1, later: 0 } } }),
    reviewFlashcard: async (id) => ({ kind: 'ok', body: { card: { id: 'fc_9' } } }),
  };
  const page = createFlashcardsPage({ api, doc, onExit: () => {} });
  await page.open({ scope: 'unit', id: 'geo-2b' });
  const el = page.element;
  assert.match(el.textContent, /Flashcards: Topic 2B: Coastal Landscapes and Change/);
  assert.ok(!el.all((e) => e.tagName === 'BUTTON').some((b) => b.textContent === FLASH_TEXT.add || b.textContent === FLASH_TEXT.all));
  press(el, FLASH_TEXT.start(1));
  assert.match(el.textContent, /Card 1 of 1 · Sediment transport · Tutor's card/);
  press(el, FLASH_TEXT.show);
  press(el, FLASH_TEXT.got);
  await flush();
  assert.match(el.textContent, /Done: 1 got it, 0 not yet\./);
  assert.ok(!el.all((e) => e.tagName === 'BUTTON').some((b) => b.textContent === FLASH_TEXT.all));
});

test('the flashcards screen: start, show the answer, Got it / Not yet (Not yet once more), done', async () => {
  const card = (id, kind, extra = {}) => ({ id, kind, front: `Front ${id}`, back: `Back ${id}`, isNew: true, due: false, nextDate: null, edited: false, fromNote: false, ...extra });
  const reviews = [];
  const api = {
    listFlashcards: async () => ({ kind: 'ok', body: { topic: { id: 'geo-2b-5', title: 'Sediment transport' }, cards: [card('a', 'own'), card('bank-q1', 'tutor')], session: ['a', 'bank-q1'], counts: { due: 0, new: 2, later: 0 } } }),
    reviewFlashcard: async (id, body) => { reviews.push([id, body.result]); return { kind: 'ok', body: { card: { id: id === 'bank-q1' ? 'fc_1' : id } } }; },
  };
  let exited = 0;
  const page = createFlashcardsPage({ api, doc, onExit: () => { exited += 1; } });
  await page.open({ id: 'geo-2b-5', title: '' });
  const el = page.element;
  assert.match(el.textContent, /Flashcards: Sediment transport/);
  assert.match(el.textContent, /0 due today · 2 new · 0 coming back later/);
  press(el, FLASH_TEXT.start(2));
  assert.match(el.textContent, /Card 1 of 2 · Your cardFront a/);
  assert.doesNotMatch(el.textContent, /Back a/, 'the answer waits');
  press(el, FLASH_TEXT.show);
  assert.match(el.textContent, /Back a/);
  press(el, FLASH_TEXT.got);
  await flush();
  assert.match(el.textContent, /Card 2 of 2 · Tutor's cardFront bank-q1/);
  press(el, FLASH_TEXT.show);
  press(el, FLASH_TEXT.notYet);
  await flush();
  assert.match(el.textContent, /Card 3 of 3 · Tutor's cardFront bank-q1/, 'Not yet comes back once more');
  press(el, FLASH_TEXT.show);
  press(el, FLASH_TEXT.notYet);
  await flush();
  assert.match(el.textContent, /Done: 1 got it, 2 not yet\./);
  assert.deepEqual(reviews, [['a', 'got'], ['bank-q1', 'not-yet'], ['fc_1', 'not-yet']], 'the second mark uses the card\'s new record');
  press(el, FLASH_TEXT.back);
  assert.equal(exited, 1);
});

test('the flashcards screen: a card from a note with no topic; labels; See all cards; the shared Delete', async () => {
  const sent = [];
  const api = {
    flashcardTopics: async () => ({ kind: 'ok', body: { topics: [{ id: 'geo-2b-5', title: 'Sediment transport', group: 'Geography · Topic 2B' }] } }),
    createFlashcard: async (body) => { sent.push(body); return { kind: 'ok', body: { card: { id: 'fc_2' } } }; },
    listFlashcards: async () => ({ kind: 'ok', body: { topic: { id: 'geo-2b-5', title: 'Sediment transport' }, cards: [{ id: 'fc_2', kind: 'own', front: 'Q', back: 'A', isNew: true, fromNote: true }], session: ['fc_2'], counts: { due: 0, new: 1, later: 0 } } }),
  };
  const page = createFlashcardsPage({ api, doc });
  await page.open(null, { add: { back: 'Spurn Head grows by longshore drift.', noteId: 'note_1' } });
  await flush();
  const el = page.element;
  const back = el.all((e) => e.attributes.id === 'flash-back')[0];
  assert.equal(back.value, 'Spurn Head grows by longshore drift.');
  el.all((e) => e.attributes.id === 'flash-front')[0].value = 'How does Spurn Head grow?';
  el.all((e) => e.attributes.id === 'flash-front')[0].listeners.input();
  el.all((e) => e.tagName === 'FORM')[0].listeners.submit();
  await flush();
  assert.match(el.textContent, /Choose a topic for the card\./);
  const select = el.all((e) => e.attributes.id === 'flash-topic')[0];
  select.value = 'geo-2b-5';
  select.listeners.change();
  el.all((e) => e.tagName === 'FORM')[0].listeners.submit();
  await flush();
  assert.deepEqual(sent, [{ topicId: 'geo-2b-5', front: 'How does Spurn Head grow?', back: 'Spurn Head grows by longshore drift.', noteId: 'note_1' }]);
  assert.match(el.textContent, /Your card · from your notebook · New/);
  assert.equal(authorLabel({ kind: 'tutor', edited: true }), "Tutor's card, edited by you");
  assert.equal(whenText({ isNew: false, due: false, nextDate: '2026-12-11' }), 'Comes back Friday 11 December');
  assert.equal(DELETE_TEXT.heading.flashcard, 'Delete this card?');
  const app = read('web/chat-app.js');
  assert.match(app, /if \(view\.kind === "flashcards"\) return \[flashPage\.element\];/);
  assert.match(app, /onMakeCard: \(\{ noteId, topicId, back \}\) => beginFlashcards/);
  assert.match(read('web/notebook.js'), /NOTEBOOK_TEXT\.makeCard/);
  assert.doesNotMatch(read('web/flashcards.js'), /innerHTML|confirm\(/);
  assert.doesNotMatch(read('server/storage/snapshot.js'), /flashcard/i, 'cards stay out of the snapshot (A-032 §3)');
});

test('WP-160b: when the cards can\'t be loaded, only the error shows', async () => {
  const api = { listFlashcardSet: async () => ({ kind: 'error', status: 400, body: { error: 'topicId is required' } }) };
  const page = createFlashcardsPage({ api, doc, onExit: () => {} });
  await page.open({ scope: 'unit', id: 'geo-2b', title: 'Coasts' });
  assert.doesNotMatch(page.element.textContent, /due today|No cards here/);
  assert.match(page.element.textContent, /topicId is required/);
});
