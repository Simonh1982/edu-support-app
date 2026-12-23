// WP-170 (A-044 §4, §8): My week and Today's sessions: the wording, and working out what each day shows.
// The server makes the plan (server/domain/planner.js); while the tutor rests it comes from the snapshot,
// to look at only. No DOM.
import { PARTS, PART_NAMES, addDays, busyOn, dayOf, freeParts, inHoliday, minutes, mondayOf, weekOf } from "./availability.js";

export const PLAN_TEXT = Object.freeze({
  heading: "My week",
  todayHeading: "Today's sessions",
  seeWeek: "See my week",
  start: "Start",
  startLabel: (s) => `Start: ${s.title}`,
  noneToday: "Nothing planned today.",
  nextUp: (s, when) => `Next: ${when}, ${s.title}.`,
  loading: "Getting your plan…",
  failed: "Your plan couldn't be loaded. Try again in a minute.",
  asleep: "You can change your plan once the tutor is ready.",
  minutes: (n) => `${n} minutes`,
  short: (n) => `${n} min`,
  thisWeek: "This week",
  nextWeek: "Next week",
  lastWeek: "Last week",
  earlierWeek: "The week before",
  laterWeek: "The week after",
  backToNow: "Back to this week",
  earlierDays: "Earlier this week",
  week: (w) => `Week ${w}`,
  isWeek: (w) => `This is Week ${w}`,
  weekLabel: "Which week this is",
  today: "Today",
  nothing: "Nothing planned",
  dayOff: (label) => (label ? `Day off: ${label}` : "Day off"),
  holiday: (label) => (label ? `School holiday: ${label}` : "School holiday"),
  due: "Due",
  mock: "Mock or exam",
  school: "School",
  busyChange: (b) => `Change ${b.label}, ${b.start} to ${b.end}`,
  states: Object.freeze({ done: "✓ Done", skipped: "Skipped", missed: "Not done" }),
  didIt: "I did this",
  didItLabel: (s) => `I did this: ${s.title}`,
  overdue: (n) => (n === 1 ? "One task is overdue, so it comes first." : `${n} tasks are overdue, so they come first.`),
  spread: "Sessions you missed have moved to later days.",
  noRoom: (n) => `${n} tasks don't have enough time before their deadlines`,
  catchUp: "Catch up",
  catchUpHint: "Starts fresh from today: what you missed stops counting.",
  caughtUp: "Fresh start made. Here's your plan from today.",
  noBusy: "Add your clubs and other commitments, so sessions go around them.",
  setUp: "Change when I study",
  // the session's own box
  move: "Move",
  length: "Length",
  swap: "Swap",
  skip: "Skip",
  unskip: "Bring it back",
  done: "I've done this",
  undone: "I haven't done this yet",
  close: "Close",
  back: "Back",
  moveHeading: "Move it to…",
  moveNone: "There's no free time before the deadline. Try a shorter session, or change your busy times.",
  already: (n) => `${n} minutes planned already`,
  lengthHeading: "How long?",
  swapHeading: "Do this instead…",
  swapTasks: "Your tasks",
  swapTopics: "Revision",
  swapNone: "There's nothing else to swap in just now.",
  saving: "Saving…",
  moved: (when) => `Moved to ${when}.`,
  lengthened: (n) => `Now ${n} minutes.`,
  swapped: (title) => `Swapped to ${title}.`,
  skipped: "Skipped. If there's still work to do, it's planned for another day.",
  unskipped: "It's back in your plan.",
  ticked: "Marked as done.",
  unticked: "Not marked as done.",
  busyHeading: "Change this busy time",
  schoolHeading: "Your school day",
  busySaved: "Saved. Your plan goes around it.",
  remove: "Remove it",
});

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObject) : []);

/** A checked copy of a plan from the server or the snapshot, or null. */
export function cleanPlan(raw) {
  if (!isObject(raw) || !dayOf(raw.today) || !Array.isArray(raw.sessions)) return null;
  return {
    ...raw,
    sessions: list(raw.sessions).filter((s) => dayOf(s.date) && Object.hasOwn(PARTS, s.part)),
    deadlines: list(raw.deadlines).filter((d) => dayOf(d.deadline)),
    overdue: list(raw.overdue), cantFit: list(raw.cantFit),
    availability: isObject(raw.availability) ? raw.availability : {},
    swap: { tasks: list(raw.swap?.tasks), topics: list(raw.swap?.topics) },
  };
}

const dayFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const shortFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const monthDay = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
const at = (date) => new Date(`${date}T12:00:00Z`);
const tidy = (text) => text.replace(",", "");

/** "Tuesday 22 December"; short: "Tue 22 Dec". */
export const dayText = (date, { short = false } = {}) => tidy((short ? shortFormat : dayFormat).format(at(date)));
/** "this evening", "tomorrow evening", "Thursday evening" or "Thu 7 Jan, evening". */
export function whenText(s, today) {
  const part = PART_NAMES[s.part].toLowerCase();
  if (s.date === today) return `this ${part}`;
  if (s.date === addDays(today, 1)) return `tomorrow ${part}`;
  if (s.date > today && s.date < addDays(today, 7)) return `${dayText(s.date).split(" ")[0]} ${part}`;
  return `${dayText(s.date, { short: true })}, ${part}`;
}

/** The heading for a week, offset weeks from this one: "This week", "Next week" or "4 to 10 Jan". */
export function weekTitle(today, offset) {
  const monday = addDays(mondayOf(today), offset * 7);
  const range = `${monthDay.format(at(monday))} to ${monthDay.format(at(addDays(monday, 6)))}`;
  const name = { [-1]: PLAN_TEXT.lastWeek, 0: PLAN_TEXT.thisWeek, 1: PLAN_TEXT.nextWeek }[offset];
  return { name: name ?? range, range: name ? range : "" };
}

/** How far the arrows go: back to the first session kept (at most 8 weeks), on to the last session or deadline. */
export function weekRange(plan) {
  const monday = mondayOf(plan.today);
  const weeks = (date) => Math.round((Date.parse(mondayOf(date)) - Date.parse(monday)) / (7 * 86_400_000));
  const dates = [...plan.sessions.map((s) => s.date), ...plan.deadlines.map((d) => d.deadline)].map(weeks);
  return { min: Math.max(-8, Math.min(0, ...plan.sessions.map((s) => weeks(s.date)))), max: Math.min(26, Math.max(1, ...dates)) };
}

/** A session's state on the page's own date (a snapshot can be a day or more old). */
export const stateOn = (s, today) => (s.state === "planned" && s.date < today ? "missed" : s.state);

/**
 * The seven days of a week: [{ date, today, past, off, holiday, due: [...], items }]. items are in
 * time order: { type: "busy", start, end, label, busy } | { type: "school", start, end, lessons } |
 * { type: "session", session }. A school day's lessons are one row.
 */
export function weekDays(plan, offset, today = plan.today) {
  const a = plan.availability;
  const monday = addDays(mondayOf(today), offset * 7);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const busy = busyOn(a, date).map((b) => ({ type: "busy", start: b.start, end: b.end, label: b.label, busy: b }));
    const lessons = busy.filter((b) => b.busy.kind === "school");
    const items = busy.filter((b) => b.busy.kind !== "school");
    if (lessons.length === 1) items.push(lessons[0]);
    else if (lessons.length) items.push({ type: "school", start: lessons.map((b) => b.start).sort()[0], end: lessons.map((b) => b.end).sort().at(-1), lessons: lessons.map((b) => b.busy).sort((x, y) => x.start.localeCompare(y.start)) });
    for (const s of plan.sessions) if (s.date === date) items.push({ type: "session", start: PARTS[s.part].start, session: { ...s, state: stateOn(s, today) } });
    items.sort((x, y) => x.start.localeCompare(y.start) || (x.type === "session") - (y.type === "session"));
    return {
      date, today: date === today, past: date < today, items,
      off: (a.blocked ?? []).find((b) => b.date === date) ?? null,
      holiday: inHoliday(a, date) ? (a.holidays ?? []).find((h) => h.start <= date && date <= h.end) : null,
      due: plan.deadlines.filter((d) => d.deadline === date),
    };
  });
}

/** Which of Week A or B a week is, or null when he has no two-week timetable. */
export const weekLetter = (plan, offset, today = plan.today) => (plan.availability.twoWeeks ? weekOf(plan.availability, addDays(mondayOf(today), offset * 7)) : null);

/** Today's sessions not skipped, and (when there are none) the next one planned. */
export function todaySessions(plan, today = plan.today) {
  const all = plan.sessions.map((s) => ({ ...s, state: stateOn(s, today) }));
  return {
    sessions: all.filter((s) => s.date === today && s.state !== "skipped"),
    next: all.find((s) => s.date > today && s.state === "planned") ?? null,
  };
}

/**
 * Where a session can move to (A-044 §4): the next two weeks' parts of the day with room for it, before
 * its deadline: [{ date, part, planned }]; planned is the minutes already there that day.
 */
export function moveOptions(plan, session, { today = plan.today, nowMinutes = 0, days = 14 } = {}) {
  const out = [];
  const before = session.deadline && session.deadline > today ? session.deadline : null;
  for (let i = 0; i < days; i += 1) {
    const date = addDays(today, i);
    if (before && date >= before) break;
    const others = plan.sessions.filter((s) => s.date === date && s.id !== session.id && s.state === "planned");
    const planned = others.reduce((n, s) => n + s.length, 0);
    for (const { part, gap } of freeParts(plan.availability, date, session.length, { after: i === 0 ? nowMinutes : 0, anyPart: true })) {
      if (date === session.date && part === session.part) continue;
      if (gap - others.filter((s) => s.part === part).reduce((n, s) => n + s.length, 0) >= session.length) out.push({ date, part, planned });
    }
  }
  return out;
}

/** Minutes since midnight in the UK. */
export function ukMinutes(now = new Date()) {
  return minutes(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now)) ?? 0;
}

/**
 * What Start opens (A-044 §8): { open: "chat" (on the task), "plan", "drafts", "mock" (choose its topics), "quiz", "exam" or "review", and the ids }.
 */
export function startOf(s) {
  if (s.taskId) {
    const open = s.step === "plan" ? "plan" : ["draft", "make", "check"].includes(s.step) ? "drafts" : "chat";
    return { open, taskId: s.taskId };
  }
  if (!s.topicId) return { open: "mock", taskId: s.mockId };
  return { open: ["quiz", "exam"].includes(s.activity) ? s.activity : "review", topic: { id: s.topicId, title: s.title, qualId: s.qualId } };
}
