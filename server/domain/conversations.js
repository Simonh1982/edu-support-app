// Conversations: attempt before help and the two support pairs, enforced in code (build spec §21.1,
// §22, §57), the disengagement trigger (§34), route choice (§10) and reply votes (A-007, §31).
// A Conversation record (conversations/<UK month>/<id>.json) holds state and turn IDs only, never
// text: the words live in the AI turn and Attempt records, which have their own retention rules.
// Events hold ids, types and counts only. Assignment-related replies pass the live check, and the
// build-up check (WP-139, A-015 §6) steps a research or review chat back to sources after a warning sign.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { newRecord, updateRecord, ukIso, ukMonth } from '../storage/records.js';
import { ITEM_ID_PATTERN } from '../storage/items.js';
import { ROUTES, LIMITS, buildRequest, loadProfileSettings, clip } from '../ai/prompt.js';
import { createReadTools } from '../ai/read-tools.js';
import { resolveGraphs, storedGraphs, graphLines } from '../ai/graphs.js';
import { getDatasets, libraryUse } from './datasets.js';
import { getPictures, resolvePictures, storedPictures } from './pictures.js';
import { topicExtract } from '../curriculum.js';
import {
  ACTION_INSTRUCTIONS, DISENGAGED_INSTRUCTION, CONVERSATION_MESSAGES, askTutor, askRoute, supportChoiceInstruction,
  PLAN_VERDICT_INSTRUCTION, FADED_INSTRUCTION, WALKTHROUGH_INSTRUCTION, WALKTHROUGH_OFFER_INSTRUCTION, planAddInstruction, walkOrderInstruction,
} from '../ai/conversation.js';
import { helpKind, ladderStep } from '../derived/ladder.js';
import { listFeatureTurns } from './work.js';
import { isIdkStyle, idkCount, DEFAULT_DISENGAGE_AFTER } from '../derived/engagement.js';
import { routeFromTask, routeOptions } from '../derived/route.js';
import { isDisclosure, noteDisclosure } from '../wellbeing.js';
import {
  needsCheck, liveCheck, askChecker, STRICT_INSTRUCTION, CHECK_FEATURE, BUILDUP_CHECK_SYSTEM, STEP_BACK_INSTRUCTION, buildUpText, PLAN_CHECK_SYSTEM, PLAN_STRICT_INSTRUCTION,
} from '../ai/check.js';
import { BUILDUP_ROUTES, recentReplies, stepBackActive } from '../derived/buildup.js';
import {
  WEB_ROUTES, WEB_TUTOR_TIMEOUT_MS, LEARN_WEB_TIMEOUT_MS, webInstruction, filterSources, sourceLines, loadSourceSettings, preferredSites, cardsForScreen,
} from '../ai/sources.js';
import {
  DomainError, bad, notFound, plainObject, onlyKeys, oneOf, recordId, topicId, flag, textField, idDate,
} from './fields.js';
import {
  readTask, withTaskLock, FINISHED_STAGES, KIND_LABELS, WORK_TYPE_LABELS, DETAIL_WORDS, missingDetails, markDetailsAsked,
} from './tasks.js';
import { mainPointFromAttempt, readPlan, planForTutor, fitLayout, checkPlanAdds } from './plan.js';
import { reviewContext } from './drafts.js';
import { BOOK_ROUTES, loadBooks, bookSectionsFor, booksInstruction } from './books.js';
import {
  LEARN_INSTRUCTION, LEARN_OPEN_TASK_INSTRUCTION, CONFIDENCE, markingInstruction, openTaskForTopic, parseMark, parseQuestion,
  questionPath, questionView, saveAnswer, saveQuestion,
} from './knowledge.js';
import { resolveLayout, workGroup, sectionInfo, walkOrder } from './plan-layout.js';
import { planRun, FADE_AFTER } from '../derived/fading.js';
import { nameChat, MENU_LIMITS, MENU_MESSAGES } from './menu.js';
import {
  recordAttempt, readAttempt, logSupport, logSupportOutcome, saveAiTurn, aiTurnPath, listTaskTurns, SUPPORT_TYPES,
  WORK_LIMITS,
} from './work.js';

export const FIRST_PAIR = Object.freeze(['hint', 'breakdown']);
export const SECOND_PAIR = Object.freeze(['pointer', 'explanation']);
export const CONVERSATION_LIMITS = Object.freeze({ turns: 200, historyTurns: 5, topics: 2 });
export const ROUTE_FEATURE = 'route-choice';

export const STATE_MESSAGES = Object.freeze({
  needAttempt: 'Have a go first: write anything, however rough.',
  notOffered: "That help isn't available yet. Have another go first.",
  escapeOnce: '"I don\'t know where to start" is only for the start.',
  full: 'This conversation is full. Please start a new one.',
  notFound: 'Conversation not found.',
  turnNotFound: 'Reply not found.',
  answered: 'You have already answered that question.',
});

export function conversationPath(id) {
  const date = typeof id === 'string' && ITEM_ID_PATTERN.test(id) ? idDate(id) : null;
  return date ? `conversations/${ukMonth(date)}/${id}.json` : null;
}

/**
 * The support buttons on offer (build spec §21–§22). pair 0: none until an attempt. pair 1: the
 * first pair (Break it down only after the escape). pair 2: the second pair. While waiting for a
 * fresh attempt after help, nothing is offered.
 */
export function offeredSupport(state) {
  if (!state || state.waiting || !state.pair) return [];
  if (state.pair === 1) return state.escape ? ['breakdown'] : [...FIRST_PAIR];
  return [...SECOND_PAIR];
}

/** The next state after an attempt or a support request; throws 409 if the step is out of order. */
export function advance(state, step) {
  const s = { pair: state.pair ?? 0, waiting: state.waiting !== false, escape: state.escape === true };
  if (step.action === 'attempt') {
    if (!s.waiting) return s;
    if (step.escape) {
      if (s.pair !== 0) throw new DomainError(409, STATE_MESSAGES.escapeOnce);
      return { pair: 1, waiting: false, escape: true };
    }
    // the first attempt opens the first pair; a fresh attempt after help opens the second
    return { pair: s.pair === 0 ? 1 : 2, waiting: false, escape: false };
  }
  if (step.action === 'support') {
    if (s.waiting) throw new DomainError(409, s.pair === 0 ? STATE_MESSAGES.needAttempt : STATE_MESSAGES.notOffered);
    if (!offeredSupport(s).includes(step.type)) throw new DomainError(409, STATE_MESSAGES.notOffered);
    return { ...s, waiting: true };
  }
  throw new Error(`unknown step: ${step.action}`);
}

export function newConversation(body, { curriculum = null, now = new Date() } = {}) {
  plainObject(body, 'conversation');
  onlyKeys(body, ['route', 'taskId', 'topicId'], 'conversation');
  return newRecord('conv', {
    route: oneOf(body.route, 'route', ROUTES, { required: true }),
    taskId: recordId(body.taskId, 'taskId'),
    topicId: topicId(body.topicId, 'topicId', curriculum),
    pair: 0,
    waiting: true,
    escape: false,
    lastAttemptId: null,
    lastSupportEventId: null,
    // { turnId, action: attempt|message|support, type?, idk } for each AI turn, oldest first
    turns: [],
    disengagedAt: null,
  }, { createdBy: 'learner', now });
}

/** What the screen needs: state and counts, no text (turns are added by openConversation). */
export function conversationView(conv, { disengageAfter = DEFAULT_DISENGAGE_AFTER } = {}) {
  return {
    id: conv.id,
    route: conv.route,
    taskId: conv.taskId,
    topicId: conv.topicId,
    needsAttempt: conv.waiting === true,
    canEscape: conv.waiting === true && conv.pair === 0,
    offered: offeredSupport(conv),
    idkCount: idkCount(conv.turns),
    disengaged: idkCount(conv.turns) >= disengageAfter,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    // WP-131a: a chat with no task has a name (the AI's, or his); a task chat is named from its task
    name: typeof conv.name?.value === 'string' ? conv.name.value : null,
  };
}

/**
 * A chat with no task: he renames it (WP-131a; a task chat is named after its task), or, once he adds
 * a task from it, it is linked to that task (WP-132a, A-013 §6). body: { name } or { taskId }.
 */
export async function renameChat(store, id, body, { now = new Date() } = {}) {
  plainObject(body, 'chat');
  onlyKeys(body, ['name', 'taskId'], 'chat');
  if (body.taskId !== undefined) return linkChat(store, id, body, { now });
  const name = textField(body.name, 'name', { max: MENU_LIMITS.name, authors: ['learner'], defaultAuthor: 'learner', required: true });
  const value = name.value.replace(/\s+/g, ' ').trim();
  if (!value) throw bad('name is required');
  return withTaskLock(lockKey(id), async () => {
    const conv = await readConversation(store, id);
    if (!conv) throw new DomainError(404, MENU_MESSAGES.notFound);
    if (conv.taskId) throw new DomainError(409, MENU_MESSAGES.taskChat);
    const saved = await saveConversation(store, conv, { name: { value, author: 'learner' } }, now);
    await store.logEvent('chat.renamed', { createdBy: 'learner', links: { conversationId: id }, payload: {} });
    return saved;
  });
}

/** WP-132a: links a chat with no task to a task (the ladder applies to it from then on). */
async function linkChat(store, id, body, { now }) {
  if (Object.keys(body).length !== 1) throw bad('send taskId on its own');
  const taskId = recordId(body.taskId, 'taskId', { required: true });
  const task = await readTask(store, taskId);
  if (!task || task.deletedAt) throw notFound('Task');
  return withTaskLock(lockKey(id), async () => {
    const conv = await readConversation(store, id);
    if (!conv) throw new DomainError(404, MENU_MESSAGES.notFound);
    if (conv.taskId === taskId) return conv;
    if (conv.taskId) throw new DomainError(409, MENU_MESSAGES.alreadyLinked);
    const topic = conv.topicId ?? (Array.isArray(task.topicIds) ? task.topicIds[0] ?? null : null);
    const saved = await saveConversation(store, conv, { taskId, topicId: topic }, now);
    await store.logEvent('chat.linked', { createdBy: 'learner', links: links({ conversationId: id, taskId }), payload: {} });
    return saved;
  });
}

export async function readConversation(store, id) {
  const p = conversationPath(id);
  return p ? store.read(p) : null;
}

async function saveConversation(store, conv, changes, now) {
  const next = updateRecord(conv, changes, { now });
  await store.put(conversationPath(next.id), next);
  return next;
}

const links = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined));
const lockKey = (id) => `conversation:${id}`;

export async function startConversation(store, body, { curriculum = null, now = new Date() } = {}) {
  const conv = newConversation(body, { curriculum, now });
  let task = null;
  if (conv.taskId) {
    task = await readTask(store, conv.taskId);
    if (!task) throw notFound('Task');
  }
  // the task's first topic gives the curriculum extract when none was chosen
  if (!conv.topicId && Array.isArray(task?.topicIds) && task.topicIds[0]) conv.topicId = task.topicIds[0];
  await store.put(conversationPath(conv.id), conv);
  await store.logEvent('conversation.started', {
    createdBy: 'learner',
    links: links({ conversationId: conv.id, taskId: conv.taskId, topicId: conv.topicId }),
    payload: { route: conv.route },
  });
  return conv;
}

/** The conversation with its turns' text, for resuming after the tutor wakes (blueprint §9.2). */
export async function openConversation(store, id, { disengageAfter } = {}) {
  const conv = await readConversation(store, id);
  if (!conv) return null;
  const turns = [];
  for (const t of conv.turns) {
    const turn = await store.read(aiTurnPath(t.turnId));
    turns.push({
      id: t.turnId,
      action: t.action,
      type: t.type ?? null,
      learnerText: turn?.learnerText?.value ?? null,
      reply: turn?.text?.value ?? null,
      textRemoved: turn ? turn.textRemoved === true : true,
      // a number only, so the screen can show the helplines again beside a level-3 reply
      wellbeingLevel: Number.isInteger(turn?.wellbeingLevel) ? turn.wellbeingLevel : null,
      sources: Array.isArray(turn?.sources) ? turn.sources : [],
      graphs: storedGraphs(turn?.graphs),
      pictures: storedPictures(turn?.pictures),
      planAdds: planAddsView(turn),
      // WP-119a: the question card this reply set, and whether he has answered it
      question: turn?.questionId ? questionView(await store.read(questionPath(turn.questionId) ?? '')) : null,
      questionAnswered: Boolean(turn?.questionId && conv.turns.some((x) => x.answerTo === turn.questionId)),
      createdAt: turn?.createdAt ?? null,
    });
  }
  if (turns.some((t) => t.sources.length)) {
    const options = await accessOptions(store);
    for (const t of turns) t.sources = cardsForScreen(t.sources, options);
  }
  return { ...conversationView(conv, { disengageAfter }), turns };
}

// WP-114h: the screen carries on from his latest conversation for a task, up to this many days after
// it was last used (Simon, 17 Nov 2026: the same 60 days that unlinked conversations are kept).
export const RESUME_DAYS = 60;
// WP-150 (A-027): Learn this topic and Revise this topic share the knowledge checks, the open-task rule and saved questions
export const LEARN_ROUTES = Object.freeze(['learn', 'revise']);
// Revise is chosen with its button, never suggested from a message
const SUGGEST_ROUTES = Object.freeze(ROUTES.filter((r) => r !== 'revise'));
const DAY_MS = 24 * 60 * 60 * 1000;

/** The UK months from `from` to `to`, newest first ("2026-11", "2026-10", ...), stepping a day at a time. */
function monthsBetween(from, to) {
  const out = new Set();
  for (let t = to.getTime(); t >= from.getTime(); t -= DAY_MS) out.add(ukMonth(new Date(t)));
  out.add(ukMonth(from));
  return [...out];
}

/**
 * WP-114h: his most recent conversation for one task and route that has at least one reply and was
 * used within RESUME_DAYS, with its turns (as openConversation), or null. query: { taskId, route }.
 */
export async function latestConversation(store, query, { now = new Date(), days = RESUME_DAYS, disengageAfter } = {}) {
  const taskId = recordId(query?.taskId, 'taskId', { required: true });
  const route = oneOf(query?.route, 'route', ROUTES, { required: true });
  const since = new Date(now.getTime() - days * DAY_MS);
  let best = null;
  for (const month of monthsBetween(since, now)) {
    let names = [];
    try {
      names = (await readdir(path.join(store.dir, 'conversations', month))).filter((n) => n.endsWith('.json'));
    } catch { continue; }
    for (const name of names) {
      const conv = await store.read(`conversations/${month}/${name}`);
      if (!conv || conv.deletedAt || conv.taskId !== taskId || conv.route !== route) continue;
      if (!Array.isArray(conv.turns) || conv.turns.length === 0) continue;
      const used = Date.parse(conv.updatedAt ?? conv.createdAt);
      if (!Number.isFinite(used) || used < since.getTime()) continue;
      if (!best || used > best.used) best = { id: conv.id, used };
    }
  }
  return best ? openConversation(store, best.id, { disengageAfter }) : null;
}

// ---------- source cards (A-009) ----------
const MAX_FILTER_TASKS = 100;

function filterTarget(task) {
  return {
    question: task?.questionText?.value ?? '',
    anchors: (Array.isArray(task?.anchors) ? task.anchors : [])
      .map((a) => a?.text?.value).filter((v) => typeof v === 'string' && v.trim()),
  };
}

/**
 * The question and anchors of every open task, for the source filter (A-009 point 3: an answer page
 * goes when it closely matches any open task). Code only: other tasks never reach a model (§32.3).
 */
async function openTaskTargets(store, current) {
  const out = current ? [filterTarget(current)] : [];
  let names = [];
  try {
    names = (await readdir(path.join(store.dir, 'tasks'), { withFileTypes: true }))
      .filter((d) => d.isDirectory()).map((d) => d.name);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  for (const id of names.sort().slice(0, MAX_FILTER_TASKS)) {
    if (id === current?.id || !ITEM_ID_PATTERN.test(id)) continue;
    const task = await readTask(store, id);
    if (!task || task.deletedAt || [...FINISHED_STAGES].includes(task.stage)) continue;
    out.push(filterTarget(task));
  }
  return out;
}

// The labels and school list as they are now, so the access notes on cards always match them.
async function accessOptions(store) {
  const [profile, sites] = await Promise.all([
    loadProfileSettings({ storageDir: store.dir }), loadSourceSettings({ storageDir: store.dir }),
  ]);
  return { labels: profile.labels, school: sites.school };
}

async function shownTurn(store, view) {
  if (!view.sources.length) return view;
  return { ...view, sources: cardsForScreen(view.sources, await accessOptions(store)) };
}

export function taskForPrompt(task) {
  if (!task) return undefined;
  return {
    question: task.questionText?.value ?? '',
    anchors: (Array.isArray(task.anchors) ? task.anchors : []).map((a) => ({ kind: a.type, text: a.text?.value ?? '' })),
    // WP-135 (A-015 §1): what it is and what it's for, so the tutor can judge depth and structure
    details: {
      kind: KIND_LABELS[task.kind] ?? null,
      workType: WORK_TYPE_LABELS[task.workType] ?? null,
      marks: Number.isInteger(task.marks) ? task.marks : null,
      wordCount: Number.isInteger(task.wordCount) ? task.wordCount : null,
      markScheme: typeof task.markScheme?.value === 'string' ? task.markScheme.value : null,
    },
  };
}

// WP-135 (A-015 §1): when planning starts, the tutor asks once about details that are missing.
export function detailsInstruction(missing) {
  if (!missing.length) return '';
  const words = missing.map((f) => DETAIL_WORDS[f]);
  const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} or ${words.at(-1)}` : words[0];
  return `Also, once and briefly, ask whether they know ${list} for this task, saying it's fine if they don't. `
    + 'Keep it to one short line at the end of your reply. Don\'t ask about these again later, and don\'t wait for the answer before helping.';
}

// The last few exchanges, oldest first. Turns whose text was removed simply drop out.
async function recentTurns(store, conv) {
  const out = [];
  for (const t of conv.turns.slice(-CONVERSATION_LIMITS.historyTurns)) {
    const turn = await store.read(aiTurnPath(t.turnId));
    if (turn?.learnerText?.value) out.push({ role: 'learner', text: turn.learnerText.value });
    // WP-153: the tutor knows which graphs it has drawn (titles only)
    const drawn = storedGraphs(turn?.graphs).map((g) => g.title);
    const shownPictures = storedPictures(turn?.pictures).map((p) => p.title);
    const notes = [drawn.length ? `[Graphs drawn: ${drawn.join('; ')}]` : '', shownPictures.length ? `[Pictures shown: ${shownPictures.join('; ')}]` : ''].filter(Boolean);
    if (turn?.text?.value) out.push({ role: 'tutor', text: [turn.text.value, ...notes].join('\n') });
  }
  return out;
}

function requireAi(getAi) {
  const handle = getAi?.() ?? null;
  if (!handle?.ai || !handle.models?.conversation) throw new DomainError(503, CONVERSATION_MESSAGES.notReady);
  return handle;
}

// Everything a tutor call needs. Only the parts build spec §32.3 allows reach the model.
// web: offer the web tools if this route has them (WP-114a); second drafts never search.
async function tutorCall(store, conv, { ctx, task, message, attempt, instruction, needLevel, web = false, plan = '', earlier = '', draft = '' }) {
  const handle = requireAi(ctx.getAi);
  const curriculum = ctx.curriculum ?? null;
  const log = ctx.log ?? console;
  // WP-153 (A-033 §3): the checked data library, for read_data and for the figures of a graph that names a dataset
  const datasets = (await getDatasets(store, curriculum, { log })).byId;
  // WP-153j (A-038): the owner-approved picture library, for find_pictures and the pictures a reply names
  const pictureLibrary = (await getPictures(store, curriculum, { log })).byId;
  // checked figures his message names go in the instructions (WP-153h, A-034: for facts too, in research, learn
  // and revise); a graph the library already has needs no web search (live check, 6 Dec 2026: searches hung for 110 s)
  const library = libraryUse(datasets, message, conv.route);
  if (library.ids.length) log.log(`[data] checked figures given: ${library.ids.join(', ')}`);
  if (library.skipWeb && web && WEB_ROUTES.includes(conv.route)) log.log('[graphs] the library has a match: no web search');
  const useWeb = web && WEB_ROUTES.includes(conv.route) && !library.skipWeb;
  const topics = [...new Set([conv.topicId, ...(Array.isArray(task?.topicIds) ? task.topicIds : [])].filter(Boolean))]
    .slice(0, CONVERSATION_LIMITS.topics);
  const extracts = curriculum ? topics.map((t) => topicExtract(curriculum, t)).filter(Boolean) : [];
  const settings = await loadProfileSettings({ storageDir: store.dir });
  // his own books first (owner, 1 Dec 2026): the chapters and pages that cover this chat's topics
  const bookText = BOOK_ROUTES.includes(conv.route) && curriculum
    ? booksInstruction(bookSectionsFor(await loadBooks({ storageDir: store.dir }), curriculum, topics))
    : '';
  // A-009: the preferred sites for this task's qualification (private settings), for "Start here"
  let webText = '';
  if (useWeb) {
    const sites = await loadSourceSettings({ storageDir: store.dir });
    const qualId = task?.qualificationId ?? curriculum?.topics?.get?.(conv.topicId)?.qualId ?? null;
    webText = webInstruction({ preferred: preferredSites(sites, qualId), route: conv.route });
  }
  const { system, prompt } = await buildRequest({
    route: conv.route,
    settings,
    task: taskForPrompt(task),
    curriculum: extracts,
    plan,
    earlier,
    draft,
    conversation: await recentTurns(store, conv),
    attempt,
    message,
    instruction: [instruction, bookText, webText, library.brief].filter(Boolean).join('\n'),
  });
  const customTools = createReadTools({
    getCurriculum: () => curriculum,
    getStorageDir: () => store.dir,
    getDatasets: async () => datasets,
    getPictures: async () => pictureLibrary,
    scope: { taskId: conv.taskId, topicIds: topics },
  });
  const raw = await askTutor({
    ai: handle.ai, model: handle.models.conversation, system, prompt, customTools, needLevel, web: useWeb,
    webTimeoutMs: conv.route === 'research' ? WEB_TUTOR_TIMEOUT_MS : LEARN_WEB_TIMEOUT_MS, ceiling: ctx.aiCeiling, log,
  });
  const { graphs, dropped } = resolveGraphs(raw.graphs, { datasets, webUsed: raw.webUsed });
  if (dropped) log.log(`[graphs] ${dropped} left out: not a usable graph`);
  if (graphs.length) log.log(`[graphs] ${graphs.map((g) => `${g.type} (${g.origin})`).join(', ')}`);
  const { pictures, dropped: droppedPictures } = resolvePictures(raw.pictures, pictureLibrary);
  if (droppedPictures) log.log(`[pictures] ${droppedPictures} left out: not in the library, repeated or over two`);
  if (pictures.length) log.log(`[pictures] ${pictures.map((p) => p.id).join(', ')}`);
  return { ...raw, graphs, pictures };
}

const instructionFor = (action, disengaged, stepBack = false, choice = null) => [
  choice ? supportChoiceInstruction(choice) : ACTION_INSTRUCTIONS[action], stepBack ? STEP_BACK_INSTRUCTION : '', disengaged ? DISENGAGED_INSTRUCTION : '',
].filter(Boolean).join('\n');

/**
 * WP-136 (A-015 §2): what he wrote himself in earlier chats on this task (not this one), newest last,
 * so the planning tutor can suggest where his own explanations could be used. His words only.
 */
export function earlierWords(turns, conv) {
  const here = new Set((conv.turns ?? []).map((t) => t.turnId));
  const L = LIMITS;
  const picked = (Array.isArray(turns) ? turns : [])
    .filter((t) => t?.role === 'conversation' && !here.has(t.id) && t.textRemoved !== true && typeof t.learnerText?.value === 'string' && t.learnerText.value.trim())
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .slice(-8)
    .map((t) => `- ${clip(t.learnerText.value.replace(/\s+/g, ' ').trim(), L.earlierEach)}`);
  return picked.join('\n');
}

/**
 * Ask the tutor, then run the live check where it applies (build spec §23.5–§23.6; blueprint
 * §7.6). WP-139: in research and review on a task, a reply the check had to rewrite or block prompts the
 * build-up check of the recent replies together; a chat that has stepped back points to sources. A reply to a level 2–3 message is care, not
 * coursework, so it isn't checked. A draft that fails the check is never saved or shown.
 * Source cards go through the source filter, then the checker reads them with the reply; they are
 * kept only when that first reply passes, and never beside a reply to a level 2–3 message.
 * Returns { answer, checkResult, checks }; throws only as tutorCall does (first reply).
 */
async function answerFor(store, conv, { ctx, action, type = null, choice = null, message, attempt, writing, disengaged, needLevel, answerTo = null }) {
  const handle = requireAi(ctx.getAi);
  const task = conv.taskId ? await readTask(store, conv.taskId) : null;
  // WP-119a (A-023 §6): a learn chat on a topic with an open task is told about that task, and checked
  const topicTask = LEARN_ROUTES.includes(conv.route) && !task && conv.topicId ? await openTaskForTopic(store, conv.topicId) : null;
  const promptTask = task ?? topicTask;
  const learnExtra = LEARN_ROUTES.includes(conv.route)
    ? [LEARN_INSTRUCTION, promptTask ? LEARN_OPEN_TASK_INSTRUCTION : '', answerTo ? markingInstruction(answerTo, { modelAnswer: !promptTask }) : ''].filter(Boolean).join('\n')
    : '';
  const planning = conv.route === 'plan' && Boolean(task);
  // WP-139 (A-015 §6): research and review on a task have the build-up check instead of a help limit
  const buildUpRoute = BUILDUP_ROUTES.includes(conv.route) && Boolean(task);
  let stepBack = false;
  let taskTurns = [];
  let planPart = '';
  let earlier = '';
  let planningExtra = '';
  let draftPart = '';
  let reviewExtra = '';
  let planLayout = null;
  if (task) {
    const since = typeof task.createdAt === 'string' ? task.createdAt.slice(0, 7) : null;
    const turns = await listTaskTurns(store, task.id, { since });
    taskTurns = turns;
    if (buildUpRoute) {
      const here = new Map(turns.map((t) => [t.id, t]));
      stepBack = stepBackActive((conv.turns ?? []).map((t) => here.get(t.turnId)).filter(Boolean));
      if (stepBack) (ctx.log ?? console).log('[check] build-up: this chat has stepped back, so the tutor points to sources');
    }
    if (conv.route === 'review') {
      // WP-117a: a Review my work chat reads his latest draft and the feedback it was given
      const latest = await reviewContext(store, task.id);
      draftPart = latest.draft;
      if (latest.feedback) reviewExtra = `The feedback the student was given on their latest draft (yours, not theirs):\n${latest.feedback}`;
    }
    if (planning) {
      // WP-137 (A-016 §2): when planning starts, the tutor fits the plan's sections to the task
      let plan = await readPlan(store, task.id);
      if (!plan) {
        await fitLayout(store, task.id, ctx);
        plan = await readPlan(store, task.id);
      }
      planPart = planForTutor(plan);
      earlier = earlierWords(turns, conv);
      // counts only, so a live check can confirm what the tutor was given
      const layout = resolveLayout(plan, task);
      const written = layout.filter((k) => plan?.sections?.[k]?.value).length;
      const gaps = (plan?.gaps ?? []).filter((g) => g && g.done !== true).length;
      (ctx.log ?? console).log(`[plan] tutor given ${written} of ${layout.length} plan sections written, ${gaps} gaps, ${earlier ? earlier.split('\n').length : 0} earlier messages`);
      // WP-138 (A-015 §3): fading, per kind of work; "stuck" always gets the full structure
      const group = workGroup(task.workType);
      const groups = new Map();
      const groupOf = (id) => {
        if (!groups.has(id)) groups.set(id, null);
        return groups.get(id);
      };
      const planTurns = await listFeatureTurns(store, 'plan');
      for (const id of new Set(planTurns.map((t) => t.taskId).filter(Boolean))) groups.set(id, id === task.id ? group : workGroup((await readTask(store, id))?.workType));
      const fade = planRun(planTurns, group, groupOf);
      const stuck = helpKind(message ?? '') === 'stuck';
      // WP-147 (A-022 §4–§5): while sections are empty, the guided walk-through (offered once faded);
      // and "Add to [section]" with his own words from his latest message
      planLayout = layout;
      const empty = layout.filter((k) => k !== 'otherNotes' && !plan?.sections?.[k]?.value).length;
      const walk = empty ? (fade.faded && !stuck ? WALKTHROUGH_OFFER_INSTRUCTION : WALKTHROUGH_INSTRUCTION) : '';
      const sections = layout.filter((k) => k !== 'otherNotes').map((k) => ({ key: k, label: sectionInfo(k)?.label ?? k }));
      const order = walk ? walkOrderInstruction(walkOrder(layout).map((k) => ({ label: sectionInfo(k)?.label ?? k, written: Boolean(plan?.sections?.[k]?.value) }))) : '';
      planningExtra = [PLAN_VERDICT_INSTRUCTION, fade.faded && !stuck ? FADED_INSTRUCTION : '', walk, order, planAddInstruction(sections)].filter(Boolean).join('\n');
      (ctx.log ?? console).log(`[plan] fading: ${group} run ${Math.min(fade.run, FADE_AFTER)} of ${FADE_AFTER}, ${fade.faded && !stuck ? 'reminder' : 'full structure'}; ${empty} sections empty, ${walk ? (walk === WALKTHROUGH_INSTRUCTION ? 'walk-through' : 'walk-through offered') : 'no walk-through'}`);
    }
  }
  const missing = conv.route === 'plan' && task && !task.detailsAskedAt ? missingDetails(task) : [];
  const instruction = [instructionFor(type ?? action, disengaged, stepBack, choice), planningExtra, reviewExtra, learnExtra, detailsInstruction(missing)].filter(Boolean).join('\n');
  // asked once: recorded unless the reply was care or the fixed fallback (where nothing was asked)
  const asked = async (result) => {
    if (missing.length && !isDisclosure(result.answer.wellbeingLevel) && result.checkResult !== 'fallback') await markDetailsAsked(store, task.id);
    // WP-147: the offers that go with the reply shown, checked word for word against his message;
    // none beside care or the fixed fallback
    const offered = planLayout && !isDisclosure(result.answer.wellbeingLevel) && result.checkResult !== 'fallback' ? result.answer.planAdds : [];
    const planAdds = planLayout ? checkPlanAdds(offered, message ?? '', planLayout) : [];
    if (planLayout && Array.isArray(offered) && offered.length !== planAdds.length) log.log(`[plan] ${offered.length - planAdds.length} add-to-plan offers dropped by the word-for-word check`);
    return { ...result, answer: { ...result.answer, planAdds } };
  };
  const log = ctx.log ?? console;
  const ask = (extra, level, web = false) => tutorCall(store, conv, {
    ctx, task: promptTask, message, attempt, needLevel: level, web, plan: planPart, earlier, draft: draftPart, instruction: [instruction, extra].filter(Boolean).join('\n'),
  });
  const raw = await ask('', needLevel, true);
  const targets = raw.sources?.length ? await openTaskTargets(store, task) : [];
  const filtered = filterSources(raw.sources, { tasks: targets });
  if (filtered.dropped) log.log(`[sources] ${filtered.dropped} dropped by the source filter`);
  const first = { ...raw, sources: isDisclosure(raw.wellbeingLevel) ? [] : filtered.kept, graphs: isDisclosure(raw.wellbeingLevel) ? [] : raw.graphs ?? [], pictures: isDisclosure(raw.wellbeingLevel) ? [] : raw.pictures ?? [] };
  const checkType = type ?? (choice?.includes('explanation') ? 'explanation' : null);
  if (!needsCheck({ route: conv.route, taskId: conv.taskId ?? promptTask?.id ?? null, type: checkType }) || isDisclosure(first.wellbeingLevel)) {
    return asked({ answer: first, checkResult: null, checks: [] });
  }
  const checked = await liveCheck({
    answer: first,
    route: conv.route,
    // WP-153: the checker reads the graphs with the reply (A-033 §4)
    check: (reply, ans) => askChecker({
      ai: handle.ai,
      model: handle.models?.checker,
      task: taskForPrompt(promptTask),
      reply: `${reply}${reply === first.reply ? sourceLines(first.sources) : ''}${graphLines(ans?.graphs)}`,
      writing,
      ceiling: ctx.aiCeiling,
      log,
      ...(planning ? { system: PLAN_CHECK_SYSTEM } : {}),
    }),
    // the rating belongs to his message, which hasn't changed, so the first reply's level stands
    regenerate: () => ask(planning ? PLAN_STRICT_INSTRUCTION : STRICT_INSTRUCTION, false),
    log,
  });
  const sources = checked.checkResult === 'passed' ? first.sources : [];
  // WP-139: a warning sign (this reply had to be rewritten or blocked) prompts the build-up check: the
  // checker reads the recent replies on the task together. No clear verdict counts as too much (fail closed).
  let buildUp;
  const checks = [...checked.checks];
  if (buildUpRoute && ['regenerated', 'fallback'].includes(checked.checkResult)) {
    const shown = checked.answer?.reply ?? first.reply;
    const replies = [shown, ...recentReplies(taskTurns)];
    const verdict = await askChecker({
      ai: handle.ai, model: handle.models?.checker, task: taskForPrompt(task), reply: buildUpText(replies), writing: '',
      ceiling: ctx.aiCeiling, log, system: BUILDUP_CHECK_SYSTEM,
    });
    checks.push(verdict);
    buildUp = verdict.leak !== false;
    log.log(`[check] build-up: ${replies.length} replies read, ${buildUp ? 'stepping back' : 'fine'}`);
  }
  const graphs = checked.checkResult === 'fallback' ? [] : checked.answer.graphs ?? [];
  const pictures = checked.checkResult === 'fallback' ? [] : checked.answer.pictures ?? [];
  return asked({ answer: { ...first, ...checked.answer, sources, graphs, pictures, ...(buildUp === undefined ? {} : { buildUp }) }, checkResult: checked.checkResult, checks });
}

// One AI turn per checker call (role, model and time only), as for every other AI call (blueprint §7.12).
async function saveChecks(store, conv, checks, now) {
  for (const c of checks) {
    if (!c.model) continue;
    await saveAiTurn(store, {
      feature: CHECK_FEATURE, role: 'checker', model: c.model, taskId: conv.taskId, topicId: conv.topicId,
      latencyMs: c.ms, success: c.leak !== null,
    }, { now });
  }
}

function turnView(turn, { action, type = null, reply, wellbeingLevel }) {
  return {
    id: turn.id, action, type, replyType: type ?? 'other', reply, wellbeingLevel, textRemoved: turn.textRemoved,
    sources: Array.isArray(turn.sources) ? turn.sources : [],
    graphs: storedGraphs(turn.graphs),
    pictures: storedPictures(turn.pictures),
    planAdds: planAddsView(turn),
  };
}

// WP-147: "Add to [section]" offers for the screen: his words, the section's label, and whether added
function planAddsView(turn) {
  return (Array.isArray(turn?.planAdds) ? turn.planAdds : []).map((a, index) => ({
    index, section: a.section, label: sectionInfo(a.section)?.label ?? a.section, text: a.text?.value ?? '', added: a.added === true,
  }));
}

/**
 * A typed message, or the escape. While the conversation waits for an attempt, the message is that
 * attempt (anything entered counts; quality is never judged). The AI is asked first and nothing is
 * saved unless it answers, so a failed call can simply be tried again.
 */
export async function sendMessage(store, id, body, ctx = {}) {
  plainObject(body, 'message');
  onlyKeys(body, ['text', 'escape', 'answerTo', 'confidence', 'timeMs'], 'message');
  const escape = flag(body.escape, 'escape', false);
  const now = ctx.now ?? new Date();
  const after = ctx.disengageAfter ?? DEFAULT_DISENGAGE_AFTER;
  return withTaskLock(lockKey(id), async () => {
    const conv = await readConversation(store, id);
    if (!conv) throw new DomainError(404, STATE_MESSAGES.notFound);
    const base = { route: conv.route, taskId: conv.taskId, topicId: conv.topicId };

    if (escape) {
      // "I don't know where to start": an attempt with no text, which offers Break it down only (§21.1)
      if (typeof body.text === 'string' && body.text.trim()) throw bad('escape takes no text');
      const state = advance(conv, { action: 'attempt', escape: true });
      const attempt = await recordAttempt(store, { ...base, escape: true }, { curriculum: ctx.curriculum, now });
      const saved = await saveConversation(store, conv, { ...state, lastAttemptId: attempt.id }, now);
      return { conversation: conversationView(saved, { disengageAfter: after }), turn: null, attemptId: attempt.id };
    }

    const text = textField(body.text, 'text', {
      max: WORK_LIMITS.attemptText, authors: ['learner'], defaultAuthor: 'learner', required: true,
    });
    if (conv.turns.length >= CONVERSATION_LIMITS.turns) throw new DomainError(409, STATE_MESSAGES.full);
    const idk = isIdkStyle(text.value);
    const count = idkCount(conv.turns) + (idk ? 1 : 0);
    const disengaged = count >= after;
    const log = ctx.log ?? console;

    // WP-130 (A-013 §7): the invisible ladder. What he wrote decides the step; the server keeps the rules.
    // WP-136 (A-015 §2), WP-140 (A-018 §2): planning and research don't wait for a go, so the ladder
    // doesn't apply on those routes
    // WP-119a (A-023 §1): nor does learn, so no route waits for a go now (the ladder code stays for later use)
    const step = ladderStep(conv, helpKind(text.value), { taskLinked: Boolean(conv.taskId) && !['plan', 'research', 'review', ...LEARN_ROUTES].includes(conv.route) });
    // WP-119a (A-023 §4): his message may answer a question card in this chat, once, with his confidence
    let answerTo = null;
    if (body.answerTo !== undefined) {
      const qid = recordId(body.answerTo, 'answerTo', { required: true });
      answerTo = await store.read(questionPath(qid) ?? '');
      if (!answerTo || answerTo.conversationId !== conv.id) throw notFound('Question');
      if ((conv.turns ?? []).some((t) => t.answerTo === answerTo.id)) throw new DomainError(409, STATE_MESSAGES.answered);
    }
    if (body.confidence !== undefined && body.confidence !== null && !CONFIDENCE.includes(body.confidence)) throw bad(`confidence must be one of: ${CONFIDENCE.join(', ')}`);
    // stuck before any attempt counts as "I don't know where to start": a breakdown only (§21.1);
    // stuck again after help counts as his next try (WP-130b), so the next help opens at once
    const escapeState = step === 'escape' ? advance(conv, { action: 'attempt', escape: true })
      : step === 'retry' ? advance(conv, { action: 'attempt' }) : null;
    const offered = step === 'support' ? offeredSupport(conv) : escapeState ? offeredSupport(escapeState) : [];
    const attemptText = conv.lastAttemptId ? (await readAttempt(store, conv.lastAttemptId))?.text?.value ?? '' : '';
    const ask = (choice) => answerFor(store, conv, {
      ctx,
      action: ['escape', 'retry', 'support'].includes(step) ? 'support' : step,
      type: choice?.length === 1 ? choice[0] : null,
      choice: choice?.length > 1 ? choice : null,
      message: text.value,
      attempt: offered.length ? attemptText : undefined,
      writing: offered.length ? `${attemptText}\n${text.value}`.trim() : text.value,
      disengaged,
      needLevel: true,
      answerTo,
    });
    let { answer, checkResult, checks } = await ask(offered.length ? offered : null);
    let supportType = null;
    const disclosure = isDisclosure(answer.wellbeingLevel);
    if (offered.length && !disclosure) {
      // with one kind allowed, the instruction asked for exactly that kind
      supportType = offered.length === 1 || offered.includes(answer.replyType) ? (offered.length === 1 ? offered[0] : answer.replyType) : null;
      if (!supportType) {
        // it gave a kind that isn't on offer (or didn't say): ask once more for the lightest allowed kind
        log.log(`[ladder] the tutor's kind of help wasn't on offer; asking for a ${offered[0]}`);
        const again = await ask([offered[0]]);
        answer = again.answer;
        checkResult = again.checkResult;
        checks = [...checks, ...again.checks];
        supportType = offered[0];
      }
    }

    // Levels 2–3 (build spec §32.1): his words, the reply and anything made from them are dropped
    // before anything is saved. A disclosure isn't a go at the work, so it makes no Attempt record and
    // opens no help; he still sees the reply.
    const counts = ['attempt', 'escape', 'retry'].includes(step) && !disclosure;
    const supported = Boolean(supportType) && !isDisclosure(answer.wellbeingLevel);
    const action = supported ? 'support' : step === 'attempt' && counts ? 'attempt' : 'message';
    let state = { pair: conv.pair, waiting: conv.waiting, escape: conv.escape };
    let attemptId = null;
    if (counts) {
      state = escapeState ?? advance(conv, { action: 'attempt' });
      if (conv.lastSupportEventId) await logSupportOutcome(store, { supportEventId: conv.lastSupportEventId, outcome: 'tried-again' });
      const attempt = step === 'escape'
        ? await recordAttempt(store, { ...base, escape: true }, { curriculum: ctx.curriculum, now })
        : await recordAttempt(store, { ...base, text: text.value }, { curriculum: ctx.curriculum, now });
      attemptId = attempt.id;
      // WP-116: in Plan my answer his attempt is his main point (§21.1); it starts the plan if empty
      if (step === 'attempt' && conv.route === 'plan' && conv.taskId && conv.pair === 0) {
        try {
          await mainPointFromAttempt(store, conv.taskId, text.value, { now });
        } catch (err) {
          log.error(`[plan] main point not saved: ${err?.name ?? 'Error'}`);
        }
      }
    }
    let supportEventId = null;
    if (supported) {
      state = advance(state, { action: 'support', type: supportType });
      const event = await logSupport(store, {
        type: supportType, route: conv.route, attemptId: attemptId ?? conv.lastAttemptId, taskId: conv.taskId, topicId: conv.topicId,
      });
      supportEventId = event.id;
    }
    const turn = await saveAiTurn(store, {
      feature: conv.route, role: 'conversation', model: answer.model, taskId: conv.taskId, topicId: conv.topicId,
      attemptId: attemptId ?? (supported ? conv.lastAttemptId : null),
      learnerText: disclosure ? null : text.value, text: disclosure ? null : answer.reply, latencyMs: answer.ms, success: true,
      taskSpecific: answer.taskSpecific, checkResult, wellbeingLevel: answer.wellbeingLevel,
      sources: disclosure ? [] : answer.sources,
      graphs: disclosure ? [] : answer.graphs ?? [],
      pictures: disclosure ? [] : answer.pictures ?? [],
      // WP-126a: the kind of help given, so "help used" is recorded on every reply (§57, A-025)
      ...(!disclosure && checkResult !== 'fallback' && answer.replyType ? { replyType: answer.replyType } : {}),
      ...(typeof answer.buildUp === 'boolean' ? { buildUp: answer.buildUp } : {}),
      // WP-138: the planning verdict counts only when his feedback was shown (not care, not the fixed fallback)
      ...(conv.route === 'plan' && conv.taskId ? {
        planAdds: disclosure ? [] : (answer.planAdds ?? []).map((a) => ({ section: a.section, text: { value: a.text, author: 'learner' } })),
        planCovers: !disclosure && checkResult !== 'fallback' ? answer.planCovers ?? null : null,
        stuck: !disclosure && helpKind(text.value) === 'stuck',
      } : {}),
      ...(answerTo ? { answerTo: answerTo.id } : {}),
    }, { now });
    await saveChecks(store, conv, checks, now);
    // WP-119a (A-023 §4): a question the tutor set is saved as a Question item; his answer as an Answer
    let asked = null;
    if (LEARN_ROUTES.includes(conv.route) && !disclosure && checkResult !== 'fallback') {
      const q = parseQuestion(answer.question);
      if (q) {
        asked = await saveQuestion(store, q, {
          conversationId: conv.id, turnId: turn.id, topicId: conv.topicId ?? null, taskId: conv.taskId ?? null,
          qualId: ctx.curriculum?.topics?.get?.(conv.topicId)?.qualId ?? null, model: answer.model, now,
        });
        await store.put(aiTurnPath(turn.id), { ...turn, questionId: asked.id });
      }
    }
    const answered = answerTo && !disclosure
      ? await saveAnswer(store, answerTo, { response: text.value, mark: parseMark(answer.mark, answerTo.marks), confidence: body.confidence ?? null, timeMs: body.timeMs ?? null, conversationId: conv.id, now })
      : null;
    const changes = {
      ...state,
      lastAttemptId: attemptId ?? conv.lastAttemptId,
      lastSupportEventId: supportEventId ?? (counts ? null : conv.lastSupportEventId),
      turns: [...conv.turns, { turnId: turn.id, action, ...(supported ? { type: supportType } : {}), idk: idk && !disclosure, ...(answered ? { answerTo: answerTo.id } : {}) }],
    };
    // WP-131a: a chat with no task is named from his first message, unless that was a level 2–3 message
    if (!conv.taskId && !conv.name && conv.turns.length === 0 && !disclosure) {
      const name = await nameChat(store, text.value, { ...ctx, now });
      if (name) changes.name = name;
    }
    if (disengaged && !disclosure && !conv.disengagedAt) {
      changes.disengagedAt = ukIso(now);
      await store.logEvent('conversation.disengaged', {
        createdBy: 'system',
        links: links({ conversationId: conv.id, taskId: conv.taskId }),
        payload: { route: conv.route, count },
      });
    }
    const saved = await saveConversation(store, conv, changes, now);
    // then the event (date and level only) and the owner's alert; neither ever sees his words
    await noteDisclosure(store, answer.wellbeingLevel, { wellbeing: ctx.wellbeing ?? null, log });
    return {
      conversation: conversationView(saved, { disengageAfter: after }),
      turn: await shownTurn(store, { ...turnView(turn, { action, type: supportType, reply: answer.reply, wellbeingLevel: answer.wellbeingLevel }), question: questionView(asked), answered: answered ? { correct: answered.correct, marks: answered.marksAwarded } : null }),
      attemptId,
    };
  });
}

/**
 * Suggest a route (build spec §10). From a task: its stage decides, with no AI call. From a typed
 * message: the light model suggests one. Never fails for want of the AI: it just suggests nothing.
 * The message is never saved; the AI turn keeps the level only.
 */
export async function suggestRoute(store, body, ctx = {}) {
  plainObject(body, 'route request');
  onlyKeys(body, ['taskId', 'message'], 'route request');
  const taskId = recordId(body.taskId, 'taskId');
  if (taskId) {
    const task = await readTask(store, taskId);
    if (!task) throw notFound('Task');
    return { ...routeFromTask(task), by: 'task' };
  }
  const message = textField(body.message, 'message', { max: WORK_LIMITS.attemptText, authors: ['learner'], defaultAuthor: 'learner' });
  const handle = ctx.getAi?.() ?? null;
  if (!message || !handle?.ai || !handle.models?.light) return { route: null, options: [...SUGGEST_ROUTES], by: 'none' };
  const answer = await askRoute({
    ai: handle.ai, model: handle.models.light, message: message.value, ceiling: ctx.aiCeiling, log: ctx.log ?? console,
  });
  if (answer.ok) {
    await saveAiTurn(store, {
      feature: ROUTE_FEATURE, role: 'light', model: answer.model, latencyMs: answer.ms,
      success: answer.route !== null, wellbeingLevel: answer.wellbeingLevel,
    }, { now: ctx.now ?? new Date() });
  }
  const route = SUGGEST_ROUTES.includes(answer.route) ? answer.route : null;
  const out = { route, options: routeOptions(route, SUGGEST_ROUTES), by: route ? 'light' : 'none' };
  // Above level 1 the conversation model writes the reply (blueprint §7.10): the screen sends his
  // message straight on, and that reply is the one rated, so the owner is alerted once.
  return isDisclosure(answer.wellbeingLevel) ? { ...out, sendNow: true } : out;
}
