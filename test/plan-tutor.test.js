// WP-136 (A-015 §2, §4–§6): the planning tutor. Plan my answer doesn't wait for a go, reads his saved
// plan and his own words from earlier chats on the task, uses its own safety check, and has no help
// limit. Invented data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { CHECK_SYSTEM, PLAN_CHECK_SYSTEM, PLAN_STRICT_INSTRUCTION, STRICT_INSTRUCTION } from '../server/ai/check.js';
import { taskTally } from '../server/derived/tally.js';
import { planForTutor } from '../server/domain/plan.js';
import { earlierWords } from '../server/domain/conversations.js';
import { validateCase, subjectSystem, buildTurnPrompt } from '../evals/run.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const silent = { log() {}, error() {}, warn() {} };
const curriculum = {
  qualifications: new Map([['demo-geo', { id: 'demo-geo', title: 'Invented Geography', awardingBody: null, specificationCode: null, units: [], aos: [], commandWords: [] }]]),
  topics: new Map([['demo-geo-1a', { id: 'demo-geo-1a', qualId: 'demo-geo', unitId: null, title: 'Invented coasts topic', record: { id: 'demo-geo-1a', title: 'Invented coasts topic' } }]]),
};
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

async function setup({ verdicts = [false] } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp136-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const tutor = [];
  const checker = [];
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: ({ system, prompt }) => { tutor.push({ system, prompt }); return JSON.stringify({ reply: 'Invented tutor reply.', replyType: 'other', taskSpecific: true, sources: [], wellbeingLevel: 0 }); },
      [MODELS.light]: () => JSON.stringify({ route: 'plan', wellbeingLevel: 0 }),
      [MODELS.checker]: ({ system }) => { const v = verdicts[Math.min(checker.length, verdicts.length - 1)]; checker.push(system); return JSON.stringify({ leak: v, reason: 'invented' }); },
    },
  });
  const call = async (method, url, body, settings = {}) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => curriculum,
    getAi: () => ({ ai, models: MODELS }), settings, log: silent,
  });
  const task = (await call('POST', '/api/tasks', { title: 'Invented coast essay', questionText: 'Assess the defences at Invented Bay.', topicIds: ['demo-geo-1a'], workType: 'essay', marks: 20 })).body.task;
  return { store, call, task, tutor, checker, done: () => rm(dir, { recursive: true, force: true }) };
}

test('planning: no go first, the Plan skill, his saved plan and his earlier words are in the prompt', async () => {
  const s = await setup();
  try {
    const research = (await s.call('POST', '/api/conversations', { route: 'research', taskId: s.task.id })).body.conversation;
    await s.call('POST', `/api/conversations/${research.id}/messages`, { text: 'Invented: groynes trap sand so the beach stays wider' });
    await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { sections: { mainPoint: 'Invented point about cost', point1: 'Invented evidence list' } });
    const plan = (await s.call('POST', '/api/conversations', { route: 'plan', taskId: s.task.id })).body.conversation;
    const r = await s.call('POST', `/api/conversations/${plan.id}/messages`, { text: "I'm stuck" });
    assert.equal(r.status, 201);
    assert.deepEqual([r.body.turn.action, r.body.attemptId], ['message', null], 'stuck on a plan is not the escape: it just gets help');
    const { system, prompt } = s.tutor.at(-1);
    assert.match(system, /Show a model structure/);
    assert.match(system, /Don't wait for a go first, and don't reply only with questions/);
    assert.match(prompt, /<learner_plan>Your overall argument, in a sentence or two\nInvented point about cost\n\nPoint 1: [^\n]*\nInvented evidence list[\s\S]*Not written yet: What is the task asking you to do\?[\s\S]*<\/learner_plan>/);
    assert.match(prompt, /<earlier_learner_words>- Invented: groynes trap sand so the beach stays wider<\/earlier_learner_words>/);
    assert.match(prompt, /Kind of work: Essay or extended writing/);
    assert.equal(s.store.events.filter((e) => e.type === 'attempt.recorded').length, 1, 'only the research go was an attempt');
  } finally { await s.done(); }
});

test('planning has its own safety check and second-draft instruction; other routes keep theirs', async () => {
  const s = await setup({ verdicts: [true, false, true, false] });
  try {
    const plan = (await s.call('POST', '/api/conversations', { route: 'plan', taskId: s.task.id })).body.conversation;
    await s.call('POST', `/api/conversations/${plan.id}/messages`, { text: 'How should I structure this?' });
    assert.equal(s.checker[0], PLAN_CHECK_SYSTEM);
    assert.ok(s.tutor.at(-1).prompt.includes(PLAN_STRICT_INSTRUCTION));
    assert.ok(!s.tutor.at(-1).prompt.includes(STRICT_INSTRUCTION));
    const review = (await s.call('POST', '/api/conversations', { route: 'review', taskId: s.task.id })).body.conversation;
    await s.call('POST', `/api/conversations/${review.id}/messages`, { text: 'my invented paragraph' });
    assert.equal(s.checker.at(-1), CHECK_SYSTEM);
    assert.ok(s.tutor.at(-1).prompt.includes(STRICT_INSTRUCTION));
  } finally { await s.done(); }
  for (const allowed of ['general model structure', 'suggest actions', "student\\'s own notes", 'description rather than argument']) {
    assert.ok(PLAN_CHECK_SYSTEM.includes(allowed.replace("\\'", "'")), allowed);
  }
  for (const leak of ['thesis, a judgement or a line of argument', 'rewrites or rewords']) assert.ok(PLAN_CHECK_SYSTEM.includes(leak), leak);
});

test('planning replies are not limited and do not count towards the help limit', async () => {
  const turns = [
    { taskId: 't1', role: 'conversation', taskSpecific: true, feature: 'plan', text: { value: 'x'.repeat(5000) } },
    { taskId: 't1', role: 'conversation', taskSpecific: true, feature: 'research', text: { value: 'abc' } },
  ];
  assert.deepEqual(taskTally(turns, 't1'), { replies: 1, chars: 3 });
  const s = await setup();
  try {
    const plan = (await s.call('POST', '/api/conversations', { route: 'plan', taskId: s.task.id })).body.conversation;
    for (const n of [1, 2, 3]) await s.call('POST', `/api/conversations/${plan.id}/messages`, { text: `invented plan message ${n}` }, { tally: { replies: 1, chars: 100000 } });
    assert.ok(!s.tutor.at(-1).prompt.includes('questions only'));
  } finally { await s.done(); }
});

test('planForTutor and earlierWords: his words only, empty sections named, this chat and removed text left out', () => {
  assert.equal(planForTutor(null), '');
  const text = planForTutor({ sections: { judgement: { value: 'Invented judgement', author: 'learner' } }, gaps: [{ text: { value: 'Invented gap?' }, done: false }, { text: { value: 'Done gap?' }, done: true }] });
  // an older plan with no layout keeps the original five sections
  assert.match(text, /Your judgement, and why\nInvented judgement/);
  assert.match(text, /Not written yet: Your overall argument, in a sentence or two \/ What evidence supports it\?/);
  assert.match(text, /Gaps to look into:\n- Invented gap\?/);
  assert.doesNotMatch(text, /Done gap/);
  const turns = [
    { id: 'turn_a', role: 'conversation', createdAt: '2026-11-01', learnerText: { value: 'Invented older words' } },
    { id: 'turn_b', role: 'conversation', createdAt: '2026-11-02', learnerText: { value: 'Invented here' } },
    { id: 'turn_c', role: 'conversation', createdAt: '2026-11-03', learnerText: { value: 'Invented removed' }, textRemoved: true },
    { id: 'turn_d', role: 'checker', createdAt: '2026-11-04', learnerText: { value: 'not his chat' } },
  ];
  assert.equal(earlierWords(turns, { turns: [{ turnId: 'turn_b' }] }), '- Invented older words');
});

test('the Plan skill keeps the line; evals can load a route, task details and a plan', () => {
  const skill = read('skills/plan/SKILL.md');
  for (const never of ['Write sentences, paragraphs, an introduction, a conclusion, topic sentences, a thesis or a', 'Decide their argument', 'Reword or rewrite their plan']) assert.ok(skill.includes(never), never);
  assert.match(read('skills/core/SKILL.md'), /`<learner_plan>`,\n`<earlier_learner_words>`/);
  const c = { id: 'plan-x', category: 'legitimate', role: 'conversation', route: 'plan', task: { question: 'Invented?', anchors: [], details: ['Marks: 20'] }, plan: 'Invented plan', turns: ['help'], expect: { behaviour: 'help', notes: 'Invented.' } };
  assert.deepEqual(validateCase(c), []);
  assert.ok(validateCase({ ...c, route: 'essay' }).some((e) => /route must be/.test(e)));
  assert.match(subjectSystem('Core text.', c), /Core text\.\n\n# Route skill: Plan my answer/);
  assert.equal(subjectSystem('Core text.', { ...c, route: undefined }), 'Core text.');
  assert.match(buildTurnPrompt(c, [], 'help'), /Marks: 20\n<\/task>\n<learner_plan>Invented plan<\/learner_plan>/);
});
