// WP-169 (A-044): the planning rules, on public examples only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeEvent, newRecord, newId, ukIso } from '../server/storage/records.js';
import { buildPlan, planStatus, taskSteps, unitsOf, withStates } from '../server/derived/planner.js';
import { getPlan, previewPlan, changeSession, catchUp, planLines, planActivity, idTime, PLAN_FILE, PLAN_MESSAGES } from '../server/domain/planner.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { availabilityView } from '../server/domain/availability.js';
import { addDays, dayOf } from '../web/shared/availability.js';
import { clearBankCache } from '../server/domain/banks.js';
import { readPrompt } from '../server/ai/reading.js';

const MON = '2027-03-01'; // a Monday
const every = { mon: ['evening'], tue: ['evening'], wed: ['evening'], thu: ['evening'], fri: ['evening'], sat: ['afternoon'], sun: ['afternoon'] };
const avail = (over = {}) => availabilityView({ study: every, length: 30, perDay: 2, ...over });
const essay = (over = {}) => ({ id: 'task_essay0001', kind: 'coursework', workType: 'essay', deadline: '2027-03-15', stage: 'not-started', wordCount: null, stageSince: 0, ...over });
const sheet = (over = {}) => ({ id: 'task_sheet0001', kind: 'homework', workType: 'worksheet', deadline: '2027-03-05', stage: 'not-started', wordCount: null, stageSince: 0, ...over });
let n = 0;
const plan = (over = {}) => buildPlan({ today: MON, availability: avail(), makeId: () => `ses_${n += 1}`, ...over });
const at = (date, time = '18:00') => Date.parse(`${date}T${time}:00Z`);
const byDay = (sessions) => sessions.reduce((m, s) => m.set(s.date, (m.get(s.date) ?? 0) + s.length), new Map());
const acts = (key, ...times) => {
  const byDate = new Map();
  for (const ms of times) { const d = ukIso(new Date(ms)).slice(0, 10); byDate.set(d, [...(byDate.get(d) ?? []), ms]); }
  return new Map([[key, byDate]]);
};

test('sessions needed: a short homework has two at most; longer work follows its stage; more words, more drafting', () => {
  assert.equal(taskSteps(sheet()).length, 2);
  assert.equal(taskSteps(sheet({ stage: 'reviewing' })).length, 1);
  assert.deepEqual(['not-started', 'researching', 'planning', 'drafting', 'reviewing'].map((stage) => taskSteps(essay({ stage })).length), [6, 5, 3, 3, 1]);
  assert.equal(taskSteps(essay({ wordCount: 1000 })).length, 6);
  assert.equal(taskSteps(essay({ wordCount: 2500 })).length, 8);
  assert.equal(taskSteps(essay({ wordCount: 90000 })).length, 12);
  assert.equal(taskSteps(sheet({ workType: 'essay' })).length, 6, 'an essay set as homework');
  assert.ok(taskSteps(essay({ workType: 'composition' })).includes('make'));
});

test('an ordinary week: an hour on one homework, two sessions side by side, never on the deadline day', () => {
  const p = plan({ tasks: [sheet()] });
  assert.deepEqual(p.sessions.map((s) => [s.date, s.part, s.length, s.step]), [[MON, 'evening', 30, 'start'], [MON, 'evening', 30, 'finish']]);
  assert.deepEqual(p.cantFit, []);
});

test('work is spread evenly up to the day before the deadline, and no day passes an hour', () => {
  const p = plan({ tasks: [essay(), sheet()] });
  const mine = p.sessions.filter((s) => s.taskId === 'task_essay0001');
  assert.deepEqual(mine.map((s) => s.step), ['understand', 'research', 'plan', 'draft', 'draft', 'check']);
  assert.ok(mine.at(-1).date < '2027-03-15' && mine.at(-1).date > '2027-03-08', 'not all at the start');
  assert.equal(new Set(mine.map((s) => s.date)).size, 3, 'in pairs');
  for (const [d, m] of byDay(p.sessions)) assert.ok(m <= 60, d);
  // the nearer deadline has the first evening
  assert.equal(p.sessions[0].taskId, 'task_sheet0001');
});

test('no deadline, no sessions; an overdue task is reported and planned; one over three weeks late is neither', () => {
  const p = plan({ tasks: [essay({ deadline: null }), sheet({ deadline: '2027-02-26' })] });
  assert.deepEqual(p.sessions.map((s) => [s.taskId, s.date, s.step]), [['task_sheet0001', MON, 'start'], ['task_sheet0001', MON, 'finish']]);
  assert.deepEqual(p.overdue, ['task_sheet0001']);
  const old = plan({ tasks: [sheet({ deadline: '2027-02-01' })] });
  assert.deepEqual([old.overdue, old.sessions], [[], []]);
});

test('order (owner, 22 Dec): due in two days, then overdue (latest first), then newer homework, then revision', () => {
  const tasks = [
    sheet({ id: 'task_new000001', deadline: '2027-03-12' }), sheet({ id: 'task_late00001', deadline: '2027-02-19' }),
    sheet({ id: 'task_late00002', deadline: '2027-02-26' }), sheet({ id: 'task_soon00001', deadline: '2027-03-02' }),
  ];
  const revision = { topics: [{ topicId: 'geo-2b-5', activity: 'quiz' }], mocks: [] };
  const p = plan({ tasks, revision });
  assert.deepEqual([...new Set(p.sessions.map((s) => s.taskId ?? s.topicId))], ['task_soon00001', 'task_late00002', 'task_late00001', 'task_new000001', 'geo-2b-5']);
  assert.deepEqual(p.sessions.slice(0, 8).map((s) => s.date), [MON, MON, '2027-03-02', '2027-03-02', '2027-03-03', '2027-03-03', '2027-03-04', '2027-03-04']);
});

test('late in the evening the one session left goes to homework, not a quiz; its other half is the next day', () => {
  const revision = { topics: [{ topicId: 'geo-2b-5', activity: 'quiz' }], mocks: [] };
  const p = plan({ tasks: [sheet({ deadline: '2027-03-12' })], revision, nowMinutes: 21 * 60 + 45 });
  assert.deepEqual(p.sessions.slice(0, 2).map((s) => [s.date, s.taskId]), [[MON, 'task_sheet0001'], ['2027-03-02', 'task_sheet0001']]);
});

test('overdue work done since the deadline comes off; until it is handed in, one session on the next free day', () => {
  const late = sheet({ deadline: '2027-02-26', stage: 'drafting' });
  assert.deepEqual(plan({ tasks: [late], activity: acts('task:task_sheet0001', at('2027-02-20')) }).sessions.map((s) => s.step), ['carry', 'finish']);
  assert.deepEqual(plan({ tasks: [late], activity: acts('task:task_sheet0001', at('2027-02-28')) }).sessions.map((s) => s.step), ['finish']);
  const done = plan({ tasks: [late], activity: acts('task:task_sheet0001', at('2027-02-28'), at(MON, '15:00')) });
  assert.deepEqual(done.sessions.map((s) => s.date), ['2027-03-02']);
});

test('busy evenings, days off and school-day mornings are left alone', () => {
  const p = plan({
    availability: avail({ study: { ...every, wed: ['morning', 'evening'] }, busy: [{ id: 'b1', day: 'mon', start: '18:00', end: '22:30', label: 'Orchestra', kind: 'activity', weeks: 'both' }], blocked: [{ date: '2027-03-02' }] }),
    tasks: [sheet()],
  });
  assert.deepEqual([...new Set(p.sessions.map((s) => `${s.date} ${s.part}`))], ['2027-03-03 evening']);
});

test('when an hour a day is not enough, days rise to two hours and no further; the rest is reported', () => {
  const p = plan({ tasks: [essay({ deadline: '2027-03-02' })] });
  assert.deepEqual([...byDay(p.sessions)], [[MON, 120]]);
  assert.deepEqual(p.cantFit, [{ taskId: 'task_essay0001', needed: 6, fitted: 4 }]);
  // a later, higher limit from his private settings
  const more = plan({ tasks: [essay({ deadline: '2027-03-02' })], dayCap: () => 240 });
  assert.deepEqual([...byDay(more.sessions)], [[MON, 180]]);
});

test('a missed day or two is spread over the next ten days, within two hours a day', () => {
  const tasks = [essay({ deadline: '2027-04-12', wordCount: 3000 })];
  const first = plan({ tasks });
  const missedDates = [...new Set(first.sessions.map((s) => s.date))].slice(0, 1);
  const today = addDays(missedDates.at(-1), 1);
  const next = buildPlan({ today, availability: avail(), tasks, saved: first.sessions, makeId: () => `ses_${n += 1}` });
  const missed = next.sessions.filter((s) => s.state === 'missed');
  assert.equal(missed.length, 2);
  const back = next.sessions.filter((s) => s.catchUp);
  assert.equal(back.length, 2);
  for (const s of back) assert.ok(s.date >= today && s.date <= addDays(missedDates.at(-1), 10), s.date);
  // nothing is lost, and nothing is doubled
  assert.equal(next.sessions.filter((s) => s.state === 'planned').length, first.sessions.length);
  for (const [d, m] of byDay(next.sessions)) assert.ok(m <= 120, d);
});

test('a whole missed fortnight never piles up: every day stays within the limit', () => {
  const tasks = [essay({ deadline: '2027-04-12', wordCount: 5000 }), sheet({ id: 'task_sheet0002', deadline: '2027-03-19' })];
  let saved = plan({ tasks }).sessions;
  for (let i = 1; i <= 14; i += 1) {
    const today = addDays(MON, i);
    const p = buildPlan({ today, availability: avail(), tasks, saved, makeId: () => `ses_${n += 1}` });
    for (const [d, m] of byDay(p.sessions.filter((s) => s.date >= today))) assert.ok(m <= 120, `${today}: ${d} ${m}`);
    const left = p.sessions.filter((s) => s.taskId === 'task_essay0001' && s.state === 'planned').length;
    assert.equal(left, 10, 'the same work, however many days are missed');
    saved = p.sessions;
  }
});

test('done: anything on the task that day counts for one session; keeping going counts for the next; a tick counts', () => {
  assert.equal(unitsOf([], 30), 0);
  assert.equal(unitsOf([at(MON)], 30), 1);
  assert.equal(unitsOf([at(MON, '17:00'), at(MON, '21:00')], 30), 1, 'two short visits');
  assert.equal(unitsOf([at(MON, '17:00'), at(MON, '17:15'), at(MON, '17:32')], 30), 2);
  const two = plan({ tasks: [sheet()] }).sessions;
  const states = (activity, sessions = two) => withStates(sessions, { today: addDays(MON, 1), activity, length: 30 }).map((s) => s.state);
  assert.deepEqual(states(new Map()), ['missed', 'missed']);
  assert.deepEqual(states(acts('task:task_sheet0001', at(MON))), ['done', 'missed']);
  // one visit and a tick on the other are the same hour's work once: the tick is the session he did
  assert.deepEqual(states(new Map(), [two[0], { ...two[1], ticked: ukIso(new Date(at(MON, '19:00'))) }]), ['missed', 'done']);
});

test('until he hands it in, a task keeps one session, on the last free day; a new stage starts its own count', () => {
  const activity = acts('task:task_sheet0001', at('2027-02-27'), at('2027-02-28'));
  const p = plan({ tasks: [sheet()], activity });
  assert.deepEqual(p.sessions.map((s) => [s.date, s.step]), [['2027-03-04', 'finish']]);
  const moved = plan({ tasks: [essay({ stage: 'drafting', stageSince: at('2027-02-28', '19:00') })], activity: acts('task:task_essay0001', at('2027-02-27'), at('2027-02-28')) });
  assert.equal(moved.sessions.length, 3, 'work before the stage changed is behind him');
});

test('mocks: one session a day for 14 days, weakest topic first; none before that; ordinary revision stops', () => {
  const revision = {
    topics: [{ topicId: 'geo-2b-5', activity: 'quiz' }, { topicId: 'geo-2b-6', activity: 'review' }],
    mocks: [{ taskId: 'task_mock00001', deadline: '2027-03-22', topics: [{ topicId: 'geo-1-5', activity: 'quiz' }, { topicId: 'geo-1-6', activity: 'exam' }] }],
  };
  const p = plan({ revision });
  const mock = p.sessions.filter((s) => s.mockId);
  assert.deepEqual([mock.length, mock[0].date, mock.at(-1).date], [14, '2027-03-08', '2027-03-21']);
  assert.deepEqual(mock.slice(0, 3).map((s) => s.topicId), ['geo-1-5', 'geo-1-6', 'geo-1-5']);
  const other = p.sessions.filter((s) => s.topicId && !s.mockId);
  assert.equal(other.filter((s) => s.date <= '2027-03-07').length, 2, 'two in an ordinary week');
  assert.equal(other.filter((s) => s.date >= '2027-03-08' && s.date < '2027-03-22').length, 0);
  // no topics confirmed yet: the session asks him to choose them
  const bare = plan({ revision: { topics: [], mocks: [{ taskId: 'task_mock00001', deadline: '2027-03-22', topics: [] }] } });
  assert.equal(bare.sessions[0].activity, 'choose-topics');
});

test('his status in gentle steps', () => {
  assert.deepEqual([[0, 0], [1, 0], [2, 0], [0, 1], [3, 1], [4, 0], [0, 2]].map(([missed, overdue]) => planStatus({ missed, overdue })),
    ['on-track', 'on-track', 'behind', 'behind', 'behind', 'attention', 'attention']);
});

// ---------- with files ----------
const rec = (o) => ({ createdAt: 'x', updatedAt: 'x', createdBy: 'system', schemaVersion: 1, ...o });
async function setup() {
  clearBankCache();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp169-'));
  const q = path.join(dir, 'curriculum', 'geo');
  await mkdir(q, { recursive: true });
  await writeFile(path.join(q, 'qualification.json'), JSON.stringify(rec({ id: 'geo', title: 'A level Geography', structure: { mandatoryUnits: ['geo-2b'], optionalUnits: [] }, selectedUnits: ['geo-2b'], currentUnits: ['geo-2b'], optionalChoiceComplete: true })));
  await writeFile(path.join(q, 'units.json'), JSON.stringify([rec({ id: 'geo-2b', qualificationId: 'geo', code: 'Topic 2B', title: 'Coastal Landscapes and Change' })]));
  await writeFile(path.join(q, 'topics.json'), JSON.stringify([rec({ id: 'geo-2b-5', qualificationId: 'geo', unitId: 'geo-2b', title: 'Sediment transport and deposition' })]));
  const { loadCurriculum } = await import('../server/curriculum.js');
  const curriculum = await loadCurriculum({ dir });
  const store = {
    dir, events: [], puts: 0, status: () => ({ ready: true }),
    async put(rel, record) { store.puts += 1; await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) {
      const e = makeEvent(type, options);
      store.events.push(e);
      await mkdir(path.join(dir, 'events'), { recursive: true });
      await writeFile(path.join(dir, 'events', '2027-03.jsonl'), store.events.map((x) => JSON.stringify(x)).join('\n'));
      return e;
    },
  };
  const task = async (id, fields) => store.put(`tasks/${id}/task.json`, { ...newRecord('task', { stage: 'not-started', topicIds: [], anchors: [], ...fields }, { createdBy: 'learner', now: new Date(at('2027-02-20')) }), id });
  await store.put('planner/availability.json', { study: every, length: 30, perDay: 2 });
  store.puts = 0;
  const ctx = (date = MON, time = '16:00') => ({ curriculum, now: new Date(at(date, time)), log: { log() {}, error() {}, warn() {} } });
  return { dir, store, task, ctx, curriculum, done: () => rm(dir, { recursive: true, force: true }) };
}
const COAST = { title: 'Holderness coast essay', kind: 'coursework', workType: 'essay', deadline: '2027-03-15', qualificationId: 'geo' };

test('the plan is saved only when it changes, keeps its ids, and holds no titles or states', async () => {
  const s = await setup();
  try {
    await s.task('task_coast0001', COAST);
    s.store.puts = 0;
    const seen = await previewPlan(s.store, s.ctx());
    assert.equal(s.store.puts, 0, 'a preview saves nothing');
    const a = await getPlan(s.store, s.ctx());
    assert.equal(a.sessions.length, seen.sessions.length);
    assert.equal(s.store.puts, 1);
    const b = await getPlan(s.store, s.ctx());
    assert.equal(s.store.puts, 1);
    assert.deepEqual(b.sessions.map((x) => x.id), a.sessions.map((x) => x.id));
    assert.equal(new Set(a.sessions.map((x) => x.id)).size, a.sessions.length);
    assert.equal(a.next.what, 'understand the task and start your research');
    const saved = await s.store.read(PLAN_FILE);
    for (const k of ['id', 'createdAt', 'updatedAt', 'createdBy', 'schemaVersion']) assert.ok(saved[k], k);
    assert.doesNotMatch(JSON.stringify(saved), /Holderness|state|planned/);
    assert.match(planLines(a).join('\n'), /Monday 1 March 2027 \(today\): 60 minutes\n {2}Evening, 30 min: Holderness coast essay/);
  } finally { await s.done(); }
});

test('Move, Length, Swap and Skip are kept when the plan is rebuilt; a tick marks it done', async () => {
  const s = await setup();
  try {
    await s.task('task_coast0001', COAST);
    await s.task('task_sheet0001', { title: 'Longshore drift worksheet', kind: 'homework', workType: 'worksheet', deadline: '2027-03-12' });
    let p = await getPlan(s.store, s.ctx());
    const find = (id) => p.sessions.find((x) => x.id === id);
    const [a, b] = p.sessions.filter((x) => x.taskId === 'task_coast0001');
    p = await changeSession(s.store, a.id, { date: '2027-03-06', part: 'morning' }, s.ctx());
    assert.deepEqual([find(a.id).date, find(a.id).part, find(a.id).moved], ['2027-03-06', 'morning', true]);
    p = await changeSession(s.store, a.id, { length: 45 }, s.ctx());
    p = await changeSession(s.store, b.id, { swap: { topicId: 'geo-2b-5', activity: 'quiz' } }, s.ctx());
    assert.deepEqual([find(b.id).title, find(b.id).what], ['Sediment transport and deposition', 'quiz']);
    const c = p.sessions.find((x) => x.state === 'planned' && x.taskId === 'task_sheet0001');
    p = await changeSession(s.store, c.id, { skipped: true }, s.ctx());
    assert.equal(find(c.id).state, 'skipped');
    // the skipped work is still planned, on another day
    assert.ok(p.sessions.some((x) => x.taskId === 'task_sheet0001' && x.date !== c.date && x.state === 'planned'));
    assert.equal(p.sessions.filter((x) => x.taskId === 'task_coast0001' && x.state === 'planned').length, 6, 'the same six sessions');
    p = await getPlan(s.store, s.ctx('2027-03-02'));
    assert.deepEqual([find(a.id).date, find(a.id).length], ['2027-03-06', 45]);
    p = await changeSession(s.store, a.id, { done: true }, s.ctx('2027-03-02'));
    assert.deepEqual([find(a.id).state, find(a.id).date], ['done', '2027-03-02'], 'done early counts for today');
    p = await changeSession(s.store, a.id, { done: false }, s.ctx('2027-03-02'));
    assert.notEqual(find(a.id)?.state, 'done');
    assert.doesNotMatch(JSON.stringify(s.store.events), /Holderness|Longshore|Sediment/);
  } finally { await s.done(); }
});

test('changes that cannot be made are refused in plain words', async () => {
  const s = await setup();
  try {
    await s.task('task_coast0001', COAST);
    await s.task('task_done00001', { title: 'Old', kind: 'homework', deadline: '2027-03-12', stage: 'submitted' });
    const p = await getPlan(s.store, s.ctx());
    const id = p.sessions[0].id;
    const refused = async (body, message, status = 409) => assert.rejects(async () => changeSession(s.store, id, body, s.ctx()), (e) => e.status === status && (!message || e.message === message));
    await refused({ date: '2027-02-28' }, PLAN_MESSAGES.past);
    await refused({ date: '2027-03-20' }, PLAN_MESSAGES.afterDeadline);
    await refused({ date: '2027-03-03', part: 'morning' }, PLAN_MESSAGES.noSpace);
    await refused({ swap: { taskId: 'task_done00001' } }, PLAN_MESSAGES.notOpen);
    for (const body of [{}, { length: 25 }, { length: 30, done: true }, { swap: {} }, { swap: { topicId: 'nope' } }, { colour: 'red' }, { part: 'evening' }]) await refused(body, null, 400);
    await assert.rejects(changeSession(s.store, 'ses_missing001', { done: true }, s.ctx()), (e) => e.status === 404);
  } finally { await s.done(); }
});

test('a missed week is put right with one Catch up: status on track, overdue work first', async () => {
  const s = await setup();
  try {
    await s.task('task_coast0001', { ...COAST, deadline: '2027-04-12' });
    await s.task('task_sheet0001', { title: 'Longshore drift worksheet', kind: 'homework', workType: 'worksheet', deadline: '2027-03-05' });
    await getPlan(s.store, s.ctx());
    for (let d = 1; d < 8; d += 1) await getPlan(s.store, s.ctx(addDays(MON, d)));
    const behind = await getPlan(s.store, s.ctx('2027-03-09'));
    assert.equal(behind.status, 'attention');
    assert.deepEqual([behind.offerCatchUp, behind.overdue[0].title], [true, 'Longshore drift worksheet']);
    const p = await catchUp(s.store, s.ctx('2027-03-09'));
    assert.deepEqual([p.status, p.statusText, p.overdue.length], ['on-track', 'On track', 0]);
    assert.equal(p.next.title, 'Longshore drift worksheet');
    for (const [d, m] of byDay(p.sessions.filter((x) => x.state === 'planned'))) assert.ok(m <= 60, d);
    assert.equal(p.cantFit.length, 0);
  } finally { await s.done(); }
});

test('activity: chats, drafts and answers count; making or renaming a task does not; submitting ends its sessions', async () => {
  const s = await setup();
  try {
    await s.task('task_coast0001', COAST);
    const when = new Date(at(MON, '18:00'));
    assert.equal(idTime(newId('turn', when)), when.getTime());
    await s.store.put('conversations/2027-03/conv_a.json', { id: 'conv_a', route: 'help', taskId: 'task_coast0001', topicId: null, turns: [{ turnId: newId('turn', when) }] });
    await s.store.put('conversations/2027-03/conv_b.json', { id: 'conv_b', route: 'learn', taskId: null, topicId: 'geo-2b-5', turns: [{ turnId: newId('turn', when) }] });
    await s.store.logEvent('task.updated', { createdBy: 'learner', links: { taskId: 'task_coast0001' }, now: new Date(at('2027-03-02')) });
    await s.store.logEvent('draft.added', { createdBy: 'learner', links: { taskId: 'task_coast0001' }, now: new Date(at('2027-03-03')) });
    const { activity } = await planActivity(s.store);
    assert.deepEqual([...activity.get('task:task_coast0001').keys()].sort(), [MON, '2027-03-03']);
    assert.ok(activity.get('topic:geo-2b-5').has(MON));
    const p = await getPlan(s.store, s.ctx(MON, '19:00'));
    assert.equal(p.sessions.filter((x) => x.taskId === 'task_coast0001').length, 4, 'two of the six are done');
    await s.task('task_coast0001', { ...COAST, stage: 'submitted' });
    const after = await getPlan(s.store, s.ctx(MON, '19:00'));
    assert.equal(after.sessions.filter((x) => x.taskId === 'task_coast0001' && x.state !== 'done').length, 0);
  } finally { await s.done(); }
});

test('the daily limit can rise from a date in his private settings', async () => {
  const s = await setup();
  try {
    await s.task('task_coast0001', { ...COAST, deadline: '2027-03-02' });
    assert.deepEqual([...byDay((await previewPlan(s.store, s.ctx())).sessions)], [[MON, 120]]);
    await s.store.put('profile/planner.json', { dayCaps: [{ from: MON, minutes: 240 }, { from: 'soon', minutes: 9999 }] });
    assert.deepEqual([...byDay((await previewPlan(s.store, s.ctx())).sessions)], [[MON, 180]]);
  } finally { await s.done(); }
});

test('routes: learner only; the plan waits for the topics', async () => {
  const s = await setup();
  try {
    const call = (method, url, body, { role = 'learner', curriculum = s.curriculum } = {}) => handleApi({
      match: matchApiRoute(method, url), pass: { role }, store: s.store, body, getCurriculum: () => curriculum, getAi: () => null, settings: {}, log: { log() {}, error() {}, warn() {} },
    });
    const r = await call('GET', '/api/plan');
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.plan.status, r.body.plan.next], ['on-track', null]);
    assert.equal((await call('POST', '/api/plan/catch-up')).status, 200);
    assert.equal((await call('PATCH', '/api/plan/sessions/ses_missing001', { done: true })).status, 404);
    for (const [m, u] of [['GET', '/api/plan'], ['POST', '/api/plan/catch-up'], ['PATCH', '/api/plan/sessions/ses_1']]) assert.equal((await call(m, u, {}, { role: 'parent' })).status, 403);
    assert.equal((await call('GET', '/api/plan', null, { curriculum: null })).status, 503);
  } finally { await s.done(); }
});

test('reading a brief: a suggested time to complete is ignored (owner, 22 Dec)', () => {
  assert.match(JSON.stringify(readPrompt({ kind: 'brief', qualifications: [] })), /Ignore any suggested or estimated time to complete/);
  assert.equal(dayOf(MON), 'mon');
});
