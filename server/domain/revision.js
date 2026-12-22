// WP-155 (A-027 §9, A-031; build spec §13.1, §13.5, §14): the revision order. Fixed rules, no AI.
//   - Labels (A-031 §1): how well he knows each topic, from his latest quiz answers and exam marks:
//     Not started, Learning, Keep practising, Looking secure, Revisit soon. No percentages on screen.
//   - Mocks (A-031 §2): an open task of kind "assessment" with a date. The app proposes the topics of the
//     units he is studying now; he unticks any that aren't in it and confirms. Confirmed mock topics come
//     first in the revision order, and Revise offers a quiz on them.
//   - Surprise me (A-031 §3): the topic most in need of revision, and one activity for it.
// Only his own answers, chats and tasks are read; nothing here reaches a model.
import { DomainError, notFound, recordId } from './fields.js';
import { scan } from './deletion.js';
import { listTasks, readTask } from './tasks.js';
import { buildMenu, subjectsFor } from './menu.js';
import { getBanks } from './banks.js';
import { examTopics } from './exam.js';
import { topicsByUnit } from './units.js';
import { topicUnitState, unitStatus } from '../curriculum.js';
import { ukToday, daysBetween, validDate, longDateText } from '../../web/shared/upcoming.js';
import { MASTERY } from '../../web/shared/revision.js';

export const MASTERY_RULES = Object.freeze({
  learningBelow: 5, // fewer answers than this on a topic: Learning
  recentQuiz: 10, // the latest quiz answers that count
  recentExam: 3, // the latest marked exam answers that count
  weakShare: 1 / 3, // wrong or unsure on more than this share of those quiz answers: Keep practising
  examShare: 0.5, // under this share of the exam marks: Keep practising
  revisitDays: 30, // looking secure but not revised for this long: Revisit soon
  mockDays: 14, // looking secure with a mock on the topic within this many days: Revisit soon
  reviewDays: 60, // not revised for longer than this: Surprise me suggests Review the topic
});
export const MOCK_KIND = 'assessment';
export const REVISION_MESSAGES = Object.freeze({
  notReady: "The topics aren't ready yet. Try again in a minute.",
  notMock: "This task isn't a mock or real exam.",
  nothingYet: "Surprise me needs a little to go on. Learn a topic or try a quiz first, then it can choose for you.",
  reasonMock: (date) => `Your mock on ${date} covers this.`,
  reasonPractise: 'This one needs more practice.',
  reasonWeeks: (weeks) => `You haven't revised this for ${weeks} weeks.`,
  reasonRevisit: "It's been a while since you revised this.",
  reasonLearning: 'A few more questions will show how well you know it.',
  reasonFresh: 'A quick go keeps it fresh.',
});
const DAY_MS = 86_400_000;
const WEAK_CONFIDENCE = new Set(['guess', 'unsure']);
const REVISE_ROUTES = new Set(['learn', 'revise']);

const atOf = (record) => Date.parse(record?.createdAt) || 0;

/** His quiz answers and exam marks by topic: Map topicId → { quiz: [...], exam: [...], answers, lastAt } (newest first). */
export async function topicEvidence(store) {
  const byTopic = new Map();
  const of = (id) => {
    if (!byTopic.has(id)) byTopic.set(id, { quiz: [], exam: [], answers: 0, lastAt: 0 });
    return byTopic.get(id);
  };
  for (const { record: a } of await scan(store, 'answers')) {
    if (!a?.bankQuestionId || typeof a.topicId !== 'string') continue;
    const at = atOf(a);
    if (a.examId) {
      // an exam answer the marker couldn't mark tells us nothing
      if (!Number.isInteger(a.marksAwarded) || !Number.isInteger(a.marks) || a.marks <= 0) continue;
      const e = of(a.topicId);
      e.exam.push({ at, awarded: a.marksAwarded, marks: a.marks });
      e.answers += 1;
      e.lastAt = Math.max(e.lastAt, at);
    } else if (a.correct === true || a.correct === false) {
      const e = of(a.topicId);
      e.quiz.push({ at, correct: a.correct, unsure: WEAK_CONFIDENCE.has(a.confidence) });
      e.answers += 1;
      e.lastAt = Math.max(e.lastAt, at);
    }
  }
  for (const e of byTopic.values()) {
    e.quiz.sort((x, y) => y.at - x.at);
    e.exam.sort((x, y) => y.at - x.at);
  }
  return byTopic;
}

/** Whether his latest quiz answers or exam marks on a topic show it needs more practice. */
export function needsPractice(e) {
  const quiz = (e?.quiz ?? []).slice(0, MASTERY_RULES.recentQuiz);
  const exam = (e?.exam ?? []).slice(0, MASTERY_RULES.recentExam);
  const weak = quiz.filter((q) => !q.correct || q.unsure).length;
  if (quiz.length && weak / quiz.length > MASTERY_RULES.weakShare) return true;
  const marks = exam.reduce((s, x) => s + x.marks, 0);
  return marks > 0 && exam.reduce((s, x) => s + x.awarded, 0) / marks < MASTERY_RULES.examShare;
}

/**
 * A topic's label (A-031 §1). e: its evidence or undefined; lastRevisedMs: his latest answer or
 * Learn/Revise chat on it; mockDays: days to the soonest mock covering it, or null.
 */
export function masteryOf(e, { nowMs, lastRevisedMs = 0, mockDays = null } = {}) {
  const answers = e?.answers ?? 0;
  if (!answers) return 'not-started';
  if (answers < MASTERY_RULES.learningBelow) return 'learning';
  if (needsPractice(e)) return 'keep-practising';
  const last = Math.max(lastRevisedMs, e?.lastAt ?? 0);
  if ((nowMs - last) / DAY_MS >= MASTERY_RULES.revisitDays) return 'revisit';
  if (mockDays !== null && mockDays <= MASTERY_RULES.mockDays) return 'revisit';
  return 'secure';
}

/** His upcoming mocks: open "assessment" tasks dated today or later, soonest first. */
export function upcomingMocks(tasks, today) {
  return tasks
    .filter((t) => t && !t.deletedAt && t.kind === MOCK_KIND && validDate(t.deadline) && daysBetween(today, t.deadline) >= 0)
    .map((t) => ({
      taskId: t.id, title: t.title, deadline: t.deadline, qualId: t.qualificationId ?? null, days: daysBetween(today, t.deadline),
      confirmed: t.mockConfirmed === true,
      topicIds: t.mockConfirmed === true && Array.isArray(t.mockTopicIds) ? t.mockTopicIds : [],
    }))
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
}

/** Everything the revision order needs, read once. */
async function gather(store, ctx) {
  const curriculum = ctx.curriculum;
  if (!curriculum?.topics) throw new DomainError(503, REVISION_MESSAGES.notReady);
  const now = ctx.now ?? new Date();
  const nowMs = now.getTime();
  const today = ukToday(now);
  const [evidence, tasks, menu] = await Promise.all([topicEvidence(store), listTasks(store, { open: true }), buildMenu(store, { curriculum })]);
  const mocks = upcomingMocks(tasks, today);
  const mockFor = new Map(); // topicId → the soonest confirmed mock covering it
  for (const m of mocks) for (const id of m.topicIds) if (!mockFor.has(id)) mockFor.set(id, m);
  // Learn and Revise chats count as revising a topic (for "not revised for a while"), and as having met it
  const chatAt = new Map();
  for (const c of menu.chats ?? []) {
    if (!REVISE_ROUTES.has(c.route)) continue;
    const at = Date.parse(c.updatedAt) || 0;
    for (const id of c.topicIds ?? []) chatAt.set(id, Math.max(chatAt.get(id) ?? 0, at));
  }
  const labels = new Map();
  for (const t of curriculum.topics.values()) {
    if (!topicUnitState(curriculum, t).active) continue;
    const label = masteryOf(evidence.get(t.id), { nowMs, lastRevisedMs: chatAt.get(t.id) ?? 0, mockDays: mockFor.get(t.id)?.days ?? null });
    labels.set(t.id, label);
  }
  return { curriculum, nowMs, today, evidence, mocks, mockFor, chatAt, labels };
}

/** For the page: { labels: { topicId: label } (Not started left out), mocks: [{ taskId, title, deadline, days, confirmed, topics }] }. */
export async function revisionView(store, ctx = {}) {
  const g = await gather(store, ctx);
  const labels = Object.fromEntries([...g.labels].filter(([, l]) => l !== 'not-started'));
  return {
    labels,
    mocks: g.mocks.map((m) => ({ taskId: m.taskId, title: m.title, deadline: m.deadline, days: m.days, confirmed: m.confirmed, topics: m.topicIds.length })),
  };
}

const LABEL_NEED = Object.freeze({ 'keep-practising': 4, revisit: 2.5, 'not-started': 2, learning: 1.5, secure: 0 });

/** How much a topic needs revising now: mock topics first (sooner first), then weaker and staler topics. */
export function topicNeed(label, { daysSince, mockDays = null }) {
  const mock = mockDays === null ? 0 : 10 + Math.max(0, 60 - mockDays) / 10;
  return mock + (LABEL_NEED[label] ?? 0) + Math.min(2, Math.max(0, daysSince) / 30);
}

/** The activity Surprise me suggests (A-031 §3). has: { quiz, exam } banks for the topic. */
export function surpriseActivity(e, { daysSince, has }) {
  const fallback = (...order) => order.find((a) => a === 'review' || has[a]) ?? 'review';
  if (daysSince > MASTERY_RULES.reviewDays) return 'review';
  if (!e?.quiz?.length || needsPractice({ quiz: e.quiz })) return fallback('quiz', 'exam', 'review');
  return fallback('exam', 'quiz', 'review');
}

// Topics by how much each needs revising, most first: [{ id, label, daysSince, mockDays, need }].
function rankTopics(g, ids) {
  return ids.map((id) => {
    const label = g.labels.get(id);
    const last = Math.max(g.evidence.get(id)?.lastAt ?? 0, g.chatAt.get(id) ?? 0);
    // a mock topic he has never revised counts as long overdue
    const daysSince = last ? (g.nowMs - last) / DAY_MS : 999;
    const mockDays = g.mockFor.get(id)?.days ?? null;
    return { id, label, daysSince, mockDays, need: topicNeed(label, { daysSince: Math.min(daysSince, 90), mockDays }) };
  }).sort((a, b) => b.need - a.need || a.id.localeCompare(b.id));
}

/**
 * WP-169 (A-044 §1): for the plan, his revision topics in Surprise me's order, never at random:
 * { topics: [{ topicId, activity }] (topics he has met), mocks: [{ taskId, deadline, topics }] }.
 */
export async function revisionOrder(store, ctx = {}) {
  const g = await gather(store, ctx);
  const banks = await getBanks(store, g.curriculum, { log: ctx.log });
  const examSet = new Set(await examTopics(store, ctx));
  const row = ({ id, daysSince }) => ({
    topicId: id,
    activity: surpriseActivity(g.evidence.get(id), { daysSince, has: { quiz: Boolean(banks.byTopic.get(id)?.length), exam: examSet.has(id) } }),
  });
  return {
    topics: rankTopics(g, [...g.labels.keys()].filter((id) => g.evidence.has(id) || g.chatAt.has(id))).map(row),
    mocks: g.mocks.map((m) => ({ taskId: m.taskId, deadline: m.deadline, topics: rankTopics(g, m.topicIds.filter((id) => g.labels.has(id))).map(row) })),
  };
}

/** Surprise me: { topic: { id, title, qualId }, activity: quiz | exam | review, reason, label }. 409 when nothing to go on yet. */
export async function surpriseMe(store, ctx = {}) {
  const g = await gather(store, ctx);
  const banks = await getBanks(store, g.curriculum, { log: ctx.log });
  const examSet = new Set(await examTopics(store, ctx));
  const candidates = rankTopics(g, [...g.labels.keys()].filter((id) => g.evidence.has(id) || g.chatAt.has(id) || g.mockFor.has(id)));
  if (!candidates.length) throw new DomainError(409, REVISION_MESSAGES.nothingYet);
  // not random: usually the top topic, sometimes the second or third, so it isn't the same every time
  const random = ctx.random ?? Math.random;
  const r = random();
  const top = candidates.slice(0, 3);
  const pick = top[r < 0.6 || top.length === 1 ? 0 : r < 0.85 || top.length === 2 ? 1 : 2];
  const e = g.evidence.get(pick.id);
  const has = { quiz: Boolean(banks.byTopic.get(pick.id)?.length), exam: examSet.has(pick.id) };
  const activity = surpriseActivity(e, { daysSince: pick.daysSince, has });
  const mock = g.mockFor.get(pick.id);
  const reason = mock ? REVISION_MESSAGES.reasonMock(shortDate(mock.deadline))
    : pick.label === 'keep-practising' ? REVISION_MESSAGES.reasonPractise
      : pick.daysSince > MASTERY_RULES.reviewDays && pick.daysSince < 999 ? REVISION_MESSAGES.reasonWeeks(Math.floor(pick.daysSince / 7))
        : pick.label === 'revisit' ? REVISION_MESSAGES.reasonRevisit
          : pick.label === 'learning' || pick.label === 'not-started' ? REVISION_MESSAGES.reasonLearning
            : REVISION_MESSAGES.reasonFresh;
  // WP-160: with its subject, so the picker can show where the topic sits
  return { topic: { id: pick.id, title: g.curriculum.topics.get(pick.id).title, qualId: g.curriculum.topics.get(pick.id).qualId }, activity, reason, label: pick.label };
}

/** "Friday 12 December" (the long date without its year). */
function shortDate(date) {
  return longDateText(date).replace(/ \d{4}$/, '');
}

async function readMock(store, taskId) {
  recordId(taskId, 'task');
  const task = await readTask(store, taskId);
  if (!task || task.deletedAt) throw notFound('Task');
  if (task.kind !== MOCK_KIND) throw new DomainError(409, REVISION_MESSAGES.notMock);
  return task;
}

/**
 * The topics to tick for a mock (A-031 §2): { qualId, subjects, units: [{ id, code, title, current,
 * topics: [{ id, title, checked }] }], confirmed }. Once confirmed, his own choice is ticked; until then,
 * the topics of the units he is studying now (every unit he studies, if he hasn't said which are current).
 * qualId (optional) is the subject he picked for a mock with none.
 */
export async function mockTopics(store, taskId, qualIdValue, ctx = {}) {
  const curriculum = ctx.curriculum;
  if (!curriculum?.topics) throw new DomainError(503, REVISION_MESSAGES.notReady);
  const task = await readMock(store, taskId);
  const subjects = await subjectsFor(store, curriculum);
  const asked = typeof qualIdValue === 'string' && qualIdValue && curriculum.qualifications.has(qualIdValue) ? qualIdValue : null;
  const qualId = asked ?? task.qualificationId ?? (subjects.length === 1 ? subjects[0].id : null);
  const confirmed = task.mockConfirmed === true;
  const base = { taskId: task.id, qualId, subjects, units: [], confirmed };
  const qual = qualId ? curriculum.qualifications.get(qualId) : null;
  if (!qual) return { ...base, qualId: null };
  const status = qual.status ?? unitStatus(qual);
  const active = new Set(status.active ?? []);
  const chosen = new Set(confirmed && Array.isArray(task.mockTopicIds) ? task.mockTopicIds : []);
  const ownChoice = confirmed && chosen.size && [...chosen].every((id) => curriculum.topics.get(id)?.qualId === qualId);
  const groups = (topicsByUnit(curriculum, qualId) ?? []).filter((g) => g.id === null || !active.size || active.has(g.id));
  const anyCurrent = groups.some((g) => g.current);
  return {
    ...base,
    units: groups.map((g) => ({
      id: g.id, code: g.code ?? null, title: g.title, current: g.current,
      topics: g.topics.map((t) => ({ id: t.id, title: t.title, checked: ownChoice ? chosen.has(t.id) : (anyCurrent ? g.current : true) })),
    })),
  };
}

/** The confirmed topics of one of his mocks, for a mock quiz: { qualId, title, topicIds }, or null. */
export async function mockQuizTopics(store, taskId, curriculum) {
  const task = await readMock(store, taskId);
  const topicIds = task.mockConfirmed === true && Array.isArray(task.mockTopicIds) ? task.mockTopicIds.filter((id) => curriculum.topics.has(id)) : [];
  if (!topicIds.length) return null;
  return { qualId: task.qualificationId ?? curriculum.topics.get(topicIds[0]).qualId, title: task.title, topicIds };
}

export { MASTERY };
