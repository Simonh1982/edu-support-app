// Pass- and role-checked work routes (WP-105, WP-108a, WP-111a). server/index.js matches the route,
// checks the pass and the rate limit, reads the body, then calls handleApi. Every route here is
// learner only: the parent role never sees conversations, attempts or votes.
import { DomainError } from './domain/fields.js';
import { listTasks, readTask, createTask, updateTask, addAnchor, updateAnchor, removeAnchor } from './domain/tasks.js';
import { recordAttempt } from './domain/work.js';
import { openUpload, uploadView, confirmUpload, addPastedBrief, UPLOAD_MESSAGES } from './domain/uploads.js';
import {
  startConversation, openConversation, latestConversation, conversationView, renameChat, sendMessage, suggestRoute,
  STATE_MESSAGES,
} from './domain/conversations.js';
import { listSources, saveSource, summariseSource, addOwnSource, attachToSource } from './domain/sources.js';
import { withAttachments } from './domain/attachments.js';
import { listNotebook, createNote, updateNote, createQuote, pinEntry, earlierResearch } from './domain/notebook.js';
import { readPlan, planView, updatePlan, findGaps, fitLayout } from './domain/plan.js';
import { buildMenu } from './domain/menu.js';
import { addDraft, listDrafts, listFeedback, draftView, feedbackView, reviewDraft, markedDraft, draftDocx, challengeItem } from './domain/drafts.js';
import { checkSpelling } from './domain/spelling.js';
import { gatherThoughts, commentOnPlan } from './domain/gather.js';
import { buildNotes } from './domain/notes-export.js';
import {
  listProjects, getProject, setProjectStage, createLogEntry, updateLogEntry, deleteLogEntry, checkEntry, buildLog,
} from './domain/projects.js';
import { listUnits, updateUnits, topicsByUnit } from './domain/units.js';
import { deleteItem } from './domain/deletion.js';
import { getSettings, updateSettings } from './domain/settings.js';
import { getAvailability, updateAvailability, readWeek } from './domain/availability.js';
import { startQuiz, getQuiz, answerQuiz, quizOptions } from './domain/quiz.js';
import { examQuestions, startExam, getExam, answerExam, examFigure } from './domain/exam.js';
import { pictureFile } from './domain/pictures.js';
import { getPlan, changeSession, catchUp } from './domain/planner.js';
import { surpriseMe, mockTopics } from './domain/revision.js';
import { listFlashcards, listFlashcardSet, flashcardTopics, createFlashcard, updateFlashcard, reviewFlashcard } from './domain/flashcards.js';

const ID = '([A-Za-z0-9][A-Za-z0-9_-]{0,99})';
const LEARNER = Object.freeze(['learner']);
// bodyLimit: a larger JSON body for the few routes that take pictures (WP-168); others use the server's default
const route = (method, pattern, name, { bodyLimit = null } = {}) => Object.freeze({ method, path: new RegExp(`^${pattern}$`), name, roles: LEARNER, bodyLimit });
export const PICTURE_BODY_LIMIT = 4 * 1024 * 1024; // three pictures of up to 1 MB each, as base64

export const API_ROUTES = Object.freeze([
  route('GET', '/api/tasks', 'listTasks'),
  route('POST', '/api/tasks', 'createTask'),
  route('GET', `/api/tasks/${ID}`, 'getTask'),
  route('PATCH', `/api/tasks/${ID}`, 'updateTask'),
  route('POST', `/api/tasks/${ID}/anchors`, 'addAnchor'),
  route('PATCH', `/api/tasks/${ID}/anchors/${ID}`, 'updateAnchor'),
  route('DELETE', `/api/tasks/${ID}/anchors/${ID}`, 'removeAnchor'),
  route('POST', '/api/attempts', 'recordAttempt'),
  // WP-108a: what was read from an upload, its confirmation, and pasted briefs
  route('POST', '/api/uploads/paste', 'pasteBrief'),
  route('GET', `/api/uploads/${ID}`, 'getUpload'),
  route('POST', `/api/uploads/${ID}/confirm`, 'confirmUpload'),
  // WP-111a: route choice and conversations (WP-134b: the support buttons and votes are retired;
  // help comes through messages, WP-130)
  route('POST', '/api/route', 'suggestRoute'),
  route('POST', '/api/conversations', 'startConversation'),
  // WP-114h: his latest conversation for a task and route (?taskId=&route=), to carry on after a reload
  route('GET', '/api/conversations', 'latestConversation'),
  route('GET', `/api/conversations/${ID}`, 'getConversation'),
  route('POST', `/api/conversations/${ID}/messages`, 'sendMessage'),
  // WP-114a: saving source cards and AI summaries of saved sources
  route('GET', '/api/sources', 'listSources'),
  route('POST', '/api/sources', 'saveSource'),
  route('POST', `/api/sources/${ID}/summary`, 'summariseSource'),
  // WP-114e (A-010): a source he found himself; the summary route also takes pasted text
  route('POST', '/api/sources/own', 'addOwnSource'),
  // WP-114f (A-010): copies of a source attached as files or photos (the page sends them to the Worker inbox)
  route('POST', `/api/sources/${ID}/attachments`, 'attachSource'),
  // WP-115a: the research notebook (build spec §29)
  route('GET', '/api/notebook', 'listNotebook'),
  route('GET', '/api/notebook/earlier', 'earlierResearch'),
  route('POST', '/api/notebook/notes', 'createNote'),
  route('PATCH', `/api/notebook/notes/${ID}`, 'updateNote'),
  route('POST', '/api/notebook/quotes', 'createQuote'),
  route('POST', `/api/notebook/${ID}/pin`, 'pinEntry'),
  // WP-116: Plan my answer (build spec §9.2)
  // WP-131a (A-013): the side menu's lists, and renaming a chat with no task
  route('GET', '/api/menu', 'getMenu'),
  // WP-119b (A-023 §2): a subject's topics from the course outline, for Learn something's start card
  route('GET', '/api/curriculum/topics', 'listTopics'),
  // WP-120 (A-005): his subjects and units; learner only (the parent role is refused like every work route)
  // WP-122 (§32.2): delete a chat, task, note, source, draft or upload ({ type, id, taskId? })
  route('POST', '/api/delete', 'deleteItem'),
  route('GET', '/api/units', 'listUnits'),
  route('PATCH', `/api/units/${ID}`, 'updateUnits'),
  // WP-121: his accessibility and presentation choices, and what the app keeps (learner only)
  route('GET', '/api/settings', 'getSettings'),
  route('PATCH', '/api/settings', 'updateSettings'),
  // WP-168 (A-044 §9): his availability; Read my week takes up to three pictures (nothing saved until he confirms)
  route('GET', '/api/availability', 'getAvailability'),
  route('PATCH', '/api/availability', 'updateAvailability'),
  route('POST', '/api/availability/read', 'readWeek', { bodyLimit: PICTURE_BODY_LIMIT }),
  // WP-151 (A-027 §4): quizzes from the question banks (learner only)
  route('GET', '/api/quiz/options', 'quizOptions'),
  route('POST', '/api/quizzes', 'startQuiz'),
  route('GET', `/api/quizzes/${ID}`, 'getQuiz'),
  route('POST', `/api/quizzes/${ID}/answers`, 'answerQuiz'),
  // WP-152 (A-029): exam-style questions from the exam banks (learner only)
  route('GET', `/api/exam/topics/${ID}`, 'examQuestions'),
  route('POST', '/api/exams', 'startExam'),
  route('GET', `/api/exams/${ID}`, 'getExam'),
  route('POST', `/api/exams/${ID}/answer`, 'answerExam'),
  // WP-157: a past-paper figure's picture, as base64 JSON (learner only)
  route('GET', `/api/exams/${ID}/figure`, 'examFigure'),
  // WP-153j (A-038): a library picture shown in a chat, as base64 JSON (learner only)
  route('GET', `/api/pictures/${ID}`, 'pictureFile'),
  // WP-155 (A-031): Surprise me, and the topics to tick for a mock (?qual= for a mock with no subject)
  // WP-169 (A-044): his study plan (rebuilt on each read), one change to a session, and Catch up
  route('GET', '/api/plan', 'getStudyPlan'),
  route('PATCH', `/api/plan/sessions/${ID}`, 'changeSession'),
  route('POST', '/api/plan/catch-up', 'catchUp'),
  route('GET', '/api/revision/surprise', 'surpriseMe'),
  route('GET', `/api/revision/mocks/${ID}`, 'mockTopics'),
  // WP-154 (A-032): flashcards (a topic's cards and today's session; his own; edits; Got it / Not yet)
  route('GET', '/api/flashcards', 'listFlashcards'),
  route('GET', '/api/flashcards/topics', 'flashcardTopics'),
  route('POST', '/api/flashcards', 'createFlashcard'),
  route('PATCH', `/api/flashcards/${ID}`, 'updateFlashcard'),
  route('POST', `/api/flashcards/${ID}/review`, 'reviewFlashcard'),
  route('PATCH', `/api/conversations/${ID}`, 'renameChat'),
  route('GET', `/api/tasks/${ID}/plan`, 'getPlan'),
  route('PATCH', `/api/tasks/${ID}/plan`, 'updatePlan'),
  route('POST', `/api/tasks/${ID}/plan/gaps`, 'findGaps'),
  // WP-137 (A-016): the tutor fits the plan's sections to the task ({ refresh? })
  route('POST', `/api/tasks/${ID}/plan/layout`, 'fitLayout'),
  // WP-145 (A-021): Gather my thoughts (proposals for him to keep, move or leave out) and the tutor's section comments
  route('POST', `/api/tasks/${ID}/plan/gather`, 'gatherThoughts'),
  route('POST', `/api/tasks/${ID}/plan/comments`, 'commentOnPlan'),
  // WP-146 (A-021 §5): Download my notes, a Word file made on request and never stored
  route('GET', `/api/tasks/${ID}/plan/notes`, 'downloadNotes'),
  // WP-117a (§9.3, A-019): his drafts on a task ({ text } or { uploadId }) and the tutor's review of one
  route('GET', `/api/tasks/${ID}/drafts`, 'listDrafts'),
  route('POST', `/api/tasks/${ID}/drafts`, 'addDraft'),
  route('POST', `/api/tasks/${ID}/drafts/${ID}/review`, 'reviewDraft'),
  // WP-163 (A-040 §2): his draft with the review's marks, and as a Word file with the review as comments
  route('GET', `/api/tasks/${ID}/drafts/${ID}/marked`, 'markedDraft'),
  // WP-165 (A-040 §4): I don't agree, once per improvement on the latest draft's feedback ({ itemId, reason })
  route('POST', `/api/tasks/${ID}/feedback/${ID}/challenge`, 'challengeItem'),
  route('GET', `/api/tasks/${ID}/drafts/${ID}/download`, 'downloadDraft'),
  // WP-118 (§9.3): Check my spelling ({ text, taskId? } or { taskId, draftId }); results never stored
  route('POST', '/api/spelling', 'checkSpelling'),
  // WP-162a (A-040 §1): the project page and log for an extended-project qualification
  route('GET', '/api/projects', 'listProjects'),
  route('GET', `/api/projects/${ID}`, 'getProject'),
  route('PATCH', `/api/projects/${ID}`, 'setProjectStage'),
  route('POST', `/api/projects/${ID}/log`, 'createLogEntry'),
  route('GET', `/api/projects/${ID}/log/download`, 'downloadLog'),
  route('PATCH', `/api/projects/${ID}/log/${ID}`, 'updateLogEntry'),
  route('DELETE', `/api/projects/${ID}/log/${ID}`, 'deleteLogEntry'),
  route('POST', `/api/projects/${ID}/log/${ID}/check`, 'checkEntry'),
]);

export const API_MESSAGES = Object.freeze({
  notAllowed: "You don't have access to this.",
  notReady: "Saved work isn't available yet.",
  needBody: 'Request body must be a JSON object.',
});

/** { route, params } for a known route, { status: 405, allow } for a known path with another method, or null. */
export function matchApiRoute(method, pathname) {
  const hits = API_ROUTES.map((r) => ({ r, m: r.path.exec(pathname) })).filter((h) => h.m);
  if (hits.length === 0) return null;
  const hit = hits.find((h) => h.r.method === method);
  if (!hit) return { status: 405, allow: [...new Set(hits.map((h) => h.r.method))] };
  return { route: hit.r, params: hit.m.slice(1) };
}

const object = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new DomainError(400, API_MESSAGES.needBody);
  return body;
};

const HANDLERS = {
  // WP-169 (A-044)
  async getStudyPlan({ store, curriculum, ctx }) {
    return { status: 200, body: { plan: await getPlan(store, { ...ctx, curriculum }) } };
  },
  async changeSession({ store, params, body, curriculum, ctx }) {
    return { status: 200, body: { plan: await changeSession(store, params[0], object(body), { ...ctx, curriculum }) } };
  },
  async catchUp({ store, curriculum, ctx }) {
    return { status: 200, body: { plan: await catchUp(store, { ...ctx, curriculum }) } };
  },
  // WP-168 (A-044 §9)
  async getAvailability({ store, ctx }) {
    return { status: 200, body: { availability: await getAvailability(store, { now: ctx.now }) } };
  },
  async updateAvailability({ store, body, ctx }) {
    return { status: 200, body: { availability: await updateAvailability(store, object(body), { now: ctx.now }) } };
  },
  async readWeek({ store, body, ctx }) {
    return { status: 200, body: await readWeek(store, object(body), ctx) };
  },
  // WP-162a (A-040 §1)
  async listProjects({ store, curriculum }) {
    return { status: 200, body: { projects: await listProjects(store, curriculum) } };
  },
  async getProject({ store, params: [qualId], curriculum }) {
    return { status: 200, body: await getProject(store, qualId, { curriculum }) };
  },
  async setProjectStage({ store, params: [qualId], body, curriculum }) {
    return { status: 200, body: await setProjectStage(store, qualId, object(body), { curriculum }) };
  },
  async createLogEntry({ store, params: [qualId], body, curriculum }) {
    return { status: 201, body: { entry: await createLogEntry(store, qualId, object(body), { curriculum }) } };
  },
  async updateLogEntry({ store, params: [qualId, entryId], body, curriculum }) {
    return { status: 200, body: { entry: await updateLogEntry(store, qualId, entryId, object(body), { curriculum }) } };
  },
  async deleteLogEntry({ store, params: [qualId, entryId], curriculum }) {
    return { status: 200, body: await deleteLogEntry(store, qualId, entryId, { curriculum }) };
  },
  async checkEntry({ store, params: [qualId, entryId], ctx }) {
    return { status: 200, body: await checkEntry(store, qualId, entryId, ctx) };
  },
  async downloadLog({ store, params: [qualId], curriculum }) {
    return { status: 200, body: { log: await buildLog(store, qualId, { curriculum }) } };
  },
  async listTasks({ store, query }) {
    return { status: 200, body: { tasks: await listTasks(store, { open: query.get('open') === '1' }) } };
  },
  async createTask({ store, body, curriculum }) {
    // a task the learner types is his own, so it starts confirmed unless he says otherwise
    const task = await createTask(store, { confirmed: true, ...object(body) }, { curriculum });
    return { status: 201, body: { task } };
  },
  async getTask({ store, params: [id] }) {
    const task = await readTask(store, id);
    return task ? { status: 200, body: { task } } : { status: 404, body: { error: 'Task not found.' } };
  },
  async updateTask({ store, params: [id], body, curriculum }) {
    return { status: 200, body: { task: await updateTask(store, id, object(body), { curriculum }) } };
  },
  async addAnchor({ store, params: [id], body }) {
    return { status: 201, body: await addAnchor(store, id, object(body)) };
  },
  async updateAnchor({ store, params: [id, anchorId], body }) {
    return { status: 200, body: await updateAnchor(store, id, anchorId, object(body)) };
  },
  async removeAnchor({ store, params: [id, anchorId] }) {
    const { task } = await removeAnchor(store, id, anchorId);
    return { status: 200, body: { task } };
  },
  async recordAttempt({ store, body, curriculum }) {
    return { status: 201, body: { attempt: await recordAttempt(store, object(body), { curriculum }) } };
  },
  async pasteBrief({ store, body }) {
    const { upload, duplicate } = await addPastedBrief(store, object(body));
    return { status: duplicate ? 200 : 201, body: { upload: uploadView(upload), duplicate } };
  },
  async getUpload({ store, params: [id] }) {
    const upload = await openUpload(store, id);
    return upload
      ? { status: 200, body: { upload: uploadView(upload) } }
      : { status: 404, body: { error: UPLOAD_MESSAGES.notFound } };
  },
  async confirmUpload({ store, params: [id], body, curriculum }) {
    const result = await confirmUpload(store, id, object(body), { curriculum });
    if (result.alreadyTaskId) return { status: 409, body: { error: UPLOAD_MESSAGES.alreadyTask, taskId: result.alreadyTaskId } };
    return { status: 201, body: { task: result.task, upload: uploadView(result.upload) } };
  },
  async suggestRoute({ store, body, ctx }) {
    return { status: 200, body: await suggestRoute(store, object(body), ctx) };
  },
  async startConversation({ store, body, curriculum, ctx }) {
    const conv = await startConversation(store, object(body), { curriculum });
    return { status: 201, body: { conversation: { ...conversationView(conv, ctx), turns: [] } } };
  },
  async latestConversation({ store, query, ctx }) {
    const conversation = await latestConversation(store, { taskId: query.get('taskId'), route: query.get('route') }, ctx);
    return { status: 200, body: { conversation } };
  },
  async getMenu({ store, curriculum }) {
    return { status: 200, body: { menu: await buildMenu(store, { curriculum }) } };
  },
  async renameChat({ store, params: [id], body, ctx }) {
    return { status: 200, body: { conversation: conversationView(await renameChat(store, id, object(body)), ctx) } };
  },
  async getPlan({ store, params: [id] }) {
    const task = await readTask(store, id);
    if (!task) return { status: 404, body: { error: 'Task not found.' } };
    return { status: 200, body: { plan: await planView(store, await readPlan(store, id), id, task) } };
  },
  async updatePlan({ store, params: [id], body }) {
    return { status: 200, body: { plan: await updatePlan(store, id, object(body)) } };
  },
  async fitLayout({ store, params: [id], body, ctx }) {
    const b = object(body ?? {});
    if (Object.keys(b).some((k) => k !== 'refresh')) return { status: 400, body: { error: 'Only refresh can be sent.' } };
    return { status: 200, body: { plan: await fitLayout(store, id, ctx, { refresh: b.refresh === true }) } };
  },
  async listDrafts({ store, params: [id] }) {
    const task = await readTask(store, id);
    if (!task || task.deletedAt) return { status: 404, body: { error: 'Task not found.' } };
    const feedback = await listFeedback(store, id);
    return { status: 200, body: { drafts: (await listDrafts(store, id)).map((d) => draftView(d, feedback, task.wordCount)), feedback: feedback.map(feedbackView) } };
  },
  async addDraft({ store, params: [id], body }) {
    return { status: 201, body: { draft: await addDraft(store, id, object(body)) } };
  },
  async reviewDraft({ store, params: [id, draftId], ctx }) {
    return { status: 200, body: await reviewDraft(store, id, draftId, ctx) };
  },
  async challengeItem({ store, params: [id, feedbackId], body, ctx }) {
    return { status: 200, body: await challengeItem(store, id, feedbackId, object(body), ctx) };
  },
  async markedDraft({ store, params: [id, draftId] }) {
    return { status: 200, body: await markedDraft(store, id, draftId) };
  },
  async downloadDraft({ store, params: [id, draftId] }) {
    return { status: 200, body: { file: await draftDocx(store, id, draftId) } };
  },
  async checkSpelling({ store, body, ctx }) {
    return { status: 200, body: await checkSpelling(store, object(body), ctx) };
  },
  async gatherThoughts({ store, params: [id], ctx }) {
    return { status: 200, body: await gatherThoughts(store, id, ctx) };
  },
  async downloadNotes({ store, params: [id], ctx }) {
    return { status: 200, body: { notes: await buildNotes(store, id, ctx) } };
  },
  async commentOnPlan({ store, params: [id], ctx }) {
    return { status: 200, body: await commentOnPlan(store, id, ctx) };
  },
  async listTopics({ query, curriculum }) {
    const qual = curriculum?.qualifications?.get?.(query.get('qualId') ?? '');
    if (!qual) return { status: 404, body: { error: 'Subject not found.' } };
    const topics = [...curriculum.topics.values()].filter((t) => t.qualId === qual.id)
      .map((t) => ({ id: t.id, title: t.title, kind: typeof t.record?.kind === 'string' ? t.record.kind : null }));
    // WP-120: also under their unit headings, units he is studying now first
    return { status: 200, body: { topics, units: topicsByUnit(curriculum, qual.id) } };
  },
  async deleteItem({ store, body, ctx }) {
    return { status: 200, body: await deleteItem(store, object(body), { ctx }) };
  },
  async listUnits({ store, curriculum }) {
    return { status: 200, body: { subjects: await listUnits(store, curriculum) } };
  },
  async updateUnits({ store, params: [id], body, curriculum }) {
    return { status: 200, body: { subject: await updateUnits(store, curriculum, id, object(body)) } };
  },
  async quizOptions({ store, ctx }) {
    return { status: 200, body: await quizOptions(store, ctx) };
  },
  async startQuiz({ store, body, ctx }) {
    return { status: 201, body: await startQuiz(store, object(body), ctx) };
  },
  async getQuiz({ store, params: [id], ctx }) {
    return { status: 200, body: await getQuiz(store, id, ctx) };
  },
  async answerQuiz({ store, params: [id], body, ctx }) {
    return { status: 200, body: await answerQuiz(store, id, object(body), ctx) };
  },
  async listFlashcards({ store, query, ctx }) {
    // WP-160: ?unitId= or ?qualId= deals one session across a whole unit or subject
    if (query.get('unitId')) return { status: 200, body: await listFlashcardSet(store, 'unit', query.get('unitId'), ctx) };
    if (query.get('qualId')) return { status: 200, body: await listFlashcardSet(store, 'subject', query.get('qualId'), ctx) };
    return { status: 200, body: await listFlashcards(store, query.get('topicId'), ctx) };
  },
  async flashcardTopics({ store, ctx }) {
    return { status: 200, body: { topics: await flashcardTopics(store, ctx) } };
  },
  async createFlashcard({ store, body, ctx }) {
    return { status: 201, body: await createFlashcard(store, object(body), ctx) };
  },
  async updateFlashcard({ store, params: [id], body, ctx }) {
    return { status: 200, body: await updateFlashcard(store, id, object(body), ctx) };
  },
  async reviewFlashcard({ store, params: [id], body, ctx }) {
    return { status: 200, body: await reviewFlashcard(store, id, object(body), ctx) };
  },
  async surpriseMe({ store, ctx }) {
    return { status: 200, body: await surpriseMe(store, ctx) };
  },
  async mockTopics({ store, params: [taskId], query, ctx }) {
    return { status: 200, body: await mockTopics(store, taskId, query.get('qual'), ctx) };
  },
  async examQuestions({ store, params: [topicId], ctx }) {
    return { status: 200, body: await examQuestions(store, topicId, ctx) };
  },
  async startExam({ store, body, ctx }) {
    return { status: 201, body: await startExam(store, object(body), ctx) };
  },
  async getExam({ store, params: [id], ctx }) {
    return { status: 200, body: await getExam(store, id, ctx) };
  },
  async examFigure({ store, params: [id], ctx }) {
    return { status: 200, body: await examFigure(store, id, ctx) };
  },
  async pictureFile({ store, params: [id], ctx }) {
    return { status: 200, body: await pictureFile(store, id, ctx) };
  },
  async answerExam({ store, params: [id], body, ctx }) {
    return { status: 200, body: await answerExam(store, id, object(body), ctx) };
  },
  async getSettings({ store }) {
    return { status: 200, body: await getSettings(store) };
  },
  async updateSettings({ store, body }) {
    return { status: 200, body: await updateSettings(store, object(body)) };
  },
  async findGaps({ store, params: [id], ctx }) {
    return { status: 200, body: await findGaps(store, id, ctx) };
  },
  async listNotebook({ store, query }) {
    const q = (k) => query.get(k) ?? undefined;
    return { status: 200, body: { entries: await listNotebook(store, { taskId: q('taskId'), topicId: q('topicId'), subject: q('subject'), type: q('type'), q: q('q') }) } };
  },
  async earlierResearch({ store, query }) {
    return { status: 200, body: await earlierResearch(store, query.get('taskId')) };
  },
  async createNote({ store, body, curriculum }) {
    return { status: 201, body: { entry: await createNote(store, object(body), { curriculum }) } };
  },
  async updateNote({ store, params: [id], body, curriculum }) {
    return { status: 200, body: { entry: await updateNote(store, id, object(body), { curriculum }) } };
  },
  async createQuote({ store, body }) {
    return { status: 201, body: { entry: await createQuote(store, object(body)) } };
  },
  async pinEntry({ store, params: [id], body }) {
    return { status: 200, body: { entry: await pinEntry(store, id, object(body)) } };
  },
  async getConversation({ store, params: [id], ctx }) {
    const conversation = await openConversation(store, id, ctx);
    return conversation
      ? { status: 200, body: { conversation } }
      : { status: 404, body: { error: STATE_MESSAGES.notFound } };
  },
  async sendMessage({ store, params: [id], body, ctx }) {
    return { status: 201, body: await sendMessage(store, id, object(body), ctx) };
  },
  async listSources({ store, query }) {
    const sources = await listSources(store, { taskId: query.get('taskId') || null });
    // WP-114f: a source with copies shows their status (code words only), so the panel knows when to offer Summarise
    return { status: 200, body: { sources: await withAttachments(store, sources) } };
  },
  async saveSource({ store, body, ctx }) {
    const { source, duplicate } = await saveSource(store, object(body), ctx);
    return { status: duplicate ? 200 : 201, body: { source, duplicate } };
  },
  async addOwnSource({ store, body, ctx }) {
    const { source, duplicate } = await addOwnSource(store, object(body), ctx);
    return { status: duplicate ? 200 : 201, body: { source, duplicate } };
  },
  async attachSource({ store, params: [id], body, ctx }) {
    return { status: 200, body: await attachToSource(store, id, object(body), ctx) };
  },
  async summariseSource({ store, params: [id], body, ctx }) {
    const result = await summariseSource(store, id, ctx, body ?? {});
    return { status: result.outcome === 'saved' ? 201 : 200, body: result };
  },
};

/**
 * Run a matched route for a verified pass. Returns { status, body }. Validation, "not found",
 * out-of-order support (409), the AI ceiling (429) and AI problems (502/503) become answers;
 * anything else is thrown for the server's 500 handler.
 * getAi: () => { ai, models } once the AI has started, else null. aiCeiling: the daily AI limit.
 * settings: { disengageAfter }. wellbeing: createWellbeing() (server/wellbeing.js), which alerts the
 * owner at levels 2–3; null records the event but sends no alert (tests never send real alerts).
 */
export async function handleApi({
  match, pass, store, body = null, query = new URLSearchParams(), getCurriculum = () => null,
  getAi = () => null, aiCeiling = null, settings = {}, wellbeing = null, log = console,
}) {
  const { route: r, params } = match;
  if (!r.roles.includes(pass?.role)) return { status: 403, body: { error: API_MESSAGES.notAllowed } };
  if (!store || !store.status().ready) return { status: 503, body: { error: API_MESSAGES.notReady } };
  const curriculum = getCurriculum() ?? null;
  const ctx = { getAi, aiCeiling, curriculum, disengageAfter: settings.disengageAfter, wellbeing, log };
  try {
    return await HANDLERS[r.name]({ store, params, body, query, curriculum, ctx });
  } catch (err) {
    if (err instanceof DomainError) return { status: err.status, body: { error: err.message } };
    throw err;
  }
}
