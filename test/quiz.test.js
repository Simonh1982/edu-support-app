// WP-151 (A-027 §4–§5; owner's choices A1, B2, C1, D1): quizzes from the question banks. Invented
// banks with real public examples (coasts and tectonics).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { checkQuestion, loadBanks, clearBankCache } from '../server/domain/banks.js';
import { shortCorrect, numberIn, answerNumbers, answerParts, unitShown, CALC_MESSAGES, pickFromTopic, pickMixed, MARK_SYSTEM } from '../server/domain/quiz.js';
import { createQuizPage, quizSummary, verdict, QUIZ_TEXT } from '../web/quiz.js';
import { learnStart, LEARN_TEXT } from '../web/learn-parts.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const rec = (extra) => ({ createdAt: '2026-11-01T10:00:00+00:00', updatedAt: '2026-11-01T10:00:00+00:00', createdBy: 'system', schemaVersion: 1, author: 'source', ...extra });

const mcq = (id, extra = {}) => ({ id, type: 'mcq', prompt: `Which landform joins an island to the mainland? (${id})`, options: ['A spit', 'A tombolo', 'A bar', 'A stack'], answer: 1, marks: 1, difficulty: 1, explanation: 'A tombolo is a ridge of sediment joining an island to the mainland.', misconception: 'Confuses a spit with a tombolo', variantGroup: null, ...extra });
const BANK = {
  schemaVersion: 1, qualificationId: 'geo', unitId: 'geo-2b',
  topics: [
    { topicId: 'geo-2b-5', questions: [
      mcq('geo-2b-5-q01'), mcq('geo-2b-5-q02', { variantGroup: 'v1' }), mcq('geo-2b-5-q03', { variantGroup: 'v1' }),
      { id: 'geo-2b-5-q04', type: 'true-false', prompt: 'Longshore drift moves sediment along a coast.', answer: true, marks: 1, explanation: 'Waves at an angle move sediment along the coast.' },
      { id: 'geo-2b-5-q05', type: 'short', prompt: 'What landform is attached to the coast at one end?', answer: ['spit'], marks: 1, explanation: 'A spit is attached at one end.' },
      { id: 'geo-2b-5-q06', type: 'calculation', prompt: 'A cliff retreats 7.2 m in 4 years. Mean rate?', answer: { value: 1.8, tolerance: 0.05, unit: 'm per year' }, working: '7.2 ÷ 4 = 1.8', marks: 1, explanation: 'Divide distance by time.' },
      { id: 'geo-2b-5-q07', type: 'recall', prompt: 'Explain how a spit forms.', markingPoints: ['Longshore drift moves sediment', 'Deposition where the coast changes direction'], marks: 2, explanation: 'Two linked steps.' },
      { id: 'geo-2b-5-q08', type: 'apply', prompt: 'Suggest how to protect a spit, and explain the effect.', markingPoints: ['A suitable method', 'Explained effect'], exampleAnswer: 'Plant marram grass to bind the sand, so the spit is less easily eroded.', marks: 2, explanation: 'Name a method and its effect.' },
      { id: 'geo-2b-5-q09', type: 'mcq', prompt: 'Broken question', options: ['one', 'two'], answer: 5, marks: 1, explanation: 'x' },
    ] },
    { topicId: 'geo-2b-6', questions: [mcq('geo-2b-6-q01'), mcq('geo-2b-6-q02'), mcq('geo-2b-6-q03')] },
    { topicId: 'not-a-topic', questions: [mcq('nope-q01')] },
  ],
};

async function setup({ marker = () => JSON.stringify({ met: [1], feedback: 'Good first point; say where deposition happens.' }) } = {}) {
  clearBankCache();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp151-'));
  const q = path.join(dir, 'curriculum', 'geo');
  await mkdir(path.join(q, 'question-bank'), { recursive: true });
  await writeFile(path.join(q, 'qualification.json'), JSON.stringify(rec({ id: 'geo', title: 'Pearson Edexcel A level Geography', structure: { mandatoryUnits: ['geo-1', 'geo-2b'], optionalUnits: [] }, selectedUnits: ['geo-1', 'geo-2b'], optionalChoiceComplete: true })));
  await writeFile(path.join(q, 'units.json'), JSON.stringify([rec({ id: 'geo-1', qualificationId: 'geo', code: 'Topic 1', title: 'Tectonic Processes and Hazards' }), rec({ id: 'geo-2b', qualificationId: 'geo', code: 'Topic 2B', title: 'Coastal Landscapes and Change' })]));
  await writeFile(path.join(q, 'topics.json'), JSON.stringify([
    rec({ id: 'geo-2b-5', qualificationId: 'geo', unitId: 'geo-2b', title: 'Sediment transport and deposition', kind: 'key idea' }),
    rec({ id: 'geo-2b-6', qualificationId: 'geo', unitId: 'geo-2b', title: 'Weathering and mass movement', kind: 'key idea' }),
    rec({ id: 'geo-1-5', qualificationId: 'geo', unitId: 'geo-1', title: 'Tectonic hazard profiles', kind: 'key idea' }),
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
    async remove() {},
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const prompts = [];
  const ai = createMockAi({ replies: { [MODELS.light]: ({ system, prompt }) => { prompts.push({ system, prompt }); return marker(); } } });
  let n = 0;
  const random = () => { n = (n * 9301 + 49297) % 233280; return n / 233280; };
  const call = (method, url, body, role = 'learner') => handleApi({
    match: matchApiRoute(method, url.split('?')[0]), pass: { role }, store, body, query: new URLSearchParams(url.split('?')[1] ?? ''),
    getCurriculum: () => curriculum, getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const files = async (folder) => {
    const out = [];
    const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) { const p = path.join(d, e.name); if (e.isDirectory()) await walk(p); else out.push(JSON.parse(await readFile(p, 'utf8'))); } };
    await walk(path.join(dir, folder));
    return out;
  };
  return { dir, store, call, curriculum, prompts, random, files, done: () => rm(dir, { recursive: true, force: true }) };
}

test('banks: every question is checked; a faulty one or an unknown topic is left out and named, the rest load', async () => {
  assert.equal(checkQuestion({ ...mcq('x'), answer: 4 }, 't').problem, 'x: bad answer');
  assert.match(checkQuestion({ ...mcq('x'), options: ['a', 'a', 'b', 'c'] }, 't').problem, /four different options/);
  assert.match(checkQuestion({ id: 'r', type: 'recall', prompt: 'p', explanation: 'e', marks: 3, markingPoints: ['a', 'b'] }, 't').problem, /marks don't match/);
  assert.ok(checkQuestion({ id: 'r', type: 'recall', prompt: 'p', explanation: 'e', marks: 2, markingPoints: ['a', 'b', 'c'], markingNote: 'Any two.' }, 't').question, 'any two of three, with a note');
  const s = await setup();
  try {
    const banks = await loadBanks({ storageDir: s.dir, curriculum: s.curriculum });
    assert.equal(banks.byTopic.get('geo-2b-5').length, 8);
    assert.equal(banks.byTopic.get('geo-2b-6').length, 3);
    assert.deepEqual(banks.problems.map((p) => p.replace(/^geo\/geo-2b\.json: /, '')).sort(), ['geo-2b-5-q09: needs four different options', 'unknown topic not-a-topic']);
    assert.equal(banks.byId.get('geo-2b-5-q08').exampleAnswer.startsWith('Plant marram grass'), true);
  } finally { await s.done(); }
});

test('marking in code: short answers forgive case, plurals and small slips; numbers are found in what he wrote', () => {
  assert.ok(shortCorrect('Spit', ['spit']));
  assert.ok(shortCorrect('the spits', ['spit']));
  assert.ok(shortCorrect('liquifaction', ['liquefaction']), 'one slip in a long word');
  assert.ok(shortCorrect('Jokulhlaup', ['jökulhlaup']));
  assert.ok(!shortCorrect('bar', ['spit']));
  assert.ok(!shortCorrect('', ['spit']));
  assert.equal(numberIn('about 1.8 m per year'), 1.8);
  assert.equal(numberIn('12,000 tonnes'), 12000);
  assert.equal(numberIn('-0.7'), -0.7);
  assert.equal(numberIn('no idea'), null);
});

test('choosing questions: unseen and previously wrong first, never two variants; mixed rounds take at most 2 a topic', () => {
  const qs = [mcq('a'), mcq('b', { variantGroup: 'g' }), mcq('c', { variantGroup: 'g' }), mcq('d')].map((q) => ({ ...q, topicId: 't1' }));
  const history = { byQuestion: new Map([['a', { seen: 1, lastCorrect: true, lastAt: 1 }], ['d', { seen: 1, lastCorrect: false, lastAt: 1 }]]), byTopic: new Map() };
  const picked = pickFromTopic(qs, history, 3, { random: () => 0 });
  assert.equal(picked.filter((q) => q.variantGroup === 'g').length, 1, 'one of the two variants');
  assert.equal(picked.at(-1).id, 'a', 'the one he got right comes last');
  const banks = { byTopic: new Map([['t1', qs], ['t2', [mcq('e'), mcq('f'), mcq('g2'), mcq('h')].map((q) => ({ ...q, topicId: 't2' }))]]) };
  const mixed = pickMixed(['t1', 't2'], banks, { byQuestion: new Map(), byTopic: new Map() }, { size: 10, random: () => 0.5 });
  assert.equal(mixed.length, 4);
  assert.deepEqual([...new Set(mixed.map((q) => q.topicId))].sort(), ['t1', 't2']);
  assert.ok(['t1', 't2'].every((t) => mixed.filter((q) => q.topicId === t).length <= 2));
});

test('a topic quiz: the page never sees answers or marking points; options are shuffled; every type is marked; records saved', async () => {
  const s = await setup();
  try {
    assert.equal((await s.call('POST', '/api/quizzes', { scope: 'topic', id: 'geo-2b-5' }, 'parent')).status, 403);
    const opts = (await s.call('GET', '/api/quiz/options')).body;
    assert.deepEqual(opts.topics.sort(), ['geo-2b-5', 'geo-2b-6']);
    assert.deepEqual(opts.subjects.map((x) => [x.qualId, x.units.map((u) => [u.unitId, u.topics]), x.weak]), [['geo', [['geo-2b', 2]], false]]);
    const r = await s.call('POST', '/api/quizzes', { scope: 'topic', id: 'geo-2b-5' });
    assert.equal(r.status, 201);
    const { quiz, items } = r.body;
    assert.equal(quiz.title, 'Sediment transport and deposition');
    assert.equal(items.length, 7, 'eight good questions, two of them variants of one another');
    const text = JSON.stringify(r.body);
    assert.ok(!/markingPoints|exampleAnswer|"answer"|"explanation"|misconception/.test(text), 'nothing that gives the answer away');
    assert.ok(items.every((i) => i.askConfidence), 'first attempts ask how sure he is');
    const by = (t) => items.find((i) => i.type === t);
    const answer = (it, a, extra = {}) => s.call('POST', `/api/quizzes/${quiz.id}/answers`, { questionId: it.questionId, answer: a, ...extra });
    // multiple choice: the shown option's number, mapped back on the server
    const m = by('mcq');
    const shown = m.options.indexOf('A tombolo');
    let res = (await answer(m, shown, { confidence: 'unsure' })).body.result;
    assert.deepEqual([res.correct, res.marksAwarded, res.rightOption], [true, 1, shown]);
    assert.equal((await answer(m, shown)).status, 409, 'answered once');
    res = (await answer(by('true-false'), false)).body.result;
    assert.deepEqual([res.correct, res.rightAnswer], [false, true]);
    res = (await answer(by('short'), 'Spits')).body.result;
    assert.equal(res.correct, true);
    res = (await answer(by('calculation'), '2 m a year')).body.result;
    assert.deepEqual([res.correct, res.rightAnswer, res.working], [false, '1.8 m per year', '7.2 ÷ 4 = 1.8']);
    // A1: the light model marks written answers against the points; B2: no wellbeing rating asked for
    res = (await answer(by('recall'), 'Longshore drift carries sand along the coast.')).body.result;
    assert.deepEqual([res.correct, res.marksAwarded, res.marks, res.met], [false, 1, 2, [1]]);
    assert.deepEqual(res.markingPoints, ['Longshore drift moves sediment', 'Deposition where the coast changes direction']);
    assert.equal(s.prompts[0].system, MARK_SYSTEM);
    assert.match(s.prompts[0].prompt, /<student_answer>Longshore drift carries sand along the coast\.<\/student_answer>/);
    assert.doesNotMatch(s.prompts[0].system + s.prompts[0].prompt, /wellbeing/i);
    // C1: the example answer is shown (no open task on this topic)
    res = (await answer(by('apply'), 'Build groynes.')).body.result;
    assert.match(res.exampleAnswer, /marram grass/);
    assert.equal((await answer(by('short'), '')).status, 409, 'already answered');
    const answers = await s.files('answers');
    assert.equal(answers.length, 6);
    const tf = answers.find((a) => a.bankQuestionId === 'geo-2b-5-q04');
    assert.deepEqual([tf.correct, tf.topicId, tf.quizId], [false, 'geo-2b-5', quiz.id]);
    assert.equal(answers.find((a) => a.bankQuestionId === m.questionId).confidence, 'unsure');
    assert.ok(!JSON.stringify(s.store.events).includes('Longshore'), 'events hold no text');
    // the round is saved, so it can be reopened with its results
    const again = (await s.call('GET', `/api/quizzes/${quiz.id}`)).body;
    assert.equal(again.items.filter((i) => i.result).length, 6);
    assert.equal(again.items.find((i) => i.questionId === m.questionId).options.join('|'), m.options.join('|'), 'the same shuffled order');
  } finally { await s.done(); }
});

test('C1 on a topic with an open task: marking points but no example answer; marking unavailable is said plainly', async () => {
  const s = await setup({ marker: () => 'not json' });
  try {
    await s.call('POST', '/api/tasks', { title: 'Spurn Head essay', questionText: 'Explain how Spurn Head formed.', topicIds: ['geo-2b-5'] });
    const { quiz, items } = (await s.call('POST', '/api/quizzes', { scope: 'topic', id: 'geo-2b-5' })).body;
    const it = items.find((i) => i.type === 'apply');
    const res = (await s.call('POST', `/api/quizzes/${quiz.id}/answers`, { questionId: it.questionId, answer: 'Plant grass.' })).body.result;
    assert.equal(res.exampleAnswer, undefined);
    assert.ok(res.markingPoints.length);
    assert.deepEqual([res.unmarked, res.correct, res.marksAwarded], [true, null, null]);
  } finally { await s.done(); }
});

test('mixed quizzes: a unit, the whole subject (his label), and weak spots once he has some', async () => {
  const s = await setup();
  try {
    const unit = (await s.call('POST', '/api/quizzes', { scope: 'unit', id: 'geo-2b' })).body;
    assert.equal(unit.quiz.title, 'Topic 2B: Coastal Landscapes and Change');
    assert.ok(unit.items.length <= 4 && new Set(unit.items.map((i) => i.topicId)).size === 2, 'at most 2 a topic');
    const subject = (await s.call('POST', '/api/quizzes', { scope: 'subject', id: 'geo' })).body;
    assert.equal(subject.quiz.title, 'Geography');
    assert.equal((await s.call('POST', '/api/quizzes', { scope: 'weak', id: 'geo' })).status, 409, 'no weak spots yet');
    const wrong = unit.items.find((i) => i.topicId === 'geo-2b-6');
    await s.call('POST', `/api/quizzes/${unit.quiz.id}/answers`, { questionId: wrong.questionId, answer: (wrong.options.indexOf('A tombolo') + 1) % 4 });
    const weak = (await s.call('POST', '/api/quizzes', { scope: 'weak', id: 'geo' })).body;
    assert.deepEqual([...new Set(weak.items.map((i) => i.topicId))], ['geo-2b-6']);
    assert.equal((await s.call('GET', '/api/quiz/options')).body.subjects[0].weak, true);
    assert.equal((await s.call('POST', '/api/quizzes', { scope: 'topic', id: 'geo-1-5' })).status, 404, 'no bank for that topic');
  } finally { await s.done(); }
});

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, listeners: {}, value: '', ownText: '', disabled: false, checked: false, open: false, className: '' }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  append(...n) { this.children.push(...n); }
  replaceChildren(...n) { this.children = [...n]; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
}
const doc = { createElement: (t) => new El(t) };
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };
const buttons = (el) => el.all((e) => e.tagName === 'BUTTON');

test('the quiz screen: one card at a time; choose, say how sure, Check; the result in words; marking points and example; a summary by topic', async () => {
  const sent = [];
  const items = [
    { questionId: 'q1', topicId: 't1', topicTitle: 'Sediment transport', type: 'mcq', prompt: 'Which landform joins an island to the mainland?', options: ['A spit', 'A tombolo', 'A bar', 'A stack'], marks: 1, askConfidence: true },
    { questionId: 'q2', topicId: 't2', topicTitle: 'Mass movement', type: 'recall', prompt: 'Explain how a spit forms.', marks: 2, askConfidence: false },
  ];
  const results = {
    q1: { correct: false, marksAwarded: 0, marks: 1, rightOption: 1, explanation: 'A tombolo joins an island to the mainland.' },
    q2: { correct: false, marksAwarded: 1, marks: 2, met: [1], feedback: 'Good start.', markingPoints: ['Longshore drift', 'Deposition'], exampleAnswer: 'Sediment moves by longshore drift…', explanation: 'Two steps.' },
  };
  const revised = [];
  const page = createQuizPage({ doc, api: { answerQuiz: async (id, body) => { sent.push(body); return { kind: 'ok', body: { result: results[body.questionId] } }; } }, onRevise: (t) => revised.push(t), now: () => 1000 });
  page.show({ quiz: { id: 'quiz_1', scope: 'unit', scopeId: 'geo-2b', title: 'Topic 2B: Coastal Landscapes and Change' }, items });
  const el = page.element;
  assert.match(el.textContent, /^Mixed quiz: Topic 2B: Coastal Landscapes and ChangeQuestion 1 of 2 · 1 markSediment transport/);
  buttons(el).find((b) => b.textContent === 'A  A spit').listeners.click();
  buttons(el).find((b) => b.textContent === 'Unsure').listeners.click();
  await buttons(el).find((b) => b.textContent === QUIZ_TEXT.check).listeners.click();
  await flush();
  assert.deepEqual(sent[0], { questionId: 'q1', answer: 0, confidence: 'unsure', timeMs: 0 });
  assert.match(el.textContent, /Not quite/);
  assert.ok(buttons(el).some((b) => b.textContent === 'B  A tombolo (correct answer)'), 'the right one is said in words, not only colour');
  assert.ok(buttons(el).some((b) => b.textContent === 'A  A spit (your answer)'));
  buttons(el).find((b) => b.textContent === QUIZ_TEXT.next).listeners.click();
  assert.ok(!el.all((e) => e.tagName === 'LEGEND').length, 'no confidence question after a first attempt');
  const box = el.all((e) => e.tagName === 'TEXTAREA')[0];
  box.value = 'Longshore drift moves sand.';
  box.listeners.input();
  await buttons(el).find((b) => b.textContent === QUIZ_TEXT.check).listeners.click();
  await flush();
  assert.match(el.textContent, /Partly right: 1 of 2 marks/);
  assert.match(el.textContent, /What the marker looks forLongshore drift \(you made this point\)Deposition/);
  assert.match(el.textContent, /An example of a strong answerSediment moves by longshore drift/);
  buttons(el).find((b) => b.textContent === QUIZ_TEXT.finish).listeners.click();
  assert.match(el.textContent, /How you did1 out of 3 marks/);
  assert.match(el.textContent, /Sediment transport: 0 of 1 marks/);
  buttons(el).filter((b) => b.textContent === QUIZ_TEXT.reviseTopic)[0].listeners.click();
  assert.deepEqual(revised, [{ id: 't1', title: 'Sediment transport' }]);
  assert.equal(verdict({ correct: null }), QUIZ_TEXT.unmarked);
  assert.deepEqual(quizSummary([{ topicId: 'a', topicTitle: 'A', result: { marksAwarded: null, marks: 2 } }]), [], 'unmarked answers are left out of the total');
});

test('Learn and Revise: Quiz on Revise when the topic has a bank; a whole unit or subject offers All topics or My weak spots (WP-160)', () => {
  const calls = [];
  const on = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, ...a]) });
  const t = { id: 'geo-2b-5', title: 'Sediment transport and deposition' };
  const quiz = { has: (id) => id === 'geo-2b-5', subjects: [{ qualId: 'geo', units: [{ unitId: 'geo-2b', code: 'Topic 2B', title: 'Coastal Landscapes and Change', topics: 2, weak: true }], weak: false }] };
  const byId = (c, id) => c.all((e) => e.attributes.id === id)[0];
  let card = learnStart(doc, { state: { topic: t, mode: 'revise' }, quiz, on });
  assert.ok(byId(card, 'learn-quiz'));
  card = learnStart(doc, { state: { topic: { id: 'geo-1-5', title: 'x' }, mode: 'revise' }, quiz, on });
  assert.ok(!byId(card, 'learn-quiz'), 'no bank, no Quiz');
  const units = [
    { id: 'geo-2b', code: 'Topic 2B', title: 'Coastal Landscapes and Change', current: true, topics: [t] },
    { id: 'geo-1', code: 'Topic 1', title: 'Tectonic Processes and Hazards', current: false, topics: [{ id: 'geo-1-5', title: 'Tectonic hazard profiles' }] },
  ];
  const subjects = [{ id: 'geo', label: 'Geography' }];
  // the whole subject: weak spots wait for some quizzes
  card = learnStart(doc, { state: { topic: null, subject: 'geo', topics: [], units, unit: null }, subjects, quiz, on });
  assert.match(card.textContent, /Revise all of Geography/);
  assert.equal(byId(card, 'learn-quiz-weak').disabled, true, 'weak spots wait for some quizzes');
  byId(card, 'learn-quiz-all').listeners.click();
  assert.deepEqual(calls.at(-1), ['startMixed', 'subject', 'geo']);
  byId(card, 'learn-flashcards').listeners.click();
  assert.deepEqual(calls.at(-1), ['flashSet', 'subject', 'geo', 'Geography']);
  // one unit, with weak spots
  card = learnStart(doc, { state: { topic: null, subject: 'geo', topics: [], units, unit: 'geo-2b' }, subjects, quiz, on });
  assert.match(card.textContent, /Revise all of Topic 2B: Coastal Landscapes and Change/);
  assert.equal(byId(card, 'learn-quiz-weak').disabled, false);
  byId(card, 'learn-quiz-weak').listeners.click();
  assert.deepEqual(calls.at(-1), ['startMixed', 'weak', 'geo-2b']);
  byId(card, 'learn-quiz-all').listeners.click();
  assert.deepEqual(calls.at(-1), ['startMixed', 'unit', 'geo-2b']);
  assert.ok(!byId(card, 'learn-review') && !byId(card, 'learn-exam'), 'Review and an exam question need one topic');
  // a unit with no bank questions: no Quiz, but still Flashcards
  card = learnStart(doc, { state: { topic: null, subject: 'geo', topics: [], units, unit: 'geo-1' }, subjects, quiz, on });
  assert.ok(!byId(card, 'learn-quiz-all') && byId(card, 'learn-flashcards'));
  const app = read('web/chat-app.js');
  assert.match(app, /test: \(\) => \(hasBank\(learn\.topic\.id\) \? beginQuiz\("topic", learn\.topic\.id\)/, 'Test my knowledge uses the bank when there is one');
  assert.match(app, /if \(view\.kind === "quiz"\) return \[quizPage\.element\];/);
  assert.ok(app.indexOf('const api = createApi(') < app.indexOf('createQuizPage({'), 'made after the api it uses');
  assert.doesNotMatch(read('web/quiz.js'), /innerHTML|confirm\(/);
});

test('live check fixes (3 Dec): at most 2 written questions a round; the marker marks only what the question asks', async () => {
  const { QUIZ_MAX_WRITTEN } = await import('../server/domain/quiz.js');
  assert.equal(QUIZ_MAX_WRITTEN, 2);
  const written = (id) => ({ id, topicId: 't1', type: 'recall', prompt: 'p', explanation: 'e', marks: 3, markingPoints: ['a', 'b', 'c'] });
  const qs = [...['w1', 'w2', 'w3', 'w4', 'w5'].map(written), ...['m1', 'm2', 'm3'].map((id) => ({ ...mcq(id), topicId: 't1' }))];
  const none = { byQuestion: new Map(), byTopic: new Map() };
  const picked = pickFromTopic(qs, none, 10, { random: () => 0.5 });
  assert.equal(picked.filter((q) => q.type === 'recall').length, 2);
  assert.equal(picked.length, 5, 'the other written ones are skipped, not swapped for duplicates');
  const banks = { byTopic: new Map([['t1', qs], ['t2', ['x1', 'x2', 'x3'].map((id) => ({ ...written(id), topicId: 't2' }))]]) };
  assert.ok(pickMixed(['t1', 't2'], banks, none, { size: 10, random: () => 0.3 }).filter((q) => q.type === 'recall').length <= 2);
  assert.match(MARK_SYSTEM, /Mark only what the question asks/);
  assert.match(MARK_SYSTEM, /never tell the student they should have done something the question\ndid not ask for/);
});

test('live check fixes (3 Dec): sleep is noticed and every part of the page wakes the tutor; the light can be tapped; the bar comes back; the name goes home', () => {
  const app = read('web/chat-app.js');
  assert.equal((app.match(/failed: pageFailed/g) ?? []).length >= 4, true, 'quiz, settings, units and delete all use the one handler');
  assert.match(app, /function pageFailed\(r\) \{[\s\S]*?if \(unreachable\) wakeAgain\(\);/);
  assert.match(app, /function wakeAgain\(\) \{\n    if \(token && !wakingNow\) startWaking\(\);/, 'wakes even after the light already says Resting');
  assert.match(app, /path: "status", token \}\);[\s\S]*?r\.body\.state !== "Available"\) tutorResting\(\);/, 'asks the Worker, which never wakes the Codespace');
  assert.match(app, /sleepTimer = win\.setInterval\?\.\(\(\) => checkAsleep\(\), SLEEP_CHECK_MS\)/);
  assert.match(app, /doc\.addEventListener\("visibilitychange"/);
  assert.match(app, /els\.tutorCheck\?\.addEventListener\("click"/);
  assert.match(app, /if \(els\.view\.scrollHeight - els\.view\.clientHeight <= 240 \|\| els\.view\.scrollTop < 24\) setTopAway\(false\);/);
  assert.ok(app.indexOf('let wakingNow') < app.indexOf('startSession(pass);'), 'declared before the session starts (no white screen)');
  assert.match(read('web/index.html'), /<button type="button" class="tutor-check" id="tutor-check"/);
  assert.match(read('web/side-menu.js'), /make\(doc, "button", \{ className: "menu-brand"[\s\S]*?brand\.addEventListener\("click", \(\) => onPlace\("today"\)\)/);
});

test('short answers (live check, 3 Dec): the right term with a word or two around it is right; a right term given with a wrong one is not, and he is told why', async () => {
  const { shortMark, SHORT_MESSAGES } = await import('../server/domain/quiz.js');
  assert.deepEqual(shortMark('linked sediment cells', ['sediment cell', 'littoral cell']), { correct: true, hedged: false });
  assert.deepEqual(shortMark('It is called a spit', ['spit']), { correct: true, hedged: false });
  assert.deepEqual(shortMark('subduction zone', ['subduction']), { correct: true, hedged: false });
  assert.deepEqual(shortMark('Jokulhlaup flood', ['jökulhlaup']), { correct: true, hedged: false });
  assert.deepEqual(shortMark('spit or spur', ['spit']), { correct: false, hedged: true });
  assert.deepEqual(shortMark('spit/bar', ['spit']), { correct: false, hedged: true });
  assert.deepEqual(shortMark('not a spit', ['spit']), { correct: false, hedged: false });
  assert.deepEqual(shortMark('a long thin spit of sand and shingle at the river mouth', ['spit']), { correct: false, hedged: false }, 'a whole sentence is not a short answer');
  assert.deepEqual(shortMark('tombolo', ['spit']), { correct: false, hedged: false });
  const s = await setup();
  try {
    const { quiz, items } = (await s.call('POST', '/api/quizzes', { scope: 'topic', id: 'geo-2b-5' })).body;
    const it = items.find((i) => i.type === 'short');
    const res = (await s.call('POST', `/api/quizzes/${quiz.id}/answers`, { questionId: it.questionId, answer: 'spit or bar' })).body.result;
    assert.deepEqual([res.correct, res.feedback], [false, SHORT_MESSAGES.hedged]);
  } finally { await s.done(); }
});

test('WP-153b (A-036): a quiz question can name a checked dataset; the screen gets its graph and source, the marker its figures; a missing dataset leaves it out; no flashcard is made from it', async () => {
  const { clearDatasetCache } = await import('../server/domain/datasets.js');
  const { cardFromQuestion } = await import('../server/domain/flashcards.js');
  const s = await setup();
  try {
    clearDatasetCache();
    const q = path.join(s.dir, 'curriculum', 'geo');
    await mkdir(path.join(q, 'datasets'), { recursive: true });
    await writeFile(path.join(q, 'datasets', 'holderness-retreat-test.json'), JSON.stringify({
      id: 'holderness-retreat-test', title: 'Cliff retreat on the Holderness coast', keywords: ['holderness', 'cliff', 'retreat'], topicIds: ['geo-2b-6'],
      source: { title: 'Coastal monitoring (test copy)', url: 'https://example.org/holderness', publisher: 'Test publisher', period: '2018–2021' },
      checkedAt: '2026-12-08',
      graph: { type: 'bar', title: 'Cliff retreat at four Holderness sites', description: 'Retreat is fastest at Mappleton.', xLabel: 'Site', yLabel: 'Retreat (m per year)', categories: ['Barmston', 'Hornsea', 'Mappleton', 'Withernsea'], series: [{ name: 'Retreat (m per year)', values: [1.4, 0.9, 2.1, 1.7] }] },
    }));
    const bank = JSON.parse(JSON.stringify(BANK));
    bank.topics[1].questions = [
      { id: 'geo-2b-6-g01', type: 'mcq', prompt: 'Using the graph, which site retreats fastest?', options: ['Barmston', 'Hornsea', 'Mappleton', 'Withernsea'], answer: 2, marks: 1, explanation: 'Mappleton has the tallest bar.', datasetId: 'holderness-retreat-test' },
      { id: 'geo-2b-6-g02', type: 'recall', prompt: 'Using the graph, compare retreat at Hornsea and Mappleton.', markingPoints: ['Mappleton retreats faster', 'Uses figures from the graph'], marks: 2, explanation: 'Compare with figures.', datasetId: 'holderness-retreat-test' },
      { ...mcq('geo-2b-6-g03'), datasetId: 'not-in-the-library' },
    ];
    await writeFile(path.join(q, 'question-bank', 'geo-2b.json'), JSON.stringify(bank));
    assert.match(checkQuestion({ ...mcq('x'), datasetId: '../x' }, 't').problem, /bad dataset id/);
    clearBankCache();
    const { quiz, items } = (await s.call('POST', '/api/quizzes', { scope: 'topic', id: 'geo-2b-6' })).body;
    assert.deepEqual(items.map((i) => i.questionId).sort(), ['geo-2b-6-g01', 'geo-2b-6-g02'], 'the question with a missing dataset is left out');
    const m = items.find((i) => i.type === 'mcq');
    assert.equal(m.graph.origin, 'library');
    assert.equal(m.graph.source.publisher, 'Test publisher');
    assert.doesNotMatch(JSON.stringify(items), /dataText|"answer"|markingPoints/);
    const r = items.find((i) => i.type === 'recall');
    await s.call('POST', `/api/quizzes/${quiz.id}/answers`, { questionId: r.questionId, answer: 'Mappleton retreats 2.1 m a year, more than Hornsea.' });
    assert.match(s.prompts.at(-1).prompt, /<figure_data>\nSource: Test publisher, Coastal monitoring \(test copy\), 2018–2021\nSite \| Retreat \(m per year\)\nBarmston \| 1\.4/);
    const banks = await loadBanks({ storageDir: s.dir, curriculum: s.curriculum });
    assert.ok(banks.problems.some((p) => /g03: dataset not-in-the-library not found/.test(p)), 'loadBanks without the library leaves data questions out');
    assert.equal(cardFromQuestion({ ...mcq('c'), datasetId: 'holderness-retreat-test' }), null, '3B: no flashcard from a graph question');
    const cards = await s.call('GET', '/api/flashcards?topicId=geo-2b-6');
    assert.equal(cards.status, 200);
    assert.doesNotMatch(JSON.stringify(cards.body), /Using the graph/);
  } finally { await s.done(); clearDatasetCache(); }
});

test('WP-153b: the quiz screen draws a data question\'s graph under the prompt', () => {
  const graph = { type: 'bar', title: 'Cliff retreat at four Holderness sites', description: 'Retreat is fastest at Mappleton.', xLabel: 'Site', yLabel: 'Retreat (m per year)', categories: ['Barmston', 'Mappleton'], series: [{ name: 'Retreat (m per year)', values: [1.4, 2.1] }], origin: 'library', datasetId: 'holderness-retreat-test', source: { title: 'Coastal monitoring', url: 'https://example.org/h', publisher: 'Test publisher', period: '2018–2021' } };
  const page = createQuizPage({ doc, api: {}, now: () => 0 });
  page.show({ quiz: { id: 'quiz_1', scope: 'topic', title: 'Coasts' }, items: [{ questionId: 'g1', topicId: 't', type: 'mcq', prompt: 'Using the graph, which site retreats fastest?', options: ['Barmston', 'Mappleton', 'Hornsea', 'Withernsea'], marks: 1, askConfidence: false, graph }] });
  assert.match(page.element.textContent, /Using the graph, which site retreats fastest\?.*Cliff retreat at four Holderness sites/s);
  assert.match(page.element.textContent, /Mappleton/);
});

test('calculations (live check, 8 Dec): his final answer is found wherever he puts it, with or without working, spaces or commas; numbers in his working are not his answer', async () => {
  const has = (text, n) => answerNumbers(text).includes(n);
  for (const t of ['0.797-0.491=0.306', '0.797 − 0.491 = 0.306', '0.797-0.491 = 0.306', '0.306', 'about 0.306 (0.797 − 0.491)', 'In 2023 it had risen by 0.306', '= 0.306']) assert.ok(has(t, 0.306), t);
  assert.ok(has('(27,772 − 4,571) ÷ 27,772 × 100 = 83.5%', 83.5));
  assert.ok(has('64 x 0.4286 = 27.43 s; 240 / 27.43 = 8.75, so 8 complete plays', 8));
  assert.ok(has('151,200samples', 151200));
  assert.ok(has('−0.7 °C', -0.7));
  assert.equal(numberIn('0.797-0.491'), 0.797);
  assert.ok(!has('0.797 - 0.491', -0.491), 'a minus between numbers is a subtraction');
  assert.ok(!has('0.797 − 0.491 = 0.306', 0.797) && !has('0.797 − 0.491 = 0.306', 0.491), 'working numbers are not his answer');
  assert.deepEqual(answerNumbers('no idea'), []);
  // end to end: working accepted; a fall given as a negative change is right; a wrong answer stays wrong
  const s = await setup();
  try {
    const bank = JSON.parse(JSON.stringify(BANK));
    bank.topics[1].questions = [
      { id: 'geo-2b-6-c01', type: 'calculation', prompt: 'A cliff top was 0.797 km from a road in 1990 and 0.491 km in 2023. By how much did the distance fall?', answer: { value: 0.306, tolerance: 0.001, unit: 'km' }, working: '0.797 − 0.491 = 0.306', marks: 1, explanation: 'Subtract.' },
      { id: 'geo-2b-6-c02', type: 'calculation', prompt: 'A cliff retreats 7.2 m in 4 years. Mean rate?', answer: { value: 1.8, tolerance: 0.05, unit: 'm per year' }, marks: 1, explanation: 'Divide.' },
      { id: 'geo-2b-6-c03', type: 'calculation', prompt: 'A spit grows 7.2 m in 4 years. Mean rate?', answer: { value: 1.8, tolerance: 0.05, unit: 'm per year' }, marks: 1, explanation: 'Divide.' },
    ];
    await writeFile(path.join(s.dir, 'curriculum', 'geo', 'question-bank', 'geo-2b.json'), JSON.stringify(bank));
    clearBankCache();
    const { quiz, items } = (await s.call('POST', '/api/quizzes', { scope: 'topic', id: 'geo-2b-6' })).body;
    const mark = async (id, answer) => (await s.call('POST', `/api/quizzes/${quiz.id}/answers`, { questionId: id, answer })).body.result.correct;
    assert.equal(items.length, 3);
    assert.equal(await mark('geo-2b-6-c01', '-0.306'), true, 'a fall as a negative change');
    assert.equal(await mark('geo-2b-6-c02', '7.2/4=1.8'), true);
    assert.equal(await mark('geo-2b-6-c03', '-1.8'), false, 'a negative rate is wrong when the question asks for no fall');
  } finally { await s.done(); }
});

test('calculations (owner\'s choices 1A, 2A): a fraction as the final answer counts as its value; a missing or different unit keeps the mark with a reminder; a decimal for a percentage is wrong, with the percentage shown', async () => {
  for (const t of ['1/2', '½', '300/600 = 1/2', '= 1 / 2']) assert.ok(answerNumbers(t).includes(0.5), t);
  assert.ok(!answerNumbers('7.2/4').includes(1.8), 'only fractions of whole numbers');
  assert.ok(!answerNumbers('300/600 x 100').includes(0.5), 'a fraction in his working is not his answer');
  const shown = (unit, text) => unitShown(unit, answerParts(text).at(-1));
  for (const [u, t] of [['%', '50%'], ['%', '= 50% decrease'], ['%', '50 per cent'], ['percentage points', '32.5 pp'], ['m per year', '1.8 metres a year'], ['m per year', '1.8m/yr'], ['US$ billion', '$69.8 billion'], ['US$ billion', '69.8 billion dollars'], ['£', '£12'], ['°C', '10.4 degrees'], ['% of GDP', '4.4%'], ['times', '33.3'], ['per 1,000', '20']]) assert.ok(shown(u, t), `${u}: ${t}`);
  for (const [u, t] of [['%', '50'], ['percentage points', '32.5%'], ['m per year', '1.8 m'], ['°C', '10.4']]) assert.ok(!shown(u, t), `${u}: ${t}`);
  const s = await setup();
  try {
    const bank = JSON.parse(JSON.stringify(BANK));
    const pct = (id) => ({ id, type: 'calculation', prompt: 'A beach was 600 m wide and is now 300 m. What is the percentage decrease?', answer: { value: 50, tolerance: 0.5, unit: '%' }, marks: 1, explanation: 'Change ÷ start × 100.' });
    bank.topics[1].questions = [pct('geo-2b-6-p01'), pct('geo-2b-6-p02'), pct('geo-2b-6-p03'),
      { id: 'geo-2b-6-p04', type: 'calculation', prompt: 'What share of the beach is left, as a decimal?', answer: { value: 0.5, tolerance: 0.001 }, marks: 1, explanation: 'New ÷ old.' }];
    await writeFile(path.join(s.dir, 'curriculum', 'geo', 'question-bank', 'geo-2b.json'), JSON.stringify(bank));
    clearBankCache();
    const { quiz } = (await s.call('POST', '/api/quizzes', { scope: 'topic', id: 'geo-2b-6' })).body;
    const mark = async (id, answer) => (await s.call('POST', `/api/quizzes/${quiz.id}/answers`, { questionId: id, answer })).body.result;
    let r = await mark('geo-2b-6-p01', '50');
    assert.deepEqual([r.correct, r.feedback], [true, CALC_MESSAGES.unit('%')]);
    r = await mark('geo-2b-6-p02', '(100/600)x300 = 50% decrease');
    assert.deepEqual([r.correct, r.feedback], [true, undefined]);
    r = await mark('geo-2b-6-p03', '0.5');
    assert.deepEqual([r.correct, r.feedback], [false, 'As a percentage, that is 50%.']);
    r = await mark('geo-2b-6-p04', '300/600 = 1/2');
    assert.equal(r.correct, true);
  } finally { await s.done(); }
});

test('live check, 16 Dec 2026: a calculation answer box keeps the full keyboard, so he can type the unit', () => {
  assert.doesNotMatch(read('web/quiz.js'), /inputmode/);
});
