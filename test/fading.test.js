// WP-138 (A-015 §3): fading support in planning, per kind of work (owner's choice), and the grouped
// Add a section list. Real public examples only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { planRun, FADE_AFTER } from '../server/derived/fading.js';
import { FADED_INSTRUCTION, PLAN_VERDICT_INSTRUCTION, parseTutorReply } from '../server/ai/conversation.js';
import { newAiTurn } from '../server/domain/work.js';
import { addable, GROUP_LABELS, defaultLayout } from '../server/domain/plan-layout.js';
import { createTaskPlan } from '../web/task-plan.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });

test('the run: three good plans in a row fade the structure; a weak plan or "stuck" starts again; per kind of work', () => {
  const t = (at, extra, taskId = 'essay1') => ({ feature: 'plan', role: 'conversation', taskId, createdAt: `2026-11-29T1${at}:00:00Z`, ...extra });
  const groupOf = (id) => (id.startsWith('essay') ? 'essay' : 'presentation');
  assert.deepEqual(planRun([t(1, { planCovers: true }), t(2, { planCovers: true }), t(3, { planCovers: true })], 'essay', groupOf), { run: 3, faded: true });
  assert.deepEqual(planRun([t(1, { planCovers: true }), t(2, { planCovers: true }), t(3, { planCovers: false }), t(4, { planCovers: true })], 'essay', groupOf), { run: 1, faded: false });
  assert.deepEqual(planRun([t(1, { planCovers: true }), t(2, { planCovers: true }), t(3, { stuck: true }), t(4, {})], 'essay', groupOf), { run: 0, faded: false }, 'no verdict, no change');
  const mixed = [t(1, { planCovers: true }), t(2, { planCovers: true }, 'essay2'), t(3, { planCovers: true }, 'talk1'), t(4, { planCovers: true }, 'essay3')];
  assert.deepEqual(planRun(mixed, 'essay', groupOf), { run: 3, faded: true }, 'across tasks of the same kind');
  assert.deepEqual(planRun(mixed, 'presentation', groupOf), { run: 1, faded: false });
  assert.deepEqual(planRun([{ ...t(1, { planCovers: true }), feature: 'research' }], 'essay', groupOf), { run: 0, faded: false });
  assert.equal(FADE_AFTER, 3);
});

test('the verdict is parsed, saved only as true or false, and never shown', () => {
  assert.equal(parseTutorReply('{"reply":"Feedback.","wellbeingLevel":0,"planCovers":true}').planCovers, true);
  assert.equal(parseTutorReply('{"reply":"Feedback.","wellbeingLevel":0,"planCovers":"yes"}').planCovers, null);
  const base = { feature: 'plan', role: 'conversation', model: 'mock', text: 'Feedback.' };
  assert.equal(newAiTurn({ ...base, planCovers: false }).planCovers, false);
  assert.equal('planCovers' in newAiTurn({ ...base, planCovers: null }), false);
  assert.equal(newAiTurn({ ...base, stuck: true }).stuck, true);
  assert.match(PLAN_VERDICT_INSTRUCTION, /Never mention it/);
});

async function setup({ covers = true } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp138-'));
  const logs = [];
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const prompts = [];
  const state = { covers };
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: ({ prompt }) => { prompts.push(prompt); return JSON.stringify({ reply: 'Invented feedback.', replyType: 'feedback', taskSpecific: false, sources: [], wellbeingLevel: 0, planCovers: state.covers }); },
      [MODELS.light]: () => 'not a layout',
      [MODELS.checker]: () => JSON.stringify({ leak: false, reason: 'fine' }),
    },
  });
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => ({ qualifications: new Map(), topics: new Map() }),
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log: (m) => logs.push(m), error: () => {}, warn: () => {} },
  });
  const say = async (workType, text) => {
    const task = (await call('POST', '/api/tasks', { title: `Invented ${workType}`, questionText: 'Evaluate how the production of "Bad Guy" by Billie Eilish creates its sound.', workType })).body.task;
    const conv = (await call('POST', '/api/conversations', { route: 'plan', taskId: task.id })).body.conversation;
    return call('POST', `/api/conversations/${conv.id}/messages`, { text });
  };
  return { store, call, say, prompts, logs, state, done: () => rm(dir, { recursive: true, force: true }) };
}

test('after three essay plans that cover what is needed, the essay structure becomes a reminder; a presentation still gets it in full', async () => {
  const s = await setup();
  try {
    for (const n of [1, 2, 3]) {
      await s.say('essay', `Can you check my plan ${n}?`);
      assert.ok(!s.prompts.at(-1).includes(FADED_INSTRUCTION), `not yet, plan ${n}`);
      assert.ok(s.prompts.at(-1).includes(PLAN_VERDICT_INSTRUCTION));
    }
    await s.say('essay', 'Can you check my plan?');
    assert.ok(s.prompts.at(-1).includes(FADED_INSTRUCTION), 'the fourth essay plan gets the reminder');
    assert.ok(s.logs.some((m) => m === '[plan] fading: essay run 3 of 3, reminder; 8 sections empty, walk-through offered'), s.logs.join('\n'));
    await s.say('presentation', 'How should I plan this?');
    assert.ok(!s.prompts.at(-1).includes(FADED_INSTRUCTION), 'a new kind of work starts in full');
    await s.say('report', "I'm stuck");
    assert.ok(!s.prompts.at(-1).includes(FADED_INSTRUCTION), 'stuck gets the full structure, and starts the run again');
    await s.say('essay', 'Can you check my plan?');
    assert.ok(!s.prompts.at(-1).includes(FADED_INSTRUCTION), 'a report counts with essays, so the run started again');
  } finally { await s.done(); }
});

test('a weak plan starts the run again', async () => {
  const s = await setup();
  try {
    await s.say('essay', 'Check my plan please');
    await s.say('essay', 'Check my plan please');
    s.state.covers = false;
    await s.say('essay', 'Check my plan please');
    s.state.covers = true;
    await s.say('essay', 'Check my plan please');
    assert.ok(!s.prompts.at(-1).includes(FADED_INSTRUCTION));
    assert.ok(s.logs.some((m) => m.startsWith('[plan] fading: essay run 0 of 3, full structure;')));
  } finally { await s.done(); }
});

test('the Add a section list is grouped under headings for each kind of work, in library order', async () => {
  const options = addable(defaultLayout({ workType: 'essay' }));
  assert.equal(options[0].group, GROUP_LABELS.any);
  assert.ok(options.some((o) => o.group === GROUP_LABELS.production));
  class El {
    constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, dataset: {}, listeners: {}, value: '', ownText: '' }); }
    set textContent(v) { this.ownText = String(v); this.children = []; }
    get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
    setAttribute(n, v) { this.attributes[n] = String(v); }
    append(...n) { this.children.push(...n); }
    replaceChildren(...n) { this.children = [...n]; }
    addEventListener(t, fn) { this.listeners[t] = fn; }
    contains() { return false; }
    all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
  }
  const els = Object.fromEntries(['task-panel-plan', 'task-panel-plan-body', 'task-panel-plan-status'].map((id) => [id, new El('div')]));
  const doc = { createElement: (t) => new El(t), getElementById: (id) => els[id] ?? null, activeElement: null };
  const view = { id: 'plan_x', taskId: 't_x', sections: { otherNotes: '' }, layout: [{ key: 'otherNotes', label: 'Other notes', hint: '', max: 6000 }], canAdd: options, layoutChosen: true, canRefit: false, pinned: [], gaps: [] };
  const api = new Proxy({}, { get: (_, name) => async () => ({ kind: 'ok', status: 200, body: name === 'getPlan' ? { plan: view } : { entries: [] } }) });
  const plan = createTaskPlan({ api, doc });
  plan.setTutor(true);
  await plan.show('t_x');
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
  const groups = els['task-panel-plan-body'].all((e) => e.tagName === 'OPTGROUP').map((g) => g.attributes.label);
  // WP-118: Check my spelling sits right under the plan boxes (live check, 29 Nov)
  const top = els['task-panel-plan-body'].children;
  const at = top.findIndex((c) => c.tagName === 'FORM');
  assert.equal(top[at + 1]?.className, 'spelling-check');
  assert.equal(top[at + 1].textContent, 'Check my spelling');
  assert.deepEqual(groups, [...new Set(options.map((o) => o.group))]);
  assert.ok(groups.includes('Composition, production and recording'));
});
