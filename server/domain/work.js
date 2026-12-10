// Attempts, support events and AI turns (build spec Appendix A.3, A.6; §21.1).
// Attempts: attempts/<UK month>/<id>.json. AI turns: ai-turns/<UK month>/<id>.json (blueprint §2.2).
// Support requests and outcomes are events only: facts and ids, never text.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { newRecord, ukMonth } from '../storage/records.js';
import { ITEM_ID_PATTERN } from '../storage/items.js';
import { ROUTES } from '../ai/prompt.js';
import { ROLES } from '../ai/models.js';
import { parseSources } from '../ai/sources.js';
import { storedGraphs } from '../ai/graphs.js';
import { storedPictures } from './pictures.js';
import {
  bad, notFound, plainObject, onlyKeys, textField, oneOf, wholeNumber, flag, recordId, topicId, idDate,
} from './fields.js';
import { readTask } from './tasks.js';

export const SUPPORT_TYPES = Object.freeze(['hint', 'breakdown', 'pointer', 'explanation']);
export const SUPPORT_OUTCOMES = Object.freeze(['tried-again', 'solved', 'gave-up']);
export const CHECK_RESULTS = Object.freeze(['passed', 'regenerated', 'fallback']);
// WP-126a (§57, A-025: "help used is recorded"): the kind of help each tutor reply gave, from the reply
// contract (server/ai/prompt.js REPLY_CONTRACT). Anything else is saved as null.
export const REPLY_TYPES = Object.freeze(['hint', 'breakdown', 'pointer', 'explanation', 'clarification', 'summary', 'feedback', 'other']);
export const WORK_LIMITS = Object.freeze({ attemptText: 4000, learnerText: 8000, replyText: 20000 });
const FEATURE_PATTERN = /^[a-z][a-z0-9-]{1,30}$/;

// null for anything that isn't a well-formed id, so a path can never be built from bad input
function monthPath(folder, id) {
  const date = typeof id === 'string' && ITEM_ID_PATTERN.test(id) ? idDate(id) : null;
  return date ? `${folder}/${ukMonth(date)}/${id}.json` : null;
}
export const attemptPath = (id) => monthPath('attempts', id);
export const aiTurnPath = (id) => monthPath('ai-turns', id);

// Links with nothing in them are left out, so events stay small.
const links = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined));

/**
 * An Attempt record. The check is code only (build spec §21.1): something entered, or the escape.
 * Quality and spelling are never judged.
 */
export function newAttempt(body, { curriculum = null, now = new Date() } = {}) {
  plainObject(body, 'attempt');
  onlyKeys(body, ['route', 'taskId', 'topicId', 'text', 'escape'], 'attempt');
  const route = oneOf(body.route, 'route', ROUTES, { required: true });
  const taskId = recordId(body.taskId, 'taskId');
  const topic = topicId(body.topicId, 'topicId', curriculum);
  const escape = flag(body.escape, 'escape', false);
  const text = textField(body.text, 'text', { max: WORK_LIMITS.attemptText, authors: ['learner'], defaultAuthor: 'learner' });
  if (!text && !escape) throw bad('an attempt needs something written, or the escape');
  return newRecord('att', { route, taskId, topicId: topic, text, escape }, { createdBy: 'learner', now });
}

export async function recordAttempt(store, body, { curriculum = null, now = new Date() } = {}) {
  const attempt = newAttempt(body, { curriculum, now });
  if (attempt.taskId && !(await readTask(store, attempt.taskId))) throw notFound('Task');
  await store.put(attemptPath(attempt.id), attempt);
  await store.logEvent('attempt.recorded', {
    createdBy: 'learner',
    links: links({ attemptId: attempt.id, taskId: attempt.taskId, topicId: attempt.topicId }),
    payload: { route: attempt.route, escape: attempt.escape },
  });
  return attempt;
}

export async function readAttempt(store, id) {
  const p = attemptPath(id);
  return p ? store.read(p) : null;
}

/** A support button press. The event's id is the support event id used for its outcome. */
export async function logSupport(store, { type, route, attemptId, taskId = null, topicId: topic = null } = {}) {
  return store.logEvent('support.requested', {
    createdBy: 'learner',
    links: links({
      attemptId: recordId(attemptId, 'attemptId', { required: true }),
      taskId: recordId(taskId, 'taskId'),
      topicId: topicId(topic, 'topicId', null),
    }),
    payload: {
      type: oneOf(type, 'support type', SUPPORT_TYPES, { required: true }),
      route: oneOf(route, 'route', ROUTES, { required: true }),
    },
  });
}

export async function logSupportOutcome(store, { supportEventId, outcome } = {}) {
  return store.logEvent('support.outcome', {
    createdBy: 'learner',
    links: { supportEventId: recordId(supportEventId, 'supportEventId', { required: true }) },
    payload: { outcome: oneOf(outcome, 'outcome', SUPPORT_OUTCOMES, { required: true }) },
  });
}

/**
 * An AI turn record. For wellbeing levels 2 and 3 the text of the turn is never kept (build spec
 * §32.1, Appendix A.6): this is a backstop; server/wellbeing.js (WP-112) also removes it upstream.
 */
function planAddsField(list) {
  if (list.length > 3) throw bad('planAdds has more than 3 items');
  return list.map((a, i) => {
    plainObject(a, `planAdds[${i}]`);
    if (typeof a.section !== 'string' || !/^[a-zA-Z0-9]{1,40}$/.test(a.section)) throw bad('planAdds section is not valid');
    return { section: a.section, text: textField(a.text, 'planAdds text', { max: WORK_LIMITS.learnerText, authors: ['learner'], defaultAuthor: 'learner', required: true }), added: a.added === true };
  });
}

export function newAiTurn(fields, { now = new Date() } = {}) {
  plainObject(fields, 'AI turn');
  onlyKeys(fields, ['feature', 'role', 'model', 'taskId', 'topicId', 'attemptId', 'learnerText', 'text', 'tokens',
    'credits', 'latencyMs', 'success', 'taskSpecific', 'checkResult', 'wellbeingLevel', 'sources', 'planCovers', 'stuck', 'buildUp', 'planAdds', 'questionId', 'answerTo', 'replyType', 'graphs', 'pictures'], 'AI turn');
  if (typeof fields.feature !== 'string' || !FEATURE_PATTERN.test(fields.feature)) throw bad('feature is not valid');
  const role = oneOf(fields.role, 'role', ROLES, { required: true });
  if (typeof fields.model !== 'string' || fields.model.length > 80) throw bad('model is not valid');
  const level = wholeNumber(fields.wellbeingLevel, 'wellbeingLevel', { max: 3 });
  const keepText = !(level >= 2);
  const tokens = fields.tokens == null ? null : {
    input: wholeNumber(fields.tokens.input, 'tokens.input', { max: 10_000_000 }),
    output: wholeNumber(fields.tokens.output, 'tokens.output', { max: 10_000_000 }),
  };
  if (fields.credits != null && !(typeof fields.credits === 'number' && fields.credits >= 0)) throw bad('credits is not valid');
  return newRecord('turn', {
    feature: fields.feature,
    role,
    model: fields.model,
    taskId: recordId(fields.taskId, 'taskId'),
    topicId: topicId(fields.topicId, 'topicId', null),
    attemptId: recordId(fields.attemptId, 'attemptId'),
    learnerText: keepText ? textField(fields.learnerText, 'learnerText', {
      max: WORK_LIMITS.learnerText, authors: ['learner'], defaultAuthor: 'learner',
    }) : null,
    text: keepText ? textField(fields.text, 'text', { max: WORK_LIMITS.replyText, authors: ['ai'], defaultAuthor: 'ai' }) : null,
    textRemoved: !keepText,
    tokens,
    credits: fields.credits ?? null,
    latencyMs: wholeNumber(fields.latencyMs, 'latencyMs', { max: 3_600_000 }),
    success: flag(fields.success, 'success', true),
    taskSpecific: flag(fields.taskSpecific, 'taskSpecific', false),
    checkResult: oneOf(fields.checkResult, 'checkResult', CHECK_RESULTS),
    wellbeingLevel: level,
    // WP-126a: the kind of help a tutor reply gave (only on replies that say)
    ...(REPLY_TYPES.includes(fields.replyType) ? { replyType: fields.replyType } : {}),
    // source cards shown with the reply (WP-114a); none are kept when the text isn't
    sources: keepText ? parseSources(fields.sources) : [],
    // WP-153 (A-033): graphs drawn with the reply (checked again; none are kept when the text isn't)
    ...(keepText && Array.isArray(fields.graphs) && fields.graphs.length ? { graphs: storedGraphs(fields.graphs) } : {}),
    // WP-153j (A-038): library pictures shown with the reply (caption and credit; none are kept when the text isn't)
    ...(keepText && Array.isArray(fields.pictures) && fields.pictures.length ? { pictures: storedPictures(fields.pictures) } : {}),
    // WP-138: on planning replies only: the tutor's verdict on his plan, and whether he said he was stuck
    ...(fields.planCovers === true || fields.planCovers === false ? { planCovers: fields.planCovers } : {}),
    ...(fields.stuck === true ? { stuck: true } : {}),
    // WP-139: on a research or review reply where the build-up check ran: did the replies add up to too much?
    ...(fields.buildUp === true || fields.buildUp === false ? { buildUp: fields.buildUp } : {}),
    // WP-119a (A-023 §4): the question this reply set, and the question his message answered
    ...(fields.questionId ? { questionId: recordId(fields.questionId, 'questionId') } : {}),
    ...(fields.answerTo ? { answerTo: recordId(fields.answerTo, 'answerTo') } : {}),
    // WP-147 (A-022 §5): his own words from this message, offered for a plan section (already checked)
    ...(keepText && Array.isArray(fields.planAdds) && fields.planAdds.length ? { planAdds: planAddsField(fields.planAdds) } : {}),
  }, { createdBy: 'ai', now });
}

export async function saveAiTurn(store, fields, { now = new Date() } = {}) {
  const turn = newAiTurn(fields, { now });
  await store.put(aiTurnPath(turn.id), turn);
  return turn;
}

/** WP-138: every saved AI turn for one feature (for example 'plan'), from all months. */
export async function listFeatureTurns(store, feature) {
  const root = path.join(store.dir, 'ai-turns');
  let months = [];
  try {
    months = await readdir(root, { withFileTypes: true });
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const out = [];
  for (const month of months) {
    if (!month.isDirectory() || !/^\d{4}-\d{2}$/.test(month.name)) continue;
    for (const name of await readdir(path.join(root, month.name))) {
      if (!name.endsWith('.json') || !ITEM_ID_PATTERN.test(name.slice(0, -5))) continue;
      const turn = await store.read(`ai-turns/${month.name}/${name}`);
      if (turn?.feature === feature) out.push(turn);
    }
  }
  return out;
}

/**
 * Every saved AI turn for one task (WP-113; the build-up check and planning use it). since: a UK month ("2026-11");
 * earlier month folders are skipped, because a task's turns can't predate the task.
 */
export async function listTaskTurns(store, taskId, { since = null } = {}) {
  if (typeof taskId !== 'string' || !ITEM_ID_PATTERN.test(taskId)) return [];
  const root = path.join(store.dir, 'ai-turns');
  let months = [];
  try {
    months = await readdir(root, { withFileTypes: true });
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const out = [];
  for (const month of months) {
    if (!month.isDirectory() || !/^\d{4}-\d{2}$/.test(month.name)) continue;
    if (since && month.name < since) continue;
    for (const name of await readdir(path.join(root, month.name))) {
      if (!name.endsWith('.json') || !ITEM_ID_PATTERN.test(name.slice(0, -5))) continue;
      const turn = await store.read(`ai-turns/${month.name}/${name}`);
      if (turn?.taskId === taskId) out.push(turn);
    }
  }
  return out;
}
