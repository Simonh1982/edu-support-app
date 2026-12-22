// WP-169 (A-044): the planning rules. Fixed rules, no AI and no files: buildPlan() is given everything
// and returns the sessions. server/domain/planner.js reads and saves.
import { freeParts, addDays, mondayOf } from '../../web/shared/availability.js';

export const PLAN_RULES = Object.freeze({
  dayCap: 120, // minutes in a day at most, unless his private settings give more from a date
  perTaskDay: 2, // sessions on one task in an ordinary day, side by side
  catchUpDays: 10, // missed sessions are spread over this many days
  mockRunUp: 14, // one revision session a day in the days before a mock
  revisionPerWeek: 2, // with no mock coming
  revisionDays: 28, // how far ahead ordinary revision is planned
  horizonDays: 180, // how far ahead tasks are planned
  smallMax: 2, // sessions for a short homework
  extraWords: 1000, // another drafting session for each of these words over the first
  extraMax: 6,
  statusDays: 7, // missed sessions count towards his status for this long
  urgentDays: 2, // work due within this many days goes ahead of overdue work
  overdueDays: 21, // overdue work older than this is left out of the plan and his status
  historyDays: 60,
});

// Session steps still to do at each stage (owner's table, A-044 §13).
const BIG_STEPS = Object.freeze({
  'not-started': ['understand', 'research', 'plan', 'draft', 'draft', 'check'],
  researching: ['research', 'plan', 'draft', 'draft', 'check'],
  planning: ['plan', 'draft', 'check'],
  drafting: ['draft', 'draft', 'check'],
  reviewing: ['check'],
});
const SMALL_STEPS = Object.freeze({ 'not-started': ['start', 'finish'], reviewing: ['check'] });
export const STEP_TEXT = Object.freeze({
  understand: 'understand the task and start your research', research: 'research', plan: 'plan your answer',
  draft: 'work on your draft', make: 'work on the main part', check: 'check and improve it',
  start: 'make a start', carry: 'carry on with it', finish: 'finish it and hand it in',
});
const BIG_KINDS = new Set(['coursework', 'assignment']);
const BIG_TYPES = new Set(['essay', 'report', 'investigation', 'presentation', 'performance', 'script', 'composition', 'production', 'portfolio', 'project']);
const MADE_TYPES = new Set(['presentation', 'performance', 'composition', 'production', 'portfolio', 'project']);

/** The steps left on a task at its stage (before what he has done since is taken off). */
export function taskSteps(task) {
  const big = BIG_KINDS.has(task.kind) || BIG_TYPES.has(task.workType) || (task.wordCount ?? 0) >= PLAN_RULES.extraWords;
  if (!big) return (SMALL_STEPS[task.stage] ?? SMALL_STEPS['not-started']).slice(0, PLAN_RULES.smallMax);
  const steps = [...(BIG_STEPS[task.stage] ?? BIG_STEPS['not-started'])];
  const extra = Math.min(PLAN_RULES.extraMax, Math.max(0, Math.ceil(((task.wordCount ?? 0) - PLAN_RULES.extraWords) / PLAN_RULES.extraWords)));
  const at = steps.indexOf('draft');
  if (at >= 0) steps.splice(at, 0, ...Array(extra).fill('draft'));
  return MADE_TYPES.has(task.workType) ? steps.map((s) => (s === 'draft' ? 'make' : s)) : steps;
}

/** What a session is on, as one key: its task, its topic or (a mock with no topics confirmed) its mock. */
export const sessionKey = (s) => (s.topicId ? `topic:${s.topicId}` : s.mockId ? `mock:${s.mockId}` : `task:${s.taskId}`);

/** Sessions' worth of work in a day's activity times (ms): one for doing anything, more for keeping going. */
export function unitsOf(times, length) {
  if (!times?.length) return 0;
  const t = [...times].sort((a, b) => a - b);
  let active = 0;
  for (let i = 1; i < t.length; i += 1) active += Math.min(20, (t[i] - t[i - 1]) / 60_000);
  return Math.min(4, 1 + Math.floor(active / length));
}

const PART_ORDER = ['morning', 'afternoon', 'evening'];
const bySlot = (a, b) => a.date.localeCompare(b.date) || PART_ORDER.indexOf(a.part) - PART_ORDER.indexOf(b.part);

/**
 * Each saved session with its state, never stored: done (he did the matching thing that day, or ticked
 * it), skipped, missed (its day has gone), gone (its task is finished) or planned.
 * activity: Map key → Map date → [ms].
 */
export function withStates(sessions, { today, activity, finished = new Set(), length }) {
  const left = new Map(); // key|date → units of work not yet matched to a session
  const ticked = new Map();
  for (const s of sessions) if (s.ticked) ticked.set(`${sessionKey(s)}|${s.date}`, (ticked.get(`${sessionKey(s)}|${s.date}`) ?? 0) + 1);
  return [...sessions].sort(bySlot).map((s) => {
    const key = `${sessionKey(s)}|${s.date}`;
    if (!left.has(key)) left.set(key, unitsOf(activity.get(sessionKey(s))?.get(s.date), length) - (ticked.get(key) ?? 0));
    let state;
    if (s.ticked) state = 'done';
    else if (s.skipped) state = 'skipped';
    else if (left.get(key) > 0) { state = 'done'; left.set(key, left.get(key) - 1); }
    else if ((s.taskId && finished.has(s.taskId)) || (s.mockId && finished.has(s.mockId))) state = 'gone';
    else state = s.date < today ? 'missed' : 'planned';
    return { ...s, state };
  });
}

/**
 * The plan from today.
 * @param today YYYY-MM-DD; nowMinutes: minutes since midnight
 * @param availability availabilityView()
 * @param tasks open tasks that aren't mocks: [{ id, kind, workType, deadline, stage, wordCount, stageSince (ms) }]
 * @param revision revisionOrder(): { topics, mocks }
 * @param saved the last plan's sessions; activity as for withStates; finished: Set of task ids no longer open
 * @param catchUpAt the date of his last Catch up, or null; dayCap: (date) => minutes
 * @param makeId () => a new session id
 * @returns {{ sessions, cantFit: [{ taskId, needed, fitted }], missed, overdue: [taskId] }}
 */
export function buildPlan({ today, nowMinutes = 0, availability, tasks = [], revision = { topics: [], mocks: [] }, saved = [], activity = new Map(), finished = new Set(), catchUpAt = null, dayCap = () => PLAN_RULES.dayCap, makeId }) {
  const R = PLAN_RULES;
  const { length } = availability;
  const open = new Map(tasks.map((t) => [t.id, t]));
  const mocks = revision.mocks ?? [];
  const mockIds = new Set(mocks.map((m) => m.taskId));
  const history = withStates(saved.filter((s) => s.date >= addDays(today, -R.historyDays)), { today, activity, finished, length });
  const past = history.filter((s) => s.date < today);

  // ---------- what stays from the last plan ----------
  const roomToday = new Set(freeParts(availability, today, length, { after: nowMinutes, anyPart: true }).map((p) => p.part));
  const kept = history.filter((s) => {
    if (s.date < today) return false;
    if (s.ticked || s.state === 'done') return true;
    if (s.state === 'gone') return false;
    // an overdue task's sessions are all after its deadline, so only one still to come can rule a day out
    const due = s.taskId ? open.get(s.taskId)?.deadline : null;
    if (s.taskId && (!due || (due >= today && due < s.date))) return false;
    if (s.mockId && !mockIds.has(s.mockId)) return false;
    // today's session whose part of the day has gone: he may still do it late, so it isn't planned again
    if (s.date === today && !roomToday.has(s.part)) return !(availability.blocked ?? []).some((b) => b.date === today);
    if (!s.skipped && !s.pinned) return false;
    return freeParts(availability, s.date, s.length, { anyPart: true }).some((p) => p.part === s.part);
  });

  // ---------- the days ----------
  const days = new Map();
  const dayAt = (date) => {
    if (!days.has(date)) {
      const cap = dayCap(date);
      const day = {
        date, cap, normal: Math.min(cap, availability.perDay * length), keys: new Map(), skipped: new Set(),
        parts: freeParts(availability, date, length, { after: date === today ? nowMinutes : 0 }).map((p) => ({ part: p.part, left: p.gap })),
      };
      days.set(date, day);
    }
    return days.get(date);
  };
  const use = (day, s) => {
    day.cap -= s.length;
    day.normal -= s.length;
    const part = day.parts.find((p) => p.part === s.part);
    if (part && s.state !== 'done') part.left -= s.length;
    if (s.skipped) day.skipped.add(sessionKey(s));
    else day.keys.set(sessionKey(s), (day.keys.get(sessionKey(s)) ?? 0) + 1);
  };
  for (const s of kept) use(dayAt(s.date), s);
  // work done today that wasn't in the plan still counts towards the day
  for (const [key, byDate] of activity) {
    const extra = unitsOf(byDate.get(today), length) - kept.filter((s) => s.date === today && s.state === 'done' && sessionKey(s) === key).length;
    if (extra > 0) { const d = dayAt(today); d.cap -= extra * length; d.normal -= extra * length; d.keys.set(key, (d.keys.get(key) ?? 0) + extra); }
  }

  const placed = [];
  // puts n sessions of an item on a day, or returns false. extra: up to the day's limit, not his usual amount
  const put = (date, item, n, { extra = false, catchUp = false } = {}) => {
    const day = dayAt(date);
    const key = sessionKey(item);
    if (day.skipped.has(key)) return false;
    if (n * length > (extra ? day.cap : Math.min(day.cap, day.normal))) return false;
    if (item.taskId && !extra && (day.keys.get(key) ?? 0) + n > R.perTaskDay) return false;
    const slots = [];
    const spare = day.parts.map((p) => ({ ...p }));
    const together = spare.find((p) => p.left >= n * length);
    for (let i = 0; i < n; i += 1) {
      const p = together ?? spare.find((x) => x.left >= length);
      if (!p) return false;
      p.left -= length;
      slots.push(p.part);
    }
    for (const part of slots) {
      const s = { date, part, length, taskId: null, topicId: null, mockId: null, activity: null, ...item, ...(catchUp ? { catchUp: true } : {}) };
      placed.push(s);
      use(day, s);
    }
    return true;
  };
  const range = (from, to) => {
    const out = [];
    for (let d = from; d <= to && out.length <= R.horizonDays; d = addDays(d, 1)) if (dayAt(d).parts.length) out.push(d);
    return out;
  };
  // spreads n sessions evenly over the dates; returns how many found a place
  const spread = (dates, item, n, { chunk = 1, extra = false, catchUp = false } = {}) => {
    if (!dates.length || n <= 0) return 0;
    const chunks = [];
    for (let left = n; left > 0; left -= chunk) chunks.push(Math.min(chunk, left));
    let done = 0;
    chunks.forEach((size, i) => {
      const at = Math.min(dates.length - 1, Math.floor((i * dates.length) / chunks.length));
      const order = [...dates.slice(at), ...dates.slice(0, at).reverse()];
      // side by side where both fit; otherwise a day with room for one takes one, and the next day the other
      let left = size;
      for (const opts of extra ? [{}, { extra: true }] : [{}]) {
        for (const d of order) {
          for (let k = left; k > 0; k -= 1) if (put(d, item, k, { ...opts, catchUp })) { left -= k; break; }
          if (!left) break;
        }
      }
      done += size - left;
    });
    return done;
  };

  // ---------- missed sessions ----------
  const counts = (s) => s.state === 'missed' && (!catchUpAt || s.date >= catchUpAt);
  const missedOn = (keyTest) => {
    const list = past.filter((s) => counts(s) && s.date >= addDays(today, -R.catchUpDays) && keyTest(s));
    const madeUp = history.filter((s) => s.catchUp && s.state === 'done' && keyTest(s)).length;
    return { n: Math.max(0, list.length - madeUp), last: list.at(-1)?.date ?? null };
  };

  // ---------- tasks, nearest deadline first (assessed work first on the same day) ----------
  const cantFit = [];
  const overdue = [];
  const jobs = [];
  for (const t of tasks) {
    if (!t.deadline) continue;
    const late = t.deadline < today;
    if (late) {
      const broughtBack = catchUpAt && t.deadline <= catchUpAt && today <= addDays(catchUpAt, R.catchUpDays) && t.deadline >= addDays(catchUpAt, -R.overdueDays);
      // much older work no longer counts against him: it stays on his task list only
      if (!broughtBack) {
        if (t.deadline < addDays(today, -R.overdueDays)) continue;
        overdue.push(t.id);
      }
    }
    const key = `task:${t.id}`;
    const byDate = activity.get(key) ?? new Map();
    const since = t.stageSince ?? 0;
    const dates = new Set([...byDate.keys(), ...history.filter((s) => s.ticked && sessionKey(s) === key).map((s) => s.date)]);
    let credit = 0;
    for (const d of dates) {
      if (late && d <= t.deadline) continue;
      const ticks = history.filter((s) => s.ticked && s.date === d && sessionKey(s) === key && Date.parse(s.ticked) > since).length;
      credit += Math.max(ticks, unitsOf((byDate.get(d) ?? []).filter((ms) => ms > since), length));
    }
    // overdue work gets two sessions at most, enough to finish it off, less what he has done since its deadline
    const all = !late ? taskSteps(t) : t.stage === 'reviewing' ? ['finish'] : [t.stage === 'not-started' ? 'start' : 'carry', 'finish'];
    // until he hands it in there's always one session left, on the last free day (A-044 §5)
    const steps = all.slice(credit);
    const waiting = !steps.length;
    if (waiting) steps.push('finish');
    const reserved = kept.filter((s) => s.taskId === t.id && !s.skipped && s.state !== 'done').length;
    const to = late ? addDays(today, R.catchUpDays) : t.deadline > today ? addDays(t.deadline, -1) : today;
    const need = Math.max(0, steps.length - reserved);
    const missed = late ? { n: 0 } : missedOn((s) => s.taskId === t.id);
    jobs.push({ t, late, item: { taskId: t.id }, steps, need, waiting, to, back: Math.min(need, missed.n), backTo: missed.last ? addDays(missed.last, R.catchUpDays) : null, workedToday: byDate.has(today) });
  }
  const weight = (t) => (BIG_KINDS.has(t.kind) ? 0 : 1);
  // due in the next two days, then overdue (latest first), then the rest by deadline (owner, 22 Dec)
  const turn = (j) => (j.late ? 1 : j.t.deadline <= addDays(today, R.urgentDays) ? 0 : 2);
  jobs.sort((a, b) => turn(a) - turn(b) || (a.late ? b.t.deadline.localeCompare(a.t.deadline) : 0) || a.t.deadline.localeCompare(b.t.deadline) || weight(a.t) - weight(b.t) || a.t.id.localeCompare(b.t.id));

  // ---------- a mock's run-up: one session a day, the weakest topics first ----------
  const runUp = (m, date) => date >= addDays(m.deadline, -R.mockRunUp) && date < m.deadline;
  const mockTurn = new Map(); // mock → how many topics it has used
  const mockSessions = () => [...kept, ...placed].filter((s) => s.mockId);
  const planMocks = () => {
    const last = mocks.map((m) => m.deadline).sort().at(-1);
    if (!last) return;
    const put1 = (date, opts) => {
      const live = mocks.filter((m) => runUp(m, date))
        .map((m) => ({ m, n: mockSessions().filter((s) => s.mockId === m.taskId).length }))
        .sort((a, b) => a.n - b.n || a.m.deadline.localeCompare(b.m.deadline));
      for (const { m } of live) {
        const turn = mockTurn.get(m.taskId) ?? 0;
        const usedToday = new Set([...dayAt(date).keys.keys(), ...dayAt(date).skipped]);
        const topics = m.topics ?? [];
        let next = null;
        for (let i = 0; i < topics.length && !next; i += 1) {
          const c = topics[(turn + i) % topics.length];
          if (!usedToday.has(`topic:${c.topicId}`)) next = c;
        }
        if (topics.length ? !next : usedToday.has(`mock:${m.taskId}`)) continue;
        if (put(date, { mockId: m.taskId, topicId: next?.topicId ?? null, activity: next?.activity ?? 'choose-topics' }, 1, opts)) {
          mockTurn.set(m.taskId, turn + 1);
          return true;
        }
      }
      return false;
    };
    for (const date of range(today, addDays(last, -1))) {
      if (!mocks.some((m) => runUp(m, date)) || kept.some((s) => s.mockId && s.date === date)) continue;
      if (!put1(date, {})) put1(date, { extra: true });
    }
    const missed = missedOn((s) => s.mockId && mockIds.has(s.mockId));
    if (!missed.n) return;
    const dates = range(today, addDays(missed.last, R.catchUpDays)).filter((d) => mocks.some((m) => runUp(m, d)));
    for (let i = 0; i < missed.n && dates.length; i += 1) {
      const at = Math.floor((i * dates.length) / missed.n) % dates.length;
      [...dates.slice(at), ...dates.slice(0, at)].some((d) => put1(d, { catchUp: true }) || put1(d, { extra: true, catchUp: true }));
    }
  };

  const chunk = Math.max(1, Math.min(R.perTaskDay, availability.perDay));
  const firstMock = mocks.map((m) => m.deadline).sort()[0] ?? null;
  let mocksDone = false;
  const fitted = new Map();
  for (const j of jobs) {
    if (!mocksDone && firstMock && j.t.deadline >= firstMock) { planMocks(); mocksDone = true; }
    const dates = range(today, j.to < addDays(today, R.horizonDays) ? j.to : addDays(today, R.horizonDays));
    if (j.waiting) {
      // nothing more today if he has already worked on it today
      const last = dates.filter((d) => !(j.workedToday && d === today));
      if (!j.late) last.reverse(); // overdue: the next free day instead
      if (j.need && !last.some((d) => put(d, j.item, 1)) && !last.some((d) => put(d, j.item, 1, { extra: true })) && !j.workedToday) fitted.set(j, 0);
      else fitted.set(j, j.need);
      continue;
    }
    fitted.set(j, spread(dates, j.item, j.need - j.back, { chunk, extra: true }));
  }
  if (!mocksDone) planMocks();
  // missed sessions: over the ten days after the last one, on top of an ordinary day if need be
  for (const j of jobs) {
    if (!j.back || j.waiting) continue;
    const end = j.backTo < j.to ? j.backTo : j.to;
    let n = spread(range(today, end), j.item, j.back, { extra: true, catchUp: true });
    if (n < j.back) n += spread(range(today, j.to), j.item, j.back - n, { extra: true, catchUp: true });
    fitted.set(j, fitted.get(j) + n);
  }
  for (const [j, n] of fitted) if (n < j.need && j.t.deadline >= today) cantFit.push({ taskId: j.t.id, needed: j.steps.length, fitted: j.steps.length - j.need + n });

  // ---------- revision in what's left ----------
  const topics = revision.topics ?? [];
  if (topics.length) {
    const taken = new Set([...kept, ...placed].filter((s) => s.topicId).map((s) => s.topicId));
    let queue = topics.filter((t) => !taken.has(t.topicId));
    const end = addDays(today, R.revisionDays);
    for (let monday = mondayOf(today); monday <= end; monday = addDays(monday, 7)) {
      const sunday = addDays(monday, 6);
      const have = [...past, ...kept].filter((s) => s.topicId && !s.mockId && s.date >= monday && s.date <= sunday).length;
      const dates = range(monday < today ? today : monday, sunday < end ? sunday : end).filter((d) => !mocks.some((m) => runUp(m, d)));
      const n = Math.min(R.revisionPerWeek - have, dates.length);
      for (let i = 0; i < n; i += 1) {
        if (!queue.length) queue = [...topics];
        const { topicId, activity: what } = queue[0];
        // later in the week for the second one, so they aren't side by side
        const at = Math.floor((i * dates.length) / n);
        const free = [...dates.slice(at), ...dates.slice(0, at)].filter((d) => ![...dayAt(d).keys.keys()].some((k) => k.startsWith('topic:')));
        if (free.some((d) => put(d, { topicId, activity: what }, 1))) queue.shift();
      }
    }
  }

  // ---------- steps, then ids carried over so a session he sees keeps its id ----------
  const future = [...kept, ...placed].sort(bySlot);
  for (const j of jobs) {
    let i = 0;
    for (const s of future) {
      if (s.taskId !== j.t.id || s.skipped || s.state === 'done') continue;
      s.step = j.steps[Math.min(i, j.steps.length - 1)];
      i += 1;
    }
  }
  const spareIds = new Map();
  const slotKey = (s) => `${s.date}|${s.part}|${sessionKey(s)}`;
  const keptIds = new Set(kept.map((s) => s.id));
  for (const s of saved) {
    if (s.date < today || keptIds.has(s.id)) continue;
    spareIds.set(slotKey(s), [...(spareIds.get(slotKey(s)) ?? []), s.id]);
  }
  const sessions = [...past, ...future].map((s) => ({ ...s, id: s.id ?? spareIds.get(slotKey(s))?.shift() ?? makeId() }));
  const recent = past.filter((s) => counts(s) && s.date >= addDays(today, -R.statusDays)).length;
  const madeUp = history.filter((s) => s.catchUp && s.state === 'done' && s.date >= addDays(today, -R.statusDays)).length;
  return {
    sessions: sessions.map((s) => ({ ...s, state: s.state ?? 'planned' })),
    cantFit, overdue, missed: Math.max(0, recent - madeUp),
  };
}

/** on-track, behind or attention (A-044 §8). */
export function planStatus({ missed, overdue }) {
  if (missed <= 1 && overdue === 0) return 'on-track';
  return missed <= 3 && overdue <= 1 ? 'behind' : 'attention';
}
