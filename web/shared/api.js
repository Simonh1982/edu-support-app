// Calls from the learner page to the tutor's own server (WP-108b): pasting a brief, opening what was
// read, confirming the draft task and adding a typed task. The address is the one the Worker's
// /status gave the waker. No DOM-only or Node-only APIs: fetch and the clock are passed in for tests.
// WP-111b: the conversation calls, which wait longer because a tutor reply can take a minute or two.
import { readJsonBody, timeoutSignal } from "./auth.js";
import { CONVERSATION_TIMEOUT_MS, SUMMARY_TIMEOUT_MS } from "./conversation.js";

export const API_TIMEOUT_MS = 20_000;
// Waiting for a pasted brief (or a photo still being read) before showing "Check the details".
export const READ_POLL = Object.freeze({ stepMs: 3000, limitMs: 90_000 });

export const API_ERRORS = Object.freeze({
  network: "Can't reach the tutor. Check your connection, then try again.",
  notReady: "The tutor isn't quite ready. Please try again in a minute.",
  busy: "That's a lot in a short time. Please wait a minute, then try again.",
  notAllowed: "Only the learner can do this.",
  notFound: "That couldn't be found. It may have been removed.",
  tooBig: "That's too much to send in one go.",
  server: "Something went wrong. Please try again.",
});

/** The server address for a path, or null if the address isn't a plain https origin. */
export function apiUrl(backendUrl, path) {
  if (typeof backendUrl !== "string" || !/^https:\/\/[^\s/]+\/?$/.test(backendUrl.trim())) return null;
  return `${backendUrl.trim().replace(/\/+$/, "")}/${String(path).replace(/^\/+/, "")}`;
}

/**
 * One request with the pass. The pass and JSON body make the browser send a preflight first,
 * which the server answers for the Pages origin.
 * @returns {Promise<{ kind: "ok", status, body } | { kind: "auth", status: 401, reason } |
 *   { kind: "http", status, body } | { kind: "not-json", status } | { kind: "network" } | { kind: "no-address" }>}
 */
export async function apiRequest({
  backendUrl, path, token, method = "GET", body, fetchImpl = globalThis.fetch, timeoutMs = API_TIMEOUT_MS,
}) {
  const url = apiUrl(backendUrl, path);
  if (!url || !token) return { kind: "no-address" };
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` };
  const init = { method, headers, cache: "no-store", signal: timeoutSignal(timeoutMs) };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetchImpl(url, init);
  } catch {
    return { kind: "network" };
  }
  const json = await readJsonBody(response);
  if (response.status === 401) return { kind: "auth", status: 401, reason: typeof json?.reason === "string" ? json.reason : "unknown" };
  if (!json) return { kind: "not-json", status: response.status };
  if (!response.ok) return { kind: "http", status: response.status, body: json };
  return { kind: "ok", status: response.status, body: json };
}

/** A plain message for a failed request. The server's own 400/409 messages name fields only. */
export function apiErrorMessage(result) {
  if (!result || result.kind === "network" || result.kind === "no-address" || result.kind === "not-json") return API_ERRORS.network;
  if (result.kind !== "http") return API_ERRORS.server;
  if (result.status === 503) return API_ERRORS.notReady;
  if (result.status === 429) return API_ERRORS.busy;
  if (result.status === 403) return API_ERRORS.notAllowed;
  if (result.status === 404) return API_ERRORS.notFound;
  if (result.status === 413) return API_ERRORS.tooBig;
  if ((result.status === 400 || result.status === 409 || result.status === 422) && typeof result.body?.error === "string") return result.body.error;
  return API_ERRORS.server;
}

/** The calls the learner page makes, bound to the current address and pass. */
export function createApi({
  getBackendUrl, getToken, fetchImpl = globalThis.fetch, timeoutMs = API_TIMEOUT_MS, talkTimeoutMs = CONVERSATION_TIMEOUT_MS,
  summaryTimeoutMs = SUMMARY_TIMEOUT_MS,
}) {
  const call = (path, { method = "GET", body, timeout = timeoutMs } = {}) =>
    apiRequest({ backendUrl: getBackendUrl(), path, token: getToken(), method, body, fetchImpl, timeoutMs: timeout });
  const uploadPath = (id) => `api/uploads/${encodeURIComponent(id)}`;
  const conversationPath = (id) => `api/conversations/${encodeURIComponent(id)}`;
  // calls that wait for a tutor reply
  const talk = (path, body) => call(path, { method: "POST", body, timeout: talkTimeoutMs });
  return {
    call,
    // WP-115c: with the due date he picked on the "Type or paste it" form, if any
    pasteBrief: ({ clientId, text, deadline }) => call("api/uploads/paste", { method: "POST", body: { clientId, text, ...(deadline ? { deadline } : {}) } }),
    openUpload: (id) => call(uploadPath(id)),
    confirmUpload: (id, body) => call(`${uploadPath(id)}/confirm`, { method: "POST", body }),
    addTask: (body) => call("api/tasks", { method: "POST", body }),
    // WP-109: the open tasks for "Coming up", and changing a task's stage or deadline
    openTasks: () => call("api/tasks?open=1"),
    updateTask: (id, body) => call(`api/tasks/${encodeURIComponent(id)}`, { method: "PATCH", body }),
    // WP-111b: route choice and conversations (WP-134b: the support and vote calls are retired)
    suggestRoute: (body) => talk("api/route", body),
    startConversation: (body) => call("api/conversations", { method: "POST", body }),
    openConversation: (id) => call(conversationPath(id)),
    // WP-131b (A-013): the side menu's lists, and renaming a chat with no task
    getMenu: () => call("api/menu"),
    renameChat: (id, name) => call(conversationPath(id), { method: "PATCH", body: { name } }),
    // WP-132a: a chat with no task, linked to the task he has just added from it
    linkChat: (id, taskId) => call(conversationPath(id), { method: "PATCH", body: { taskId } }),
    // WP-114h: his latest conversation for a task and route ({ conversation: null } when there is none)
    latestConversation: ({ taskId, route }) => call(`api/conversations?${new URLSearchParams({ taskId, route })}`),
    sendMessage: (id, body) => talk(`${conversationPath(id)}/messages`, body),
    // WP-114b: saving a source card, its AI summary, and opening a saved item (server routes from WP-114a)
    saveSource: ({ turnId, index }) => call("api/sources", { method: "POST", body: { turnId, index } }),
    // body: {} to fetch the page, or { text } with text he pasted from it (A-010)
    summariseSource: (id, body = {}) =>
      call(`api/sources/${encodeURIComponent(id)}/summary`, { method: "POST", body, timeout: summaryTimeoutMs }),
    // WP-115b: the notebook (server routes from WP-115a); query is notebookQuery() from shared/notebook.js
    listNotebook: (query = "") => call(`api/notebook${query}`),
    earlierResearch: (taskId) => call(`api/notebook/earlier?taskId=${encodeURIComponent(taskId)}`),
    createNote: (body) => call("api/notebook/notes", { method: "POST", body }),
    updateNote: (id, body) => call(`api/notebook/notes/${encodeURIComponent(id)}`, { method: "PATCH", body }),
    createQuote: (body) => call("api/notebook/quotes", { method: "POST", body }),
    pinEntry: (id, body) => call(`api/notebook/${encodeURIComponent(id)}/pin`, { method: "POST", body }),
    // WP-116: his plan for a task; "What's missing?" waits for the tutor and its check
    getPlan: (taskId) => call(`api/tasks/${encodeURIComponent(taskId)}/plan`),
    updatePlan: (taskId, body) => call(`api/tasks/${encodeURIComponent(taskId)}/plan`, { method: "PATCH", body }),
    findGaps: (taskId) => talk(`api/tasks/${encodeURIComponent(taskId)}/plan/gaps`, {}),
    // WP-137 (A-016): the tutor fits the plan's sections to the task
    // WP-145 (A-021): Gather my thoughts, and the tutor's comments on each section
    // WP-146: Download my notes (a Word file made on request, as base64; never stored)
    downloadNotes: (taskId) => call(`api/tasks/${encodeURIComponent(taskId)}/plan/notes`),
    gatherThoughts: (taskId) => talk(`api/tasks/${encodeURIComponent(taskId)}/plan/gather`, {}),
    commentOnPlan: (taskId) => talk(`api/tasks/${encodeURIComponent(taskId)}/plan/comments`, {}),
    fitPlanLayout: (taskId, { refresh = false } = {}) => talk(`api/tasks/${encodeURIComponent(taskId)}/plan/layout`, refresh ? { refresh: true } : {}),
    openItem: (type, id) => call(`api/item?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`),
    // WP-114e: the task panel (the full task and its saved sources) and sources he adds himself (A-010)
    getTask: (id) => call(`api/tasks/${encodeURIComponent(id)}`),
    listSources: (taskId) => call(`api/sources?taskId=${encodeURIComponent(taskId)}`),
    addOwnSource: (body) => call("api/sources/own", { method: "POST", body }),
    // WP-114f: link copies to a saved source by capture ID (the page sends the files to the Worker inbox)
    attachToSource: (id, attachments) => call(`api/sources/${encodeURIComponent(id)}/attachments`, { method: "POST", body: { attachments } }),
    // WP-117b (A-019): his drafts on a task ({ text } or { files: [clientId] }) and the tutor's review,
    // which can take a few minutes (two Opus drafts and their checks)
    // WP-118: Check my spelling ({ text, taskId? } or { taskId, draftId }); a long draft is checked in parts
    checkSpelling: (body) => talk("api/spelling", body),
    // WP-119b: a subject's topics from the course outline
    // WP-120 (A-005): his subjects and units, and saving one subject's choice
    // WP-122 (§32.2): delete a chat, task, note, source, draft or upload
    deleteItem: (body) => call("api/delete", { method: "POST", body }),
    listUnits: () => call("api/units"),
    updateUnits: (qualId, body) => call(`api/units/${encodeURIComponent(qualId)}`, { method: "PATCH", body }),
    // WP-151 (A-027 §4): quizzes; marking a written answer asks the tutor, so it waits longer
    quizOptions: () => call("api/quiz/options"),
    startQuiz: (body) => call("api/quizzes", { method: "POST", body }),
    getQuiz: (id) => call(`api/quizzes/${encodeURIComponent(id)}`),
    answerQuiz: (id, body) => talk(`api/quizzes/${encodeURIComponent(id)}/answers`, body),
    // WP-152 (A-029): exam questions; a long answer is marked by the conversation model, so it waits longer
    examQuestions: (topicId) => call(`api/exam/topics/${encodeURIComponent(topicId)}`),
    startExam: (body) => call("api/exams", { method: "POST", body }),
    getExam: (id) => call(`api/exams/${encodeURIComponent(id)}`),
    examFigure: (id) => call(`api/exams/${encodeURIComponent(id)}/figure`),
    picture: (id) => call(`api/pictures/${encodeURIComponent(id)}`),
    // WP-154 (A-032): flashcards
    listFlashcards: (topicId) => call(`api/flashcards?topicId=${encodeURIComponent(topicId)}`),
    // WP-160: one session across a whole unit (scope "unit") or subject (scope "subject")
    listFlashcardSet: (scope, id) => call(`api/flashcards?${scope === "unit" ? "unitId" : "qualId"}=${encodeURIComponent(id)}`),
    flashcardTopics: () => call("api/flashcards/topics"),
    createFlashcard: (body) => call("api/flashcards", { method: "POST", body }),
    updateFlashcard: (id, body) => call(`api/flashcards/${encodeURIComponent(id)}`, { method: "PATCH", body }),
    reviewFlashcard: (id, body) => call(`api/flashcards/${encodeURIComponent(id)}/review`, { method: "POST", body }),
    // WP-155 (A-031): Surprise me, and the topics to tick for a mock
    surpriseMe: () => call("api/revision/surprise"),
    mockTopics: (taskId, qualId = null) => call(`api/revision/mocks/${encodeURIComponent(taskId)}${qualId ? `?qual=${encodeURIComponent(qualId)}` : ""}`),
    answerExam: (id, body) => call(`api/exams/${encodeURIComponent(id)}/answer`, { method: "POST", body, timeout: summaryTimeoutMs }),
    getSettings: () => call("api/settings"),
    // WP-170 (A-044): his study plan, one change to a session, and Catch up
    getStudyPlan: () => call("api/plan"),
    changeSession: (id, body) => call(`api/plan/sessions/${encodeURIComponent(id)}`, { method: "PATCH", body }),
    catchUp: () => call("api/plan/catch-up", { method: "POST", body: {} }),
    // WP-168 (A-044 §9): his availability; Read my week waits for the tutor to read the pictures
    getAvailability: () => call("api/availability"),
    updateAvailability: (body) => call("api/availability", { method: "PATCH", body }),
    readWeek: (body) => call("api/availability/read", { method: "POST", body, timeout: summaryTimeoutMs }),
    updateSettings: (body) => call("api/settings", { method: "PATCH", body }),
    listTopics: (qualId) => call(`api/curriculum/topics?qualId=${encodeURIComponent(qualId)}`),
    listDrafts: (taskId) => call(`api/tasks/${encodeURIComponent(taskId)}/drafts`),
    addDraft: (taskId, body) => call(`api/tasks/${encodeURIComponent(taskId)}/drafts`, { method: "POST", body }),
    reviewDraft: (taskId, draftId) =>
      call(`api/tasks/${encodeURIComponent(taskId)}/drafts/${encodeURIComponent(draftId)}/review`, { method: "POST", body: {}, timeout: summaryTimeoutMs }),
    // WP-165: I don't agree (the review model weighs his reason; can take as long as a review)
    challengeItem: (taskId, feedbackId, body) =>
      call(`api/tasks/${encodeURIComponent(taskId)}/feedback/${encodeURIComponent(feedbackId)}/challenge`, { method: "POST", body, timeout: summaryTimeoutMs }),
  };
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Opens an upload, checking again while it is still being read.
 * @returns {Promise<{ kind: "ok", upload } | { kind: "timeout" } | { kind: "stopped" } | a failed apiRequest result>}
 */
export async function waitForReading({
  api, uploadId, sleep = defaultSleep, now = () => Date.now(), stepMs = READ_POLL.stepMs,
  limitMs = READ_POLL.limitMs, stopped = () => false, onWaiting = () => {},
}) {
  const started = now();
  for (;;) {
    const result = await api.openUpload(uploadId);
    if (stopped()) return { kind: "stopped" };
    if (result.kind !== "ok") return result;
    const upload = result.body?.upload;
    if (upload?.status !== "processing") return { kind: "ok", upload };
    if (now() - started >= limitMs) return { kind: "timeout" };
    onWaiting();
    await sleep(stepMs);
    if (stopped()) return { kind: "stopped" };
  }
}
