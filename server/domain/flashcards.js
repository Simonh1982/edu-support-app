// WP-154 (A-027 §8, A-032; build spec §13.2, §13.5): flashcards. Fixed rules, no AI.
//   - The tutor's cards (A-032 §1) are made from the reviewed quiz banks: a question on the front, its
//     answer and explanation on the back. They exist only in the banks until he marks, edits or deletes
//     one; then a Flashcard record keeps his history (and his wording, marked as his).
//   - His own cards (front up to 300 characters, back up to 1,000), typed or made from a notebook note.
//   - When a card comes back (A-032 §2): Not yet → again later in the session (the page) and the next
//     day; each Got it in a row → 1, 3, 7, 14, then 30 days. A session is due cards first, then new
//     ones (his own first), at most 20.
// Only when the tutor is ready (A-032 §3): nothing goes into the snapshot. Card text is never in events.
// Not rated for wellbeing, like notes (§32.1).
// WP-153b (A-036 §3): a quiz question with a graph (datasetId) doesn't become a card.
import { DomainError, bad, notFound, plainObject, onlyKeys, recordId, textField, topicId as checkTopicId } from './fields.js';
import { newRecord, updateRecord, ukIso } from '../storage/records.js';
import { ITEM_ID_PATTERN } from '../storage/items.js';
import { scan } from './deletion.js';
import { getBanks } from './banks.js';
import { notebookEntryPath } from './notebook.js';
import { subjectsFor } from './menu.js';
import { topicUnitState } from '../curriculum.js';
import { scopeTopics } from './units.js';
import { ukToday, addDays } from '../../web/shared/upcoming.js';

export const FLASH_DIR = 'flashcards';
export const FLASH_LIMITS = Object.freeze({ front: 300, back: 1000, history: 60 });
export const FLASH_SESSION = 20;
export const FLASH_INTERVALS = Object.freeze([1, 3, 7, 14, 30]); // days after 1, 2, 3, 4, 5+ Got its in a row
export const FLASH_RESULTS = Object.freeze(['got', 'not-yet']);
export const BANK_CARD_PREFIX = 'bank-';
export const FLASH_MESSAGES = Object.freeze({
  notReady: "The topics aren't ready yet. Try again in a minute.",
  notFound: "That card isn't there any more.",
});
// quiz question types that make a card with one clear answer ("apply" asks for his own example)
const CARD_TYPES = new Set(['mcq', 'true-false', 'short', 'calculation', 'recall']);

export const flashPath = (id) => (typeof id === 'string' && ITEM_ID_PATTERN.test(id) && !id.startsWith(BANK_CARD_PREFIX) ? `${FLASH_DIR}/${id}.json` : null);

const number = (n) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(6))));

/** A tutor's card from a bank question: { front, back }, or null for a type that doesn't suit a card. */
export function cardFromQuestion(q) {
  if (!q || !CARD_TYPES.has(q.type) || q.datasetId) return null;
  let answer;
  if (q.type === 'mcq') answer = q.options[q.answer];
  else if (q.type === 'true-false') answer = q.answer ? 'True.' : 'False.';
  else if (q.type === 'short') answer = q.answer[0];
  else if (q.type === 'calculation') answer = [q.working, `${number(q.answer.value)}${q.answer.unit ? ` ${q.answer.unit}` : ''}`].filter(Boolean).join(' → ');
  else answer = q.markingPoints.map((p) => `• ${p}`).join('\n');
  const front = q.type === 'true-false' ? `True or false? ${q.prompt}` : q.prompt;
  return { front, back: `${answer}\n\n${q.explanation}`.trim() };
}

/** Where a card is in its schedule, from its history: { streak, last, due (date), isNew }. */
export function schedule(history = []) {
  if (!history.length) return { streak: 0, last: null, due: null, isNew: true };
  let streak = 0;
  for (let i = history.length - 1; i >= 0 && history[i].result === 'got'; i -= 1) streak += 1;
  const last = String(history[history.length - 1].at).slice(0, 10);
  const days = streak ? FLASH_INTERVALS[Math.min(streak, FLASH_INTERVALS.length) - 1] : 1;
  return { streak, last, due: addDays(last, days), isNew: false };
}

async function cardRecords(store) {
  return (await scan(store, FLASH_DIR)).map((r) => r.record).filter((c) => c && c.id && !c.deletedAt);
}

const needCurriculum = (ctx) => {
  if (!ctx.curriculum?.topics) throw new DomainError(503, FLASH_MESSAGES.notReady);
  return ctx.curriculum;
};

function topicOf(curriculum, value) {
  const id = checkTopicId(value, 'topicId', curriculum);
  if (!id) throw bad('topicId is required');
  return id;
}

/** Every card on a topic, his own and the tutor's, merged with his records. */
async function topicCards(store, topicIdValue, ctx) {
  const curriculum = needCurriculum(ctx);
  const banks = await getBanks(store, curriculum, { log: ctx.log });
  const records = (await cardRecords(store)).filter((c) => c.topicId === topicIdValue);
  const byBank = new Map(records.filter((c) => c.bankQuestionId).map((c) => [c.bankQuestionId, c]));
  const cards = [];
  for (const c of records.filter((r) => !r.bankQuestionId)) cards.push({ id: c.id, kind: 'own', record: c, front: c.front, back: c.back });
  for (const q of banks.byTopic.get(topicIdValue) ?? []) {
    const made = cardFromQuestion(q);
    if (!made) continue;
    const r = byBank.get(q.id);
    if (r?.hidden) continue;
    cards.push({
      id: r ? r.id : `${BANK_CARD_PREFIX}${q.id}`, kind: 'tutor', record: r ?? null, bankQuestionId: q.id,
      front: r?.front ?? { value: made.front, author: 'ai' }, back: r?.back ?? { value: made.back, author: 'ai' },
    });
  }
  return cards;
}

function cardView(card, today) {
  const s = schedule(card.record?.history ?? []);
  return {
    id: card.id, kind: card.kind, front: card.front.value, back: card.back.value,
    frontAuthor: card.front.author, backAuthor: card.back.author,
    edited: card.kind === 'tutor' && (card.front.author === 'learner' || card.back.author === 'learner'),
    isNew: s.isNew, due: !s.isNew && s.due <= today, nextDate: s.due, streak: s.streak,
    fromNote: Boolean(card.record?.noteId),
  };
}

/** A topic's cards and today's session: { topic, cards, session: [ids], counts: { due, new, later } }. */
export async function listFlashcards(store, topicIdValue, ctx = {}) {
  const curriculum = needCurriculum(ctx);
  const id = topicOf(curriculum, topicIdValue);
  const today = ukToday(ctx.now ?? new Date());
  const cards = (await topicCards(store, id, ctx)).map((c) => cardView(c, today));
  const due = cards.filter((c) => c.due).sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const fresh = cards.filter((c) => c.isNew).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'own' ? -1 : 1));
  const session = [...due, ...fresh].slice(0, FLASH_SESSION).map((c) => c.id);
  return {
    topic: { id, title: curriculum.topics.get(id).title },
    cards,
    session,
    counts: { due: due.length, new: fresh.length, later: cards.length - due.length - fresh.length },
  };
}

/** WP-160 (A-039 §3): one session across a whole unit or subject (scope: unit | subject).
 *  The same rules as one topic: due cards first (longest waiting first), then new ones (taken from
 *  each topic in turn so the topics are mixed), at most 20. Only the session's cards are sent, each
 *  with its topic's title: { set: { scope, id, title }, cards, session, counts }. */
export async function listFlashcardSet(store, scope, idValue, ctx = {}) {
  const curriculum = needCurriculum(ctx);
  if (scope !== 'unit' && scope !== 'subject') throw bad('scope must be unit or subject');
  if (typeof idValue !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(idValue)) throw bad('id is not valid');
  const found = scopeTopics(curriculum, scope, idValue);
  if (!found) throw notFound(scope === 'unit' ? 'Unit' : 'Subject');
  const title = scope === 'subject'
    ? (await subjectsFor(store, curriculum)).find((s) => s.id === found.qualId)?.label ?? found.title
    : found.title;
  const today = ukToday(ctx.now ?? new Date());
  const due = [];
  const freshByTopic = [];
  let total = 0;
  for (const topicIdValue of found.topicIds) {
    const topicTitle = curriculum.topics.get(topicIdValue)?.title ?? '';
    const cards = (await topicCards(store, topicIdValue, ctx)).map((c) => ({ ...cardView(c, today), topicTitle }));
    total += cards.length;
    due.push(...cards.filter((c) => c.due));
    const fresh = cards.filter((c) => c.isNew).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'own' ? -1 : 1));
    if (fresh.length) freshByTopic.push(fresh);
  }
  due.sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const fresh = [];
  for (let i = 0; freshByTopic.some((list) => i < list.length); i += 1) {
    for (const list of freshByTopic) if (i < list.length) fresh.push(list[i]);
  }
  const picked = [...due, ...fresh].slice(0, FLASH_SESSION);
  return {
    set: { scope, id: idValue, title },
    cards: picked,
    session: picked.map((c) => c.id),
    counts: { due: due.length, new: fresh.length, later: total - due.length - fresh.length },
  };
}

/** The topics he can make a card on (the units he studies), for a note with no topic: [{ id, title, group }]. */
export async function flashcardTopics(store, ctx = {}) {
  const curriculum = needCurriculum(ctx);
  const labels = new Map((await subjectsFor(store, curriculum)).map((s) => [s.id, s.label]));
  const out = [];
  for (const t of curriculum.topics.values()) {
    if (!labels.has(t.qualId) || !topicUnitState(curriculum, t).active) continue;
    const unit = (curriculum.qualifications.get(t.qualId)?.units ?? []).find((u) => u.id === t.unitId);
    const unitName = unit ? (unit.code && unit.code !== unit.title ? `${unit.code}: ${unit.title}` : unit.title) : '';
    out.push({ id: t.id, title: t.title, group: [labels.get(t.qualId), unitName].filter(Boolean).join(' · ') });
  }
  return out;
}

/** body: { topicId, front, back, noteId? }. His own card. */
export async function createFlashcard(store, body, ctx = {}) {
  plainObject(body, 'card');
  onlyKeys(body, ['topicId', 'front', 'back', 'noteId'], 'card');
  const curriculum = needCurriculum(ctx);
  const topicId = topicOf(curriculum, body.topicId);
  const front = textField(body.front, 'front', { max: FLASH_LIMITS.front, authors: ['learner'], defaultAuthor: 'learner', required: true });
  const back = textField(body.back, 'back', { max: FLASH_LIMITS.back, authors: ['learner'], defaultAuthor: 'learner', required: true });
  const noteId = recordId(body.noteId, 'noteId');
  if (noteId) {
    const note = await store.read(notebookEntryPath(noteId));
    if (!note || note.type !== 'note') throw notFound('Note');
  }
  const card = newRecord('fc', { topicId, bankQuestionId: null, noteId, front, back, history: [], hidden: false }, { createdBy: 'learner', now: ctx.now ?? new Date() });
  await store.put(flashPath(card.id), card);
  await store.logEvent('flashcard.created', { createdBy: 'learner', links: {}, payload: { cardId: card.id, topicId, fromNote: Boolean(noteId) } });
  return { card: cardView({ id: card.id, kind: 'own', record: card, front, back }, ukToday(ctx.now ?? new Date())) };
}

/** His record for a card; a tutor's card gets one the first time he marks, edits or deletes it. */
async function recordFor(store, cardId, ctx) {
  if (typeof cardId !== 'string' || !ITEM_ID_PATTERN.test(cardId)) throw notFound('Card');
  if (!cardId.startsWith(BANK_CARD_PREFIX)) {
    const r = await store.read(flashPath(cardId));
    if (!r || r.deletedAt) throw new DomainError(404, FLASH_MESSAGES.notFound);
    return { record: r, kind: r.bankQuestionId ? 'tutor' : 'own', isNew: false };
  }
  const qid = cardId.slice(BANK_CARD_PREFIX.length);
  const curriculum = needCurriculum(ctx);
  const banks = await getBanks(store, curriculum, { log: ctx.log });
  const q = banks.byId.get(qid);
  const made = cardFromQuestion(q);
  if (!made) throw new DomainError(404, FLASH_MESSAGES.notFound);
  const existing = (await cardRecords(store)).find((c) => c.bankQuestionId === qid);
  if (existing) return { record: existing, kind: 'tutor', isNew: false };
  const record = newRecord('fc', {
    topicId: q.topicId, bankQuestionId: qid, noteId: null,
    front: { value: made.front, author: 'ai' }, back: { value: made.back, author: 'ai' }, history: [], hidden: false,
  }, { createdBy: 'system', now: ctx.now ?? new Date() });
  return { record, kind: 'tutor', isNew: true };
}

/** body: { front?, back? }. His changes are marked as his; a tutor's card then shows "edited by you". */
export async function updateFlashcard(store, cardId, body, ctx = {}) {
  plainObject(body, 'card');
  onlyKeys(body, ['front', 'back'], 'card');
  const { record, kind } = await recordFor(store, cardId, ctx);
  const changes = {};
  for (const key of ['front', 'back']) {
    if (!Object.hasOwn(body, key)) continue;
    const t = textField(body[key], key, { max: FLASH_LIMITS[key], authors: ['learner'], defaultAuthor: 'learner', required: true });
    if (t.value !== record[key].value) changes[key] = t;
  }
  const now = ctx.now ?? new Date();
  const saved = Object.keys(changes).length ? updateRecord(record, changes, { now }) : record;
  if (Object.keys(changes).length) {
    await store.put(flashPath(saved.id), saved);
    await store.logEvent('flashcard.updated', { createdBy: 'learner', links: {}, payload: { cardId: saved.id, fields: Object.keys(changes) } });
  }
  return { card: cardView({ id: saved.id, kind, record: saved, front: saved.front, back: saved.back }, ukToday(now)) };
}

/** body: { result: got | not-yet }. Adds to the card's history; its next date is worked out from that. */
export async function reviewFlashcard(store, cardId, body, ctx = {}) {
  plainObject(body, 'review');
  onlyKeys(body, ['result'], 'review');
  if (!FLASH_RESULTS.includes(body.result)) throw bad(`result must be one of: ${FLASH_RESULTS.join(', ')}`);
  const { record, kind } = await recordFor(store, cardId, ctx);
  const now = ctx.now ?? new Date();
  const history = [...(record.history ?? []), { at: ukIso(now), result: body.result }].slice(-FLASH_LIMITS.history);
  const saved = updateRecord(record, { history }, { now });
  await store.put(flashPath(saved.id), saved);
  await store.logEvent('flashcard.reviewed', { createdBy: 'learner', links: {}, payload: { cardId: saved.id, result: body.result } });
  return { card: cardView({ id: saved.id, kind, record: saved, front: saved.front, back: saved.back }, ukToday(now)) };
}

/** Delete (from the shared Delete, which asks first): his own card goes; a tutor's card is hidden. */
export async function deleteFlashcard(store, cardId, ctx = {}) {
  const { record, kind, isNew } = await recordFor(store, cardId, ctx);
  if (kind === 'own') {
    await store.remove(flashPath(record.id));
    return { files: 1 };
  }
  await store.put(flashPath(record.id), updateRecord(record, { hidden: true }, { now: ctx.now ?? new Date() }));
  return { files: isNew ? 0 : 1 };
}

