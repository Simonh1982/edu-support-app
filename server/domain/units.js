// WP-120 (A-005; build spec §6; blueprint §2, §3, §10.8): his subjects and units. Learner only. He
// chooses his optional units (exactly the number required, one from each either/or group) and marks
// the units he is studying now. Compulsory units are locked. The choice is written into the subject's
// qualification.json (selectedUnits, currentUnits) and the loaded curriculum is updated at once.
// The event holds unit IDs only.
import { DomainError, bad, notFound, plainObject, onlyKeys } from './fields.js';
import { unitStatus } from '../curriculum.js';
import { subjectsFor } from './menu.js';
import { ukIso } from '../storage/records.js';

export const UNITS_MESSAGES = Object.freeze({
  notReady: "Your course outlines aren't loaded yet. Try again in a minute.",
  notOptional: 'That unit is not one of the options for this subject.',
  tooMany: (n) => `Choose ${n} optional unit${n === 1 ? '' : 's'} at most.`,
  oneOfGroup: 'Choose only one from each either/or pair.',
  notCurrent: 'You can only mark units you study as current.',
});

const qualPath = (id) => `curriculum/${id}/qualification.json`;

/** One subject for the screen: its units (compulsory, optional), the rules and how far the choice is. */
export function subjectView(qual, label = null) {
  const s = qual.status ?? unitStatus(qual);
  const current = new Set(s.currentSet ? s.current : []);
  return {
    qualId: qual.id,
    label: label ?? qual.title ?? qual.id,
    toChoose: s.toChoose,
    groups: s.groups,
    complete: s.complete,
    chosen: s.chosen.length,
    units: qual.units.map((u) => ({
      id: u.id, code: u.code, title: u.title, kind: u.kind,
      selected: u.kind === 'mandatory' || s.chosen.includes(u.id),
      current: current.has(u.id),
    })),
  };
}

/** His subjects, labelled as in the menu, each with its units. */
export async function listUnits(store, curriculum) {
  if (!curriculum?.qualifications) throw new DomainError(503, UNITS_MESSAGES.notReady);
  const labels = new Map((await subjectsFor(store, curriculum)).map((s) => [s.id, s.label]));
  return [...labels.keys()].map((id) => subjectView(curriculum.qualifications.get(id), labels.get(id)));
}

/**
 * Saves his choice for one subject. body: { optional: [unit IDs], current: [unit IDs] } (either may be
 * left out to keep it). Returns the subject view.
 */
export async function updateUnits(store, curriculum, qualId, body, { now = new Date() } = {}) {
  plainObject(body, 'units');
  onlyKeys(body, ['optional', 'current'], 'units');
  if (!curriculum?.qualifications) throw new DomainError(503, UNITS_MESSAGES.notReady);
  const qual = curriculum.qualifications.get(typeof qualId === 'string' ? qualId : '');
  if (!qual || qual.record?.active === false) throw notFound('Subject');
  const s = qual.status ?? unitStatus(qual);
  const ids = (v, name) => {
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string') || v.length > 50) throw bad(`${name} must be a list of unit IDs`);
    return [...new Set(v)];
  };
  const optional = body.optional === undefined ? s.chosen : ids(body.optional, 'optional');
  if (optional.some((id) => !s.optional.includes(id))) throw bad(UNITS_MESSAGES.notOptional);
  if (s.toChoose !== null && optional.length > s.toChoose) throw bad(UNITS_MESSAGES.tooMany(s.toChoose));
  if (s.groups.some((g) => g.filter((id) => optional.includes(id)).length > 1)) throw bad(UNITS_MESSAGES.oneOfGroup);
  const studied = new Set([...s.mandatory, ...optional]);
  const current = body.current === undefined ? (s.currentSet ? s.current.filter((id) => studied.has(id)) : []) : ids(body.current, 'current');
  if (current.some((id) => !studied.has(id))) throw bad(UNITS_MESSAGES.notCurrent);
  const order = qual.units.map((u) => u.id);
  const sorted = (list) => order.filter((id) => list.includes(id));
  const selectedUnits = sorted([...s.mandatory, ...optional]);
  const currentUnits = sorted(current);
  const record = { ...qual.record, selectedUnits, currentUnits, updatedAt: ukIso(now) };
  const done = s.optional.length === 0 || (s.toChoose !== null ? optional.length === s.toChoose : optional.length > 0);
  record.optionalChoiceComplete = done;
  await store.put(qualPath(qual.id), record);
  // the loaded curriculum follows at once, so topic lists and matching use the new choice
  qual.record = record;
  qual.status = unitStatus(qual);
  await store.logEvent('units.updated', { createdBy: 'learner', links: {}, payload: { qualId: qual.id, selected: sorted(optional), current: currentUnits, complete: qual.status.complete } });
  const label = (await subjectsFor(store, curriculum)).find((x) => x.id === qual.id)?.label;
  return subjectView(qual, label);
}

/**
 * WP-120: a subject's topics under their unit headings, units he is studying now first (owner's
 * choice A1), every unit shown (C2). Topics with no unit go last, under "Other topics".
 */
export function topicsByUnit(curriculum, qualId) {
  const qual = curriculum?.qualifications?.get?.(qualId);
  if (!qual) return null;
  const units = Array.isArray(qual.units) ? qual.units : [];
  const s = qual.status ?? (units.length ? unitStatus(qual) : { currentSet: false, current: [] });
  const current = new Set(s.currentSet ? s.current : []);
  const topics = [...curriculum.topics.values()].filter((t) => t.qualId === qual.id);
  const pick = (t) => ({ id: t.id, title: t.title, kind: typeof t.record?.kind === 'string' ? t.record.kind : null });
  const groups = units.map((u) => ({ id: u.id, code: u.code, title: u.title, current: current.has(u.id), topics: topics.filter((t) => t.unitId === u.id).map(pick) }))
    .filter((g) => g.topics.length);
  const loose = topics.filter((t) => !t.unitId || !units.some((u) => u.id === t.unitId)).map(pick);
  if (loose.length) groups.push({ id: null, code: null, title: 'Other topics', current: false, topics: loose });
  return [...groups.filter((g) => g.current), ...groups.filter((g) => !g.current)];
}

/** The topics in a scope (topic | unit | subject): { qualId, title, topicIds }, or null. A subject means the
 *  units he studies (all of them until his options are chosen). Used by quizzes and flashcards. */
export function scopeTopics(curriculum, scope, id) {
  const topics = [...curriculum.topics.values()];
  if (scope === 'topic') {
    const t = curriculum.topics.get(id);
    return t ? { qualId: t.qualId, title: t.title, topicIds: [t.id] } : null;
  }
  if (scope === 'unit') {
    for (const qual of curriculum.qualifications.values()) {
      const u = (qual.units ?? []).find((x) => x.id === id);
      if (u) return { qualId: qual.id, title: u.code && u.code !== u.title ? `${u.code}: ${u.title}` : u.title, topicIds: topics.filter((t) => t.unitId === u.id).map((t) => t.id) };
    }
    return null;
  }
  const qual = curriculum.qualifications.get(id);
  if (!qual) return null;
  // the units he studies (all of them until his options are chosen)
  const active = new Set((qual.status ?? unitStatus(qual)).active ?? []);
  return { qualId: qual.id, title: qual.label ?? qual.title ?? qual.id, topicIds: topics.filter((t) => t.qualId === qual.id && (!active.size || active.has(t.unitId))).map((t) => t.id) };
}
