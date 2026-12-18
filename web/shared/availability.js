// WP-168 (A-044 §9–§10): his availability. Shared by the server (server/domain/availability.js) and
// the page, so both use the same days, parts of the day and limits. No imports, no DOM.
export const DAYS = Object.freeze(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
export const DAY_NAMES = Object.freeze({ mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" });
// Sessions go in a part of the day (A-044 §10), never at an exact time.
export const PARTS = Object.freeze({
  morning: Object.freeze({ start: "07:00", end: "12:00" }),
  afternoon: Object.freeze({ start: "12:00", end: "17:00" }),
  evening: Object.freeze({ start: "17:00", end: "21:30" }),
});
export const PART_NAMES = Object.freeze({ morning: "Morning", afternoon: "Afternoon", evening: "Evening" });
export const SESSION_LENGTHS = Object.freeze([15, 25, 45, 60]);
export const BUSY_KINDS = Object.freeze(["school", "activity", "work", "other"]);
export const BUSY_KIND_NAMES = Object.freeze({ school: "School or college", activity: "Club, sport or activity", work: "Work", other: "Something else" });
export const AVAILABILITY_LIMITS = Object.freeze({ busy: 40, label: 60, blocked: 60, text: 1500, images: 3, imageBytes: 1024 * 1024, perDayMax: 4 });
export const AVAILABILITY_DEFAULTS = Object.freeze({
  study: Object.freeze({ mon: ["evening"], tue: ["evening"], wed: ["evening"], thu: ["evening"], fri: [], sat: ["afternoon"], sun: ["afternoon"] }),
  length: 25,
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

/**
 * The parts of a day he could study in (A-044 §10): each part he chose for that weekday, with the
 * longest gap left once his busy times are taken out. Only parts with room for a session of
 * `length` minutes. A blocked date has none. availability: { busy, study, blocked }.
 * @returns {{ part, gap }[]} gap in minutes
 */
export function freeParts(availability, date, length = availability?.length ?? AVAILABILITY_DEFAULTS.length) {
  const day = dayOf(date);
  if (!day) return [];
  if ((availability?.blocked ?? []).some((b) => b.date === date)) return [];
  const chosen = availability?.study?.[day] ?? [];
  const busy = (availability?.busy ?? []).filter((b) => b.day === day)
    .map((b) => [minutes(b.start), minutes(b.end)]).filter(([s, e]) => s !== null && e !== null && e > s);
  const out = [];
  for (const part of Object.keys(PARTS)) {
    if (!chosen.includes(part)) continue;
    let gaps = [[minutes(PARTS[part].start), minutes(PARTS[part].end)]];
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
  pictures: "Timetable screenshots (up to 3)",
  picturesChosen: (n) => (n === 1 ? "1 picture chosen" : `${n} pictures chosen`),
  commitments: "Your other commitments",
  commitmentsHint: "For example: football Tuesday and Thursday 4 to 6, guitar Saturday morning, work Sunday 10 to 4.",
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
  studyHint: "Tap the parts of each day you're happy to study in. Sessions only go where you're free.",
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
  care: "Thanks for telling me. It sounds like things are hard right now.",
});
