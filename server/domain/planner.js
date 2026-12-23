// WP-169 (A-044): his study plan. Reads his tasks, availability and activity, runs the fixed rules in
// server/derived/planner.js, and keeps the result in planner/plan.json (private repository). The plan
// is rebuilt every time it's read, so it's never out of date; it is saved only when it changes.
// Events hold ids, dates and field names, never titles.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { DomainError, bad, notFound, plainObject, onlyKeys, ukDate, oneOf, flag, recordId, topicId as checkTopicId } from './fields.js';
import { ukIso, newId, SCHEMA_VERSION } from '../storage/records.js';
import { scan } from './deletion.js';
import { FINISHED_STAGES, listTasks } from './tasks.js';
import { getAvailability } from './availability.js';
import { revisionOrder, MOCK_KIND } from './revision.js';
import { buildPlan, planStatus, PLAN_RULES, STEP_TEXT } from '../derived/planner.js';
import { PARTS, PART_NAMES, SESSION_LENGTHS, addDays, dayOf, freeParts, minutes } from '../../web/shared/availability.js';
import { longDateText } from '../../web/shared/upcoming.js';

export const PLAN_FILE = 'planner/plan.json';
// private settings: { dayCaps: [{ from: YYYY-MM-DD, minutes }] }, for more study a day from a date
export const PLAN_SETTINGS_FILE = 'profile/planner.json';
const SWAP_MAX = Object.freeze({ tasks: 12, topics: 5 });
export const PLAN_ACTIVITIES = Object.freeze(['quiz', 'exam', 'review']);
export const ACTIVITY_TEXT = Object.freeze({
  quiz: 'quiz', exam: 'exam-style question', review: 'review the topic', 'choose-topics': 'revise for it (choose its topics first)',
});
export const STATUS_TEXT = Object.freeze({ 'on-track': 'On track', behind: 'A little behind', attention: 'Needs attention' });
export const PLAN_MESSAGES = Object.freeze({
  noSpace: "You're busy then. Pick another day or part of the day.",
  past: 'That day has gone. Pick today or later.',
  afterDeadline: "That's after the deadline. Pick an earlier day.",
  tooFar: 'Pick a day in the next six months.',
  notOpen: "That task is finished, so it can't have a session.",
  mockTask: 'Choose one of its topics instead.',
  over: 'That session has gone. You can still tick it as done.',
  cantFit: ({ title, deadline, needed, fitted }) => `There isn't enough free time before ${longDateText(deadline).replace(/ \d{4}$/, '')} for ${title}: it needs ${needed} ${needed === 1 ? 'session' : 'sessions'} and ${fitted === 0 ? 'none' : fitted} ${fitted === 1 ? 'fits' : 'fit'}. Longer sessions or more parts of the day would help.`,
});

// The events that show he worked on a task. Creating, renaming, linking or downloading don't.
const TASK_WORK = new Set([
  'draft.added', 'draft.reviewed', 'draft.challenged', 'attempt.recorded', 'support.requested', 'task.stage',
  'plan.updated', 'plan.gaps', 'plan.gathered', 'plan.comments', 'plan.layout',
  'notebook.created', 'source.saved', 'source.added', 'source.summary',
]);
const REVISE_ROUTES = new Set(['learn', 'revise']);

const ukDay = (ms) => ukIso(new Date(ms)).slice(0, 10);
/** When an id was made, from the time in it ("turn_<base 36 ms>_…"), or null. */
export function idTime(id) {
  const m = /^[a-z]{1,8}_([0-9a-z]{8,9})_[0-9a-f]{8}$/.exec(id ?? '');
  return m ? parseInt(m[1], 36) : null;
}

async function readEvents(store) {
  let files = [];
  try { files = (await readdir(path.join(store.dir, 'events'))).filter((f) => f.endsWith('.jsonl')); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  const out = [];
  for (const f of files.sort()) {
    for (const line of (await readFile(path.join(store.dir, 'events', f), 'utf8')).split('\n')) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch { /* a damaged line is skipped */ }
    }
  }
  return out;
}

/** What he did and when: { activity: Map key → Map UK date → [ms], stageAt: Map taskId → ms }. */
export async function planActivity(store) {
  const activity = new Map();
  const stageAt = new Map();
  const add = (key, ms) => {
    if (!Number.isFinite(ms)) return;
    if (!activity.has(key)) activity.set(key, new Map());
    const byDate = activity.get(key);
    const date = ukDay(ms);
    byDate.set(date, [...(byDate.get(date) ?? []), ms]);
  };
  for (const e of await readEvents(store)) {
    const taskId = e?.links?.taskId;
    if (!taskId || e.createdBy !== 'learner' || !TASK_WORK.has(e.type)) continue;
    const ms = Date.parse(e.time);
    add(`task:${taskId}`, ms);
    if (e.type === 'task.stage') stageAt.set(taskId, Math.max(stageAt.get(taskId) ?? 0, ms));
  }
  for (const { record: c } of await scan(store, 'conversations')) {
    if (c.deletedAt) continue;
    for (const t of c.turns ?? []) {
      const ms = idTime(t.turnId);
      if (ms === null) continue;
      if (c.taskId) add(`task:${c.taskId}`, ms);
      if (c.topicId && REVISE_ROUTES.has(c.route)) add(`topic:${c.topicId}`, ms);
    }
  }
  for (const { record: a } of await scan(store, 'answers')) if (typeof a.topicId === 'string') add(`topic:${a.topicId}`, Date.parse(a.createdAt));
  for (const { record: card } of await scan(store, 'flashcards')) {
    if (typeof card.topicId === 'string') for (const h of card.history ?? []) add(`topic:${card.topicId}`, Date.parse(h.at));
  }
  return { activity, stageAt };
}

async function dayCapOf(store) {
  const settings = await store.read(PLAN_SETTINGS_FILE);
  const caps = (Array.isArray(settings?.dayCaps) ? settings.dayCaps : [])
    .filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c?.from ?? '') && Number.isInteger(c.minutes) && c.minutes >= 20 && c.minutes <= 480)
    .sort((a, b) => a.from.localeCompare(b.from));
  return (date) => caps.filter((c) => c.from <= date).at(-1)?.minutes ?? PLAN_RULES.dayCap;
}

// Works the plan out from saved (the last plan's record, or null). Changes nothing.
async function work(store, saved, ctx) {
  const now = ctx.now ?? new Date();
  const today = ukIso(now).slice(0, 10);
  const nowMinutes = minutes(ukIso(now).slice(11, 16));
  const [availability, all, { activity, stageAt }, dayCap] = await Promise.all([getAvailability(store, { now }), listTasks(store), planActivity(store), dayCapOf(store)]);
  const live = all.filter((t) => !t.deletedAt);
  const openTasks = live.filter((t) => !FINISHED_STAGES.includes(t.stage));
  const openIds = new Set(openTasks.map((t) => t.id));
  // refused (503) until the topics have loaded: planning without them would drop his revision sessions
  const revision = await revisionOrder(store, { ...ctx, now });
  const finished = new Set([...(saved?.sessions ?? []).flatMap((s) => [s.taskId, s.mockId])].filter((id) => id && !openIds.has(id)));
  const built = buildPlan({
    today, nowMinutes, availability, dayCap, revision, activity, finished,
    tasks: openTasks.filter((t) => t.kind !== MOCK_KIND).map((t) => ({
      id: t.id, kind: t.kind, workType: t.workType, deadline: t.deadline, stage: t.stage, wordCount: t.wordCount,
      stageSince: stageAt.get(t.id) ?? 0,
    })),
    saved: saved?.sessions ?? [], catchUpAt: saved?.catchUpAt ?? null, makeId: () => newId('ses', now),
  });
  return { built, today, tasks: new Map(live.map((t) => [t.id, t])), curriculum: ctx.curriculum, availability, revision };
}

// what is kept of a session: no titles, and never its state (statuses are calculated)
const KEPT = ['id', 'date', 'part', 'length', 'taskId', 'topicId', 'mockId', 'activity', 'step', 'catchUp', 'pinned', 'skipped', 'ticked'];
const stored = (s) => Object.fromEntries(KEPT.filter((k) => s[k] !== undefined && s[k] !== null && s[k] !== false).map((k) => [k, s[k]]));

function view({ built, today, tasks, curriculum, availability, revision }) {
  const sessions = built.sessions.filter((s) => s.state !== 'gone').map((s) => {
    const task = s.taskId ? tasks.get(s.taskId) : null;
    const topic = s.topicId ? curriculum?.topics?.get(s.topicId) : null;
    const mock = s.mockId ? tasks.get(s.mockId) : null;
    return {
      id: s.id, date: s.date, part: s.part, length: s.length, state: s.state,
      kind: s.taskId ? 'task' : 'revision', taskId: s.taskId ?? null, topicId: s.topicId ?? null, mockId: s.mockId ?? null,
      title: task?.title ?? topic?.title ?? mock?.title ?? 'Revision',
      what: s.taskId ? STEP_TEXT[s.step] ?? STEP_TEXT.start : ACTIVITY_TEXT[s.activity] ?? ACTIVITY_TEXT.review,
      step: s.step ?? null, activity: s.activity ?? null,
      qualId: task?.qualificationId ?? topic?.qualId ?? mock?.qualificationId ?? null,
      moved: Boolean(s.pinned), catchUp: Boolean(s.catchUp), ticked: Boolean(s.ticked),
      deadline: (task ?? mock)?.deadline ?? null,
    };
  });
  const status = planStatus({ missed: built.missed, overdue: built.overdue.length });
  const open = [...tasks.values()].filter((t) => !FINISHED_STAGES.includes(t.stage));
  return {
    // WP-170: what My week draws around the sessions: busy times, open deadlines, and what Swap offers
    availability: Object.fromEntries(['busy', 'study', 'blocked', 'holidays', 'cycle', 'twoWeeks', 'length', 'set'].map((k) => [k, availability[k]])),
    deadlines: open.filter((t) => t.deadline).map((t) => ({ taskId: t.id, title: t.title, deadline: t.deadline, qualId: t.qualificationId ?? null, mock: t.kind === MOCK_KIND }))
      .sort((a, b) => a.deadline.localeCompare(b.deadline)),
    swap: {
      tasks: open.filter((t) => t.kind !== MOCK_KIND).sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999')).slice(0, SWAP_MAX.tasks)
        .map((t) => ({ taskId: t.id, title: t.title, deadline: t.deadline ?? null })),
      topics: revision.topics.slice(0, SWAP_MAX.topics).map((t) => ({ topicId: t.topicId, activity: t.activity, title: curriculum.topics.get(t.topicId)?.title ?? '', what: ACTIVITY_TEXT[t.activity] })),
    },
    today, status, statusText: STATUS_TEXT[status], offerCatchUp: status !== 'on-track',
    next: sessions.find((s) => s.state === 'planned') ?? null,
    sessions,
    missed: built.missed,
    overdue: built.overdue.map((id) => ({ taskId: id, title: tasks.get(id)?.title ?? '', deadline: tasks.get(id)?.deadline ?? null })),
    cantFit: built.cantFit.map((c) => {
      const t = tasks.get(c.taskId);
      return { ...c, title: t.title, deadline: t.deadline, message: PLAN_MESSAGES.cantFit({ ...c, title: t.title, deadline: t.deadline }) };
    }),
  };
}

async function save(store, saved, changes, now) {
  const at = ukIso(now);
  await store.put(PLAN_FILE, {
    id: 'plan', createdAt: saved?.createdAt ?? at, createdBy: saved?.createdBy ?? 'system', schemaVersion: SCHEMA_VERSION,
    catchUpAt: saved?.catchUpAt ?? null, ...changes, updatedAt: at,
  });
}

// one read-and-save at a time, so two quick taps can't overwrite each other
let queue = Promise.resolve();
function inTurn(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

// change: (worked) => { sessions?, catchUpAt? } to apply to the saved plan before the final rebuild
async function rebuild(store, ctx, change = null) {
  const now = ctx.now ?? new Date();
  let saved = await store.read(PLAN_FILE);
  if (change) {
    const w = await work(store, saved, ctx);
    const base = { ...saved, sessions: w.built.sessions.map(stored) };
    saved = { ...base, ...change({ ...w, sessions: w.built.sessions, now }) };
  }
  const w = await work(store, saved, ctx);
  const sessions = w.built.sessions.map(stored);
  const onDisk = await store.read(PLAN_FILE);
  if (!onDisk || JSON.stringify([onDisk.sessions, onDisk.catchUpAt ?? null]) !== JSON.stringify([sessions, saved?.catchUpAt ?? null])) {
    await save(store, saved, { sessions }, now);
  }
  return view(w);
}

/** His plan now. ctx: { curriculum, now?, log? }. */
export function getPlan(store, ctx = {}) {
  return inTurn(() => rebuild(store, ctx));
}

/** The same without saving anything (npm run plan). */
export async function previewPlan(store, ctx = {}) {
  return view(await work(store, await store.read(PLAN_FILE), ctx));
}

/** For the snapshot (WP-170): last week to four weeks ahead, view only, so with no ids that could be changed. */
export async function snapshotPlan(store, ctx = {}) {
  const { swap, ...plan } = await previewPlan(store, ctx);
  const [from, to] = [addDays(plan.today, -7), addDays(plan.today, 28)];
  const bare = (s) => (s ? { ...s, id: null } : null);
  return { ...plan, next: bare(plan.next), sessions: plan.sessions.filter((s) => s.date >= from && s.date <= to).map(bare) };
}

/** Catch up (A-044 §6): missed sessions and overdue work stop counting against him, and the plan starts afresh. */
export function catchUp(store, ctx = {}) {
  return inTurn(async () => {
    const plan = await rebuild(store, ctx, ({ today }) => ({ catchUpAt: today }));
    await store.logEvent('planner.catch-up', { createdBy: 'learner', links: {}, payload: { sessions: plan.sessions.filter((s) => s.date >= plan.today).length } });
    return plan;
  });
}

/**
 * One change to a session (A-044 §4, §5). body, exactly one of:
 *   { date, part? } Move; { length } Length; { swap: { taskId } | { topicId, activity? } } Swap;
 *   { skipped } Skip or bring back; { done } tick or untick.
 */
export function changeSession(store, id, body, ctx = {}) {
  recordId(id, 'session id');
  plainObject(body, 'session');
  onlyKeys(body, ['date', 'part', 'length', 'swap', 'skipped', 'done'], 'session');
  const kinds = ['date', 'length', 'swap', 'skipped', 'done'].filter((k) => body[k] !== undefined);
  if (kinds.length !== 1 || (body.part !== undefined && kinds[0] !== 'date')) throw bad('Give one change: date, length, swap, skipped or done');
  const kind = kinds[0];
  const date = kind === 'date' ? ukDate(body.date, 'date') : null;
  if (kind === 'date' && !date) throw bad('date is required');
  const part = body.part === undefined ? null : oneOf(body.part, 'part', Object.keys(PARTS), { required: true });
  if (kind === 'length' && !SESSION_LENGTHS.includes(body.length)) throw bad(`length must be one of ${SESSION_LENGTHS.join(', ')}`);
  if (kind === 'skipped' || kind === 'done') flag(body[kind], kind, false);
  if (kind === 'swap') {
    plainObject(body.swap, 'swap');
    onlyKeys(body.swap, ['taskId', 'topicId', 'activity'], 'swap');
    recordId(body.swap.taskId, 'swap.taskId');
    checkTopicId(body.swap.topicId, 'swap.topicId', ctx.curriculum ?? null);
    if (Boolean(body.swap.taskId) === Boolean(body.swap.topicId)) throw bad('swap needs a taskId or a topicId');
    oneOf(body.swap.activity, 'swap.activity', PLAN_ACTIVITIES);
  }
  return inTurn(async () => {
    const plan = await rebuild(store, ctx, ({ sessions, today, tasks, availability, now }) => {
      const s = sessions.find((x) => x.id === id);
      if (!s) throw notFound('Session');
      if (s.date < today && kind !== 'done') throw new DomainError(409, PLAN_MESSAGES.over);
      const fits = (on, length, inPart) => {
        const after = on === today ? minutes(ukIso(now).slice(11, 16)) : 0;
        const free = freeParts(availability, on, length, { after, anyPart: true });
        const hit = inPart ? free.find((p) => p.part === inPart) : free.find((p) => (availability.study[dayOf(on)] ?? []).includes(p.part)) ?? free.at(-1);
        if (!hit) throw new DomainError(409, PLAN_MESSAGES.noSpace);
        return hit.part;
      };
      const next = { ...s };
      if (kind === 'date') {
        if (date < today) throw new DomainError(409, PLAN_MESSAGES.past);
        if (date > addDays(today, PLAN_RULES.horizonDays)) throw new DomainError(409, PLAN_MESSAGES.tooFar);
        const due = tasks.get(s.taskId ?? s.mockId)?.deadline;
        if (due && due >= today && date > due) throw new DomainError(409, PLAN_MESSAGES.afterDeadline);
        Object.assign(next, { date, part: fits(date, s.length, part), pinned: true, skipped: false });
      } else if (kind === 'length') {
        fits(s.date, body.length, s.part);
        Object.assign(next, { length: body.length, pinned: true });
      } else if (kind === 'swap') {
        const { taskId = null, topicId = null, activity = null } = body.swap;
        if (taskId) {
          const t = tasks.get(taskId);
          if (!t) throw notFound('Task');
          if (FINISHED_STAGES.includes(t.stage)) throw new DomainError(409, PLAN_MESSAGES.notOpen);
          if (t.kind === MOCK_KIND) throw new DomainError(409, PLAN_MESSAGES.mockTask);
          if (t.deadline && t.deadline >= today && t.deadline < s.date) throw new DomainError(409, PLAN_MESSAGES.afterDeadline);
        }
        Object.assign(next, { taskId, topicId, mockId: null, activity: topicId ? activity ?? 'review' : null, step: null, catchUp: false, pinned: true });
      } else if (kind === 'skipped') next.skipped = body.skipped;
      // ticking one planned for later means he did it today
      else Object.assign(next, { ticked: body.done ? ukIso(now) : null, ...(body.done && s.date > today ? { date: today } : {}) });
      return { sessions: sessions.map((x) => stored(x.id === id ? next : x)) };
    });
    await store.logEvent('planner.session', { createdBy: 'learner', links: { sessionId: id }, payload: { change: kind } });
    return plan;
  });
}

/** The plan as lines of text, for the Codespace command. weeks: how many to show. */
export function planLines(plan, { weeks = 3 } = {}) {
  const out = [`Status: ${plan.statusText}${plan.missed ? ` (${plan.missed} missed in the last week)` : ''}`];
  for (const o of plan.overdue) out.push(`Overdue: ${o.title} (due ${longDateText(o.deadline)})`);
  for (const c of plan.cantFit) out.push(c.message);
  const end = addDays(plan.today, weeks * 7);
  let date = null;
  const from = addDays(plan.today, -7);
  for (const s of plan.sessions.filter((x) => x.date >= from && x.date < end)) {
    if (s.date !== date) {
      date = s.date;
      const total = plan.sessions.filter((x) => x.date === date && x.state !== 'skipped').reduce((n, x) => n + x.length, 0);
      out.push('', `${longDateText(date)}${date === plan.today ? ' (today)' : ''}: ${total} minutes`);
    }
    out.push(`  ${PART_NAMES[s.part]}, ${s.length} min: ${s.title}: ${s.what}${s.state === 'planned' ? '' : ` [${s.state}]`}${s.catchUp ? ' [catching up]' : ''}`);
  }
  if (!date) out.push('', 'No sessions in the next few weeks.');
  return out;
}
