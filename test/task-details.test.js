// WP-135 (A-015 §1): what the work is for, the kind of work, marks, word count and mark scheme, all
// optional: on the task, read from a brief, shown in Check the details and the task panel, given to the
// tutor, and asked about once when planning starts. Invented data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import * as serverTasks from '../server/domain/tasks.js';
import { buildProposal, readPrompt } from '../server/ai/reading.js';
import { buildPrompt } from '../server/ai/prompt.js';
import { taskForPrompt, detailsInstruction } from '../server/domain/conversations.js';
import * as page from '../web/shared/task-check.js';
import { detailValues, detailsChanges, detailsSummary } from '../web/task-details.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const silent = { log() {}, error() {}, warn() {} };
const curriculum = {
  qualifications: new Map([['demo-geo', { id: 'demo-geo', title: 'Invented Geography', awardingBody: null, specificationCode: null, units: [], aos: [], commandWords: [] }]]),
  topics: new Map([['demo-geo-1a', { id: 'demo-geo-1a', qualId: 'demo-geo', unitId: null, title: 'Invented coasts topic', record: { id: 'demo-geo-1a', title: 'Invented coasts topic' } }]]),
};

async function fakeStore() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp135-'));
  const events = [];
  return {
    dir, events, status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); events.push(e); return e; },
  };
}

async function setup({ level = 0 } = {}) {
  const store = await fakeStore();
  const prompts = [];
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: ({ prompt }) => { prompts.push(prompt); return JSON.stringify({ reply: 'Invented tutor reply.', replyType: 'other', taskSpecific: false, sources: [], wellbeingLevel: level }); },
      [MODELS.light]: () => JSON.stringify({ route: 'plan', wellbeingLevel: 0 }),
      [MODELS.checker]: () => JSON.stringify({ leak: false, reason: 'invented' }),
    },
  });
  const call = async (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => curriculum,
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: silent,
  });
  return { store, call, prompts };
}

test('the lists: wider kinds and kinds of work, the page copies match, and older tasks stay valid', () => {
  assert.deepEqual([...page.TASK_KINDS], [...serverTasks.TASK_KINDS]);
  assert.deepEqual([...page.WORK_TYPES], [...serverTasks.WORK_TYPES]);
  assert.deepEqual({ ...page.KIND_LABELS }, { ...serverTasks.KIND_LABELS });
  assert.deepEqual({ ...page.WORK_TYPE_LABELS }, { ...serverTasks.WORK_TYPE_LABELS });
  assert.equal(page.TASK_LIMITS.markScheme, serverTasks.TASK_LIMITS.markScheme);
  for (const k of serverTasks.TASK_KINDS) assert.ok(serverTasks.KIND_LABELS[k], k);
  for (const w of serverTasks.WORK_TYPES) assert.ok(serverTasks.WORK_TYPE_LABELS[w], w);
  assert.ok(serverTasks.TASK_KINDS.includes('assignment'), 'older tasks stay valid');
  assert.ok(!serverTasks.OFFERED_KINDS.includes('assignment'), 'but it is not offered');
  const prompt = readPrompt({ kind: 'brief', today: '2026-11-29' });
  for (const w of ['presentation', 'composition', 'portfolio', 'coursework']) assert.match(prompt, new RegExp(`"${w}"`), w);
  assert.match(prompt, /"markScheme": any mark scheme, level descriptors or success criteria shown/);
  assert.doesNotMatch(prompt, /"assignment"/);
});

test('none of the details is required; a mark scheme read from a brief keeps the brief as author', async () => {
  const { call, store } = await setup();
  try {
    const bare = await call('POST', '/api/tasks', { title: 'Invented worksheet' });
    assert.equal(bare.status, 201);
    for (const f of ['kind', 'workType', 'marks', 'wordCount', 'markScheme']) assert.ok(!bare.body.task[f], f);
    const full = await call('PATCH', `/api/tasks/${bare.body.task.id}`, { kind: 'coursework', workType: 'presentation', marks: 20, wordCount: 1500, markScheme: 'Invented level 3: clear judgement.' });
    assert.equal(full.status, 200);
    assert.deepEqual(full.body.task.markScheme, { value: 'Invented level 3: clear judgement.', author: 'learner' });
    assert.equal((await call('PATCH', `/api/tasks/${bare.body.task.id}`, { workType: 'interpretive-dance' })).status, 400);
    assert.equal((await call('PATCH', `/api/tasks/${bare.body.task.id}`, { markScheme: 'x'.repeat(4001) })).status, 400);
    const proposal = buildProposal({ task: { title: 'Invented', workType: 'essay', kind: 'homework', markScheme: '  Invented AO3: evaluate.  ' } });
    assert.deepEqual([proposal.workType, proposal.kind, proposal.markScheme], ['essay', 'homework', 'Invented AO3: evaluate.']);
    assert.equal(buildProposal({ task: { workType: 'made-up' } }).workType, null);
  } finally { await rm(store.dir, { recursive: true, force: true }); }
});

test('the tutor is given the details; the mark scheme is clipped; nothing unknown is invented', () => {
  const task = { questionText: { value: 'Invented question?' }, anchors: [], kind: 'practice', workType: 'essay', marks: 20, wordCount: 1200, markScheme: { value: 'Invented AO3: evaluate.', author: 'source' } };
  const p = buildPrompt({ task: taskForPrompt(task) });
  assert.match(p, /Kind of work: Essay or extended writing/);
  assert.match(p, /What it's for: Practice or exam-style question/);
  assert.match(p, /Word count: 1200/);
  assert.match(p, /Marks: 20/);
  assert.match(p, /Mark scheme or level descriptors:\nInvented AO3: evaluate\./);
  const bare = buildPrompt({ task: taskForPrompt({ questionText: { value: 'Invented question?' }, anchors: [] }) });
  assert.doesNotMatch(bare, /Kind of work|Marks:|Word count|Mark scheme/);
  assert.ok(buildPrompt({ task: taskForPrompt({ ...task, markScheme: { value: 'y'.repeat(3000) } }) }).length < 2600);
});

test('planning asks once about missing details, never again; other routes and full tasks never ask', async () => {
  const { call, store, prompts } = await setup();
  try {
    const task = (await call('POST', '/api/tasks', { title: 'Invented essay', questionText: 'Invented question?', topicIds: ['demo-geo-1a'], workType: 'essay' })).body.task;
    const research = (await call('POST', '/api/conversations', { route: 'research', taskId: task.id })).body.conversation;
    await call('POST', `/api/conversations/${research.id}/messages`, { text: 'invented go' });
    assert.doesNotMatch(prompts.at(-1), /ask whether they know/, 'not on research');
    const plan = (await call('POST', '/api/conversations', { route: 'plan', taskId: task.id })).body.conversation;
    await call('POST', `/api/conversations/${plan.id}/messages`, { text: 'invented main point' });
    assert.match(prompts.at(-1), /once and briefly, ask whether they know what it's for, the word count, the marks available or a mark scheme or level descriptors/);
    assert.doesNotMatch(prompts.at(-1), /the kind of work/, 'only what is missing');
    assert.ok((await call('GET', `/api/tasks/${task.id}`)).body.task.detailsAskedAt, 'recorded');
    await call('POST', `/api/conversations/${plan.id}/messages`, { text: 'invented second go' });
    assert.doesNotMatch(prompts.at(-1), /ask whether they know/, 'never again');
    assert.equal(detailsInstruction([]), '');
  } finally { await rm(store.dir, { recursive: true, force: true }); }
});

test('a reply that is care, not coursework, does not count as having asked', async () => {
  const { call, store } = await setup({ level: 3 });
  try {
    const task = (await call('POST', '/api/tasks', { title: 'Invented essay', questionText: 'Invented question?', topicIds: ['demo-geo-1a'] })).body.task;
    const plan = (await call('POST', '/api/conversations', { route: 'plan', taskId: task.id })).body.conversation;
    await call('POST', `/api/conversations/${plan.id}/messages`, { text: 'invented words' });
    assert.ok(!(await call('GET', `/api/tasks/${task.id}`)).body.task.detailsAskedAt);
  } finally { await rm(store.dir, { recursive: true, force: true }); }
});

test('the task panel part: a summary line, changes only, blanks clear, limits checked', () => {
  const task = { kind: 'homework', workType: 'essay', marks: 20, wordCount: 1500, markScheme: { value: 'Invented scheme', author: 'source' } };
  assert.equal(detailsSummary(task), 'Task details: Essay or extended writing · Homework · 1,500 words · 20 marks · mark scheme added');
  assert.equal(detailsSummary({}), 'Task details: none added yet (all optional)');
  const v = detailValues(task);
  assert.deepEqual(detailsChanges(v, task), { unchanged: true });
  assert.deepEqual(detailsChanges({ ...v, wordCount: '', workType: 'presentation' }, task), { body: { workType: 'presentation', wordCount: null } });
  assert.deepEqual(detailsChanges({ ...v, marks: 'lots' }, task), { error: page.CHECK_MESSAGES.badMarks });
  assert.deepEqual(detailsChanges({ ...v, markScheme: 'Invented scheme' }, task), { unchanged: true }, "the brief's mark scheme is only sent when changed");
  assert.deepEqual(detailsChanges({ ...v, markScheme: '' }, task), { body: { markScheme: null } });
});

test('Check the details and the task panel show the details, all optional, every control labelled', () => {
  const cards = readFileSync(new URL('../web/chat-cards.js', import.meta.url), 'utf8');
  assert.match(cards, /more: "More about the task \(all optional\)"/);
  assert.match(cards, /box\.append\(\.\.\.choice\(card, "workType", CARD_TEXT\.workType, WORK_TYPES, WORK_TYPE_LABELS\)\);/);
  assert.match(cards, /markSchemeEdited: c\.markScheme !== \(plan\.values\.markScheme \?\? ""\)/);
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /<details id="task-panel-details" class="more" hidden>\s*<summary id="task-panel-details-label">Task details<\/summary>/);
  const panel = readFileSync(new URL('../web/task-details.js', import.meta.url), 'utf8');
  for (const key of ['kind', 'workType', 'marks', 'wordCount', 'markScheme']) assert.ok(panel.includes(`"${key}"`), key);
  assert.match(panel, /make\(doc, "label", \{ text: DETAILS_TEXT\[key\], attrs: \{ for: id \} \}\)/);
  assert.doesNotMatch(panel + cards, /innerHTML|localStorage|confirm\(/);
});

test("task page fixes (4 Dec 2026): the due date can be changed or cleared; the question always shows", () => {
  const task = { deadline: '2027-01-15', kind: 'homework' };
  const v = detailValues(task);
  assert.equal(v.deadline, '2027-01-15');
  assert.deepEqual(detailsChanges(v, task), { unchanged: true });
  assert.deepEqual(detailsChanges({ ...v, deadline: '2027-02-01' }, task), { body: { deadline: '2027-02-01' } });
  assert.deepEqual(detailsChanges({ ...v, deadline: '' }, task), { body: { deadline: null } });
  assert.deepEqual(detailsChanges({ ...v, deadline: 'next week' }, task).error, 'Choose a real date, or leave it blank.');
  const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="task-panel-question" class="task-question">\s*<h3 id="task-panel-question-label">The question<\/h3>/);
  assert.doesNotMatch(html, /Show the question/);
  assert.ok(html.indexOf('task-panel-question') < html.indexOf('task-panel-stage'), 'the question comes before the other parts');
  assert.match(html, /id="task-panel-due-change" hidden>Change the due date</);
  assert.match(readFileSync(new URL('../web/task-details.js', import.meta.url), 'utf8'), /type: "date"/);
});
