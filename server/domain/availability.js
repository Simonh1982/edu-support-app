// WP-168 (A-044 §9–§11): his availability, in planner/availability.json (private repository only).
// - Busy times: day, start, end, a short label and a kind (school, activity, work, other).
// - The parts of each day he's willing to study in, a usual session length, sessions a day at most,
//   and dates he can't study.
// - Read my week: the tutor reads a timetable screenshot (up to 3 pictures) and a sentence or two
//   about his commitments into busy times. Nothing is saved until he confirms them (Check your week).
// Events hold counts and field names only, never labels or his words.
import { DomainError, bad, plainObject, onlyKeys, shortString, oneOf, ukDate, textField } from './fields.js';
import { ukIso, SCHEMA_VERSION } from '../storage/records.js';
import { saveAiTurn } from './work.js';
import { buildRequest, loadProfileSettings } from '../ai/prompt.js';
import { parseJsonReply } from '../ai/json.js';
import { errorSummary } from '../ai/copilot.js';
import { isDisclosure, noteDisclosure } from '../wellbeing.js';
import {
  DAYS, DAY_PARTS, PARTS, SESSION_LENGTHS, BUSY_KINDS, WEEKS, AVAILABILITY_LIMITS, AVAILABILITY_DEFAULTS, TIME_PATTERN, minutes,
  mondayOf, addDays, weekOf,
} from '../../web/shared/availability.js';

export const AVAILABILITY_FILE = 'planner/availability.json';
export const READ_WEEK_FEATURE = 'read-week';
export const READ_WEEK_TIMEOUT_MS = 90_000;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export const AVAILABILITY_MESSAGES = Object.freeze({
  notReady: 'The tutor is still waking up. Try again in a minute.',
  failed: "I couldn't read your week this time. Try again, or add your busy times yourself.",
  nothing: 'Add a screenshot of your timetable or write about your commitments first.',
  nothingFound: "I couldn't find any busy times in that. Try a clearer screenshot, or add them yourself.",
});

export const READ_WEEK_INSTRUCTION = [
  "Read the student's usual week from the attached pictures (usually a school timetable) and from what they wrote in <learner_message>, if anything.",
  'List the times they are busy in a normal week. Rules:',
  '- School or college: one block for each lesson, plus lunch, registration, mentor or tutor time and assemblies (kind "school"), labelled with the subject or what it is ("Geography", "Lunch", "Mentor time"). Back-to-back lessons may be one block. Free periods and empty slots are NOT busy: leave them out.',
  '- Two-week timetables: if the pictures show a Week A and a Week B (or Week 1 and Week 2), mark each school block "weeks": "A" or "B". Everything else, and a timetable with one week, is "weeks": "both".',
  '- Every other commitment (clubs, sport, music, a job, travel they mention) is its own block with a short label in their words (kind "activity", or "work" for a job, or "other"), "weeks": "both" unless they say otherwise.',
  '- Use 24-hour times (HH:MM) and the days mon, tue, wed, thu, fri, sat, sun. If something happens on several days, give one block for each day.',
  '- When a time is vague ("after school", "Saturday morning"), choose a sensible time and say so in "unclear".',
  '- Never invent commitments that are not in the pictures or the message.',
  '- In "unclear", note anything you guessed or could not read, in one or two short sentences for the student, or null.',
].join('\n');
export const READ_WEEK_CONTRACT = 'Reply with a single JSON object and nothing else: {"busy": [{"day": "mon", "start": "08:45", '
  + '"end": "10:05", "label": "Geography", "kind": "school", "weeks": "A"}], "unclear": "…" or null, "wellbeingLevel": 0 to 3}';

const RECORD_KEYS = ['id', 'createdAt', 'updatedAt', 'createdBy', 'schemaVersion'];

function cleanBusy(list, name, { strict = true } = {}) {
  if (!Array.isArray(list)) throw bad(`${name} must be a list`);
  if (list.length > AVAILABILITY_LIMITS.busy) throw bad(`${name} has more than ${AVAILABILITY_LIMITS.busy} entries`);
  const out = [];
  for (const [i, item] of list.entries()) {
    try {
      plainObject(item, `${name}[${i}]`);
      onlyKeys(item, ['id', 'day', 'start', 'end', 'label', 'kind', 'weeks'], `${name}[${i}]`);
      const day = oneOf(item.day, `${name}[${i}].day`, DAYS, { required: true });
      if (!TIME_PATTERN.test(item.start ?? '') || !TIME_PATTERN.test(item.end ?? '')) throw bad(`${name}[${i}] needs start and end times (HH:MM)`);
      if (minutes(item.end) <= minutes(item.start)) throw bad(`${name}[${i}] must end after it starts`);
      const label = shortString(item.label, `${name}[${i}].label`, { max: AVAILABILITY_LIMITS.label, required: true });
      const kind = oneOf(item.kind ?? 'other', `${name}[${i}].kind`, BUSY_KINDS, { required: true });
      const weeks = oneOf(item.weeks ?? 'both', `${name}[${i}].weeks`, WEEKS, { required: true });
      out.push({ day, start: item.start, end: item.end, label, kind, weeks });
    } catch (err) {
      if (strict) throw err;
    }
  }
  // sorted by day then start; ids are given here, so the page never makes them
  out.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || minutes(a.start) - minutes(b.start));
  return out.map((b, i) => ({ id: `b${i + 1}`, ...b }));
}

function cleanStudy(study) {
  plainObject(study, 'study');
  onlyKeys(study, DAYS, 'study');
  const out = {};
  for (const day of DAYS) {
    const parts = study[day] ?? [];
    if (!Array.isArray(parts) || parts.some((p) => !Object.hasOwn(PARTS, p))) throw bad(`study.${day} must list parts of the day`);
    out[day] = DAY_PARTS[day].filter((p) => parts.includes(p));
  }
  return out;
}

// a week saved before weekday mornings and afternoons were taken out (owner, 22 Dec) loses them here
const studyView = (study) => Object.fromEntries(DAYS.map((d) => [d, DAY_PARTS[d].filter((p) => (study?.[d] ?? []).includes(p))]));

function cleanBlocked(list) {
  if (!Array.isArray(list)) throw bad('blocked must be a list');
  if (list.length > AVAILABILITY_LIMITS.blocked) throw bad(`blocked has more than ${AVAILABILITY_LIMITS.blocked} dates`);
  const seen = new Map();
  for (const [i, item] of list.entries()) {
    plainObject(item, `blocked[${i}]`);
    onlyKeys(item, ['date', 'label'], `blocked[${i}]`);
    const date = ukDate(item.date, `blocked[${i}].date`);
    if (!date) throw bad(`blocked[${i}].date is required`);
    seen.set(date, { date, label: shortString(item.label, `blocked[${i}].label`, { max: AVAILABILITY_LIMITS.label }) });
  }
  return [...seen.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function cleanHolidays(list) {
  if (!Array.isArray(list)) throw bad('holidays must be a list');
  if (list.length > AVAILABILITY_LIMITS.holidays) throw bad(`holidays has more than ${AVAILABILITY_LIMITS.holidays} entries`);
  const out = list.map((item, i) => {
    plainObject(item, `holidays[${i}]`);
    onlyKeys(item, ['start', 'end', 'label'], `holidays[${i}]`);
    const start = ukDate(item.start, `holidays[${i}].start`);
    const end = ukDate(item.end, `holidays[${i}].end`);
    if (!start || !end) throw bad(`holidays[${i}] needs a first and last day`);
    if (end < start || addDays(start, AVAILABILITY_LIMITS.holidayDays) < end) throw bad(`holidays[${i}] must end on or after its first day, within ${AVAILABILITY_LIMITS.holidayDays} days`);
    return { start, end, label: shortString(item.label, `holidays[${i}].label`, { max: AVAILABILITY_LIMITS.label }) };
  });
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

const ukToday = (now) => ukIso(now).slice(0, 10);

// lengths offered before 22 Dec, and what each is now
const OLD_LENGTHS = Object.freeze({ 15: 20, 25: 30 });

/** His availability with the defaults filled in; set is false until he has saved it once. */
export function availabilityView(record, { now = new Date() } = {}) {
  const cycle = record?.cycle && ['A', 'B'].includes(record.cycle.week) && typeof record.cycle.anchor === 'string' ? record.cycle : null;
  const holidays = Array.isArray(record?.holidays) ? record.holidays : [];
  const today = ukToday(now);
  const twoWeeks = (record?.busy ?? []).some((b) => b.weeks === 'A' || b.weeks === 'B');
  return {
    cycle,
    holidays,
    twoWeeks,
    weekNow: weekOf({ cycle, holidays }, today),
    weekNext: weekOf({ cycle, holidays }, addDays(mondayOf(today), 7)),
    set: Boolean(record),
    busy: Array.isArray(record?.busy) ? record.busy.map((b) => ({ weeks: 'both', ...b })) : [],
    study: studyView(record?.study ?? AVAILABILITY_DEFAULTS.study),
    length: SESSION_LENGTHS.includes(record?.length) ? record.length : OLD_LENGTHS[record?.length] ?? AVAILABILITY_DEFAULTS.length,
    perDay: Number.isInteger(record?.perDay) ? record.perDay : AVAILABILITY_DEFAULTS.perDay,
    blocked: Array.isArray(record?.blocked) ? record.blocked : [],
    weekChecked: typeof record?.weekChecked === 'string' ? record.weekChecked : null,
  };
}

export async function getAvailability(store, { now = new Date() } = {}) {
  return availabilityView(await store.read(AVAILABILITY_FILE), { now });
}

/**
 * body: any of { busy, study, length, perDay, blocked, holidays, weekChecked, thisWeek }; each replaces
 * that part. thisWeek ('A' or 'B') says which week this one is: the count starts again from this Monday.
 */
export async function updateAvailability(store, body, { now = new Date() } = {}) {
  plainObject(body, 'availability');
  onlyKeys(body, ['busy', 'study', 'length', 'perDay', 'blocked', 'holidays', 'weekChecked', 'thisWeek'], 'availability');
  const next = {};
  if (body.busy !== undefined) next.busy = cleanBusy(body.busy, 'busy');
  if (body.study !== undefined) next.study = cleanStudy(body.study);
  if (body.length !== undefined) {
    if (!SESSION_LENGTHS.includes(body.length)) throw bad(`length must be one of ${SESSION_LENGTHS.join(', ')}`);
    next.length = body.length;
  }
  if (body.perDay !== undefined) {
    if (!Number.isInteger(body.perDay) || body.perDay < 1 || body.perDay > AVAILABILITY_LIMITS.perDayMax) throw bad(`perDay must be 1 to ${AVAILABILITY_LIMITS.perDayMax}`);
    next.perDay = body.perDay;
  }
  if (body.blocked !== undefined) next.blocked = cleanBlocked(body.blocked);
  if (body.holidays !== undefined) next.holidays = cleanHolidays(body.holidays);
  if (body.thisWeek !== undefined) next.cycle = { anchor: mondayOf(ukToday(now)), week: oneOf(body.thisWeek, 'thisWeek', ['A', 'B'], { required: true }) };
  if (body.weekChecked !== undefined) next.weekChecked = body.weekChecked === null ? null : ukDate(body.weekChecked, 'weekChecked');
  const current = await store.read(AVAILABILITY_FILE);
  const view = availabilityView(current, { now });
  const record = {
    id: current?.id ?? 'availability',
    createdAt: current?.createdAt ?? ukIso(now),
    updatedAt: ukIso(now),
    createdBy: current?.createdBy ?? 'learner',
    schemaVersion: current?.schemaVersion ?? SCHEMA_VERSION,
    busy: view.busy, study: view.study, length: view.length, perDay: view.perDay, blocked: view.blocked, holidays: view.holidays, cycle: view.cycle, weekChecked: view.weekChecked,
    ...next,
  };
  for (const k of RECORD_KEYS) record[k] ??= null;
  await store.put(AVAILABILITY_FILE, record);
  await store.logEvent('availability.updated', {
    createdBy: 'learner', links: {},
    payload: { changed: Object.keys(next), busy: record.busy.length, blocked: record.blocked.length, holidays: record.holidays.length },
  });
  return availabilityView(record, { now });
}

function cleanImages(images) {
  if (images === undefined || images === null) return [];
  if (!Array.isArray(images)) throw bad('images must be a list');
  if (images.length > AVAILABILITY_LIMITS.images) throw bad(`Up to ${AVAILABILITY_LIMITS.images} pictures at once`);
  return images.map((img, i) => {
    plainObject(img, `images[${i}]`);
    onlyKeys(img, ['mimeType', 'data'], `images[${i}]`);
    if (!IMAGE_TYPES.includes(img.mimeType)) throw bad(`images[${i}] must be a JPEG, PNG or WebP picture`);
    if (typeof img.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(img.data)) throw bad(`images[${i}] must be base64`);
    if (Math.floor(img.data.length * 3 / 4) > AVAILABILITY_LIMITS.imageBytes) throw bad(`images[${i}] is too large`);
    return { type: 'blob', data: img.data, mimeType: img.mimeType, displayName: `week-${i + 1}` };
  });
}

/** The model's reading: { busy, unclear, wellbeingLevel } (busy cleaned; bad entries dropped), or null. */
export function parseWeek(text) {
  const raw = parseJsonReply(text);
  if (!raw || !Array.isArray(raw.busy)) return null;
  let busy;
  try { busy = cleanBusy(raw.busy.slice(0, AVAILABILITY_LIMITS.busy), 'busy', { strict: false }); } catch { return null; }
  const level = Number.isInteger(raw.wellbeingLevel) && raw.wellbeingLevel >= 0 && raw.wellbeingLevel <= 3 ? raw.wellbeingLevel : null;
  const unclear = typeof raw.unclear === 'string' && raw.unclear.trim() ? raw.unclear.trim().slice(0, 400) : null;
  return { busy, unclear, wellbeingLevel: level };
}

/**
 * Read my week (A-044 §9): body { images?: [{ mimeType, data }], text? }. Returns a proposal for
 * Check your week ({ proposal: { busy, unclear } }); nothing is saved. At levels 2–3 his words are
 * never kept and { disclosure } comes back instead, as for a chat message.
 */
export async function readWeek(store, body, ctx = {}) {
  plainObject(body, 'body');
  onlyKeys(body, ['images', 'text'], 'body');
  const attachments = cleanImages(body.images);
  const text = textField(body.text, 'text', { max: AVAILABILITY_LIMITS.text, authors: ['learner'], defaultAuthor: 'learner' });
  if (!attachments.length && !text) throw bad(AVAILABILITY_MESSAGES.nothing);
  const handle = ctx.getAi?.() ?? null;
  const model = handle?.models?.conversation;
  if (!handle?.ai || !model) throw new DomainError(503, AVAILABILITY_MESSAGES.notReady);
  const log = ctx.log ?? console;
  const now = ctx.now ?? new Date();
  const settings = await loadProfileSettings({ storageDir: store.dir });
  const ask = async () => {
    const took = ctx.aiCeiling ? ctx.aiCeiling.take() : { ok: true };
    if (!took.ok) throw new DomainError(429, took.message || AVAILABILITY_MESSAGES.failed);
    const { system, prompt } = await buildRequest({ settings, message: text?.value ?? '', instruction: READ_WEEK_INSTRUCTION, contract: READ_WEEK_CONTRACT });
    const started = Date.now();
    try {
      const reply = await handle.ai.ask({ model, system, prompt, ...(attachments.length ? { attachments } : {}), timeoutMs: READ_WEEK_TIMEOUT_MS });
      return { parsed: parseWeek(reply.text), model: reply.model ?? model, ms: reply.ms ?? Date.now() - started };
    } catch (err) {
      log.error(`[read-week] call failed: ${errorSummary(err)}`);
      throw new DomainError(502, AVAILABILITY_MESSAGES.failed);
    }
  };
  let first = await ask();
  // with his own words, a missing wellbeing rating is asked for once more (as for a chat message)
  if (!first.parsed || (text && first.parsed.wellbeingLevel === null)) {
    const again = await ask();
    if (again.parsed && (!first.parsed || again.parsed.wellbeingLevel !== null)) first = again;
  }
  const level = text ? (first.parsed?.wellbeingLevel ?? 0) : 0;
  await saveAiTurn(store, { feature: READ_WEEK_FEATURE, role: 'conversation', model: first.model, latencyMs: first.ms, success: Boolean(first.parsed), wellbeingLevel: level }, { now });
  if (isDisclosure(level)) {
    await noteDisclosure(store, level, { wellbeing: ctx.wellbeing ?? null, log });
    return { disclosure: { wellbeingLevel: level } };
  }
  if (!first.parsed) throw new DomainError(502, AVAILABILITY_MESSAGES.failed);
  if (!first.parsed.busy.length) throw new DomainError(422, AVAILABILITY_MESSAGES.nothingFound);
  await store.logEvent('availability.read', { createdBy: 'learner', links: {}, payload: { pictures: attachments.length, wrote: Boolean(text), found: first.parsed.busy.length } });
  return { proposal: { busy: first.parsed.busy, unclear: first.parsed.unclear } };
}
