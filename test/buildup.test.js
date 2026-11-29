// WP-139 (A-015 §6): the build-up check replaces the per-task help limit in research and review.
// After a warning sign (a reply the safety check had to rewrite or block), the checker reads the
// recent replies on the task together; if they add up to too much, the chat steps back to pointing
// at sources until three replies pass. Never questions only. Real public examples only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { BUILDUP_CHECK_SYSTEM, CHECK_SYSTEM, STEP_BACK_INSTRUCTION, buildUpText, BUILDUP_LIMITS } from '../server/ai/check.js';
import { stepBackActive, recentReplies, RELAX_AFTER } from '../server/derived/buildup.js';
import { aiTurnPath } from '../server/domain/work.js';
import { loadConfig } from '../server/config.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });

test('stepping back: on after a build-up finding, off after three passing replies; a new finding starts again', () => {
  const pass = { checkResult: 'passed' };
  assert.equal(stepBackActive([pass, pass]), false);
  assert.equal(stepBackActive([{ checkResult: 'regenerated', buildUp: true }]), true);
  assert.equal(stepBackActive([{ buildUp: true }, pass, pass]), true);
  assert.equal(stepBackActive([{ buildUp: true }, pass, { checkResult: 'regenerated', buildUp: false }, pass, pass]), false, 'three passes, a fine build-up check in between');
  assert.equal(stepBackActive([{ buildUp: true }, pass, pass, { buildUp: true }, pass]), true);
  assert.equal(RELAX_AFTER, 3);
});

test('the replies read together: research and review, newest first, whole replies within the limit', () => {
  const t = (at, feature, text, extra = {}) => ({ role: 'conversation', feature, createdAt: `2026-11-29T1${at}:00:00Z`, text: { value: text }, ...extra });
  const turns = [t(1, 'research', 'older'), t(3, 'review', 'newest'), t(2, 'plan', 'a plan reply'), t(4, 'research', 'removed', { textRemoved: true }), { ...t(5, 'research', 'x'), role: 'checker' }];
  assert.deepEqual(recentReplies(turns), ['newest', 'older']);
  const text = buildUpText(['The newest reply.', 'An earlier reply.']);
  assert.equal(text, 'Newest reply:\nThe newest reply.\n\nEarlier reply:\nAn earlier reply.');
  const long = buildUpText(Array.from({ length: 12 }, () => 'x'.repeat(2000)));
  assert.ok(long.length <= BUILDUP_LIMITS.chars + 100);
  assert.equal((long.match(/reply:/g) ?? []).length, 3, 'whole replies only');
});

const LEAKY = 'The defences at Holderness worked because the leaky paragraph says so.';
const SAFE = 'Have a look at the Environment Agency pages on the Holderness coast. What do they say about the groynes at Mappleton?';

async function setup(verdicts) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp139-'));
  const logs = [];
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const tutor = [];
  const checks = [];
  const state = { replies: [SAFE] };
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: ({ prompt }) => { tutor.push(prompt); return JSON.stringify({ reply: state.replies[Math.min(tutor.length - 1, state.replies.length - 1)], replyType: 'other', taskSpecific: true, sources: [], wellbeingLevel: 0 }); },
      [MODELS.light]: () => JSON.stringify({ route: 'research', wellbeingLevel: 0 }),
      [MODELS.checker]: ({ system }) => {
        checks.push(system);
        const v = verdicts(system, checks.length);
        return v === 'unclear' ? 'not sure' : JSON.stringify({ leak: v, reason: 'invented' });
      },
    },
  });
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => ({ qualifications: new Map(), topics: new Map() }),
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log: (m) => logs.push(m), error: () => {}, warn: () => {} },
  });
  const task = (await call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess the success of coastal management along the Holderness coast. (20 marks)', anchors: [{ type: 'location', text: 'Holderness coast' }] })).body.task;
  const conv = (await call('POST', '/api/conversations', { route: 'research', taskId: task.id })).body.conversation;
  const say = (text) => call('POST', `/api/conversations/${conv.id}/messages`, { text });
  return { store, call, say, tutor, checks, logs, state, task, done: () => rm(dir, { recursive: true, force: true }) };
}

test('a rewritten reply prompts the build-up check; if it finds too much the chat points to sources, never questions only, until three replies pass', async () => {
  // the first reply leaks once and is rewritten; the build-up check then finds too much
  let leakOnce = true;
  const s = await setup((system) => {
    if (system === BUILDUP_CHECK_SYSTEM) return true;
    if (leakOnce) { leakOnce = false; return true; }
    return false;
  });
  try {
    s.state.replies = [LEAKY, SAFE];
    const r = await s.say('I think the sea walls worked');
    assert.equal(r.status, 201);
    assert.deepEqual(s.checks, [CHECK_SYSTEM, CHECK_SYSTEM, BUILDUP_CHECK_SYSTEM]);
    const saved = await s.store.read(aiTurnPath(r.body.turn.id));
    assert.deepEqual([saved.checkResult, saved.buildUp], ['regenerated', true]);
    assert.ok(s.logs.includes('[check] build-up: 1 replies read, stepping back'), s.logs.join('\n'));
    s.state.replies = [SAFE];
    for (const n of [1, 2, 3]) {
      await s.say(`What about the groynes? ${n}`);
      assert.ok(s.tutor.at(-1).includes(STEP_BACK_INSTRUCTION), `stepped back, reply ${n}`);
      assert.match(STEP_BACK_INSTRUCTION, /Don't reply with questions only/);
    }
    await s.say('And the cliffs further south?');
    assert.ok(!s.tutor.at(-1).includes(STEP_BACK_INSTRUCTION), 'relaxed after three passing replies');
    assert.equal(s.checks.filter((c) => c === BUILDUP_CHECK_SYSTEM).length, 1, 'passing replies never run the build-up check');
  } finally { await s.done(); }
});

test("a fine build-up check changes nothing; an unclear one counts as too much (fail closed); learn chats don't have it", async () => {
  let leakOnce = true;
  const fine = await setup((system) => (system === BUILDUP_CHECK_SYSTEM ? false : (leakOnce ? !(leakOnce = false) : false)));
  try {
    fine.state.replies = [LEAKY, SAFE];
    const r = await fine.say('I think the sea walls worked');
    assert.equal((await fine.store.read(aiTurnPath(r.body.turn.id))).buildUp, false);
    await fine.say('What next?');
    assert.ok(!fine.tutor.at(-1).includes(STEP_BACK_INSTRUCTION));
  } finally { await fine.done(); }
  let once = true;
  const unclear = await setup((system) => (system === BUILDUP_CHECK_SYSTEM ? 'unclear' : (once ? !(once = false) : false)));
  try {
    unclear.state.replies = [LEAKY, SAFE];
    await unclear.say('I think the sea walls worked');
    await unclear.say('What next?');
    assert.ok(unclear.tutor.at(-1).includes(STEP_BACK_INSTRUCTION));
  } finally { await unclear.done(); }
  let first = true;
  const learn = await setup((system) => (system === BUILDUP_CHECK_SYSTEM ? true : (first ? !(first = false) : false)));
  try {
    const conv = (await learn.call('POST', '/api/conversations', { route: 'learn', taskId: learn.task.id })).body.conversation;
    learn.state.replies = [LEAKY, SAFE];
    await learn.call('POST', `/api/conversations/${conv.id}/messages`, { text: 'can you explain the difficult bit?' });
    assert.ok(!learn.checks.includes(BUILDUP_CHECK_SYSTEM), 'only research and review');
  } finally { await learn.done(); }
});

test('the old per-task help limit is gone: no settings, no questions-only switch', () => {
  const config = loadConfig({ TASK_TALLY_REPLIES: '2' });
  assert.ok(!('tallyReplies' in config) && !('tallyChars' in config));
  const conversations = readFileSync(new URL('../server/domain/conversations.js', import.meta.url), 'utf8');
  assert.doesNotMatch(conversations, /QUESTIONS_ONLY_INSTRUCTION|overTally|taskTally/);
  assert.match(readFileSync(new URL('../server/index.js', import.meta.url), 'utf8'), /no per-task help limit \(WP-139: the build-up check instead\)/);
});
