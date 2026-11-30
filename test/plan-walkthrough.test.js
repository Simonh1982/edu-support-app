// WP-147 (A-022 §4–§7): the guided planning chat. While sections are empty the tutor walks through
// them (offered once planning has faded); "Add to [section]" carries his own words from his latest
// message, checked word for word, into the box on his tap. Real public examples only (Holderness).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { WALKTHROUGH_INSTRUCTION, WALKTHROUGH_OFFER_INSTRUCTION } from '../server/ai/conversation.js';
import { checkPlanAdds } from '../server/domain/plan.js';
import { aiTurnPath } from '../server/domain/work.js';
import { GATHER_SYSTEM } from '../server/domain/gather.js';
import { sectionInfo, walkOrder } from '../server/domain/plan-layout.js';
import { turnsFromServer, PLAN_ADD_TEXT } from '../web/shared/conversation.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SAID = 'For point 1 I want to use Mappleton, where the groynes protected the village but Cowden lost land faster.';

test('the word-for-word check on Add to [section]: his words from his latest message, three words or more, a real section', () => {
  const layout = ['mainPoint', 'point1', 'otherNotes'];
  assert.deepEqual(checkPlanAdds([
    { section: 'point1', excerpt: 'I want to use Mappleton,  where the groynes protected the village' },
    { section: 'point1', excerpt: 'Mappleton shows the groynes were a partial success.' },
    { section: 'point9', excerpt: 'where the groynes protected the village' },
    { section: 'otherNotes', excerpt: 'Cowden lost land faster.' },
    { section: 'mainPoint', excerpt: 'Cowden lost' },
    { section: 'point1', excerpt: 'I want to use Mappleton, where the groynes protected the village' },
  ], SAID, layout), [{ section: 'point1', text: 'I want to use Mappleton, where the groynes protected the village' }]);
  assert.deepEqual(checkPlanAdds('nonsense', SAID, layout), []);
});

async function setup({ verdicts = [false], adds = null } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp147-'));
  const logs = [];
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const prompts = [];
  const checks = [];
  const gathers = [];
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: ({ prompt }) => {
        prompts.push(prompt);
        return JSON.stringify({ reply: 'Good choice for Point 1. Tap Add to Point 1 to put that in your plan. Next: another view.', replyType: 'feedback', taskSpecific: true, sources: [], wellbeingLevel: 0,
          addToPlan: adds ?? [{ section: 'point1', excerpt: 'I want to use Mappleton, where the groynes protected the village but Cowden lost land faster.' }, { section: 'point2', excerpt: 'The towns were well protected overall.' }] });
      },
      [MODELS.light]: ({ system, prompt }) => { if (system === GATHER_SYSTEM) { gathers.push(prompt); return JSON.stringify({ placements: [] }); } return 'not a layout'; },
      [MODELS.checker]: () => { const v = verdicts[Math.min(checks.length, verdicts.length - 1)]; checks.push(v); return JSON.stringify({ leak: v, reason: 'invented' }); },
    },
  });
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => ({ qualifications: new Map(), topics: new Map() }),
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log: (m) => logs.push(m), error() {}, warn() {} },
  });
  const task = (await call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess the success of coastal management along the Holderness coast.', workType: 'essay', marks: 20 })).body.task;
  const conv = (await call('POST', '/api/conversations', { route: 'plan', taskId: task.id })).body.conversation;
  const say = (text) => call('POST', `/api/conversations/${conv.id}/messages`, { text });
  return { store, call, task, conv, say, prompts, gathers, logs, done: () => rm(dir, { recursive: true, force: true }) };
}

test('with empty sections the tutor walks through the plan and may offer his own words; his tap adds them to the box', async () => {
  const s = await setup();
  try {
    const r = await s.say(SAID);
    assert.equal(r.status, 201);
    const prompt = s.prompts.at(-1);
    assert.ok(prompt.includes(WALKTHROUGH_INSTRUCTION));
    // the order is worked out in code (owner, 30 Nov): key terms early, introduction last
    assert.match(prompt, /A suggested order for their plan: 1\. What is the task asking you to do\? \(empty\); 2\. Your overall argument[^;]*\(empty\); 3\. Point 1[\s\S]*Another view[^;]*; \d+\. Your judgement \(your conclusion\), and why \(empty\); \d+\. What your introduction will set up \(empty\)\./);
    assert.match(prompt, /Section keys: taskFocus \([^)]*\); mainPoint/);
    assert.ok(!/Section keys:[^\n]*otherNotes/.test(prompt), 'never Other notes');
    // only the offer that is his own words survives
    assert.deepEqual(r.body.turn.planAdds.map((a) => [a.section, a.label, a.added]), [['point1', sectionInfo('point1').label, false]]);
    assert.ok(s.logs.includes('[plan] 1 add-to-plan offers dropped by the word-for-word check'));
    const saved = await s.store.read(aiTurnPath(r.body.turn.id));
    assert.deepEqual(saved.planAdds[0].text, { value: 'I want to use Mappleton, where the groynes protected the village but Cowden lost land faster.', author: 'learner' });
    // nothing is in the plan until he taps
    assert.equal((await s.call('GET', `/api/tasks/${s.task.id}/plan`)).body.plan.sections.point1, '');
    const added = await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { addFromChat: { turnId: r.body.turn.id, index: 0 } });
    assert.equal(added.status, 200);
    assert.match(added.body.plan.sections.point1, /^I want to use Mappleton, where the groynes protected the village but Cowden lost land faster\. \[planning chat, \d{1,2} [A-Z][a-z]{2}\]$/);
    assert.equal((await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { addFromChat: { turnId: r.body.turn.id, index: 0 } })).status, 409, 'once only');
    assert.equal((await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { addFromChat: { turnId: r.body.turn.id, index: 5 } })).status, 404);
    const reopened = (await s.call('GET', `/api/conversations/${s.conv.id}`)).body.conversation;
    assert.equal(reopened.turns[0].planAdds[0].added, true);
    assert.equal(turnsFromServer(reopened)[0].planAdds[0].added, true);
    // a message he has added from is never gathered again
    await s.say('Another view could be the farmers who lost land at Cowden and further south.');
    await s.call('POST', `/api/tasks/${s.task.id}/plan/gather`);
    assert.ok(!s.gathers[0].includes('For point 1 I want to use Mappleton') && s.gathers[0].includes('Another view could be the farmers'));
    assert.ok(!JSON.stringify(s.store.events).includes('Mappleton'), 'events hold no text');
  } finally { await s.done(); }
});

test('no offers beside the fixed fallback; a full plan gets no walk-through', async () => {
  const held = await setup({ verdicts: [true] });
  try {
    const r = await held.say(SAID);
    assert.deepEqual(r.body.turn.planAdds, []);
  } finally { await held.done(); }
  const full = await setup({ adds: [] });
  try {
    const plan = (await full.call('GET', `/api/tasks/${full.task.id}/plan`)).body.plan;
    const sections = Object.fromEntries(plan.layout.filter((x) => x.key !== 'otherNotes').map((x) => [x.key, `Invented notes for ${x.key}`]));
    await full.call('PATCH', `/api/tasks/${full.task.id}/plan`, { sections });
    await full.say('Can you check my plan?');
    const prompt = full.prompts.at(-1);
    assert.ok(!prompt.includes(WALKTHROUGH_INSTRUCTION) && !prompt.includes(WALKTHROUGH_OFFER_INSTRUCTION));
  } finally { await full.done(); }
});

test('the walk-through order: what the task asks first, key terms among the first few, the introduction last, never Other notes', () => {
  assert.deepEqual(walkOrder(['taskFocus', 'mainPoint', 'introduction', 'point1', 'point2', 'otherView', 'judgement', 'keyTerms', 'otherNotes']),
    ['taskFocus', 'keyTerms', 'mainPoint', 'point1', 'point2', 'otherView', 'judgement', 'introduction']);
  assert.deepEqual(walkOrder(['brief', 'references', 'stage1', 'stage2', 'tools', 'otherNotes']), ['brief', 'references', 'stage1', 'stage2', 'tools']);
  assert.deepEqual(walkOrder(['audience', 'keyMessage', 'part1', 'visuals', 'timing', 'taskFocus']), ['taskFocus', 'audience', 'keyMessage', 'part1', 'visuals', 'timing']);
  assert.deepEqual(walkOrder(['taskFocus', 'marker', 'questionParts', 'pointsPerPart', 'keyTerms']), ['taskFocus', 'marker', 'questionParts', 'keyTerms', 'pointsPerPart'], 'short answers: the parts, then their key terms');
  assert.deepEqual(walkOrder(['taskFocus', 'stage1', 'stage2', 'tools', 'whatWorked', 'whatDidnt', 'learned']), ['taskFocus', 'stage1', 'stage2', 'tools', 'whatWorked', 'whatDidnt', 'learned'], 'a log keeps its own order');
});

test('the Plan skill: an order suited to the kind of work, his lead, every section, Gather later; the judgement is the conclusion', () => {
  const skill = read('skills/plan/SKILL.md');
  for (const line of [
    'Walk through the plan, one section at a time', 'their judgement (the conclusion) → the introduction last', 'what the task asks → key terms → their overall answer',
    'key terms early:', 'Where a section comes out of the plan\'s own order, say why', 'once you know what you\'re introducing', 'presentation: audience and key message',
    'production or composition: the brief', 'Follow their lead', 'Cover every section in the end', 'Never ask about\n     Other notes',
    'Never offer your own words', '**offer** the walk-through', 'once their sections have a focus',
  ]) assert.ok(skill.includes(line), line);
  assert.equal(sectionInfo('judgement').label, 'Your judgement (your conclusion), and why');
  assert.equal(PLAN_ADD_TEXT.add('Point 1'), 'Add to Point 1');
  assert.match(read('web/chat-app.js'), /addFromChat: \{ turnId: turn\.id, index: a\.index \}/);
});
