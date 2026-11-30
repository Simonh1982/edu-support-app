// WP-119a (A-023): Learn something. Helpful first (no go first); knowledge-check questions saved as
// Question items and his answers as Answers with his confidence; model answers only without an open
// task on the topic. Real public examples only (plate tectonics: magnitude scales).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { parseQuestion, parseMark, questionPath, MODEL_ANSWER_OK, MODEL_ANSWER_NO, LEARN_INSTRUCTION } from '../server/domain/knowledge.js';
import { aiTurnPath } from '../server/domain/work.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const QUESTION = { prompt: 'About how many times more energy does a magnitude 7 earthquake release than a magnitude 5?', type: 'calculation', marks: 1, markingPoints: ['Two steps: 32 × 32, about 1,000 times'], ao: 'AO1', number: 1, of: 3 };
const curriculum = {
  qualifications: new Map([['demo-geo', { id: 'demo-geo', title: 'Geography', units: [], topics: [], aos: [], commandWords: [] }]]),
  topics: new Map([['demo-geo-1-5', { id: 'demo-geo-1-5', qualId: 'demo-geo', unitId: null, title: 'Tectonic hazard profiles', record: { id: 'demo-geo-1-5', title: 'Tectonic hazard profiles' } }]]),
};

test('questions and marks from the reply: fixed types, sane marks, marking points kept, anything else ignored', () => {
  assert.deepEqual(parseQuestion(QUESTION), { ...QUESTION });
  assert.deepEqual(parseQuestion({ prompt: '  Define magnitude. ', type: 'essay', marks: 99, markingPoints: ['', 7, 'Energy released'] }),
    { prompt: 'Define magnitude.', type: 'recall', marks: 1, markingPoints: ['Energy released'], ao: null, number: null, of: null });
  assert.equal(parseQuestion({ prompt: ' ' }), null);
  assert.equal(parseQuestion('What?'), null);
  assert.deepEqual(parseMark({ correct: true, marks: 1 }, 1), { correct: true, marks: 1 });
  assert.deepEqual(parseMark({ correct: 'yes', marks: 5 }, 1), { correct: null, marks: null });
  assert.deepEqual(parseMark(null, 1), { correct: null, marks: null });
});

async function setup({ levels = [0], verdicts = [false] } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp119a-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const prompts = [];
  const checks = [];
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: ({ prompt }) => {
        prompts.push(prompt);
        const level = levels[Math.min(prompts.length - 1, levels.length - 1)];
        if (prompt.includes('Their message answers question')) {
          return JSON.stringify({ reply: 'Right: two steps multiply, 32 × 32 is about 1,000. Next: question 2.', replyType: 'feedback', taskSpecific: false, sources: [], wellbeingLevel: level, mark: { correct: true, marks: 1 }, question: { ...QUESTION, prompt: 'What does the Mercalli scale measure?', type: 'recall', number: 2 } });
        }
        return JSON.stringify({ reply: 'Each whole step on the Moment Magnitude scale releases about 32 times more energy. Try this one.', replyType: 'other', taskSpecific: false, sources: [], wellbeingLevel: level, question: QUESTION });
      },
      [MODELS.light]: () => 'not a layout',
      [MODELS.checker]: () => { const v = verdicts[Math.min(checks.length, verdicts.length - 1)]; checks.push(v); return JSON.stringify({ leak: v, reason: 'invented' }); },
    },
  });
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => curriculum,
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const conv = (await call('POST', '/api/conversations', { route: 'learn', topicId: 'demo-geo-1-5' })).body.conversation;
  const say = (body) => call('POST', `/api/conversations/${conv.id}/messages`, body);
  const files = async (folder) => {
    const out = [];
    const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) { const p = path.join(d, e.name); if (e.isDirectory()) await walk(p); else out.push(JSON.parse(await readFile(p, 'utf8'))); } };
    await walk(path.join(dir, folder));
    return out;
  };
  return { store, call, conv, say, prompts, checks, files, done: () => rm(dir, { recursive: true, force: true }) };
}

test('learn answers straight away and sets a question card; the Question item keeps its marking points, the screen never sees them', async () => {
  const s = await setup();
  try {
    const r = await s.say({ text: 'I did badly on the magnitude scale questions in my mock.' });
    assert.equal(r.status, 201);
    assert.equal(r.body.turn.action, 'message', 'no go first (A-023 §1)');
    assert.ok(s.prompts[0].includes(LEARN_INSTRUCTION));
    assert.deepEqual(r.body.turn.question, { id: r.body.turn.question.id, prompt: QUESTION.prompt, type: 'calculation', marks: 1, number: 1, of: 3 });
    const [q] = await s.files('questions');
    assert.deepEqual([q.prompt.author, q.markingPoints[0], q.topicId, q.qualId, q.conversationId, q.turnId, q.createdBy],
      ['ai', { value: QUESTION.markingPoints[0], author: 'ai' }, 'demo-geo-1-5', 'demo-geo', s.conv.id, r.body.turn.id, 'ai']);
    assert.equal(q.generatedBy.model, MODELS.conversation);
    assert.equal((await s.store.read(aiTurnPath(r.body.turn.id))).questionId, q.id);
    assert.ok(!JSON.stringify(s.store.events).includes('magnitude'), 'events hold no text');
  } finally { await s.done(); }
});

test('his answer is marked with his confidence and saved once; the next question comes with the feedback; model answer allowed', async () => {
  const s = await setup();
  try {
    const q = (await s.say({ text: 'Teach me magnitude scales.' })).body.turn.question;
    assert.equal((await s.say({ text: '1000', answerTo: q.id, confidence: 'certain' })).status, 400);
    const r = await s.say({ text: '1000', answerTo: q.id, confidence: 'fairly-sure', timeMs: 41000 });
    assert.equal(r.status, 201);
    assert.deepEqual(r.body.turn.answered, { correct: true, marks: 1 });
    assert.equal(r.body.turn.question.prompt, 'What does the Mercalli scale measure?');
    const prompt = s.prompts.at(-1);
    assert.match(prompt, /Their message answers question 1 of 3: "About how many times more energy/);
    assert.match(prompt, /Marking points:\n- Two steps: 32 × 32/);
    assert.ok(prompt.includes(MODEL_ANSWER_OK) && !prompt.includes(MODEL_ANSWER_NO));
    const [a] = await s.files('answers');
    assert.deepEqual([a.questionId, a.response, a.correct, a.marksAwarded, a.confidence, a.timeMs, a.createdBy],
      [q.id, { value: '1000', author: 'learner' }, true, 1, 'fairly-sure', 41000, 'learner']);
    assert.equal((await s.say({ text: 'about 1000', answerTo: q.id })).status, 409, 'answered once');
    const reopened = (await s.call('GET', `/api/conversations/${s.conv.id}`)).body.conversation;
    assert.deepEqual(reopened.turns.map((t) => [Boolean(t.question), t.questionAnswered]), [[true, true], [true, false]]);
    assert.ok(s.store.events.some((e) => e.type === 'answer.recorded' && e.payload.confidence === 'fairly-sure' && e.payload.correct === true));
  } finally { await s.done(); }
});

test('an answer to another chat\'s question is refused; a level-2 answer saves nothing; a held-back reply sets no question', async () => {
  const s = await setup({ levels: [0, 2] });
  try {
    const q = (await s.say({ text: 'Teach me magnitude scales.' })).body.turn.question;
    const other = (await s.call('POST', '/api/conversations', { route: 'learn' })).body.conversation;
    assert.equal((await s.call('POST', `/api/conversations/${other.id}/messages`, { text: '1000', answerTo: q.id })).status, 404);
    const r = await s.say({ text: 'invented personal words', answerTo: q.id });
    assert.equal(r.status, 201);
    assert.equal(r.body.turn.answered, null);
    assert.deepEqual(await s.files('answers'), []);
    assert.equal((await s.files('questions')).length, 1, 'no new question beside care');
  } finally { await s.done(); }
});

test('on a topic with an open task: the tutor is told, the reply is checked, and no model answer', async () => {
  const s = await setup({ verdicts: [false] });
  try {
    await s.call('POST', '/api/tasks', { title: 'Hazard profiles essay', questionText: 'Compare the hazard profiles of the 2010 Haiti and Chile earthquakes.', topicIds: ['demo-geo-1-5'] });
    const q = (await s.say({ text: 'Teach me hazard profiles.' })).body.turn.question;
    assert.match(s.prompts.at(-1), /Compare the hazard profiles of the 2010 Haiti and Chile earthquakes/);
    assert.equal(s.checks.length, 1, 'checked');
    await s.say({ text: 'intensity', answerTo: q.id, confidence: 'unsure' });
    assert.ok(s.prompts.at(-1).includes(MODEL_ANSWER_NO));
  } finally { await s.done(); }
  const held = await setup({ verdicts: [true] });
  try {
    await held.call('POST', '/api/tasks', { title: 'Hazard profiles essay', questionText: 'Compare the hazard profiles of the 2010 Haiti and Chile earthquakes.', topicIds: ['demo-geo-1-5'] });
    const r = await held.say({ text: 'Teach me hazard profiles.' });
    assert.equal(r.body.turn.question, null);
    assert.deepEqual(await held.files('questions'), []);
  } finally { await held.done(); }
});

test('the learn skill: straight away, short sections, worked examples, the exact mistake, learning sources, cards', () => {
  const skill = read('skills/learn/SKILL.md');
  for (const line of ['Answer straight away', 'Short sections, one idea at a time', 'worked example step by step', 'practice numbers',
    'name the exact slip', 'learning resources', 'Academic papers\n   only when they ask', 'question cards', 'A model answer only after they have answered',
    'never the task itself']) assert.ok(skill.includes(line), line);
  assert.doesNotMatch(skill, /## Help on this route|## The student's attempt/);
});
