// WP-155 (A-027 §9, A-031): the revision order. Labels from his quiz answers and exam marks; mocks as
// assessment tasks whose topics he confirms; Surprise me; a quiz on a mock's topics; a mock never hides
// model answers. Invented records with real public curriculum topics (coasts and tectonics).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent, newRecord } from '../server/storage/records.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { clearBankCache } from '../server/domain/banks.js';
import { quizOptions } from '../server/domain/quiz.js';
import { answerPath, openTaskForTopic } from '../server/domain/knowledge.js';
import { createTask } from '../server/domain/tasks.js';
import {
  MASTERY_RULES, masteryOf, needsPractice, upcomingMocks, topicNeed, surpriseActivity, revisionView, surpriseMe, mockTopics,
} from '../server/domain/revision.js';
import { MASTERY, MASTERY_LABELS, masteryLabel } from '../web/shared/revision.js';
import { learnStart, LEARN_TEXT } from '../web/learn-parts.js';
import { createTaskMock, mockChanges, MOCK_TEXT } from '../web/task-mock.js';
import { EXAM_TEXT } from '../web/exam.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const rec = (extra) => ({ createdAt: '2026-11-01T10:00:00+00:00', updatedAt: '2026-11-01T10:00:00+00:00', createdBy: 'system', schemaVersion: 1, author: 'source', ...extra });
const NOW = new Date('2026-12-06T12:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000);
const mcq = (id) => ({ id, type: 'mcq', prompt: `Which landform joins an island to the mainland? (${id})`, options: ['A spit', 'A tombolo', 'A bar', 'A stack'], answer: 1, marks: 1, explanation: 'A tombolo joins an island to the mainland.' });
const BANK = {
  schemaVersion: 1, qualificationId: 'geo', unitId: 'geo-2b',
  topics: [
    { topicId: 'geo-2b-5', questions: [mcq('geo-2b-5-q01'), mcq('geo-2b-5-q02'), mcq('geo-2b-5-q03')] },
    { topicId: 'geo-2b-6', questions: [mcq('geo-2b-6-q01'), mcq('geo-2b-6-q02')] },
  ],
};

async function setup({ current = ['geo-2b'] } = {}) {
  clearBankCache();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp155-'));
  const q = path.join(dir, 'curriculum', 'geo');
  await mkdir(path.join(q, 'question-bank'), { recursive: true });
  await writeFile(path.join(q, 'qualification.json'), JSON.stringify(rec({ id: 'geo', title: 'Pearson Edexcel A level Geography', structure: { mandatoryUnits: ['geo-1', 'geo-2b'], optionalUnits: [] }, selectedUnits: ['geo-1', 'geo-2b'], currentUnits: current, optionalChoiceComplete: true })));
  await writeFile(path.join(q, 'units.json'), JSON.stringify([rec({ id: 'geo-1', qualificationId: 'geo', code: 'Topic 1', title: 'Tectonic Processes and Hazards' }), rec({ id: 'geo-2b', qualificationId: 'geo', code: 'Topic 2B', title: 'Coastal Landscapes and Change' })]));
  await writeFile(path.join(q, 'topics.json'), JSON.stringify([
    rec({ id: 'geo-2b-5', qualificationId: 'geo', unitId: 'geo-2b', title: 'Sediment transport and deposition' }),
    rec({ id: 'geo-2b-6', qualificationId: 'geo', unitId: 'geo-2b', title: 'Weathering and mass movement' }),
    rec({ id: 'geo-1-5', qualificationId: 'geo', unitId: 'geo-1', title: 'Tectonic hazard profiles' }),
    rec({ id: 'geo-1-6', qualificationId: 'geo', unitId: 'geo-1', title: 'Disaster management' }),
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
  const call = (method, url, body, role = 'learner') => handleApi({
    match: matchApiRoute(method, url.split('?')[0]), pass: { role }, store, body, query: new URLSearchParams(url.split('?')[1] ?? ''),
    getCurriculum: () => curriculum, getAi: () => null, settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  // a quiz answer (right or wrong, and how sure) or an exam mark, n days ago
  const answer = async (topicId, ago, { correct = true, confidence = 'knew-it', exam = null } = {}) => {
    const fields = exam
      ? { bankQuestionId: `${topicId}-e01`, examId: 'x1', topicId, correct: exam[0] === exam[1], marksAwarded: exam[0], marks: exam[1], confidence: null }
      : { bankQuestionId: `${topicId}-q01`, quizId: 'z1', examId: null, topicId, correct, confidence };
    const r = newRecord('ans', { response: { value: 'an answer', author: 'learner' }, ...fields }, { createdBy: 'learner', now: daysAgo(ago) });
    await store.put(answerPath(r.id), r);
  };
  const ctx = { curriculum, now: NOW, random: () => 0, log: { log() {}, error() {}, warn() {} } };
  return { dir, store, call, curriculum, answer, ctx, done: () => rm(dir, { recursive: true, force: true }) };
}

test('labels: the five words are shared with the page; the rules in order', () => {
  assert.deepEqual(MASTERY, ['not-started', 'learning', 'keep-practising', 'secure', 'revisit']);
  assert.equal(masteryLabel('secure'), 'Looking secure');
  assert.equal(masteryLabel('nonsense'), '');
  assert.equal(Object.keys(MASTERY_LABELS).length, 5);
  const nowMs = NOW.getTime();
  const quiz = (n, { wrong = 0, unsure = 0, ago = 1 } = {}) => Array.from({ length: n }, (_, i) => ({ at: daysAgo(ago).getTime(), correct: i >= wrong, unsure: i >= wrong && i < wrong + unsure }));
  const ev = (q, exam = []) => ({ quiz: q, exam, answers: q.length + exam.length, lastAt: Math.max(0, ...q.map((x) => x.at), ...exam.map((x) => x.at)) });
  assert.equal(masteryOf(undefined, { nowMs }), 'not-started');
  assert.equal(masteryOf(ev(quiz(4)), { nowMs }), 'learning', 'fewer than 5 answers');
  assert.equal(masteryOf(ev(quiz(6)), { nowMs }), 'secure');
  assert.equal(masteryOf(ev(quiz(6, { wrong: 1, unsure: 1 })), { nowMs }), 'secure', 'a third exactly is not more than a third');
  assert.equal(masteryOf(ev(quiz(6, { wrong: 2, unsure: 1 })), { nowMs }), 'keep-practising', 'wrong or unsure on more than a third');
  assert.equal(masteryOf(ev(quiz(6), [{ at: nowMs, awarded: 5, marks: 12 }]), { nowMs }), 'keep-practising', 'under half the exam marks');
  assert.equal(masteryOf(ev(quiz(6), [{ at: nowMs, awarded: 6, marks: 12 }]), { nowMs }), 'secure', 'half the exam marks is enough');
  assert.equal(masteryOf(ev(quiz(6, { ago: 30 })), { nowMs }), 'revisit', 'not revised for 30 days');
  assert.equal(masteryOf(ev(quiz(6, { ago: 30 })), { nowMs, lastRevisedMs: daysAgo(3).getTime() }), 'secure', 'a Revise chat counts as revising');
  assert.equal(masteryOf(ev(quiz(6)), { nowMs, mockDays: 14 }), 'revisit', 'a mock within 14 days');
  assert.equal(masteryOf(ev(quiz(6)), { nowMs, mockDays: 15 }), 'secure');
  assert.equal(masteryOf(ev(quiz(6, { wrong: 3 })), { nowMs, mockDays: 3 }), 'keep-practising', 'a mock never hides a weak topic');
  // only the latest answers count, so a topic can improve
  const old = Array.from({ length: 10 }, () => ({ at: daysAgo(20).getTime(), correct: false, unsure: false }));
  const recent = Array.from({ length: MASTERY_RULES.recentQuiz }, () => ({ at: daysAgo(1).getTime(), correct: true, unsure: false }));
  assert.equal(needsPractice({ quiz: [...recent, ...old], exam: [] }), false);
});

test('mocks: open assessment tasks dated today or later, soonest first; topics only once confirmed', () => {
  const t = (id, extra) => ({ id, title: id, kind: 'assessment', deadline: '2026-12-15', ...extra });
  const mocks = upcomingMocks([
    t('t1', { mockTopicIds: ['a'], mockConfirmed: true }),
    t('t2', { deadline: '2026-12-08', mockTopicIds: ['b'] }),
    t('t3', { deadline: '2026-12-05' }),
    t('t4', { kind: 'homework' }),
    t('t5', { deletedAt: '2026-12-01' }),
    t('t6', { deadline: null }),
  ], '2026-12-06');
  assert.deepEqual(mocks.map((m) => [m.taskId, m.days, m.confirmed, m.topicIds]), [['t2', 2, false, []], ['t1', 9, true, ['a']]]);
});

test('Surprise me rules: mock topics first, then weaker and staler; the activity follows A-031 §3', () => {
  assert.ok(topicNeed('secure', { daysSince: 1, mockDays: 20 }) > topicNeed('keep-practising', { daysSince: 90 }));
  assert.ok(topicNeed('secure', { daysSince: 1, mockDays: 3 }) > topicNeed('secure', { daysSince: 1, mockDays: 30 }), 'a sooner mock first');
  assert.ok(topicNeed('keep-practising', { daysSince: 1 }) > topicNeed('secure', { daysSince: 20 }));
  const good = { quiz: [{ correct: true }, { correct: true }, { correct: true }] };
  const weak = { quiz: [{ correct: false }, { correct: true }] };
  const both = { quiz: true, exam: true };
  assert.equal(surpriseActivity(undefined, { daysSince: 1, has: both }), 'quiz', 'never quizzed');
  assert.equal(surpriseActivity(weak, { daysSince: 1, has: both }), 'quiz', 'keeps getting it wrong');
  assert.equal(surpriseActivity(good, { daysSince: 1, has: both }), 'exam', 'secure on the quiz');
  assert.equal(surpriseActivity(good, { daysSince: 61, has: both }), 'review', 'not touched for over 60 days');
  assert.equal(surpriseActivity(good, { daysSince: 1, has: { quiz: true, exam: false } }), 'quiz', 'no exam questions: a quiz');
  assert.equal(surpriseActivity(undefined, { daysSince: 1, has: { quiz: false, exam: false } }), 'review', 'no banks: Review the topic');
});

test('revision view, Surprise me and a mock quiz, end to end', async () => {
  const s = await setup();
  try {
    assert.equal((await s.call('GET', '/api/revision/surprise')).status, 409, 'nothing to go on yet');
    for (let i = 0; i < 6; i += 1) await s.answer('geo-2b-5', 2);
    for (let i = 0; i < 6; i += 1) await s.answer('geo-2b-6', 3, { correct: i >= 3 });
    await s.answer('geo-1-5', 5);
    for (let i = 0; i < 5; i += 1) await s.answer('geo-1-6', 40);
    let view = await revisionView(s.store, s.ctx);
    assert.deepEqual(view.labels, { 'geo-2b-5': 'secure', 'geo-2b-6': 'keep-practising', 'geo-1-5': 'learning', 'geo-1-6': 'revisit' });
    assert.deepEqual(view.mocks, []);
    let pick = await surpriseMe(s.store, s.ctx);
    assert.equal(pick.topic.id, 'geo-2b-6', 'the weakest topic first');
    assert.equal(pick.activity, 'quiz');
    assert.equal(pick.reason, 'This one needs more practice.');

    // a mock: an assessment task; its topics proposed from the units he is studying now
    const task = await createTask(s.store, { title: 'Geography mock Paper 2', kind: 'assessment', deadline: '2026-12-15', qualificationId: 'geo' }, { curriculum: s.curriculum });
    let proposal = (await s.call('GET', `/api/revision/mocks/${task.id}`)).body;
    assert.equal(proposal.confirmed, false);
    assert.deepEqual(proposal.units.map((u) => [u.id, u.current, u.topics.map((t) => t.checked)]), [['geo-2b', true, [true, true]], ['geo-1', false, [false, false]]]);
    view = await revisionView(s.store, s.ctx);
    assert.deepEqual(view.mocks.map((m) => [m.confirmed, m.topics]), [[false, 0]], 'unconfirmed topics do not count yet');
    assert.equal((await s.call('POST', '/api/quizzes', { scope: 'mock', id: task.id })).status, 404, 'no quiz until he confirms');

    // he unticks one and confirms
    const saved = await s.call('PATCH', `/api/tasks/${task.id}`, { mockTopicIds: ['geo-2b-5'], mockConfirmed: true, qualificationId: 'geo' });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.body.task.mockTopicIds, ['geo-2b-5']);
    assert.equal((await s.call('PATCH', `/api/tasks/${task.id}`, { mockTopicIds: ['made-up'] })).status, 400, 'only real topics');
    proposal = (await s.call('GET', `/api/revision/mocks/${task.id}`)).body;
    assert.deepEqual(proposal.units[0].topics.map((t) => t.checked), [true, false], 'his own choice once confirmed');
    view = await revisionView(s.store, s.ctx);
    assert.equal(view.labels['geo-2b-5'], 'revisit', 'secure, with a mock on it in 9 days');
    assert.deepEqual(view.mocks.map((m) => [m.taskId, m.days, m.confirmed, m.topics]), [[task.id, 9, true, 1]]);
    pick = await surpriseMe(s.store, s.ctx);
    assert.equal(pick.topic.id, 'geo-2b-5', 'mock topics come first');
    assert.equal(pick.activity, 'quiz', 'secure on the quiz, but no exam questions here, so a quiz');
    assert.equal(pick.reason, 'Your mock on Tuesday 15 December covers this.');
    const quiz = (await s.call('POST', '/api/quizzes', { scope: 'mock', id: task.id })).body;
    assert.equal(quiz.quiz.title, 'Geography mock Paper 2');
    assert.ok(quiz.items.length && quiz.items.every((i) => i.topicId === 'geo-2b-5'), 'only the mock\'s topics');
    // on the test's own clock (through the route, a mock dated in the past has gone)
    const options = await quizOptions(s.store, s.ctx);
    assert.equal(options.labels['geo-2b-6'], 'keep-practising');
    assert.equal(options.mocks[0].taskId, task.id);
    // WP-160 (owner's choice 2A): weak spots in one unit
    assert.deepEqual(options.subjects[0].units.map((u) => [u.unitId, u.weak]), [['geo-2b', true]]);
    const weakUnit = await s.call('POST', '/api/quizzes', { scope: 'weak', id: 'geo-2b' });
    assert.equal(weakUnit.status, 201);
    assert.ok(weakUnit.body.items.every((i) => i.topicId === 'geo-2b-6'), 'only the topic he got wrong');
    assert.equal(weakUnit.body.quiz.title, 'Topic 2B: Coastal Landscapes and Change');

    // a homework task is not a mock
    const hw = await createTask(s.store, { title: 'Coasts homework', kind: 'homework', topicIds: ['geo-2b-6'] }, { curriculum: s.curriculum });
    assert.equal((await s.call('GET', `/api/revision/mocks/${hw.id}`)).status, 409);
    assert.equal((await s.call('GET', '/api/revision/mocks/t-missing-1')).status, 404);
    // learner only
    assert.equal((await s.call('GET', '/api/revision/surprise', null, 'parent')).status, 403);
    assert.equal((await s.call('GET', `/api/revision/mocks/${task.id}`, null, 'parent')).status, 403);
  } finally { await s.done(); }
});

test('a mock with no subject: he picks it; every unit he studies is ticked when none is marked current', async () => {
  const s = await setup({ current: [] });
  try {
    const { writeFile: w } = await import('node:fs/promises');
    await w(path.join(s.dir, 'profile', 'subjects.json'), JSON.stringify({ subjects: [] }));
    const task = await createTask(s.store, { title: 'End of year test', kind: 'assessment', deadline: '2026-12-20' }, { curriculum: s.curriculum });
    const picked = await mockTopics(s.store, task.id, 'geo', s.ctx);
    assert.equal(picked.qualId, 'geo');
    assert.ok(picked.units.every((u) => u.topics.every((t) => t.checked)));
  } finally { await s.done(); }
});

test('A-031 §4: a mock or real exam, or a revision task, never hides model answers; other open tasks still do', async () => {
  const s = await setup();
  try {
    await createTask(s.store, { title: 'Mock', kind: 'assessment', topicIds: ['geo-2b-5'] }, { curriculum: s.curriculum });
    await createTask(s.store, { title: 'Revise coasts', kind: 'revision', topicIds: ['geo-2b-5'] }, { curriculum: s.curriculum });
    assert.equal(await openTaskForTopic(s.store, 'geo-2b-5'), null);
    const hw = await createTask(s.store, { title: 'Essay', kind: 'homework', topicIds: ['geo-2b-5'] }, { curriculum: s.curriculum });
    assert.equal((await openTaskForTopic(s.store, 'geo-2b-5'))?.id, hw.id);
  } finally { await s.done(); }
});

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, listeners: {}, value: '', ownText: '', disabled: false, checked: false, open: false, hidden: false, className: '' }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  removeAttribute(n) { delete this.attributes[n]; }
  append(...n) { this.children.push(...n); }
  replaceChildren(...n) { this.children = [...n]; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
}
const doc = { createElement: (t) => new El(t) };
const buttons = (el) => el.all((e) => e.tagName === 'BUTTON');
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };

test('Learn and Revise: labels beside topics and on the topic; Surprise me; Exams and mocks; the suggestion leads', () => {
  const calls = [];
  const on = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, ...a]) });
  const quiz = {
    has: () => true, hasExam: () => true, subjects: [],
    labels: { 'geo-2b-5': 'secure' },
    mocks: [{ taskId: 't1', title: 'Geography mock', confirmed: true, topics: 3 }, { taskId: 't2', title: 'History test', confirmed: false, topics: 0 }],
  };
  const units = [{ id: 'geo-2b', title: 'Coasts', current: true, topics: [{ id: 'geo-2b-5', title: 'Sediment transport' }, { id: 'geo-2b-6', title: 'Weathering' }] }];
  let card = learnStart(doc, { state: { topic: null, subject: 'geo', topics: units[0].topics, units }, subjects: [{ id: 'geo', label: 'Geography' }], quiz, on });
  const options = card.all((e) => e.tagName === 'OPTION').map((o) => o.textContent);
  assert.ok(options.includes('Sediment transport · Looking secure'));
  assert.ok(options.includes('Weathering · Not started'));
  const byId = (c, id) => c.all((e) => e.attributes.id === id)[0];
  assert.match(card.textContent, /More ways to revise/);
  byId(card, 'learn-surprise').listeners.click();
  assert.deepEqual(calls.at(-1), ['surprise']);
  assert.match(card.textContent, /Exams and mocks/);
  buttons(card).find((b) => b.textContent === LEARN_TEXT.mockQuiz('Geography mock')).listeners.click();
  assert.deepEqual(calls.at(-1), ['startMixed', 'mock', 't1']);
  assert.match(card.textContent, /Check the topics for “History test” on its task/);
  card = learnStart(doc, { state: { topic: { id: 'geo-2b-5', title: 'Sediment transport' }, mode: 'revise', suggest: { topicId: 'geo-2b-5', activity: 'exam', reason: 'Your mock on Tuesday 15 December covers this.' } }, quiz, on });
  assert.match(card.textContent, /Sediment transport · Looking secure/);
  assert.match(card.textContent, /Your mock on Tuesday 15 December covers this\. Suggested: an exam question\./);
  assert.match(byId(card, 'learn-exam').className, /\blead\b/);
  assert.match(byId(card, 'learn-exam').textContent, /Suggested/);
  assert.doesNotMatch(byId(card, 'learn-review').className, /\blead\b/);
  card = learnStart(doc, { state: { topic: null, surprise: { busy: true } }, quiz, ready: true, on });
  assert.equal(byId(card, 'learn-surprise').disabled, true);
  assert.match(byId(card, 'learn-surprise').textContent, new RegExp(LEARN_TEXT.surprising));
  const app = read('web/chat-app.js');
  assert.match(app, /surprise: \(\) => surpriseMe\(\)/);
  assert.match(app, /onTaskChanged: \(\) => \{ quizInfo = undefined; loadMenu\(\); \}/, 'labels refresh after a task changes');
});

test('the task panel: Topics in this mock, ticked from the proposal; confirm sends his ticks', async () => {
  assert.deepEqual(mockChanges({ qualId: null, units: [] }, new Set()), { error: MOCK_TEXT.needSubject });
  const view = { qualId: 'geo', subjects: [], confirmed: false, units: [{ id: 'u1', title: 'Coasts', current: true, topics: [{ id: 'a', title: 'A', checked: true }, { id: 'b', title: 'B', checked: false }] }] };
  assert.deepEqual(mockChanges(view, new Set()), { error: MOCK_TEXT.needOne });
  assert.deepEqual(mockChanges(view, new Set(['a', 'zzz'])), { body: { mockTopicIds: ['a'], mockConfirmed: true, qualificationId: 'geo' } });
  const ids = { 'task-panel-mock': new El('details'), 'task-panel-mock-label': new El('summary'), 'task-panel-mock-body': new El('div'), 'task-panel-mock-status': new El('p') };
  const pageDoc = { createElement: (t) => new El(t), getElementById: (id) => ids[id] ?? null };
  const sent = [];
  const api = {
    mockTopics: async () => ({ kind: 'ok', body: view }),
    updateTask: async (id, body) => { sent.push([id, body]); return { kind: 'ok', body: { task: { id, kind: 'assessment', qualificationId: 'geo', ...body } } }; },
  };
  const saved = [];
  const part = createTaskMock({ api, doc: pageDoc, onSaved: (t) => saved.push(t.id) });
  part.setTutor(true);
  part.show('t1', { id: 't1', kind: 'homework' });
  assert.equal(ids['task-panel-mock'].hidden, true, 'only for a mock or real exam');
  part.show('t1', { id: 't1', kind: 'assessment', qualificationId: 'geo' });
  await flush();
  const body = ids['task-panel-mock-body'];
  assert.equal(ids['task-panel-mock'].hidden, false);
  assert.equal(ids['task-panel-mock'].open, true, 'opens until he confirms');
  assert.equal(ids['task-panel-mock-label'].textContent, MOCK_TEXT.unconfirmed);
  const boxes = body.all((e) => e.tagName === 'INPUT');
  assert.deepEqual(boxes.map((b) => b.checked), [true, false]);
  boxes[1].checked = true;
  boxes[1].listeners.change();
  buttons(body).find((b) => b.textContent === MOCK_TEXT.confirm).listeners.click();
  await flush();
  assert.deepEqual(sent, [['t1', { mockTopicIds: ['a', 'b'], mockConfirmed: true, qualificationId: 'geo' }]]);
  assert.deepEqual(saved, ['t1']);
  assert.equal(ids['task-panel-mock-label'].textContent, MOCK_TEXT.confirmedCount(2));
  assert.equal(ids['task-panel-mock-status'].textContent, MOCK_TEXT.saved);
  assert.match(read('web/index.html'), /<details id="task-panel-mock" class="more" hidden>/);
  assert.doesNotMatch(read('web/task-mock.js'), /innerHTML|confirm\(/);
});

test('owner\'s fixes: "1 mark", "about 1 minute", and the kind is called "Mock or real exam"', async () => {
  const page = await import('../web/shared/task-check.js');
  const server = await import('../server/domain/tasks.js');
  assert.equal(page.KIND_LABELS.assessment, 'Mock or real exam');
  assert.equal(server.KIND_LABELS.assessment, 'Mock or real exam');
  assert.equal(EXAM_TEXT.meta(1, 1), '1 mark · about 1 minute');
  assert.equal(EXAM_TEXT.meta(12, 15), '12 marks · about 15 minutes');
  assert.match(EXAM_TEXT.timeHint(1), /about 1 minute for this/);
});
