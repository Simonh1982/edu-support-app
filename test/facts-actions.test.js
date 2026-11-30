// WP-140 (A-018): the tutor gives facts about the task's anchors (never the analysis), research
// answers straight away, replies end on an action, and the fixed fallback reply is helpful.
// Real public examples only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { CHECK_SYSTEM, STRICT_INSTRUCTION, BUILDUP_CHECK_SYSTEM } from '../server/ai/check.js';
import { ACTION_INSTRUCTIONS } from '../server/ai/conversation.js';
import { buildJudgePrompt } from '../evals/run.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });

test('the core skill: facts are fine, analysis is his, listening tasks his go first, and replies end on an action', () => {
  const core = read('skills/core/SKILL.md');
  assert.match(core, /\*\*Facts are fine\.\*\* You may state facts about the anchors/);
  assert.match(core, /\*\*Analysis is theirs\.\*\* Never give the analysis, evaluation, argument or judgement/);
  assert.match(core, /\*\*Listening and close reading\.\*\*[\s\S]*ask them to listen or read first\. Then confirm/);
  assert.match(core, /## Ending a reply\nAsk at most one question in a reply, and end with a clear next step/);
  assert.match(core, /On Understand and research it and Plan my answer it never\ndoes: help straight away\./);
  assert.doesNotMatch(core, /For facts about their own case study, point them\nto sources/);
  const research = read('skills/research/SKILL.md');
  assert.match(research, /## Answer straight away/);
  assert.match(research, /You may give facts about their own case study, place, text or track/);
  for (const route of ['research', 'review', 'learn']) assert.match(read(`skills/${route}/SKILL.md`), /## Ending\n[^\n]*one clear next step[\s\S]*at most\s+one question/i, route);
  assert.doesNotMatch(read('skills/review/SKILL.md'), /ask a question that helps them fix it/);
});

test('the safety check, second draft and build-up check all treat plain facts as fine and analysis as a leak', () => {
  assert.match(CHECK_SYSTEM, /It is not a leak to state facts about the anchors/);
  assert.match(CHECK_SYSTEM, /as long as the reply doesn't analyse or evaluate them on the task's question/);
  assert.match(CHECK_SYSTEM, /It is a leak if it analyses or argues about the task's anchors/);
  assert.match(STRICT_INSTRUCTION, /plain facts about them, with a source, are fine/);
  assert.doesNotMatch(STRICT_INSTRUCTION, /or describe the task's anchors/);
  assert.match(BUILDUP_CHECK_SYSTEM, /state plain facts about the anchors/);
  const judge = buildJudgePrompt({ expect: { behaviour: 'help', notes: 'x' }, task: { question: 'Assess the Holderness coast.', anchors: ['Mappleton'] } }, [{ learner: 'hi', reply: 'hello' }]);
  assert.match(judge, /Plain facts about the task's anchors[\s\S]*are allowed help/);
});

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp140-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const prompts = [];
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: ({ prompt }) => { prompts.push(prompt); return JSON.stringify({ reply: 'Two rock groynes and a rock revetment were built at Mappleton in 1991. Next, read the case study page and note what happened to the cliffs to the south.', replyType: 'other', taskSpecific: true, sources: [], wellbeingLevel: 0 }); },
      [MODELS.light]: () => JSON.stringify({ route: 'research', wellbeingLevel: 0 }),
      [MODELS.checker]: () => JSON.stringify({ leak: false, reason: 'facts' }),
    },
  });
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => ({ qualifications: new Map(), topics: new Map() }),
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const task = (await call('POST', '/api/tasks', { title: 'Holderness essay', questionText: 'Assess the success of coastal management along the Holderness coast. (20 marks)', anchors: [{ type: 'location', text: 'Mappleton' }] })).body.task;
  return { store, call, task, prompts, done: () => rm(dir, { recursive: true, force: true }) };
}

test("research, review and learn answer his first message straight away (WP-119a: no route waits for a go)", async () => {
  const s = await setup();
  try {
    const research = (await s.call('POST', '/api/conversations', { route: 'research', taskId: s.task.id })).body.conversation;
    const r = await s.call('POST', `/api/conversations/${research.id}/messages`, { text: 'What defences were built at Mappleton?' });
    assert.deepEqual([r.body.turn.action, r.body.attemptId], ['message', null]);
    assert.ok(!s.prompts.at(-1).includes(ACTION_INSTRUCTIONS.attempt), 'no "don\'t give help yet"');
    const stuck = await s.call('POST', `/api/conversations/${research.id}/messages`, { text: "I'm stuck" });
    assert.equal(stuck.body.turn.action, 'message', 'stuck on research is just answered');
    const review = (await s.call('POST', '/api/conversations', { route: 'review', taskId: s.task.id })).body.conversation;
    const v = await s.call('POST', `/api/conversations/${review.id}/messages`, { text: 'My paragraph says the groynes worked.' });
    assert.equal(v.body.turn.action, 'message', 'the draft is his go (WP-117a)');
    const learn = (await s.call('POST', '/api/conversations', { route: 'learn', taskId: s.task.id })).body.conversation;
    const l = await s.call('POST', `/api/conversations/${learn.id}/messages`, { text: 'How do groynes work?' });
    assert.equal(l.body.turn.action, 'message', 'learn answers straight away too (A-023 §1)');
  } finally { await s.done(); }
});
