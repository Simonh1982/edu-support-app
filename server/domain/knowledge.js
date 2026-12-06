// WP-119a (A-023): Learn something. The tutor teaches straight away (§1); its knowledge checks are
// saved: each question it sets as a Question item, each of his answers as an Answer with his one-tap
// confidence (§4). Model answers only after he has answered, and never on a topic with an open task
// (§5–§6). Records live in questions/ and answers/ (by month) in the private repository. Events hold
// IDs and flags only, never text.
import { newRecord, ukMonth } from '../storage/records.js';
import { ITEM_ID_PATTERN } from '../storage/items.js';
import { idDate } from './fields.js';
import { listTasks } from './tasks.js';

export const QUESTION_TYPES = Object.freeze(['recall', 'calculation', 'exam']);
export const CONFIDENCE = Object.freeze(['guess', 'unsure', 'fairly-sure', 'knew-it']);
export const KNOWLEDGE_LIMITS = Object.freeze({ prompt: 1500, point: 300, points: 8, marks: 30, of: 4, response: 4000 });

const monthPath = (folder, id) => {
  const date = typeof id === 'string' && ITEM_ID_PATTERN.test(id) ? idDate(id) : null;
  return date ? `${folder}/${ukMonth(date)}/${id}.json` : null;
};
export const questionPath = (id) => monthPath('questions', id);
export const answerPath = (id) => monthPath('answers', id);

export const LEARN_INSTRUCTION = [
  'Knowledge checks: when a section or the topic is done, or they ask to be tested, set ONE question at a time by adding',
  '"question" to your JSON: {"prompt": "…", "type": "recall|calculation|exam", "marks": 1, "markingPoints": ["…"], "ao": "AO1 or null",',
  '"number": 1, "of": 3}. Two to four questions in a check; an exam-style question only when they ask for one. Put the question',
  'in "prompt" only, not in "reply": the app shows it as a card, and "reply" introduces it in a sentence.',
].join('\n');

export const MODEL_ANSWER_OK = 'After they have answered, your feedback may include a short model answer.';
export const MODEL_ANSWER_NO = 'Don\'t give a model answer: a task of theirs is on this topic. Give feedback on their answer instead.';

export const LEARN_OPEN_TASK_INSTRUCTION = 'They have an open task on this topic (in <task>). Teach the topic, including similar '
  + 'case studies elsewhere, but never their task: never analyse, evaluate or argue about its question or its named details '
  + 'in a form they could hand in. Plain facts about those details are fine (your core skill); point to sources for more.';

/** The instruction when his message answers a question card: mark it and give feedback. */
export function markingInstruction(question, { modelAnswer }) {
  const points = (question.markingPoints ?? []).map((p) => `- ${p.value}`).join('\n');
  return [
    `Their message answers question ${question.number ?? 1}${question.of ? ` of ${question.of}` : ''}: "${question.prompt.value}" `
      + `(${question.marks} mark${question.marks === 1 ? '' : 's'}).`,
    points ? `Marking points:\n${points}` : '',
    'Mark it: add "mark": {"correct": true or false, "marks": the marks earned} to your JSON. Give feedback first: what they got right,',
    'and the exact mistake if there is one. Then set the next question of the check, or finish the check with one next step.',
    modelAnswer ? MODEL_ANSWER_OK : MODEL_ANSWER_NO,
  ].filter(Boolean).join('\n');
}

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : '');
const whole = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);

/** A usable question from the tutor's reply, or null. */
export function parseQuestion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const prompt = str(raw.prompt, KNOWLEDGE_LIMITS.prompt);
  if (!prompt) return null;
  const of = whole(raw.of, 1, KNOWLEDGE_LIMITS.of);
  const number = whole(raw.number, 1, KNOWLEDGE_LIMITS.of);
  return {
    prompt,
    type: QUESTION_TYPES.includes(raw.type) ? raw.type : 'recall',
    marks: whole(raw.marks, 1, KNOWLEDGE_LIMITS.marks) ?? 1,
    markingPoints: (Array.isArray(raw.markingPoints) ? raw.markingPoints : []).map((p) => str(p, KNOWLEDGE_LIMITS.point)).filter(Boolean).slice(0, KNOWLEDGE_LIMITS.points),
    ao: /^AO\d{1,2}$/.test(raw.ao ?? '') ? raw.ao : null,
    number: number && of && number <= of ? number : number,
    of,
  };
}

/** { correct, marks } from the tutor's reply, each null when not given clearly. */
export function parseMark(raw, maxMarks) {
  if (!raw || typeof raw !== 'object') return { correct: null, marks: null };
  return {
    correct: typeof raw.correct === 'boolean' ? raw.correct : null,
    marks: whole(raw.marks, 0, maxMarks ?? KNOWLEDGE_LIMITS.marks),
  };
}

/** Saves a Question item the tutor set. Returns the record. */
export async function saveQuestion(store, q, { conversationId, turnId, topicId = null, qualId = null, taskId = null, model, now = new Date() }) {
  const record = newRecord('q', {
    topicId, qualId, taskId, conversationId, turnId, type: q.type,
    prompt: { value: q.prompt, author: 'ai' },
    marks: q.marks,
    markingPoints: q.markingPoints.map((value) => ({ value, author: 'ai' })),
    ao: q.ao, number: q.number, of: q.of,
    generatedBy: { model, at: null }, bankVersion: null,
  }, { createdBy: 'ai', now });
  record.generatedBy.at = record.createdAt;
  await store.put(questionPath(record.id), record);
  await store.logEvent('question.asked', { createdBy: 'ai', links: { conversationId, questionId: record.id, ...(topicId ? { topicId } : {}) }, payload: { type: q.type, marks: q.marks } });
  return record;
}

/** Saves his Answer to a question, with the tutor's mark and his confidence. Returns the record. */
export async function saveAnswer(store, question, { response, mark, confidence = null, timeMs = null, conversationId, now = new Date() }) {
  const record = newRecord('ans', {
    questionId: question.id, conversationId, topicId: question.topicId ?? null,
    response: { value: String(response).slice(0, KNOWLEDGE_LIMITS.response), author: 'learner' },
    correct: mark.correct, marksAwarded: mark.marks,
    confidence: CONFIDENCE.includes(confidence) ? confidence : null,
    timeMs: whole(timeMs, 0, 3_600_000), misconception: null,
  }, { createdBy: 'learner', now });
  await store.put(answerPath(record.id), record);
  await store.logEvent('answer.recorded', {
    createdBy: 'learner', links: { conversationId, questionId: question.id },
    payload: { correct: record.correct, marks: record.marksAwarded, confidence: record.confidence },
  });
  return record;
}

/** The question for the screen (no marking points: those would give the answer away). */
export function questionView(q) {
  return q ? { id: q.id, prompt: q.prompt?.value ?? '', type: q.type, marks: q.marks, number: q.number ?? null, of: q.of ?? null } : null;
}

// A-031 §4 (owner, 6 Dec 2026): these kinds of task never hide model answers
export const NOT_OPEN_KINDS = Object.freeze(['assessment', 'revision']);

/**
 * A-023 §6: an open task of his on this topic, or null (the soonest due first). A-031 §4: a mock or real
 * exam, or a revision task, never counts, so revising for an exam still shows model answers.
 */
export async function openTaskForTopic(store, topicId) {
  if (typeof topicId !== 'string' || !topicId) return null;
  const tasks = (await listTasks(store, { open: true }))
    .filter((t) => !t.deletedAt && !NOT_OPEN_KINDS.includes(t.kind) && (t.topicIds ?? []).includes(topicId));
  tasks.sort((a, b) => String(a.deadline ?? '9999').localeCompare(String(b.deadline ?? '9999')));
  return tasks[0] ?? null;
}
