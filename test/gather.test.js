// WP-145 (A-021; owner's choices A1, B1): Gather my thoughts. His own messages from research, planning
// and review chats, word for word, proposed into his plan sections; he keeps, moves or leaves out
// each. The tutor's section comments pass the review safety check. Real public examples only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { GATHER_SYSTEM, FALLBACK_COMMENT, gatherCandidates, checkPlacements } from '../server/domain/gather.js';
import { REVIEW_CHECK_SYSTEM } from '../server/domain/drafts.js';
import { planForTutor, planPath } from '../server/domain/plan.js';
import { createTaskPlan } from '../web/task-plan.js';
import { thoughtSource } from '../web/shared/plan.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const SEA_WALL = 'I think the sea wall at Hornsea protects the town but it costs a lot to maintain.';
const GROYNES = 'The groynes at Mappleton trapped sand. That made the beach wider. Is that right?';
const QUESTION = 'What is a revetment?';

test('candidates: his messages from research, planning and review chats only, not removed, not short, not already used', () => {
  const t = (id, feature, text, extra = {}) => ({ id, role: 'conversation', feature, createdAt: `2026-11-2${id.slice(-1)}T10:00:00Z`, learnerText: { value: text }, ...extra });
  const turns = [
    t('turn_1', 'research', SEA_WALL), t('turn_2', 'learn', 'Learn chat words about coasts here'), t('turn_3', 'plan', 'ok thanks'),
    t('turn_4', 'review', 'Removed words about the coast here', { textRemoved: true }), t('turn_5', 'plan', GROYNES),
    { ...t('turn_6', 'research', 'A checker turn with words'), role: 'checker' }, t('turn_7', 'research', 'Already kept words about Hornsea'),
    t('turn_8', 'research', 'Left out words about Holderness erosion'),
  ];
  const plan = { thoughts: [{ turnId: 'turn_7' }], leftOut: ['turn_8'] };
  assert.deepEqual(gatherCandidates(turns, plan).map((x) => x.id), ['turn_5', 'turn_1'], 'newest first');
});

test('the word-for-word check: only his own words from the message named, in a plan section or Not placed yet', () => {
  const messages = [{ key: 'm1', turn: { id: 'turn_a', learnerText: { value: GROYNES } } }, { key: 'm2', turn: { id: 'turn_b', learnerText: { value: SEA_WALL } } }];
  const out = checkPlacements([
    { id: 'm1', section: 'point1', excerpt: 'The groynes at Mappleton trapped sand.  That made the beach wider.' },
    { id: 'm1', section: 'point2', excerpt: 'The groynes at Mappleton trapped sand.' },
    { id: 'm2', section: 'nowhere', excerpt: 'the sea wall at Hornsea protects the town' },
    { id: 'm2', section: 'point1', excerpt: 'The sea wall at Hornsea is effective overall.' },
    { id: 'm9', section: 'point1', excerpt: 'made up' },
  ], messages, ['mainPoint', 'point1', 'point2', 'otherNotes']);
  assert.deepEqual(out, [
    { turnId: 'turn_a', section: 'point1', text: 'The groynes at Mappleton trapped sand. That made the beach wider.', cut: true },
    { turnId: 'turn_b', section: null, text: 'the sea wall at Hornsea protects the town', cut: true },
  ]);
});

async function setup({ placements = null, verdicts = [false] } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp145-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const gathers = [];
  const reviews = [];
  const checks = [];
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: () => JSON.stringify({ reply: 'Invented tutor reply about Hornsea that must never be gathered.', replyType: 'other', taskSpecific: true, sources: [], wellbeingLevel: 0 }),
      [MODELS.light]: ({ system, prompt }) => {
        if (system !== GATHER_SYSTEM) return 'not a layout';
        gathers.push(prompt);
        const ids = [...prompt.matchAll(/<learner_message id="(m\d+)">([^<]*)<\/learner_message>/g)].map((m) => ({ id: m[1], text: m[2] }));
        const byText = (t) => ids.find((m) => m.text.includes(t))?.id;
        return JSON.stringify({ placements: placements ?? [
          { id: byText('sea wall'), section: 'point1', excerpt: SEA_WALL },
          { id: byText('groynes'), section: null, excerpt: 'The groynes at Mappleton trapped sand. That made the beach wider.' },
        ] });
      },
      [MODELS.review]: ({ prompt }) => { reviews.push(prompt); return JSON.stringify({ comments: [{ section: 'point1', comment: 'You name the sea wall and its cost. The question asks how successful: add your judgement and the evidence for it.' }, { section: 'nowhere', comment: 'x' }] }); },
      [MODELS.checker]: ({ system }) => { const v = verdicts[Math.min(checks.length, verdicts.length - 1)]; checks.push(system); return JSON.stringify({ leak: v, reason: 'invented' }); },
    },
  });
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => ({ qualifications: new Map(), topics: new Map() }),
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const task = (await call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess the success of coastal management along the Holderness coast.', workType: 'essay' })).body.task;
  const say = async (route, text) => {
    const conv = (await call('POST', '/api/conversations', { route, taskId: task.id })).body.conversation;
    return call('POST', `/api/conversations/${conv.id}/messages`, { text });
  };
  return { store, call, task, say, gathers, reviews, checks, done: () => rm(dir, { recursive: true, force: true }) };
}

test('gathering: his words only, proposed into sections; he keeps, moves or leaves out; nothing joins the plan until kept', async () => {
  const s = await setup();
  try {
    await s.say('research', SEA_WALL);
    await s.say('plan', GROYNES);
    await s.say('research', QUESTION);
    await s.say('learn', 'Learn chat words about longshore drift here');
    await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { sections: { mainPoint: 'Hard engineering helped some towns' } });
    const r = await s.call('POST', `/api/tasks/${s.task.id}/plan/gather`);
    assert.equal(r.status, 200);
    assert.equal(r.body.outcome, 'proposed');
    const prompt = s.gathers[0];
    assert.ok(prompt.includes(SEA_WALL) && prompt.includes(GROYNES) && prompt.includes(QUESTION));
    assert.ok(!prompt.includes('Invented tutor reply') && !prompt.includes('longshore drift'), "never the tutor's replies or Learn chats (B1)");
    assert.match(prompt, /<plan_sections>\n[\s\S]*mainPoint: [^\n]+\n[\s\S]*point1: [\s\S]*<\/plan_sections>/);
    let plan = r.body.plan;
    assert.deepEqual(plan.proposals.map((p) => [p.text, p.section, p.source.route]), [[SEA_WALL, 'point1', 'research'], ['The groynes at Mappleton trapped sand. That made the beach wider.', null, 'plan']]);
    assert.equal(plan.proposals[1].cut, true);
    assert.deepEqual(Object.values(plan.thoughts).flat(), [], 'nothing in the plan until he keeps it (A1)');
    const [wall, groynes] = plan.proposals;
    assert.equal((await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { thought: { id: groynes.id, action: 'keep' } })).status, 400, 'Not placed yet needs a section first');
    plan = (await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { thought: { id: wall.id, action: 'keep' } })).body.plan;
    assert.deepEqual(plan.thoughts.point1.map((t) => t.text), [SEA_WALL]);
    plan = (await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { thought: { id: wall.id, action: 'move', section: 'point2' } })).body.plan;
    assert.deepEqual([plan.thoughts.point1.length, plan.thoughts.point2.length], [0, 1]);
    plan = (await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { thought: { id: groynes.id, action: 'leave' } })).body.plan;
    assert.equal(plan.proposals.length, 0);
    const saved = await s.store.read(planPath(s.task.id));
    assert.deepEqual([saved.thoughts[0].text.author, saved.thoughts[0].createdBy], ['learner', 'ai']);
    // the tutors read kept thoughts under their section
    assert.match(planForTutor(saved), /Point 2[^\n]*\nGathered from their chats:\n- I think the sea wall at Hornsea/);
    // gathering again proposes only what is new: the kept and left-out messages never come back
    await s.call('POST', `/api/tasks/${s.task.id}/plan/gather`);
    assert.ok(!s.gathers[1].includes(SEA_WALL) && !s.gathers[1].includes(GROYNES) && s.gathers[1].includes(QUESTION));
    plan = (await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { thought: { id: wall.id, action: 'remove' } })).body.plan;
    assert.equal(plan.thoughts.point2.length, 0);
    assert.ok(!JSON.stringify(s.store.events).includes('Hornsea'), 'events hold counts only');
    assert.ok(s.store.events.some((e) => e.type === 'plan.gathered' && e.payload.considered === 3));
  } finally { await s.done(); }
});

test('the word-for-word check drops anything the model reworded; nothing new says so', async () => {
  const s = await setup({ placements: [{ id: 'm1', section: 'point1', excerpt: 'The sea wall at Hornsea is a costly but effective defence.' }] });
  try {
    await s.say('research', SEA_WALL);
    const r = await s.call('POST', `/api/tasks/${s.task.id}/plan/gather`);
    assert.equal(r.body.outcome, 'none');
    assert.equal(r.body.plan.proposals.length, 0);
    assert.ok(s.store.events.some((e) => e.type === 'plan.gathered' && e.payload.dropped === 1));
  } finally { await s.done(); }
  const empty = await setup();
  try {
    const r = await empty.call('POST', `/api/tasks/${empty.task.id}/plan/gather`);
    assert.equal(r.body.outcome, 'none');
    assert.match(r.body.message, /Nothing new to gather/);
    assert.equal(empty.gathers.length, 0, 'no AI call with nothing to read');
  } finally { await empty.done(); }
});

test("the tutor's comments: one per section, the review safety check, and the fixed comment if it fails twice", async () => {
  const s = await setup();
  try {
    assert.equal((await s.call('POST', `/api/tasks/${s.task.id}/plan/comments`)).status, 409);
    await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { sections: { point1: 'Sea wall at Hornsea' } });
    const r = await s.call('POST', `/api/tasks/${s.task.id}/plan/comments`);
    assert.equal(r.body.outcome, 'saved');
    assert.deepEqual(Object.keys(r.body.plan.comments), ['point1']);
    assert.match(r.body.plan.comments.point1, /add your judgement/);
    assert.deepEqual(s.checks, [REVIEW_CHECK_SYSTEM]);
    assert.match(s.reviews[0], /Never write or reword a sentence for them/);
    assert.match(s.reviews[0], /Section keys: point1 \(/);
  } finally { await s.done(); }
  const held = await setup({ verdicts: [true] });
  try {
    await held.call('PATCH', `/api/tasks/${held.task.id}/plan`, { sections: { point1: 'Sea wall at Hornsea' } });
    const r = await held.call('POST', `/api/tasks/${held.task.id}/plan/comments`);
    assert.equal(r.body.outcome, 'held-back');
    assert.equal(r.body.plan.comments.point1, FALLBACK_COMMENT);
  } finally { await held.done(); }
});

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, dataset: {}, listeners: {}, value: '', ownText: '', disabled: false }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  append(...n) { this.children.push(...n); }
  replaceChildren(...n) { this.children = [...n]; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  contains() { return false; }
  all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
}

test('on the page: proposals with Keep and Leave out, Not placed yet needs a section, kept thoughts with their source', async () => {
  assert.equal(thoughtSource({ route: 'research', at: '2026-11-28T10:00:00Z' }), '(research chat, 28 Nov)');
  const els = Object.fromEntries(['task-panel-plan', 'task-panel-plan-body', 'task-panel-plan-status'].map((id) => [id, new El('div')]));
  const doc = { createElement: (t) => new El(t), getElementById: (id) => els[id] ?? null, activeElement: null };
  const view = {
    id: 'plan_x', taskId: 't_x', sections: { point1: '', otherNotes: '' },
    layout: [{ key: 'point1', label: 'Point 1', hint: '', max: 3000 }, { key: 'otherNotes', label: 'Other notes', hint: '', max: 6000 }],
    thoughts: { point1: [{ id: 'thought_k', text: SEA_WALL, source: { route: 'research', at: '2026-11-28T10:00:00Z' }, cut: false }], otherNotes: [] },
    proposals: [{ id: 'thought_p', text: 'The groynes at Mappleton trapped sand.', section: 'point1', source: { route: 'plan', at: '2026-11-29T10:00:00Z' }, cut: true },
      { id: 'thought_n', text: 'Some farmers lost land to the sea.', section: null, source: { route: 'review', at: '2026-11-29T10:00:00Z' }, cut: false }],
    comments: { point1: 'You name the cost. Add your judgement.' },
    canAdd: [], layoutChosen: true, canRefit: false, pinned: [], gaps: [],
  };
  const sent = [];
  const api = new Proxy({}, { get: (_, name) => async (...args) => { if (name === 'updatePlan') sent.push(args[1]); return { kind: 'ok', status: 200, body: name === 'getPlan' || name === 'updatePlan' ? { plan: view } : { entries: [] } }; } });
  const plan = createTaskPlan({ api, doc });
  plan.setTutor(true);
  await plan.show('t_x');
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
  const body = els['task-panel-plan-body'];
  const text = body.textContent;
  for (const bit of ['From your chats', `“${SEA_WALL}”`, '(research chat, 28 Nov)', "Tutor's comment:", 'Thoughts from your chats', 'Not placed yet', '(part of a longer message)', 'Gather my thoughts', 'Ask the tutor how to develop these']) assert.ok(text.includes(bit), bit);
  const buttons = body.all((e) => e.tagName === 'BUTTON');
  const keeps = buttons.filter((b) => b.textContent === 'Keep');
  assert.deepEqual(keeps.map((b) => b.disabled), [false, true], 'Not placed yet: Keep waits for a section');
  await keeps[0].listeners.click();
  assert.deepEqual(sent.at(-1), { thought: { id: 'thought_p', action: 'keep', section: 'point1' } });
  await buttons.find((b) => b.textContent === 'Leave out').listeners.click();
  assert.deepEqual(sent.at(-1), { thought: { id: 'thought_p', action: 'leave' } });
  await body.all((e) => e.tagName === 'BUTTON').find((b) => b.textContent === 'Remove').listeners.click();
  assert.deepEqual(sent.at(-1), { thought: { id: 'thought_k', action: 'remove' } });
});
