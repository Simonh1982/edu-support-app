// WP-168 (A-044 §9–§10): his availability. Shared by the server (server/domain/availability.js) and
// the page, so both use the same days, parts of the day and limits. No imports, no DOM.
export const DAYS = Object.freeze(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
export const DAY_NAMES = Object.freeze({ mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" });
// Sessions go in a part of the day (A-044 §10), never at an exact time.
export const PARTS = Object.freeze({
  morning: Object.freeze({ start: "07:00", end: "12:00" }),
  afternoon: Object.freeze({ start: "12:00", end: "17:00" }),
  evening: Object.freeze({ start: "19:30", end: "22:30" }), // owner, 22 Dec,
});
export const PART_NAMES = Object.freeze({ morning: "Morning", afternoon: "Afternoon", evening: "Evening" });
// Owner, 22 Dec: sessions go in evenings and at weekends only (free periods at school often have classes)
export const DAY_PARTS = Object.freeze({
  mon: ["evening"], tue: ["evening"], wed: ["evening"], thu: ["evening"], fri: ["evening"],
  sat: Object.keys(PARTS), sun: Object.keys(PARTS),
});
export const SESSION_LENGTHS = Object.freeze([20, 30, 45, 60]);
export const BUSY_KINDS = Object.freeze(["school", "activity", "work", "other"]);
export const BUSY_KIND_NAMES = Object.freeze({ school: "School or college", activity: "Club, sport or activity", work: "Work", other: "Something else" });
export const WEEKS = Object.freeze(["both", "A", "B"]);
export const WEEK_NAMES = Object.freeze({ both: "Both weeks", A: "Week A", B: "Week B" });
export const AVAILABILITY_LIMITS = Object.freeze({ holidays: 20, holidayDays: 120, busy: 80, label: 60, blocked: 60, text: 1500, images: 3, imageBytes: 1024 * 1024, perDayMax: 4 });
export const AVAILABILITY_DEFAULTS = Object.freeze({
  study: Object.freeze({ mon: ["evening"], tue: ["evening"], wed: ["evening"], thu: ["evening"], fri: [], sat: ["afternoon"], sun: ["afternoon"] }),
  length: 30,
  perDay: 2,
});
export const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const minutes = (hhmm) => {
  const m = TIME_PATTERN.exec(hhmm ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const hhmm = (mins) => `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

/** The day key (mon…sun) of a YYYY-MM-DD date. */
export function dayOf(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  if (!m) return null;
  return DAYS[(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay() + 6) % 7];
}

const toUtc = (date) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
};
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (date, n) => fromUtc(toUtc(date) + n * 86400000);
/** The Monday of a YYYY-MM-DD date's week. */
export const mondayOf = (date) => addDays(date, -DAYS.indexOf(dayOf(date)));

/** Whether a date is in one of his school holidays ({ start, end } inclusive). */
export const inHoliday = (availability, date) => (availability?.holidays ?? []).some((h) => h.start <= date && date <= h.end);
// a week whose school days (Monday to Friday) are all holiday: the A/B count pauses over it
const holidayWeek = (availability, monday) => [0, 1, 2, 3, 4].every((i) => inHoliday(availability, addDays(monday, i)));

/**
 * Week A or B for a date (A-044 §9, owner's choices 18 Dec: 1A, 3A): from the week he said it was
 * (cycle: { anchor: a Monday, week }), swapping each Monday and pausing over whole holiday weeks.
 * null when he hasn't said.
 */
export function weekOf(availability, date) {
  const cycle = availability?.cycle;
  if (!cycle || !["A", "B"].includes(cycle.week) || !dayOf(cycle.anchor) || !dayOf(date)) return null;
  const target = mondayOf(date);
  let at = mondayOf(cycle.anchor);
  let count = 0;
  const step = target >= at ? 7 : -7;
  for (let i = 0; i < 260 && at !== target; i += 1) {
    at = addDays(at, step);
    if (!holidayWeek(availability, at)) count += 1;
  }
  return count % 2 === 0 ? cycle.week : cycle.week === "A" ? "B" : "A";
}

/** The busy times that apply on a date: this week's (A, B or both); school ones drop out in holidays. */
export function busyOn(availability, date) {
  const day = dayOf(date);
  const week = weekOf(availability, date);
  const holiday = inHoliday(availability, date);
  return (availability?.busy ?? []).filter((b) => b.day === day
    && (!b.weeks || b.weeks === "both" || week === null || b.weeks === week)
    && !(holiday && b.kind === "school"));
}

/**
 * The parts of a day he could study in (A-044 §10): each part he chose for that weekday, with the
 * longest gap left once his busy times are taken out. Only parts with room for a session of
 * `length` minutes. A blocked date has none. availability: { busy, study, blocked }. Weekdays have only
 * their evening (DAY_PARTS). after: minutes since midnight already gone (for today). anyPart: every part
 * the day offers, not only the ones he chose (for a session he moves himself).
 * @returns {{ part, gap }[]} gap in minutes
 */
export function freeParts(availability, date, length = availability?.length ?? AVAILABILITY_DEFAULTS.length, { after = 0, anyPart = false } = {}) {
  const day = dayOf(date);
  if (!day) return [];
  if ((availability?.blocked ?? []).some((b) => b.date === date)) return [];
  const chosen = DAY_PARTS[day].filter((p) => anyPart || (availability?.study?.[day] ?? []).includes(p));
  const busy = busyOn(availability, date)
    .map((b) => [minutes(b.start), minutes(b.end)]).filter(([s, e]) => s !== null && e !== null && e > s);
  const out = [];
  for (const part of Object.keys(PARTS)) {
    if (!chosen.includes(part)) continue;
    const from = Math.max(after, minutes(PARTS[part].start));
    if (from >= minutes(PARTS[part].end)) continue;
    let gaps = [[from, minutes(PARTS[part].end)]];
    for (const [s, e] of busy) {
      gaps = gaps.flatMap(([a, b]) => (e <= a || s >= b ? [[a, b]] : [[a, Math.min(s, b)], [Math.max(e, a), b]].filter(([x, y]) => y > x)));
    }
    const gap = gaps.reduce((best, [a, b]) => Math.max(best, b - a), 0);
    if (gap >= length) out.push({ part, gap });
  }
  return out;
}

export const AVAILABILITY_TEXT = Object.freeze({
  heading: "When you study",
  intro: "Your study plan goes around these. Change them whenever your week changes.",
  readHeading: "Read my week",
  readHint: "Add a screenshot of your school timetable, write about your other commitments, or both. You'll check what was read before anything is saved.",
  pictures: "Timetable screenshots (up to 3; one for each week if you have Week A and B)",
  picturesChosen: (n) => (n === 1 ? "1 picture chosen" : `${n} pictures chosen`),
  commitments: "Your other commitments",
  commitmentsHint: "For example: football Tuesday and Thursday 4 to 6, guitar Saturday morning, work Sunday 10 to 4. If your timetable has a Week A and a Week B, add a screenshot of each.",
  read: "Read my week",
  reading: "Reading your week… this can take up to a minute.",
  tooMany: "Only 3 pictures at once. The first 3 were used.",
  unreadable: "That picture couldn't be read. Try another.",
  checkHeading: "Check your week",
  checkIntro: "This is what I read. Change anything that's wrong, then save it. It replaces your busy times.",
  unclear: "Worth checking:",
  saveWeek: "Save my week",
  cancel: "Cancel",
  busyHeading: "Your busy times",
  busyNone: "No busy times yet.",
  add: "Add a busy time",
  change: "Change",
  remove: "Remove",
  day: "Day",
  from: "From",
  to: "To",
  what: "What it is",
  kind: "Kind",
  save: "Save",
  studyHeading: "When you'll study",
  studyHint: "Tap the parts of each day you're happy to study in. Sessions only go where you're free: evenings (7:30pm to 10:30pm) on weekdays, any part of the day at weekends.",
  length: "Usual session length",
  minutes: (n) => `${n} minutes`,
  perDay: "Sessions a day at most",
  offHeading: "Days you can't study",
  offHint: "Holidays, trips, busy weekends.",
  offNone: "None yet.",
  date: "Date",
  why: "What it's for (optional)",
  addDay: "Add this day",
  saving: "Saving…",
  saved: "Saved.",
  saveFailed: "That didn't save. Try again.",
  loading: "Loading…",
  failed: "Your availability couldn't be loaded. Try again when the tutor's ready.",
  timesWrong: "The end time must be after the start time.",
  labelMissing: "Say what it is.",
  weeks: "Which weeks",
  weekLabel: (w) => (w === "A" || w === "B" ? ` (Week ${w})` : ""),
  cycleHeading: "Week A or Week B",
  cycleHint: "If your timetable runs over two weeks, say which week this is. It swaps every Monday and pauses over school holidays. Tap the other week if it gets out of step.",
  thisWeek: (w) => `This week is Week ${w}`,
  nextWeek: (w) => `Next week is Week ${w}.`,
  cycleUnset: "Not set yet: both weeks' busy times count until you choose.",
  holidaysHeading: "School holidays",
  holidaysHint: "School times don't count on these days, and Week A and B pause over them.",
  holidaysNone: "None yet.",
  holidayFrom: "First day",
  holidayTo: "Last day",
  holidayWhat: "Which holiday (optional)",
  addHoliday: "Add this holiday",
  holidayWrong: "The last day must be on or after the first day, and no more than 120 days later.",
  care: "Thanks for telling me. It sounds like things are hard right now.",
});
