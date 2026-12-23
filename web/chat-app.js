// The learner page (A-013, chat first; WP-131b to WP-134a): sign-in, a clean new chat (greeting,
// small chips, the message box with its "+" menu and help chip), the side menu of chats, tasks and
// topics, the tutor's status as a dot, task and topic pages with the task panel, and the Notebook,
// Photos & files and Settings pages from the menu's foot. WP-134a retired the classic screens.
import { config } from "./config.js";
import {
  checkNewPass, clearPass, loadPass, loginUrl, readFragment, savePass, signInMessage, usableStorage, workerRequest,
} from "./shared/auth.js";
import { WAKE_MESSAGES, createWaker, tutorPanel } from "./shared/wake.js";
import { createApi } from "./shared/api.js";
import { createAccessibility } from "./shared/accessibility.js";
import { SETTINGS_TEXT } from "./shared/settings.js";
import { createSettingsPage, settingsFolds } from "./settings.js";
import { createWeekSetup } from "./week-setup.js";
import { createWeekPage } from "./week.js";
import { PLAN_TEXT, startOf } from "./shared/planner.js";
import { AVAILABILITY_TEXT } from "./shared/availability.js";
import { createQuizPage } from "./quiz.js";
import { createExamPage } from "./exam.js";
import { createFlashcardsPage } from "./flashcards.js";
import {
  HELPLINES, ROUTE_LABELS, TALK_MESSAGES, checkMessage, learnerLine, routeForStage, showsCare,
  talkErrorMessage, turnFromReply, turnsFromServer, PLAN_ADD_TEXT,
} from "./shared/conversation.js";
import { MENU_TEXT, BACK_TO, cleanMenu, dueLabel, focusLists, statusOf, whenLabel, taskGroups, todayCards, menuLists, DONE_STAGES } from "./shared/menu.js";
import { createSideMenu, make } from "./side-menu.js";
import { STAGE_LABELS } from "./shared/upcoming.js";
import { createChatCards, CARD_TEXT } from "./chat-cards.js";
import { createSourceCards } from "./chat-sources.js";
import { createTaskPanel } from "./task-panel.js";
import { LEARN_TEXT, learnStart, questionCard, markLine } from "./learn-parts.js";
import { UNITS_TEXT, createUnitsPage, incompleteSubjects } from "./units.js";
import { createDeleter } from "./delete.js";
import { createTopicNotes, TOPIC_TEXT } from "./chat-topic.js";
import { createCaptureScreen, resizeImage, joinImages } from "./capture.js";
import { SHARE_TEXT, takeShared, clearShared } from "./shared/share.js";
import { createNotebook } from "./notebook.js";
import { createProjectPage, projectCard, PROJECT_STAGE_NAMES } from "./project.js";
import { renderGraphs } from "./graph.js";
import { createChatPictures } from "./chat-pictures.js";

const ROLE = "learner";
const READY_STATES = new Set(["ready", "readyNoAi"]);
// wake results that offer Try again (as the classic page did)
const RETRY_STATES = new Set(["timeout", "worker", "wakeFailed", "notConfigured"]);
// WP-134a: the classic page kept a saved view and an edit queue in this IndexedDB database on own
// devices; the chat page doesn't use it, so it is deleted on sign-out
export const OLD_DEVICE_DB = "edu-support.learner";
// Help types as the chip names them (A-013 §6); Learn something isn't one of the work routes.
// WP-150 (A-027, owner's choice C1): Learn and Revise chats are labelled by how they started
export const HELP_LABELS = Object.freeze({ ...ROUTE_LABELS, learn: "Learn", revise: "Revise" });
export const CHAT_TEXT = Object.freeze({
  helpAuto: "Help: automatic",
  placeholderNew: "Ask anything…",
  placeholderLearn: "Type a topic or a question…",
  placeholderReply: "Reply…",
  placeholderTask: "Start a chat about this task…",
  waiting: "The tutor is still waking up. Your words are still here: send again in a moment.",
  // owner's request (3 Dec 2026): the light says when the tutor has gone to sleep, and tapping it wakes it
  resting: "The tutor is resting. Tap the status at the top to wake it. Nothing you've done is lost.",
  notReadyChat: "This chat opens once the tutor is ready.",
  rename: "Rename this chat",
  renamed: "Chat renamed.",
  settingsHeading: "Settings",
  settingsText: SETTINGS_TEXT.intro,
  sharedNote: "You're on a shared computer. Nothing is saved here, and you'll be signed out after 4 hours or when you close this tab.",
  takingYou: "Taking you to GitHub…",
  chatsAbout: (n) => `Chats about this task (${n})`,
  topicChats: (n) => `Chats (${n})`,
  topicTasks: (n) => `Tasks (${n})`,
  noChatsYet: "No chats yet. Write below to start one.",
  // WP-132a: the "+" menu
  pasteChip: "Adding a task",
  placeholderPaste: "Paste or type the task here: the whole thing, with any instructions…",
  deleteChat: "Delete this chat",
  deleteTask: "Delete this task",
  moreHeading: "More",
  // WP-159 (A-039 §2): Today, the Tasks page and Your topics on Learn and revise
  addTaskTitle: "Add a task",
  dueNext: "Due next",
  carryOn: "Carry on",
  nothingDue: "Nothing due. Add a task from the Tasks page, or ask anything below.",
  tasksHeading: "Your tasks",
  addTask: "+ Add a task",
  noTasks: "No tasks yet.",
  doneTasks: (n) => `Done (${n})`,
  yourTopics: "Your topics",
  otherTopics: "Other topics",
  sourceNeedsTask: "A source belongs to a task. Open the task (or add one with Paste a task) first.",
  draftNeedsTask: "A draft belongs to a task. Open the task (or add one with Paste a task) first.",
  placeholderKind: (label) => `Start a new chat: ${label}…`,
  you: "You",
  tutor: "Tutor",
});

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

export function initChat({ doc = document, win = window } = {}) {
  const byId = (id) => doc.getElementById(id);
  const els = {
    shell: byId("shell"), side: byId("side"), scrim: byId("scrim"), menuOpen: byId("menu-open"), title: byId("top-title"),
    taskChip: byId("task-chip"), dot: byId("tutor-dot"), tutorCheck: byId("tutor-check"), view: byId("view"), composer: byId("composer"), message: byId("message"),
    send: byId("send"), typeChip: byId("type-chip"), note: byId("composer-note"), signIn: byId("sign-in-screen"), signInForm: byId("sign-in-form"), signInShared: byId("shared-computer"),
    signInStatus: byId("sign-in-status"), signInHeading: byId("sign-in-heading"), wakeRetry: byId("wake-retry"),
    notebookPage: byId("notebook-page"), filesPage: byId("files-page"),
    dialog: byId("sign-out-dialog"), dialogCancel: byId("sign-out-cancel"), dialogConfirm: byId("sign-out-confirm"),
    helpMenu: byId("help-menu"),
    taskSide: byId("task-side"), taskSideClose: byId("task-side-close"), taskSidePage: byId("task-side-page"), taskSideBody: byId("task-side-body"),
    panel: byId("task-panel"),
    plus: byId("plus"), plusMenu: byId("plus-menu"), cameraInput: byId("camera-input"), galleryInput: byId("gallery-input"),
    fileInput: byId("file-input"), pasteExtra: byId("paste-extra"), pasteDue: byId("paste-due"), pasteCancel: byId("paste-cancel"),
    topBack: byId("top-back"), tabbar: byId("tabbar"),
  };
  if (Object.values(els).some((el) => !el)) return null;

  const local = usableStorage(() => win.localStorage);
  const session = usableStorage(() => win.sessionStorage);
  let token = null;
  let backendUrl = null;
  let ready = false;
  let waker = null;
  let menuData = cleanMenu(null);
  let view = { kind: "new", home: true }; // WP-159: Today is home
  let conv = null; // { id, route, taskId, name, turns, loaded }
  let pendingRoute = null;
  // WP-119b (A-023 §2, §4): the Learn start card's choices, and what he is typing in each question card (memory only)
  // WP-160: plus unit (null = the whole subject) and autoSubject (the remembered subject has been tried)
  let learn = { topic: null, mode: null, blurt: false, subject: null, topics: null, loading: false };
  const qForms = new Map();
  let busy = false;
  let renaming = false;
  let pasteMode = false;
  let taskPage = null; // WP-133: { id, col, head } for the open task page
  let taskSubject = null; // WP-159: the Tasks page's subject filter (null: All)
  let doneOpen = false; // WP-159: whether the Tasks page's Done fold is open
  let sharedComputer = false; // WP-132a: the message box takes a task to add

  const api = createApi({ getBackendUrl: () => backendUrl, getToken: () => token });
  // WP-120: Settings' Your subjects and units (keeps its own element and state); made after the api it uses
  // WP-122 (§32.2): one confirmation for every Delete; parts of the page ask for it with an "app:delete" event
  const deleter = createDeleter({ api, doc, onDeleted: (d) => afterDelete(d), failed: pageFailed });
  doc.addEventListener("app:delete", (e) => deleter?.ask(e.detail));
  // WP-151 (A-027 §4): the quiz screen; quizInfo says which topics and subjects have bank questions
  let quizInfo; // undefined until asked, null while asking
  const quizPage = createQuizPage({
    api, doc, failed: pageFailed,
    // after a quiz, weak spots may have changed, so the options are asked for again
    onRevise: (t) => { quizInfo = undefined; openLearnOn(t, "revise"); },
    onAgain: (scope, id) => beginQuiz(scope, id),
    onExit: () => { quizInfo = undefined; goLearn(); },
  });
  // WP-152 (A-029): the exam-question screen, for one topic's questions
  const examPage = createExamPage({
    api, doc, failed: pageFailed,
    onExit: () => { quizInfo = undefined; goLearn(); },
  });
  // WP-154 (A-032): the flashcards screen, for one topic (or a card from a note with no topic)
  const flashPage = createFlashcardsPage({
    api, doc, failed: pageFailed,
    onExit: () => { quizInfo = undefined; goLearn(); },
  });
  const unitsPage = createUnitsPage({ api, doc, onSaved: () => { loadMenu(); learn.incomplete = undefined; }, failed: pageFailed });
  const accessibility = createAccessibility({ workerUrl: config.workerUrl, root: doc.documentElement, local });
  // WP-121: Settings' Accessibility, How the tutor presents things, and What the app knows about you
  const settingsPage = createSettingsPage({ api, doc, onAccessibility: (a) => accessibility.use(a), failed: pageFailed });
  // Simon's request (1 Dec 2026): each Settings section folds, so the page opens as a short list
  // WP-168 (A-044 §9): When you study, its own fold in Settings
  const weekSetup = createWeekSetup({ api, doc, resizeImage, failed: pageFailed });
  // WP-170 (A-044 §4, §8): My week, and Today's sessions
  const weekPage = createWeekPage({
    api, doc, failed: pageFailed, subjects: () => menuData.subjects,
    // the page's width in its own text size, so larger text gets the list rather than thin columns
    room: () => (els.view.clientWidth || 0) / (parseFloat(win.getComputedStyle?.(els.view)?.fontSize) || 16),
    onStart: (s) => startPlanned(s),
    onTask: (id) => openItem("task", id),
    onSetUp: () => openWeekSetup(),
    onChange: () => { if (placeOf() === "today" && !pasteMode) render(); },
  });
  const folds = settingsFolds(doc, settingsPage, unitsPage.element, UNITS_TEXT.heading, weekSetup.element, AVAILABILITY_TEXT.heading);
  const phone = () => win.matchMedia?.("(max-width: 719px)").matches === true;
  const cards = createChatCards({
    doc, api, workerUrl: config.workerUrl, getToken: () => token, isReady: () => ready, resizeImage,
    onChange: () => render(), onAdded: (task) => taskAdded(task),
    // WP-117b: the task panel's drafts list shows the new feedback too
    onReviewed: (taskId) => { if (panelTask === taskId) panel?.refreshDrafts?.(); loadMenu(); },
  });
  // WP-153j (A-038): library photos under a reply
  const pictures = createChatPictures({ doc, api, onChange: () => render() });
  const sources = createSourceCards({
    doc, api, isReady: () => ready, onChange: () => render(), onSignedOut: () => signedOut(), onUnreachable: () => wakeAgain(),
    onSaved: () => { loadMenu(); if (panelTask) panel?.refresh(); },
    // WP-133: Attach a copy, on a chat about a task, opens the task panel at that source's attach box
    canAttach: () => Boolean(panel?.canAttach && view.kind === "chat" && conv?.taskId),
    onAttach: (card, sourceId) => openSide({ attachSource: sourceId }),
  });
  // WP-133 (A-013 §5): the classic page's task panel (stage, question, sources with Attach a copy,
  // notes, plan), shown on the task page and beside a chat about a task
  const panel = createTaskPanel({
    api, doc, onSignedOut: () => signedOut(), onUnreachable: () => wakeAgain(),
    attach: { workerUrl: config.workerUrl, getToken: () => token, resizeImage }, onTaskChanged: () => { quizInfo = undefined; loadMenu(); },
    onAddDraft: (taskId) => startDraft(taskId),
  });
  let panelTask = null;
  let sideOpen = false;
  const topicNotes = createTopicNotes({
    doc, api, isReady: () => ready, onChange: () => render(), onSignedOut: () => signedOut(), onUnreachable: () => wakeAgain(),
    taskTitle: (id) => menuData.tasks.find((t) => t.id === id)?.title ?? null,
  });
  // WP-134a: the classic page's notebook and "Your photos and files", as pages from the menu's foot
  const notebook = createNotebook({
    api, workerUrl: config.workerUrl, doc, onSignedOut: (reason) => signedOut(reason), onUnreachable: () => wakeAgain(),
    getTasks: () => menuData.tasks.map((t) => ({ taskId: t.id, title: t.title })),
    // WP-154: Make a flashcard on a note opens Add a card with the note's text on the back
    onMakeCard: ({ noteId, topicId, back }) => beginFlashcards(topicId ? { id: topicId, title: "" } : null, { add: { back, noteId } }),
  });
  const capture = createCaptureScreen({
    workerUrl: config.workerUrl, doc, onSignedOut: (reason) => signedOut(reason),
    // a read brief opens Check the details as a card in a new chat
    onCheck: (uploadId) => { newChat(); cards.addUpload(uploadId); },
  });

  const side = createSideMenu({
    doc,
    root: els.side,
    onOpen: (kind, id) => openItem(kind, id),
    onNewChat: () => newChat(),
    onPlace: (p) => goPlace(p),
    onFoot: (kind) => (kind === "sign-out" ? askSignOut() : kind === "week" ? openWeek() : show({ kind })),
    // WP-122 (owner's choice C2): chats and tasks can be deleted from the menu; the dialog asks first
    onDelete: (kind, id, title, opener) => deleter?.ask({ type: kind, id, name: title, opener }),
  });

  // ---------- drawer (phone) ----------
  function openDrawer() {
    els.side.classList.add("open");
    els.scrim.hidden = false;
    els.menuOpen.setAttribute("aria-expanded", "true");
    els.side.querySelector(".menu-new")?.focus();
  }
  function closeDrawer() {
    if (!els.side.classList.contains("open")) return;
    els.side.classList.remove("open");
    els.scrim.hidden = true;
    els.menuOpen.setAttribute("aria-expanded", "false");
    doc.getElementById("rail-menu")?.setAttribute("aria-expanded", "false");
  }
  els.menuOpen.addEventListener("click", openDrawer);
  // WP-161: on a laptop with the task panel open, ☰ is on the menu strip
  const drawerOpener = () => (els.shell.classList.contains("panel-open") && doc.getElementById("rail-menu")?.offsetParent ? doc.getElementById("rail-menu") : els.menuOpen);
  els.scrim.addEventListener("click", () => { closeDrawer(); drawerOpener().focus(); });
  doc.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && els.side.classList.contains("open")) { closeDrawer(); drawerOpener().focus(); }
  });

  // ---------- more room on a phone (live check, 29 Nov) ----------
  // The top bar slides away while he scrolls down the chat and comes back as soon as he scrolls up;
  // while he fills in a card, the message box steps aside so the card has the screen.
  // Live check fix: showing or hiding the bar changes the chat's height, which makes the browser move
  // the scroll position, which looked like a scroll the other way: the bar flickered. So the app's own
  // jumps don't count, the knock-on scroll after a change is ignored, and the bar only hides when
  // there is plenty to scroll through.
  const mainEl = els.view.parentElement;
  const SETTLE_MS = 400;
  let lastY = 0;
  let settleUntil = 0;
  function setTopAway(away) {
    if (mainEl.classList.contains("top-away") === away) return;
    mainEl.classList.toggle("top-away", away);
    settleUntil = Date.now() + SETTLE_MS;
  }
  /** The app's own scrolling (to the newest message, or the top): never counts as his. */
  function jumpTo(y) {
    settleUntil = Date.now() + SETTLE_MS;
    els.view.scrollTop = y;
    lastY = els.view.scrollTop;
  }
  els.view.addEventListener("scroll", () => {
    const y = els.view.scrollTop;
    const dy = y - lastY;
    lastY = y;
    if (Date.now() < settleUntil) return;
    // WP-160b: while he types, scrolling up brings the bottom bar back; scrolling down puts it away
    if (els.shell.classList.contains("typing")) {
      const peek = dy < -12 ? true : dy > 12 ? false : null;
      // the bar changes the page's height: its knock-on scroll doesn't count (as for the top bar)
      if (peek !== null && els.shell.classList.contains("bar-peek") !== peek) { els.shell.classList.toggle("bar-peek", peek); settleUntil = Date.now() + SETTLE_MS; }
    }
    const room = els.view.scrollHeight - els.view.clientHeight;
    if (y < 24 || dy < -6) setTopAway(false);
    else if (dy > 6 && y > 64 && room > 240) setTopAway(true);
  }, { passive: true });
  // Nothing may move while he taps: the box stays aside while focus is anywhere in the card (its
  // buttons too), and comes back once he leaves it or the card is finished (found in testing).
  const isField = (el) => Boolean(el?.closest?.(".chat-card") && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const inCard = (el) => Boolean(el?.closest?.(".chat-card, .task-panel"));
  els.view.addEventListener("focusin", (e) => {
    if (isField(e.target)) mainEl.classList.add("editing-card");
  });
  els.view.addEventListener("focusout", (e) => {
    if (!inCard(e.relatedTarget)) mainEl.classList.remove("editing-card");
  });
  win.addEventListener?.("resize", () => { renderTop(); if (view.kind === "week") weekPage.resized(); });
  // WP-160b (owner's request): on a phone the bottom bar steps aside while he types (with the keyboard
  // up it took as much room as the box he was typing in); scrolling up brings it back (above). Only
  // while the keyboard is really up: a box can have focus without it (the page focuses the message box).
  const typingField = (el) => el?.tagName === "TEXTAREA" || (el?.tagName === "INPUT" && !/^(checkbox|radio|button|submit|file|range|color)$/.test(el.type ?? ""));
  let tallest = { width: 0, height: 0 };
  function keyboardUp() {
    const w = win.innerWidth ?? 0;
    const h = win.visualViewport?.height ?? win.innerHeight ?? 0;
    if (w !== tallest.width) tallest = { width: w, height: 0 }; // turned round: measure again
    tallest.height = Math.max(tallest.height, win.innerHeight ?? 0, h);
    return h > 0 && h < tallest.height * 0.75;
  }
  function checkTyping() {
    const on = phone() && typingField(doc.activeElement) && keyboardUp();
    els.shell.classList.toggle("typing", on);
    if (!on) els.shell.classList.remove("bar-peek");
  }
  doc.addEventListener?.("focusin", () => setTimeout(checkTyping, 0));
  doc.addEventListener?.("focusout", () => setTimeout(checkTyping, 0));
  win.visualViewport?.addEventListener?.("resize", checkTyping);
  win.addEventListener?.("resize", checkTyping);

  // ---------- status ----------
  function setStatus(panel) {
    els.dot.dataset.tutor = panel;
    const s = statusOf(panel);
    setText(els.dot.querySelector(".dot-word"), s.word);
    els.dot.setAttribute("aria-label", `Tutor: ${s.word}`);
    els.tutorCheck?.setAttribute("aria-label", `Tutor: ${s.word}. Tap to check the tutor`);
  }

  // ---------- the menu's data ----------
  // WP-162b (A-040 §1): the project page, and the cards that open it from the Tasks page
  let projects = [];
  let snapProjects = [];
  const projectPage = createProjectPage({
    doc, api,
    isReady: () => ready,
    snapshotFor: (id) => snapProjects.find((x) => x.qualificationId === id) ?? null,
    labelFor: (id) => subjectName(id),
    failed: (r) => talkErrorMessage(r).message,
    onOpenTask: (id) => openItem("task", id),
    onSignedOut: () => signedOut(),
    onChange: () => loadMenu(),
    rerender: () => { if (view.kind === "project") render(); },
  });

  async function loadMenu() {
    if (!token) return;
    if (ready) {
      const r = await api.getMenu();
      if (r.kind === "auth") return signedOut();
      if (r.kind === "ok") {
        menuData = cleanMenu(r.body);
        side.setMenu(menuData);
        // WP-162b: the Tasks page's project cards
        const p = await api.call("api/projects");
        projects = p.kind === "ok" && Array.isArray(p.body?.projects) ? p.body.projects : [];
        if (view.kind === "week" || placeOf() === "today") weekPage.load();
        render();
        return;
      }
    }
    // the tutor is resting: the snapshot's copy, view-only (A-013 §2)
    const r = await workerRequest({ workerUrl: config.workerUrl, path: "snapshot", token });
    if (r.kind === "auth") return signedOut();
    if (r.kind === "ok") {
      menuData = cleanMenu(r.body);
      side.setMenu(menuData);
      // WP-162b: the snapshot's copy of each project: stage and log dates, never text
      const snap = r.body?.projects ?? r.body?.learner?.projects;
      snapProjects = Array.isArray(snap) ? snap : [];
      projects = snapProjects.map((x) => ({ id: x.qualificationId, stage: x.stage, lastDate: (x.log ?? []).map((e) => e.date).filter(Boolean).sort().at(-1) ?? null }));
      weekPage.useSnapshot(r.body?.plan ?? r.body?.learner?.plan ?? null);
      render();
    }
  }

  // ---------- navigation ----------
  function show(next) {
    const moved = next.kind !== view.kind || next.id !== view.id || Boolean(next.home) !== Boolean(view.home);
    if (next.kind !== view.kind || next.id !== view.id) { cards.clear(); sources.clear(); pasteMode = false; closeSide(); }
    // WP-122: a delete's notice clears when he moves on
    const notice = doc.getElementById("app-notice");
    if (notice && !notice.hidden) { notice.hidden = true; notice.textContent = ""; }
    view = next;
    if (next.kind === "task") panelFor(next.id);
    if (next.kind === "topic") topicNotes.load(next.id);
    if (next.kind === "notebook") notebook?.show();
    if (next.kind === "settings") { settingsPage.load(); unitsPage.load(); weekSetup.load(); }
    if (next.kind === "quiz") quizPage.load(next.id);
    if (moved && (next.kind === "week" || next.home)) { weekPage.say(""); weekPage.load(); }
    renaming = false;
    setText(els.note, "");
    side.setCurrent(next.kind === "chat" || next.kind === "task" || next.kind === "topic" ? next : null);
    if (moved) remember();
    closeDrawer();
    render();
    jumpTo(next.kind === "chat" ? els.view.scrollHeight : 0);
    // WP-134a: on a page, start at its heading (keyboard and screen reader users hear where they are)
    if (!["new", "chat"].includes(next.kind)) els.view.querySelector("h1")?.focus?.({ preventScroll: true });
  }

  function newChat({ home = false } = {}) {
    conv = null;
    pendingRoute = null;
    learn = { topic: null, mode: null, blurt: false, subject: null, topics: null, loading: false };
    show({ kind: "new", home });
    if (!home || !phone()) els.message.focus();
  }

  // ---------- WP-159 (A-039 §2): the four places, the back arrow and the phone's back gesture ----------
  function goLearn() {
    newChat();
    pendingRoute = "learn";
    render();
  }
  function goPlace(p) {
    if (p === "today") newChat({ home: true });
    else if (p === "learn") goLearn();
    else show({ kind: p });
  }
  /** Which of the four places is open, or null for anything below them. */
  function placeOf() {
    if (view.kind === "tasks" || view.kind === "notebook") return view.kind;
    if (view.kind !== "new") return null;
    if (pendingRoute === "learn") return "learn";
    return view.home ? "today" : null;
  }
  // Each page he moves to is one step in the browser's history (owner's choice 1A, 15 Dec 2026), so
  // the phone's back gesture goes back one page inside the app instead of leaving it. trail[i] is what
  // step i showed, kept up to date as the page changes; quizzes, exams and flashcards come back as
  // Learn and revise.
  const trail = [];
  let step = 0;
  let restoring = false;
  const snap = () => ({ kind: view.kind, id: view.id ?? null, home: Boolean(view.home), route: pendingRoute, topic: learn.topic, mode: learn.mode, subject: learn.subject, unit: learn.unit ?? null });
  function remember() {
    if (restoring) return;
    step = trail.length ? step + 1 : 0;
    trail.length = step;
    trail.push(snap());
    if (step === 0) win.history?.replaceState?.({ appStep: 0 }, "");
    else win.history?.pushState?.({ appStep: step }, "");
  }
  function restore(at) {
    const t = trail[at];
    if (!t) return;
    restoring = true;
    step = at;
    try {
      if (t.kind === "chat") openChat(t.id);
      else if (t.kind === "task" || t.kind === "topic" || t.kind === "project") openItem(t.kind, t.id);
      else if (t.kind === "new" || ["quiz", "exam", "flashcards"].includes(t.kind)) {
        newChat({ home: t.kind === "new" && t.home });
        if (t.route === "learn" || t.kind !== "new") { pendingRoute = "learn"; learn = { ...learn, topic: t.topic, mode: t.mode, subject: t.subject ?? null, unit: t.unit ?? null, autoSubject: true }; }
        else pendingRoute = t.route;
        render();
      } else show({ kind: t.kind });
    } finally {
      restoring = false;
    }
  }
  win.addEventListener?.("popstate", (e) => {
    const at = e.state?.appStep ?? 0;
    if (!Number.isInteger(at) || at === step) return;
    closeDrawer();
    restore(at);
  });
  function goBack() {
    if (step > 0) { win.history?.back?.(); return; }
    goPlace(BACK_TO[view.kind] ?? "today");
  }
  els.topBack?.addEventListener("click", () => goBack());
  els.tabbar?.addEventListener("click", (e) => {
    const p = e.target?.closest?.("[data-place]")?.dataset?.place;
    if (p) goPlace(p);
  });
  function renderPlaces() {
    const p = placeOf();
    if (side.state().place !== p) side.setPlace(p);
    if (els.tabbar) {
      els.tabbar.hidden = !p;
      for (const b of els.tabbar.querySelectorAll?.("[data-place]") ?? []) {
        if (b.dataset.place === p) b.setAttribute("aria-current", "page");
        else b.removeAttribute("aria-current");
      }
    }
    els.shell.classList.toggle("at-place", Boolean(p));
    if (els.topBack) els.topBack.hidden = Boolean(p);
    if (trail[step]) trail[step] = snap();
  }

  function openItem(kind, id) {
    if (kind === "chat") return openChat(id);
    conv = null;
    show({ kind, id });
    if (kind === "project") projectPage.open(id);
    return undefined;
  }

  async function openChat(id) {
    const known = menuData.chats.find((c) => c.id === id);
    conv = { id, route: known?.route ?? null, taskId: known?.taskId ?? null, name: known?.name ?? null, turns: [], loaded: false };
    show({ kind: "chat", id });
    if (!ready) return;
    const r = await api.openConversation(id);
    if (conv?.id !== id) return;
    if (r.kind === "auth") return signedOut();
    if (r.kind !== "ok" || !r.body?.conversation) {
      setText(els.note, talkErrorMessage(r).message);
      return;
    }
    const c = r.body.conversation;
    conv = { id, route: c.route, taskId: c.taskId ?? null, name: c.name ?? known?.name ?? null, turns: turnsFromServer(c), loaded: true };
    render();
    jumpTo(els.view.scrollHeight);
  }

  // ---------- header ----------
  function chatTitle() {
    const known = menuData.chats.find((c) => c.id === conv?.id);
    if (known?.name) return known.name;
    // a task chat not yet in the menu (no reply yet) is named as the server will name it
    const task = conv?.taskId ? menuData.tasks.find((t) => t.id === conv.taskId) : null;
    if (task) return `${task.title} – ${conv.route ?? "chat"}`;
    return conv?.name ?? "Chat";
  }

  function renderTop() {
    els.taskChip.hidden = true;
    if (view.kind === "chat" && conv) {
      const known = menuData.chats.find((c) => c.id === conv.id);
      const renamable = known ? known.renamable : !conv.taskId;
      if (renaming) {
        const input = make(doc, "input", { attrs: { type: "text", maxlength: "60", "aria-label": CHAT_TEXT.rename } });
        input.value = chatTitle();
        let done = false;
        const finish = async (save) => {
          if (done) return;
          done = true;
          renaming = false;
          const name = input.value.replace(/\s+/g, " ").trim();
          if (save && name && name !== chatTitle() && ready) {
            const r = await api.renameChat(conv.id, name);
            if (r.kind === "ok") { conv.name = name; setText(els.note, ""); await loadMenu(); }
            else setText(els.note, talkErrorMessage(r).message);
          }
          render();
        };
        input.addEventListener("keydown", (e) => { if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
        input.addEventListener("blur", () => finish(true));
        els.title.replaceChildren(input);
        win.setTimeout(() => input.focus(), 0);
      } else {
        const parts = [make(doc, "span", { text: chatTitle() })];
        if (renamable && ready) {
          const pen = make(doc, "button", { className: "icon-button", text: "✎", attrs: { type: "button", "aria-label": CHAT_TEXT.rename } });
          pen.addEventListener("click", () => { renaming = true; renderTop(); });
          parts.push(pen);
        }
        els.title.replaceChildren(...parts);
      }
      const task = conv.taskId ? menuData.tasks.find((t) => t.id === conv.taskId) : null;
      if (task) {
        els.taskChip.hidden = false;
        // on a phone the chat's name already says which task: the button just says "Task" (live check)
        setText(els.taskChip, phone() ? MENU_TEXT.task : task.title);
        els.taskChip.setAttribute("aria-label", `The task: ${task.title}`);
      }
    } else {
      // WP-158: every page has a title; a new chat on the Learn and revise card says so
      const newTitle = pendingRoute === "learn" ? MENU_TEXT.chipLearn : pasteMode ? CHAT_TEXT.addTaskTitle : view.home ? MENU_TEXT.today : MENU_TEXT.newChat;
      const titles = { new: newTitle, tasks: MENU_TEXT.tasksPlace, task: MENU_TEXT.task, project: "Project", topic: "Topic", notebook: MENU_TEXT.notebook, files: MENU_TEXT.files, settings: MENU_TEXT.settings, week: MENU_TEXT.week, quiz: "Quiz", exam: "Exam question", flashcards: "Flashcards" };
      els.title.replaceChildren(make(doc, "span", { text: titles[view.kind] ?? "" }));
    }
  }
  els.taskChip.addEventListener("click", () => (sideOpen ? closeSide({ focus: true }) : openSide()));

  // ---------- the task panel (WP-133, A-013 §5) ----------
  function taskItem(taskId) {
    const t = menuData.tasks.find((x) => x.id === taskId);
    return { taskId, title: t?.title ?? "", subject: t?.subject ?? null, deadline: t?.deadline ?? null, stage: t?.stage ?? null };
  }
  function panelFor(taskId, { openPlan = false } = {}) {
    if (!panel) return;
    if (panelTask !== taskId) { panelTask = taskId; panel.show(taskItem(taskId), { openPlan }); } else if (openPlan) panel.openPlan();
  }
  function placePanel(where) {
    if (els.panel.parentElement !== where) where.append(els.panel);
  }
  function openSide({ attachSource = null } = {}) {
    if (!panel || view.kind !== "chat" || !conv?.taskId) return;
    panelFor(conv.taskId, { openPlan: conv.route === "plan" && !attachSource });
    placePanel(els.taskSideBody);
    // WP-161 (1A): Plan my answer opens on Plan, attaching a source on Sources, otherwise on Task
    setPanelTab(attachSource ? "sources" : conv.route === "plan" ? "plan" : "task");
    sideOpen = true;
    els.taskSide.hidden = false;
    els.shell.classList.add("panel-open");
    els.taskChip.setAttribute("aria-expanded", "true");
    if (attachSource) panel.openAttach(attachSource);
    else doc.getElementById("task-panel-title")?.focus();
  }
  function closeSide({ focus = false } = {}) {
    if (!sideOpen) return;
    sideOpen = false;
    closeDrawer();
    els.taskSide.hidden = true;
    els.shell.classList.remove("panel-open");
    els.taskChip.setAttribute("aria-expanded", "false");
    if (focus) els.taskChip.focus();
  }
  els.taskSideClose.addEventListener("click", () => closeSide({ focus: true }));

  // ---------- WP-161 (A-039 §4; owner's choices 1A, 2A, 3A, 4A): the task panel on a laptop ----------
  const panelX = byId("task-side-x");
  const panelTabs = byId("panel-tabs");
  const handle = byId("panel-handle");
  const rail = byId("rail");
  const railMenu = byId("rail-menu");
  panelX?.addEventListener("click", () => closeSide({ focus: true }));
  // which tab each of the panel's parts belongs to
  const PANEL_TABS = Object.freeze({
    task: ["task-panel-title", "task-panel-meta", "task-panel-due", "task-panel-due-change", "task-panel-question", "task-panel-stage", "task-panel-details", "task-panel-mock"],
    plan: ["task-panel-plan", "task-panel-drafts"],
    sources: ["task-panel-sources", "task-panel-earlier"],
    notes: ["task-panel-notes"],
  });
  for (const [tab, ids] of Object.entries(PANEL_TABS)) for (const id of ids) byId(id)?.setAttribute("data-tab", tab);
  /** 1A: Task, Plan, Sources or Notes. The parts on that tab open, so each has the panel's full height. */
  function setPanelTab(tab) {
    if (!panelTabs) return;
    els.taskSide.dataset.tab = tab;
    for (const b of panelTabs.querySelectorAll?.("[role=tab]") ?? []) {
      const on = b.dataset.tab === tab;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      if (on) els.taskSideBody.setAttribute("aria-labelledby", b.id);
    }
    if (tab !== "task") for (const d of els.panel.querySelectorAll?.(`details[data-tab="${tab}"]`) ?? []) d.open = true;
    els.taskSideBody.scrollTop = 0;
  }
  panelTabs?.addEventListener("click", (e) => {
    const b = e.target?.closest?.("[role=tab]");
    if (b) { setPanelTab(b.dataset.tab); b.focus(); }
  });
  // the usual keys for tabs: left and right arrows, Home and End
  panelTabs?.addEventListener("keydown", (e) => {
    const tabs = [...(panelTabs.querySelectorAll?.("[role=tab]") ?? [])];
    const at = tabs.findIndex((b) => b.getAttribute("aria-selected") === "true");
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const b = tabs[(to + tabs.length) % tabs.length];
    setPanelTab(b.dataset.tab);
    b.focus();
  });
  /** 3A: the panel's share of the space beside the menu strip, 30% to 70%, remembered on this device. */
  const SHARE_KEY = "edu-support.panel.share";
  const SHARE = Object.freeze({ min: 30, max: 70, start: 50, step: 5 });
  let share = SHARE.start;
  try { const n = Number(local.getItem(SHARE_KEY)); if (n >= SHARE.min && n <= SHARE.max) share = n; } catch { /* the start value */ }
  function setShare(n, { save = true } = {}) {
    share = Math.round(Math.min(SHARE.max, Math.max(SHARE.min, n)));
    els.shell.style?.setProperty?.("--chat-share", `${100 - share}fr`);
    els.shell.style?.setProperty?.("--panel-share", `${share}fr`);
    handle?.setAttribute("aria-valuenow", String(share));
    handle?.setAttribute("aria-valuetext", `Task panel ${share}%`);
    if (save) { try { local.setItem(SHARE_KEY, String(share)); } catch { /* memory only */ } }
  }
  setShare(share, { save: false });
  if (handle) {
    let dragging = false;
    const shareAt = (x) => {
      const main = els.shell.querySelector?.(".main")?.getBoundingClientRect?.();
      const box = els.shell.getBoundingClientRect?.();
      if (!main || !box || box.right <= main.left) return share;
      return ((box.right - x) / (box.right - main.left)) * 100;
    };
    handle.addEventListener("pointerdown", (e) => {
      dragging = true;
      handle.setPointerCapture?.(e.pointerId);
      els.shell.classList.add("resizing");
      e.preventDefault?.();
    });
    handle.addEventListener("pointermove", (e) => { if (dragging) setShare(shareAt(e.clientX), { save: false }); });
    const stop = () => { if (!dragging) return; dragging = false; els.shell.classList.remove("resizing"); setShare(share); };
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
    handle.addEventListener("dblclick", () => setShare(SHARE.start));
    // arrow keys: left gives the panel more room, right gives the chat more
    handle.addEventListener("keydown", (e) => {
      const to = { ArrowLeft: share + SHARE.step, ArrowRight: share - SHARE.step, Home: SHARE.max, End: SHARE.min, Enter: SHARE.start }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      setShare(to);
    });
  }
  /** 4A: the strip of places (the bottom bar's buttons, copied) and ☰, which opens the chats over it. */
  if (rail) {
    for (const b of els.tabbar.querySelectorAll?.("[data-place]") ?? []) {
      const c = b.cloneNode?.(true);
      if (!c) continue;
      c.className = "rail-place";
      rail.append(c);
    }
    rail.addEventListener("click", (e) => {
      const p = e.target?.closest?.("[data-place]")?.dataset?.place;
      if (p) goPlace(p);
    });
  }
  railMenu?.addEventListener("click", (e) => { e.stopPropagation?.(); openDrawer(); railMenu.setAttribute("aria-expanded", "true"); });
  els.taskSidePage.addEventListener("click", () => { if (conv?.taskId) openItem("task", conv.taskId); });
  els.taskSide.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); closeSide({ focus: true }); }
  });

  // ---------- main views ----------
  /** Turns and cards in the order they happened; a stable sort keeps equal times in place. */
  function timeline(turns, cardList) {
    return [...turns.map((turn, i) => ({ turn, at: turn.at ?? 0, i })), ...cardList.map((card, i) => ({ card, at: card.at ?? 0, i: turns.length + i }))]
      .sort((a, b) => a.at - b.at || a.i - b.i);
  }

  function careBox() {
    const box = make(doc, "div", { className: "care" });
    box.append(make(doc, "p", { className: "care-heading", text: TALK_MESSAGES.careHeading }));
    const list = make(doc, "ul");
    for (const line of HELPLINES) {
      const li = make(doc, "li");
      li.append(make(doc, "strong", { text: `${line.name}: ` }), make(doc, "a", { text: line.how, attrs: { href: line.href } }));
      list.append(li);
    }
    box.append(list);
    return box;
  }

  function messageItem(turn) {
    const li = make(doc, "li", { className: "message" });
    // his own words (with the invisible ladder, a request for help is his words too)
    const said = turn.learnerText ?? learnerLine(turn, conv?.route);
    if (said) {
      const you = make(doc, "div", { className: "message-you" });
      you.append(make(doc, "p", { text: said, attrs: { "aria-label": `${CHAT_TEXT.you}: ${said}` } }));
      li.append(you);
    }
    if (turn.pending) {
      li.append(make(doc, "p", { className: "thinking", text: TALK_MESSAGES.thinking }));
      return li;
    }
    const tutor = make(doc, "div", { className: "message-tutor", attrs: { id: `turn-${turn.id}`, tabindex: "-1" } });
    tutor.append(make(doc, "p", { className: "who", text: CHAT_TEXT.tutor }));
    const mark = markLine(turn.answered);
    if (mark) tutor.append(make(doc, "p", { className: `mark-line ${turn.answered.correct ? "mark-right" : "mark-not"}`, text: mark }));
    tutor.append(make(doc, "p", { className: "text", text: turn.reply ?? TALK_MESSAGES.noReply }));
    // WP-153 (A-033): graphs the page draws from the reply's figures
    const graphs = renderGraphs(doc, turn.graphs);
    if (graphs) tutor.append(graphs);
    const photos = pictures.render(turn);
    if (photos) tutor.append(photos);
    // WP-119b (A-023 §4): the question card this reply set
    if (turn.question) {
      const q = turn.question;
      const form = qForms.get(q.id) ?? { shownAt: Date.now() };
      if (!qForms.has(q.id)) qForms.set(q.id, form);
      tutor.append(questionCard(doc, q, {
        done: turn.questionAnswered === true, form, ready, busy,
        on: {
          change: (changes) => { Object.assign(form, changes, { message: "" }); if ("confidence" in changes) { render(); if (changes.confidence) doc.getElementById(`q-${q.id}-sure-${changes.confidence}`)?.focus?.(); } },
          submit: () => answerQuestion(turn),
        },
      }));
    }
    if (showsCare(turn)) tutor.append(careBox());
    // WP-132b: the sources as cards with Save and Summarise (Attach a copy is on the task page, WP-133)
    const sourceCards = sources.render(turn);
    if (sourceCards) tutor.append(sourceCards);
    // WP-147 (A-022 §5): "Add to [section]" with his own words from this message
    if (turn.planAdds?.length && conv?.taskId) tutor.append(planAddBox(turn));
    li.append(tutor);
    return li;
  }

  function planAddBox(turn) {
    const box = make(doc, "div", { className: "plan-adds" });
    box.append(make(doc, "p", { className: "hint", text: PLAN_ADD_TEXT.hint }));
    for (const a of turn.planAdds) {
      const item = make(doc, "div", { className: "plan-add-offer" });
      item.append(make(doc, "p", { text: `“${a.text}”` }));
      if (a.added) item.append(make(doc, "p", { className: "card-done", text: PLAN_ADD_TEXT.added(a.label) }));
      else {
        const b = make(doc, "button", { className: "secondary", text: a.busy ? PLAN_ADD_TEXT.adding : PLAN_ADD_TEXT.add(a.label), attrs: { type: "button", id: `add-${turn.id}-${a.index}` } });
        b.disabled = Boolean(a.busy) || !ready;
        b.addEventListener("click", () => addToPlan(turn, a));
        item.append(b);
      }
      if (a.message) item.append(make(doc, "p", { className: "card-error", text: a.message, attrs: { role: "alert" } }));
      box.append(item);
    }
    return box;
  }

  async function addToPlan(turn, a) {
    const taskId = conv?.taskId;
    if (!taskId || a.busy || a.added) return;
    a.busy = true; a.message = ""; render();
    const r = await api.updatePlan(taskId, { addFromChat: { turnId: turn.id, index: a.index } });
    a.busy = false;
    if (r.kind === "ok" || (r.kind === "http" && r.status === 409)) {
      a.added = true;
      if (panelTask === taskId) panel?.refreshPlan?.();
    } else if (r.kind === "auth") return signedOut();
    else a.message = typeof r.body?.error === "string" ? r.body.error : talkErrorMessage(r).message;
    render();
    doc.getElementById(`turn-${turn.id}`)?.focus?.({ preventScroll: true });
    return undefined;
  }

  function listButton(label, sub, onClick) {
    const b = make(doc, "button", { attrs: { type: "button" } });
    b.append(make(doc, "span", { text: label }), make(doc, "span", { text: sub }));
    b.addEventListener("click", onClick);
    const li = make(doc, "li");
    li.append(b);
    return li;
  }

  const subjectName = (qualId) => menuData.subjects.find((s) => s.id === qualId)?.label ?? "";

  /** WP-159: a task as a card: title, subject and stage, and the due date as a pill. */
  function taskCard(t) {
    const due = dueLabel(t.deadline);
    const b = make(doc, "button", { className: "task-card", attrs: { type: "button" } });
    const words = make(doc, "span", { className: "task-card-words" });
    words.append(make(doc, "span", { className: "task-card-title", text: t.title }), make(doc, "span", { className: "task-card-sub", text: [t.subject, STAGE_LABELS[t.stage] ?? t.stage].filter(Boolean).join(" · ") }));
    b.append(words, make(doc, "span", { className: "pill", text: due.text, attrs: { "data-due": DONE_STAGES.includes(t.stage) ? "later" : due.late ? "late" : due.soon ? "soon" : "later" } }));
    b.addEventListener("click", () => openItem("task", t.id));
    return b;
  }

  /** WP-159 (A-039 §2): Today, the home page: what's due next and the chat to carry on; the box below asks anything. */
  function todayPage() {
    const col = make(doc, "div", { className: "column page today" });
    col.append(make(doc, "h1", { text: MENU_TEXT.greeting, attrs: { tabindex: "-1" } }));
    if (sharedComputer) col.append(make(doc, "p", { className: "hint", text: CHAT_TEXT.sharedNote }));
    // WP-170 (owner's choice 2B): all of today's sessions, each with Start, and the way to My week
    const sessions = weekPage.today();
    if (sessions) {
      const more = make(doc, "button", { className: "quiet", text: PLAN_TEXT.seeWeek, attrs: { type: "button" } });
      more.addEventListener("click", () => openWeek());
      sessions.append(more);
      col.append(sessions);
    }
    const { due, last } = todayCards(menuData);
    col.append(make(doc, "h2", { className: "today-head", text: CHAT_TEXT.dueNext }));
    if (due.length) {
      const ul = make(doc, "ul", { className: "card-list" });
      for (const t of due) { const li = make(doc, "li"); li.append(taskCard(t)); ul.append(li); }
      col.append(ul);
    } else col.append(make(doc, "p", { className: "hint", text: CHAT_TEXT.nothingDue }));
    if (last) {
      col.append(make(doc, "h2", { className: "today-head", text: CHAT_TEXT.carryOn }));
      const b = make(doc, "button", { className: "task-card carry-on", attrs: { type: "button" } });
      const words = make(doc, "span", { className: "task-card-words" });
      words.append(make(doc, "span", { className: "task-card-title", text: last.name }), make(doc, "span", { className: "task-card-sub", text: [whenLabel(last.updatedAt), MENU_TEXT.kindWord[last.route] ?? ""].filter(Boolean).join(" · ") }));
      b.append(words, make(doc, "span", { className: "task-card-go", text: "›", attrs: { "aria-hidden": "true" } }));
      b.addEventListener("click", () => openItem("chat", last.id));
      col.append(b);
    }
    return col;
  }

  /** WP-159 (A-039 §2): the Tasks page: a subject filter; open tasks by due date (Overdue, This week, Later); Done folded. */
  function tasksPage() {
    const col = make(doc, "div", { className: "column page tasks-page" });
    col.append(make(doc, "h1", { text: CHAT_TEXT.tasksHeading, attrs: { tabindex: "-1" } }));
    if (menuData.subjects.length > 1) {
      const row = make(doc, "div", { className: "menu-subjects page-subjects", attrs: { role: "group", "aria-label": MENU_TEXT.subjectsLabel } });
      for (const sub of [{ id: null, label: MENU_TEXT.allSubjects }, ...menuData.subjects]) {
        const b = make(doc, "button", { className: "menu-subject", text: sub.label, attrs: { type: "button", "aria-pressed": String(taskSubject === sub.id) } });
        b.addEventListener("click", () => { taskSubject = sub.id; render(); });
        row.append(b);
      }
      col.append(row);
    }
    // WP-162b (owner's choice 1A): "Your EPQ project" at the top of Tasks
    const mine = projects.filter((p) => !taskSubject || p.id === taskSubject);
    if (mine.length) {
      const ul = make(doc, "ul", { className: "card-list" });
      for (const p of mine) {
        const li = make(doc, "li");
        li.append(projectCard(doc, { id: p.id, label: subjectName(p.id) || "EPQ", stageLabel: PROJECT_STAGE_NAMES[p.stage] ?? "", lastDate: p.lastDate }, (id) => openItem("project", id)));
        ul.append(li);
      }
      col.append(ul);
    }
    const add = make(doc, "button", { className: "primary", text: CHAT_TEXT.addTask, attrs: { type: "button" } });
    add.addEventListener("click", () => { newChat(); startPaste(); render(); });
    const { open, done } = menuLists(menuData, { subject: taskSubject });
    // owner's choice 4B (15 Dec 2026): a bin beside each task, as in the menu; the dialog asks first
    const row = (t) => {
      const li = make(doc, "li", { className: "task-row" });
      const del = make(doc, "button", { className: "menu-delete", attrs: { type: "button", "aria-label": `${MENU_TEXT.deleteLabel} ${t.title}` } });
      del.append(make(doc, "span", { text: "🗑\uFE0E", attrs: { "aria-hidden": "true" } }));
      del.addEventListener("click", () => deleter?.ask({ type: "task", id: t.id, name: t.title, opener: del }));
      li.append(taskCard(t), del);
      return li;
    };
    for (const g of taskGroups(open)) {
      col.append(make(doc, "h2", { className: "today-head", text: g.label }));
      const ul = make(doc, "ul", { className: "card-list" });
      ul.append(...g.tasks.map(row));
      col.append(ul);
    }
    if (!open.length) col.append(make(doc, "p", { className: "hint", text: CHAT_TEXT.noTasks }));
    if (done.length) {
      const fold = make(doc, "details", { className: "more" });
      fold.open = doneOpen;
      fold.addEventListener("toggle", () => { doneOpen = fold.open; });
      fold.append(make(doc, "summary", { text: CHAT_TEXT.doneTasks(done.length) }));
      const ul = make(doc, "ul", { className: "card-list" });
      ul.append(...done.map(row));
      fold.append(ul);
      col.append(fold);
    }
    const actions = make(doc, "div", { className: "actions" });
    actions.append(add);
    col.append(actions);
    return col;
  }

  /**
   * WP-160b (owner's request): Your topics, filtered by the subject chosen at the top and folded into
   * units (or, with no subject chosen, into subjects). Each fold starts closed; open ones stay open.
   */
  const openTopicGroups = new Set();
  function yourTopics() {
    const recent = (a, b) => String(b.lastWorked ?? "").localeCompare(String(a.lastWorked ?? ""));
    const mine = menuData.topics.filter((t) => !learn.subject || t.qualId === learn.subject).sort(recent);
    if (!mine.length) return null;
    const groups = [];
    if (learn.subject) {
      const left = new Set(mine.map((t) => t.id));
      for (const u of (learn.units ?? []).filter((x) => x.id)) {
        const inUnit = mine.filter((t) => left.has(t.id) && u.topics.some((x) => x.id === t.id));
        inUnit.forEach((t) => left.delete(t.id));
        if (inUnit.length) groups.push({ key: `u:${u.id}`, title: u.code && u.code !== u.title ? `${u.code}: ${u.title}` : u.title, topics: inUnit });
      }
      const rest = mine.filter((t) => left.has(t.id));
      if (rest.length) groups.push({ key: `u:other:${learn.subject}`, title: CHAT_TEXT.otherTopics, topics: rest });
    } else {
      for (const s of menuData.subjects) {
        const inSubject = mine.filter((t) => t.qualId === s.id);
        if (inSubject.length) groups.push({ key: `s:${s.id}`, title: s.label, topics: inSubject });
      }
      const rest = mine.filter((t) => !menuData.subjects.some((s) => s.id === t.qualId));
      if (rest.length) groups.push({ key: "s:other", title: CHAT_TEXT.otherTopics, topics: rest });
    }
    const box = make(doc, "div", { className: "page-list topic-groups" });
    box.append(make(doc, "h2", { text: CHAT_TEXT.yourTopics }));
    for (const g of groups) {
      const d = make(doc, "details", { className: "more" });
      if (openTopicGroups.has(g.key)) { d.setAttribute("open", ""); d.open = true; }
      d.addEventListener("toggle", () => { if (d.open) openTopicGroups.add(g.key); else openTopicGroups.delete(g.key); });
      d.append(make(doc, "summary", { text: `${g.title} (${g.topics.length})` }));
      const ul = make(doc, "ul");
      ul.append(...g.topics.map((t) => listButton(t.title, whenLabel(t.lastWorked), () => openItem("topic", t.id))));
      d.append(ul);
      box.append(d);
    }
    return box;
  }

  function pageList(heading, items, empty = null) {
    const box = make(doc, "div", { className: "page-list" });
    box.append(make(doc, "h2", { text: heading }));
    if (items.length) { const ul = make(doc, "ul"); ul.append(...items); box.append(ul); }
    else if (empty) box.append(make(doc, "p", { className: "hint", text: empty }));
    return box;
  }


  function renderView() {
    if (view.kind === "new" && cards.list().length) {
      const col = make(doc, "div", { className: "column" });
      const ol = make(doc, "ol", { className: "messages", attrs: { "aria-label": "Your conversation" } });
      ol.append(...cards.list().map((c) => cards.render(c)));
      col.append(ol);
      return [col];
    }
    if (view.kind === "new" && pendingRoute === "learn") {
      const col = make(doc, "div", { className: "column" });
      // WP-160 (owner's choice 3A): the subject he last used on this device, then its units and topics
      if (!learn.subject && !learn.autoSubject) {
        learn.autoSubject = true;
        const last = rememberedSubject();
        if (last) learn.subject = last;
      }
      if (learn.subject && learn.topics == null && !learn.loading && ready) { learn.loading = true; Promise.resolve().then(() => loadTopics(learn.subject)); }
      if (learn.incomplete === undefined && ready) loadIncomplete();
      if (quizInfo === undefined && ready) loadQuizInfo();
      const hasBank = (id) => Boolean(quizInfo?.topics?.includes(id));
      col.append(learnStart(doc, {
        state: learn, subjects: menuData.subjects, ready,
        nudge: learn.incomplete?.length ? { text: UNITS_TEXT.nudge(learn.incomplete), button: UNITS_TEXT.nudgeButton } : null,
        canCarryOn: (topicId, route) => Boolean(lastLearnChat(topicId, route)),
        quiz: quizInfo ? { has: hasBank, hasExam: (id) => Boolean(quizInfo?.examTopics?.includes(id)), subjects: quizInfo.subjects, labels: quizInfo.labels ?? null, mocks: quizInfo.mocks ?? [] } : null,
        on: {
          // WP-160 (A-039 §3): Subject, Unit, Topic, then Learn | Revise (4A: Revise when he has met the topic)
          pickSubject: (id) => pickSubject(id),
          pickUnit: (id) => { learn = { ...learn, unit: id, topic: null, mode: null, blurt: false, suggest: null }; render(); doc.getElementById("learn-unit")?.focus(); },
          pickTopic: (t) => { learn = { ...learn, topic: t ? { id: t.id, title: t.title } : null, mode: t ? defaultMode(t.id) : null, blurt: false, suggest: null }; render(); doc.getElementById("learn-topic")?.focus(); },
          chooseMode: (mode) => { learn = { ...learn, mode, blurt: false }; render(); doc.getElementById(`learn-${mode}`)?.focus(); },
          quick: () => sendText(LEARN_TEXT.quickText(learn.topic.title), { topicId: learn.topic.id, route: "learn" }),
          sources: () => sendText(LEARN_TEXT.sourcesText(learn.topic.title), { topicId: learn.topic.id, route: "learn" }),
          // WP-151: Test my knowledge is the bank quiz when the topic has one, else the tutor's check in a chat
          test: () => (hasBank(learn.topic.id) ? beginQuiz("topic", learn.topic.id) : sendText(LEARN_TEXT.testText(learn.topic.title), { topicId: learn.topic.id, route: "learn" })),
          quiz: () => beginQuiz("topic", learn.topic.id),
          exam: () => beginExam(learn.topic),
          flashcards: () => beginFlashcards(learn.topic),
          startMixed: (scope, id) => beginQuiz(scope, id),
          // WP-160 (owner's choice 1A): flashcards across a whole unit or subject
          flashSet: (scope, id, title) => beginFlashcards({ scope, id, title }),
          // WP-155 (A-031 §3): Surprise me opens the chosen topic in Revise, its suggested activity first
          surprise: () => surpriseMe(),
          carryOn: (route = "learn") => { const c = lastLearnChat(learn.topic.id, route); if (c) openItem("chat", c.id); },
          review: () => { learn = { ...learn, blurt: true }; render(); doc.getElementById("learn-blurt")?.focus(); },
          sendReview: (blurt) => sendText(LEARN_TEXT.reviewText(learn.topic.title, blurt), { topicId: learn.topic.id, route: "revise" }),
          chooseUnits: () => { folds.units.open = true; show({ kind: "settings" }); folds.units.scrollIntoView?.({ block: "start" }); },
        },
      }));
      // WP-159 (owner's choice 2A): the topics he has worked on, under the card
      if (!learn.topic && menuData.topics.length) { const list = yourTopics(); if (list) col.append(list); }
      return [col];
    }
    if (view.kind === "new" && view.home && !pasteMode) return [todayPage()];
    if (view.kind === "new") {
      const box = make(doc, "div", { className: "welcome" });
      box.append(make(doc, "h1", { text: MENU_TEXT.greeting, attrs: { tabindex: "-1" } }));
      if (sharedComputer) box.append(make(doc, "p", { className: "hint", text: CHAT_TEXT.sharedNote }));
      return [box];
    }
    if (view.kind === "tasks") return [tasksPage()];
    if (view.kind === "chat") {
      const col = make(doc, "div", { className: "column" });
      // WP-122: Delete this chat (a saved chat only)
      if (conv?.loaded && conv.turns.some((t) => !t.pending && !t.local)) {
        const row = make(doc, "div", { className: "chat-tools" });
        const del = make(doc, "button", { className: "link-button", text: CHAT_TEXT.deleteChat, attrs: { type: "button" } });
        del.addEventListener("click", () => deleter?.ask({ type: "chat", id: conv.id, name: typeof conv.name === "string" ? conv.name : "", opener: del }));
        row.append(del);
        col.append(row);
      }
      if (!ready && !conv?.loaded) col.append(make(doc, "p", { className: "hint", text: CHAT_TEXT.notReadyChat }));
      const ul = make(doc, "ol", { className: "messages", attrs: { "aria-label": "Your conversation" } });
      // one timeline in the order things happened: saved turns first (at 0), then this visit's
      // messages and cards, so new messages always go at the bottom (live check, 29 Nov)
      ul.append(...timeline(conv?.turns ?? [], cards.list()).map((x) => (x.card ? cards.render(x.card) : messageItem(x.turn))));
      col.append(ul);
      return [col];
    }
    if (view.kind === "task") {
      const f = focusLists(menuData, view);
      const t = f?.task;
      // one page element per task, so the panel inside it (and whatever he is typing there) stays put
      // when the page redraws; only the top part is rebuilt
      if (taskPage?.id !== view.id) {
        const col = make(doc, "div", { className: "column page task-page" });
        const head = make(doc, "div", { className: "task-page-head" });
        // WP-158: Delete sits at the foot of the page, after the task's question and folds
        const foot = make(doc, "div", { className: "task-page-foot" });
        col.append(head);
        taskPage = { id: view.id, col, head, foot };
      }
      if (!t) { taskPage.head.replaceChildren(); taskPage.foot.replaceChildren(); return [taskPage.col]; }
      taskPage.head.replaceChildren(
        make(doc, "h1", { text: t.title, attrs: { tabindex: "-1" } }),
        taskPills(t),
        pageList(CHAT_TEXT.chatsAbout(f.chats.length), f.chats.map((c) => listButton(c.name, whenLabel(c.updatedAt), () => openItem("chat", c.id))), CHAT_TEXT.noChatsYet),
        ...(f.topics.length ? [pageList(MENU_TEXT.topicsLabel, f.topics.map((p) => listButton(p.title, whenLabel(p.lastWorked), () => openItem("topic", p.id))))] : []),
      );
      if (panel) placePanel(taskPage.col);
      taskPage.foot.replaceChildren(make(doc, "h2", { text: CHAT_TEXT.moreHeading }), deleteTaskButton(t));
      taskPage.col.append(taskPage.foot);
      return [taskPage.col];
    }
    if (view.kind === "topic") {
      const f = focusLists(menuData, view);
      const col = make(doc, "div", { className: "column page" });
      if (!f?.topic) return [col];
      const subject = menuData.subjects.find((s) => s.id === f.topic.qualId)?.label ?? "";
      col.append(make(doc, "h1", { text: f.topic.title, attrs: { tabindex: "-1" } }), make(doc, "p", { className: "meta", text: subject }));
      // WP-150 (A-027 §2): Learn this topic or Revise this topic starts the Learn and Revise card on it
      const learnRow = make(doc, "div", { className: "actions" });
      for (const [mode, label] of [["learn", LEARN_TEXT.learnTopic], ["revise", LEARN_TEXT.reviseTopic]]) {
        const b = make(doc, "button", { className: "secondary", text: label, attrs: { type: "button" } });
        b.addEventListener("click", () => openLearnOn(f.topic, mode));
        learnRow.append(b);
      }
      col.append(learnRow);
      // WP-133: what the course outline says about it, then his notes and summaries on it
      if (f.topic.description) {
        const about = make(doc, "div", { className: "topic-about" });
        about.append(make(doc, "p", { className: "hint", text: TOPIC_TEXT.fromOutline }), make(doc, "p", { text: f.topic.description }));
        col.append(about);
      }
      col.append(topicNotes.render(view.id));
      col.append(pageList(CHAT_TEXT.topicChats(f.chats.length), f.chats.map((c) => listButton(c.name, whenLabel(c.updatedAt), () => openItem("chat", c.id))), MENU_TEXT.noChats));
      col.append(pageList(CHAT_TEXT.topicTasks(f.tasks.length), f.tasks.map((t) => listButton(t.title, dueLabel(t.deadline).text, () => openItem("task", t.id)))));
      return [col];
    }
    // WP-134a: the pages from the menu's foot. Notebook and Photos & files keep their own element
    // (and state) and move into the view while open.
    if (view.kind === "week") return [weekPage.element];
    if (view.kind === "project") return [projectPage.render()];
    if (view.kind === "quiz") return [quizPage.element];
    if (view.kind === "exam") return [examPage.element];
    if (view.kind === "flashcards") return [flashPage.element];
    if (view.kind === "notebook") return [els.notebookPage];
    if (view.kind === "files") return [els.filesPage];
    const col = make(doc, "div", { className: "column page" });
    col.append(make(doc, "h1", { text: CHAT_TEXT.settingsHeading, attrs: { tabindex: "-1" } }), make(doc, "p", { text: CHAT_TEXT.settingsText }));
    if (sharedComputer) col.append(make(doc, "p", { className: "hint", text: CHAT_TEXT.sharedNote }));
    // WP-121 (B1): Accessibility, How the tutor presents things, Your subjects and units (WP-120),
    // What the app knows about you
    col.append(folds.access, folds.present, folds.units, folds.week, folds.knows);
    return [col];
  }

  function renderComposer() {
    // WP-160: hidden while he writes what he remembers (the blurt card has its own box)
    const shown = (view.kind === "new" || view.kind === "chat" || view.kind === "task") && !(view.kind === "new" && pendingRoute === "learn" && learn.blurt);
    els.composer.hidden = !shown;
    // WP-150: on the Learn and Revise card, the chip follows the choice (Learn, or Revise once chosen)
    const route = view.kind === "chat" ? conv?.route : pendingRoute === "learn" && learn.mode === "revise" ? "revise" : pendingRoute;
    setText(els.typeChip, pasteMode ? CHAT_TEXT.pasteChip : route ? HELP_LABELS[route] ?? CHAT_TEXT.helpAuto : CHAT_TEXT.helpAuto);
    els.pasteExtra.hidden = !pasteMode;
    els.message.maxLength = pasteMode ? 20000 : 4000;
    els.message.placeholder = pasteMode ? CHAT_TEXT.placeholderPaste
      : view.kind === "chat" ? CHAT_TEXT.placeholderReply
        : pendingRoute === "learn" ? CHAT_TEXT.placeholderLearn
          : pendingRoute ? CHAT_TEXT.placeholderKind(HELP_LABELS[pendingRoute])
            : view.kind === "task" ? CHAT_TEXT.placeholderTask : CHAT_TEXT.placeholderNew;
    els.typeChip.disabled = pasteMode;
    els.send.disabled = busy;
    els.message.readOnly = busy;
  }

  function render() {
    renderPlaces();
    renderTop();
    const nodes = renderView();
    // the task page keeps its element between redraws (see renderView)
    if (!(nodes.length === 1 && els.view.childNodes.length === 1 && els.view.firstChild === nodes[0])) els.view.replaceChildren(...nodes);
    // a finished card takes its focused button with it, so bring the message box back
    if (!inCard(doc.activeElement)) els.view.parentElement.classList.remove("editing-card");
    renderComposer();
    // live check (3 Dec 2026): a short page can't be scrolled, so the bar must never stay hidden on one
    if (els.view.scrollHeight - els.view.clientHeight <= 240 || els.view.scrollTop < 24) setTopAway(false);
  }

  // ---------- sending ----------
  async function routeFor(text) {
    // WP-150: typing on the card while revising a topic starts a revise chat
    if (pendingRoute === "learn" && learn.mode === "revise") return "revise";
    if (pendingRoute) return pendingRoute;
    if (view.kind === "task") {
      const task = menuData.tasks.find((t) => t.id === view.id);
      return routeForStage(task?.stage);
    }
    const r = await api.suggestRoute({ message: text });
    return typeof r.body?.route === "string" ? r.body.route : "research";
  }

  /** The wording for a failed request from any part of the page; wakes the tutor when it can't be reached. */
  function pageFailed(r) {
    if (r.kind === "auth") { signedOut(); return ""; }
    const { message, unreachable } = talkErrorMessage(r);
    if (unreachable) wakeAgain();
    return message;
  }

  function failed(r) {
    if (r.kind === "auth") return signedOut();
    const { message, unreachable } = talkErrorMessage(r);
    setText(els.note, message);
    if (unreachable) wakeAgain();
    return undefined;
  }

  els.composer.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return undefined;
    if (pasteMode) return sendPaste();
    const checked = checkMessage(els.message.value);
    if (checked.error) { setText(els.note, checked.error); els.message.focus(); return undefined; }
    const ok = await sendText(checked.text);
    if (ok) { els.message.value = ""; autosize(); render(); }
    return undefined;
  });

  /**
   * Sends one message: starting a chat first when needed (WP-119b: on a topic, for Learn something).
   * extra: { answerTo, confidence, timeMs } when it answers a question card. Returns true when sent.
   */
  async function sendText(text, { extra = {}, topicId = null, route: chosenRoute = null } = {}) {
    if (busy) return false;
    if (!ready) { setText(els.note, CHAT_TEXT.waiting); return false; }
    busy = true;
    setText(els.note, "");
    let id = view.kind === "chat" ? conv?.id : null;
    if (!id) {
      const route = chosenRoute ?? await routeFor(text);
      const body = { route };
      if (view.kind === "task") body.taskId = view.id;
      else if ((route === "learn" || route === "revise") && (topicId || learn.topic?.id)) body.topicId = topicId ?? learn.topic.id;
      const started = await api.startConversation(body);
      if (started.kind !== "ok" || typeof started.body?.conversation?.id !== "string") { busy = false; renderComposer(); failed(started); return false; }
      id = started.body.conversation.id;
      conv = { id, route, taskId: body.taskId ?? null, name: null, turns: [], loaded: true };
      pendingRoute = null;
      learn = { topic: null, mode: null, blurt: false, subject: null, topics: null, loading: false };
      view = { kind: "chat", id };
      side.setCurrent(view);
      remember();
    }
    const mine = conv;
    const sentAt = Date.now();
    mine.turns.push({ id: `pending-${sentAt}`, at: sentAt, learnerText: text, pending: true });
    render();
    jumpTo(els.view.scrollHeight);
    const r = await api.sendMessage(id, { text, ...extra });
    busy = false;
    mine.turns = mine.turns.filter((t) => !t.pending);
    if (r.kind !== "ok") { render(); failed(r); return false; }
    const turn = turnFromReply(r.body?.turn, { learnerText: text });
    if (turn) mine.turns.push({ ...turn, at: sentAt });
    if (r.body?.conversation?.name) mine.name = r.body.conversation.name;
    render();
    jumpTo(els.view.scrollHeight);
    if (turn) doc.getElementById(`turn-${turn.id}`)?.focus({ preventScroll: true });
    loadMenu();
    return true;
  }

  // WP-119b (A-023 §4): his answer to a question card goes as his message, with how sure he was
  async function answerQuestion(turn) {
    const q = turn.question;
    const form = qForms.get(q.id) ?? {};
    const text = String(form.text ?? "").trim();
    if (!text) { form.message = LEARN_TEXT.needAnswer; render(); doc.getElementById(`q-${q.id}-answer`)?.focus(); return; }
    const extra = { answerTo: q.id, timeMs: Math.max(0, Math.min(3_600_000, Date.now() - (form.shownAt ?? Date.now()))) };
    if (form.confidence) extra.confidence = form.confidence;
    const sent = await sendText(text, { extra });
    if (sent) { turn.questionAnswered = true; qForms.delete(q.id); render(); }
  }

  // the focus moves to the first useful button on the card
  function focusLearn() {
    for (const id of ["learn-blurt", "learn-review", "learn-quick", "learn-learn"]) { const el = doc.getElementById(id); if (el) { el.focus(); return; } }
  }

  function lastLearnChat(topicId, route = "learn") {
    return menuData.chats.filter((c) => c.route === route && c.topicIds.includes(topicId))
      .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")))[0] ?? null;
  }

  // WP-158: the subject, due date and stage as small pills; the due pill says late or soon in words too
  function taskPills(t) {
    const due = dueLabel(t.deadline);
    const row = make(doc, "p", { className: "meta pills" });
    if (t.subject) row.append(make(doc, "span", { text: t.subject }));
    row.append(make(doc, "span", { className: "pill", text: due.text, attrs: { "data-due": due.late ? "late" : due.soon ? "soon" : "later" } }));
    const stage = STAGE_LABELS[t.stage] ?? t.stage;
    if (stage) row.append(make(doc, "span", { className: "pill", text: stage }));
    return row;
  }

  // WP-122: Delete task; WP-158: at the very foot of the task page, as a smaller outlined button
  function deleteTaskButton(t) {
    const row = make(doc, "div", { className: "actions" });
    const del = make(doc, "button", { className: "quiet danger", text: CHAT_TEXT.deleteTask, attrs: { type: "button" } });
    del.addEventListener("click", () => deleter?.ask({ type: "task", id: t.id, name: t.title, opener: del }));
    row.append(del);
    return row;
  }

  // After a delete: say so in the §32.2 words, leave anything that has gone, and refresh what showed it
  // ---------- WP-170 (A-044 §8): My week, and what Start opens ----------
  function openWeek() { weekPage.fresh(); show({ kind: "week" }); }
  function openWeekSetup() { folds.week.open = true; show({ kind: "settings" }); folds.week.scrollIntoView?.({ block: "start" }); }
  /** Goes to a part of the page, and stays with it while the parts above finish loading (unless he moves on). */
  let moved = false; // he has touched, scrolled or typed since
  for (const kind of ["touchstart", "wheel", "keydown", "pointerdown"]) els.view.addEventListener(kind, () => { moved = true; }, { passive: true });
  function holdAt(find, times = 6) {
    if (times === 6) moved = false;
    const el = moved ? null : find();
    if (!el) return;
    (el.closest?.("form") ?? el).scrollIntoView?.({ block: "start" });
    el.focus?.({ preventScroll: true });
    if (times > 1) win.setTimeout(() => { if (doc.activeElement === el || doc.activeElement === doc.body) holdAt(find, times - 1); }, 250);
  }
  /** Opens a fold of the task page once it is there (it may still be loading), and goes to it. */
  function goToFold(taskId, id, tries = 20) {
    if (view.kind !== "task" || view.id !== taskId) return;
    const fold = byId(id);
    if (fold && !fold.hidden) {
      fold.open = true;
      holdAt(() => (view.kind === "task" && view.id === taskId ? fold.querySelector?.("summary") : null));
    } else if (tries > 0) win.setTimeout(() => goToFold(taskId, id, tries - 1), 200);
  }
  async function startPlanned(s) {
    const to = startOf(s);
    if (["quiz", "exam"].includes(to.open)) {
      if (!ready) { setText(els.note, CHAT_TEXT.waiting); weekPage.say(CHAT_TEXT.waiting); return; }
      if (to.open === "exam") beginExam(to.topic);
      else { await beginQuiz("topic", to.topic.id); if (view.kind === "week") weekPage.say(els.note.textContent); }
      return;
    }
    if (to.open === "review") {
      openLearnOn(to.topic, "revise");
      learn = { ...learn, blurt: true };
      render();
      holdAt(() => (view.kind === "new" && learn.blurt && !els.message.value ? doc.querySelector?.("form.learn-blurt #learn-blurt") : null));
      return;
    }
    if (to.open === "chat") {
      // his latest chat about the task, or the task's page with the message box ready for a new one
      const last = menuData.chats.filter((c) => c.taskId === to.taskId).sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")))[0];
      if (last) { openItem("chat", last.id); return; }
      pendingRoute = null;
      openItem("task", to.taskId);
      if (!phone()) els.message.focus({ preventScroll: true });
      return;
    }
    openItem("task", to.taskId);
    goToFold(to.taskId, { plan: "task-panel-plan", drafts: "task-panel-drafts", mock: "task-panel-mock" }[to.open]);
  }

  function afterDelete({ type, id, message }) {
    if ((type === "chat" && conv?.id === id) || (type === "task" && ((view.kind === "task" && view.id === id) || conv?.taskId === id))) newChat();
    const notice = doc.getElementById("app-notice");
    if (notice) { notice.textContent = message; notice.hidden = !message; }
    if (type === "upload") capture?.forget?.(id);
    if (type === "flashcard" && view.kind === "flashcards") flashPage.reload();
    loadMenu();
    if (panelTask && type !== "task") panel?.refreshAll?.();
    if (view.kind === "notebook") notebook?.show();
  }

  // WP-151: which topics and subjects have quiz questions (asked once a visit)
  async function loadQuizInfo() {
    quizInfo = null;
    const r = await api.quizOptions();
    quizInfo = r.kind === "ok" && Array.isArray(r.body?.topics) ? r.body : { topics: [], subjects: [] };
    if (pendingRoute === "learn" && view.kind === "new") render();
  }

  // WP-151: start a quiz and open it (scope: topic, unit, subject or weak)
  async function beginQuiz(scope, id) {
    if (!ready) { setText(els.note, CHAT_TEXT.waiting); return; }
    setText(els.note, "");
    const r = await api.startQuiz({ scope, id });
    if (r.kind === "ok" && r.body?.quiz?.id) {
      quizPage.show(r.body);
      show({ kind: "quiz", id: r.body.quiz.id });
      return;
    }
    if (r.kind === "auth") { signedOut(); return; }
    setText(els.note, typeof r.body?.error === "string" ? r.body.error : talkErrorMessage(r).message);
  }

  // WP-155 (A-031 §3): Surprise me (fixed rules on the server; no AI)
  async function surpriseMe() {
    if (!ready) { setText(els.note, CHAT_TEXT.waiting); return; }
    learn = { ...learn, surprise: { busy: true } };
    render();
    const r = await api.surpriseMe();
    if (r.kind === "auth") { signedOut(); return; }
    if (r.kind === "ok" && r.body?.topic?.id) {
      const s = r.body;
      const subject = s.topic.qualId ?? qualOf(s.topic.id) ?? learn.subject;
      const sameSubject = subject === learn.subject;
      learn = { ...learn, surprise: {}, topic: { id: s.topic.id, title: s.topic.title }, mode: "revise", blurt: false, suggest: { topicId: s.topic.id, activity: s.activity, reason: s.reason },
        subject, unit: null, ...(sameSubject ? {} : { topics: null, units: null }) };
      if (sameSubject) learn.unit = unitOf(s.topic.id);
      render();
      focusLearn();
      return;
    }
    learn = { ...learn, surprise: { message: typeof r.body?.error === "string" ? r.body.error : talkErrorMessage(r).message } };
    render();
  }

  // WP-154: open the flashcards screen (add: { back, noteId } for a card from a note)
  function beginFlashcards(topic, { add = null } = {}) {
    if (!ready) { setText(els.note, CHAT_TEXT.waiting); return; }
    setText(els.note, "");
    show({ kind: "flashcards", id: topic?.id ?? "card" });
    flashPage.open(topic, { add });
  }

  // WP-152: open the exam-question screen for a topic (its questions load there)
  function beginExam(topic) {
    if (!ready) { setText(els.note, CHAT_TEXT.waiting); return; }
    setText(els.note, "");
    examPage.choose(topic);
    show({ kind: "exam", id: topic.id });
  }

  // WP-120: which subjects' options aren't all chosen yet, for the Learn start card (asked once a visit)
  async function loadIncomplete() {
    learn.incomplete = null;
    const r = await api.listUnits();
    learn.incomplete = r.kind === "ok" ? incompleteSubjects(r.body?.subjects) : [];
    if (pendingRoute === "learn" && view.kind === "new") render();
  }

  // ---------- WP-160 (A-039 §3): the Learn and revise picker ----------
  const SUBJECT_KEY = "edu-support.learn.subject";
  function rememberedSubject() {
    let id = null;
    try { id = local.getItem(SUBJECT_KEY); } catch { id = null; }
    return menuData.subjects.some((x) => x.id === id) ? id : null;
  }
  const qualOf = (topicId) => menuData.topics.find((x) => x.id === topicId)?.qualId ?? null;
  const unitOf = (topicId) => (learn.units ?? []).find((u) => u.id && u.topics.some((t) => t.id === topicId))?.id ?? null;
  /** Owner's choice 4A: Revise when he has met the topic before (a label, or he has worked on it), else Learn. */
  function defaultMode(topicId) {
    const label = quizInfo?.labels?.[topicId];
    return (label && label !== "not-started") || menuData.topics.some((x) => x.id === topicId) ? "revise" : "learn";
  }
  /** Learn and revise, opened on one topic (from its page, the quiz page or the history). */
  function openLearnOn(t, mode = null) {
    newChat();
    pendingRoute = "learn";
    const subject = t.qualId ?? qualOf(t.id);
    learn = { ...learn, topic: { id: t.id, title: t.title }, mode: mode ?? defaultMode(t.id), blurt: false, subject, autoSubject: true };
    render();
    focusLearn();
  }
  function pickSubject(id) {
    try { if (id) local.setItem(SUBJECT_KEY, id); } catch { /* memory only */ }
    learn = { ...learn, subject: id, topics: null, units: null, unit: null, topic: null, mode: null, blurt: false, suggest: null, loading: false };
    render();
    if (id) doc.querySelector?.(`[data-subject="${id}"]`)?.focus?.();
  }
  async function loadTopics(id) {
    const r = await api.listTopics(id);
    if (learn.subject !== id) return;
    learn = { ...learn, loading: false, topics: r.kind === "ok" && Array.isArray(r.body?.topics) ? r.body.topics : [], units: r.kind === "ok" && Array.isArray(r.body?.units) ? r.body.units : null };
    // a topic chosen elsewhere: show its unit
    if (learn.topic && !learn.unit) learn.unit = unitOf(learn.topic.id);
    if (pendingRoute === "learn" && view.kind === "new") render();
  }

  // ---------- the help-type menu (WP-132b, A-013 §6) ----------
  // Before a chat starts it sets the kind of help. In a chat that has started, picking another kind
  // starts a new chat of that kind on the same task, so each chat stays one kind of help.
  function closeHelp({ focus = false } = {}) {
    if (els.helpMenu.hidden) return;
    els.helpMenu.hidden = true;
    els.typeChip.setAttribute("aria-expanded", "false");
    if (focus) els.typeChip.focus();
  }
  function openHelp() {
    closePlus();
    const current = (view.kind === "chat" ? conv?.route : pendingRoute) ?? "auto";
    for (const b of els.helpMenu.querySelectorAll("[data-help]")) b.setAttribute("aria-checked", String(b.dataset.help === current));
    els.helpMenu.hidden = false;
    els.typeChip.setAttribute("aria-expanded", "true");
    (els.helpMenu.querySelector('[aria-checked="true"]') ?? els.helpMenu.querySelector("button"))?.focus();
  }
  function chooseHelp(choice) {
    const route = choice === "auto" ? null : choice;
    if (view.kind === "chat" && conv?.turns?.length && route !== conv.route) {
      const taskId = conv.taskId;
      if (taskId) { conv = null; show({ kind: "task", id: taskId }); } else newChat();
      pendingRoute = route;
      renderComposer();
    } else if (view.kind !== "chat") {
      pendingRoute = route;
      renderComposer();
    }
    els.message.focus();
  }
  els.typeChip.addEventListener("click", () => (els.helpMenu.hidden ? openHelp() : closeHelp({ focus: true })));
  els.helpMenu.addEventListener("keydown", (e) => {
    const items = [...els.helpMenu.querySelectorAll("button")];
    const at = items.indexOf(doc.activeElement);
    if (e.key === "Escape") { e.preventDefault(); closeHelp({ focus: true }); }
    if (e.key === "ArrowDown") { e.preventDefault(); items[(at + 1) % items.length]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus(); }
  });
  doc.addEventListener("click", (e) => {
    if (!els.helpMenu.hidden && !els.helpMenu.contains(e.target) && !els.typeChip.contains(e.target)) closeHelp();
  });
  els.helpMenu.addEventListener("click", (e) => {
    const choice = e.target?.closest?.("[data-help]")?.dataset.help;
    if (!choice) return;
    closeHelp();
    chooseHelp(choice);
  });

  // ---------- the "+" menu (WP-132a) ----------
  function taskContext() {
    if (view.kind === "task") return view.id;
    return view.kind === "chat" ? conv?.taskId ?? null : null;
  }

  function closePlus({ focus = false } = {}) {
    if (els.plusMenu.hidden) return;
    els.plusMenu.hidden = true;
    els.plus.setAttribute("aria-expanded", "false");
    if (focus) els.plus.focus();
  }
  function openPlus() {
    closeHelp();
    for (const what of ["source", "draft"]) els.plusMenu.querySelector(`[data-add="${what}"]`)?.setAttribute("aria-disabled", String(!taskContext()));
    els.plusMenu.hidden = false;
    els.plus.setAttribute("aria-expanded", "true");
    els.plusMenu.querySelector("button")?.focus();
  }
  els.plus.addEventListener("click", () => (els.plusMenu.hidden ? openPlus() : closePlus({ focus: true })));
  els.plusMenu.addEventListener("keydown", (e) => {
    const items = [...els.plusMenu.querySelectorAll("button")];
    const at = items.indexOf(doc.activeElement);
    if (e.key === "Escape") { e.preventDefault(); closePlus({ focus: true }); }
    if (e.key === "ArrowDown") { e.preventDefault(); items[(at + 1) % items.length]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus(); }
  });
  doc.addEventListener("click", (e) => {
    if (!els.plusMenu.hidden && !els.plusMenu.contains(e.target) && !els.plus.contains(e.target)) closePlus();
  });
  els.plusMenu.addEventListener("click", (e) => {
    const what = e.target?.closest?.("[data-add]")?.dataset.add;
    if (!what) return;
    closePlus();
    if (what === "camera") els.cameraInput.click();
    else if (what === "gallery") els.galleryInput.click();
    else if (what === "file") els.fileInput.click();
    else if (what === "paste") startPaste();
    else if (what === "source") {
      const taskId = taskContext();
      if (!taskId) { setText(els.note, CHAT_TEXT.sourceNeedsTask); els.plus.focus(); return; }
      const card = cards.addSource(taskId);
      win.setTimeout(() => doc.getElementById(`${card.key}-title`)?.focus(), 0);
    } else if (what === "draft") startDraft(taskContext());
  });

  // WP-117b (A-019): Add my draft opens the draft card in a Review my work chat on the task, so the
  // chat that follows reads the draft and its feedback. Another kind of chat (or the task page)
  // starts a new Review my work chat first.
  async function startDraft(taskId) {
    if (!taskId) { setText(els.note, CHAT_TEXT.draftNeedsTask); els.plus.focus(); return; }
    if (!ready) { setText(els.note, CHAT_TEXT.waiting); return; }
    closeSide();
    if (!(view.kind === "chat" && conv?.taskId === taskId && conv.route === "review")) {
      const started = await api.startConversation({ route: "review", taskId });
      if (started.kind !== "ok" || typeof started.body?.conversation?.id !== "string") { failed(started); return; }
      const id = started.body.conversation.id;
      conv = { id, route: "review", taskId, name: null, turns: [], loaded: true };
      pendingRoute = null;
      show({ kind: "chat", id });
    }
    const card = cards.addDraft(taskId);
    win.setTimeout(() => { doc.getElementById(`${card.key}-text`)?.focus(); jumpTo(els.view.scrollHeight); }, 0);
  }
  for (const [input, source] of [[els.cameraInput, "camera"], [els.galleryInput, "gallery"], [els.fileInput, "file"]]) {
    input.addEventListener("change", () => {
      const files = Array.from(input.files ?? []);
      input.value = "";
      if (!files.length) return;
      setText(els.note, "");
      cards.addFiles(files, source);
    });
  }

  function startPaste() {
    pasteMode = true;
    setText(els.note, "");
    renderComposer();
    els.message.focus();
  }
  els.pasteCancel.addEventListener("click", () => { pasteMode = false; els.pasteDue.value = ""; renderComposer(); els.message.focus(); });

  async function sendPaste() {
    if (!ready) { setText(els.note, CHAT_TEXT.waiting); return; }
    busy = true;
    renderComposer();
    const r = await cards.addPaste(els.message.value, els.pasteDue.value);
    busy = false;
    if (r.error) { setText(els.note, r.error); renderComposer(); (r.field === "deadline" ? els.pasteDue : els.message).focus(); return; }
    els.message.value = "";
    els.pasteDue.value = "";
    pasteMode = false;
    autosize();
    render();
    jumpTo(els.view.scrollHeight);
  }

  /** A task he confirmed in a card: link this chat to it, or start a chat on it (A-013 §6). */
  async function taskAdded(task) {
    if (view.kind === "chat" && conv && !conv.taskId) {
      const r = await api.linkChat(conv.id, task.id);
      if (r.kind === "ok") conv.taskId = task.id;
    } else if (view.kind !== "chat" || !conv) {
      const started = await api.startConversation({ route: routeForStage(task.stage), taskId: task.id });
      if (started.kind !== "ok" || typeof started.body?.conversation?.id !== "string") { loadMenu(); return; }
      const keep = cards.list().slice();
      conv = { id: started.body.conversation.id, route: started.body.conversation.route, taskId: task.id, name: null, turns: [], loaded: true };
      view = { kind: "chat", id: conv.id };
      side.setCurrent(view);
      remember();
      cards.list().splice(0, cards.list().length, ...keep);
    }
    if (conv) conv.turns.push({ id: `local-${Date.now()}`, at: Date.now(), local: true, reply: CARD_TEXT.prompt, sources: [] });
    await loadMenu();
    render();
    jumpTo(els.view.scrollHeight);
    els.message.focus();
  }

  function autosize() {
    els.message.style.height = "auto";
    els.message.style.height = `${Math.min(192, els.message.scrollHeight)}px`;
  }
  els.message.addEventListener("input", autosize);
  els.message.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !phone()) { e.preventDefault(); els.composer.requestSubmit?.(); }
  });

  // ---------- signing out ----------
  // ---------- signing in and out (WP-134a: moved from the classic page) ----------
  function endSession() {
    if (sleepTimer) { win.clearInterval?.(sleepTimer); sleepTimer = null; }
    wakingNow = false;
    waker?.stop?.();
    waker = null;
    ready = false;
    token = null;
    backendUrl = null;
    capture?.stop();
    notebook?.stop?.();
    accessibility.stop();
    cards.clear();
    sources.clear();
    topicNotes.clear();
    weekSetup.clear();
    weekPage.clear();
    closeSide();
    panel?.show(null);
    panelTask = null;
    taskPage = null;
    conv = null;
    pendingRoute = null;
    menuData = cleanMenu(null);
    side.setMenu(menuData);
    view = { kind: "new", home: true };
    trail.length = 0;
    step = 0;
    if (els.dialog.open) els.dialog.close();
  }
  function showSignIn(code, { focus = false } = {}) {
    endSession();
    els.shell.hidden = true;
    els.signIn.hidden = false;
    els.signInForm.querySelector("button[type=submit]")?.removeAttribute("disabled");
    setText(els.signInStatus, code ? signInMessage(code) : "");
    if (focus) els.signInHeading.focus();
  }
  function signedOut(reason = "revoked") {
    clearPass({ role: ROLE, local, session });
    clearShared(win.caches); // WP-167: nothing shared stays behind on signing out
    showSignIn(typeof reason === "string" ? reason : "revoked", { focus: true });
  }
  function askSignOut() {
    closeDrawer();
    if (typeof els.dialog.showModal === "function") { els.dialog.showModal(); els.dialogCancel.focus(); } else signOutNow();
  }
  function signOutNow() {
    clearPass({ role: ROLE, local, session });
    try { win.indexedDB?.deleteDatabase?.(OLD_DEVICE_DB); } catch { /* nothing saved, or storage blocked */ }
    showSignIn("signed-out", { focus: true });
  }
  els.dialogCancel.addEventListener("click", () => els.dialog.close());
  els.dialogConfirm.addEventListener("click", () => { els.dialog.close(); signOutNow(); });
  els.signInForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const target = loginUrl(config.workerUrl, els.signInShared.checked);
    if (!target) { setText(els.signInStatus, signInMessage("not-configured")); return; }
    els.signInForm.querySelector("button[type=submit]")?.setAttribute("disabled", "");
    setText(els.signInStatus, CHAT_TEXT.takingYou);
    win.location.assign(target);
  });

  // ---------- waking the tutor ----------
  function setTutorParts(state) {
    weekPage.setReady(READY_STATES.has(state));
    panel?.setTutor(state);
    notebook?.setTutor(state);
    capture?.setTutor(READY_STATES.has(state) ? state : "waiting");
  }
  function startWaking() {
    waker?.stop?.();
    ready = false;
    wakingNow = true;
    els.wakeRetry.hidden = true;
    setStatus("waking");
    setTutorParts("waking");
    const current = createWaker({ workerUrl: config.workerUrl, token, onUpdate: ({ state }) => setStatus(tutorPanel(state)) });
    waker = current;
    current.run().then((result) => {
      if (waker !== current) return;
      wakingNow = false;
      lastCheck = Date.now();
      if (result.state === "signedOut") return signedOut(result.reason);
      setStatus(tutorPanel(result.state));
      if (RETRY_STATES.has(result.state)) {
        els.wakeRetry.hidden = false;
        setText(els.note, WAKE_MESSAGES[result.state] ?? WAKE_MESSAGES.wakeFailed);
      }
      if (READY_STATES.has(result.state)) {
        backendUrl = result.backendUrl ?? null;
        ready = true;
        setTutorParts(result.state);
        // the server rebuilds the snapshot when it starts, so read the settings again
        accessibility.refresh().catch(() => {});
        if (view.kind === "topic") topicNotes.load(view.id);
        if (view.kind === "project") projectPage.load(view.id);
        loadMenu();
        if (view.kind === "chat" && conv && !conv.loaded) openChat(conv.id);
        render();
      }
      return undefined;
    }).catch(() => {
      if (waker === current) wakingNow = false;
      setStatus("offline");
      els.wakeRetry.hidden = false;
      setText(els.note, WAKE_MESSAGES.wakeFailed);
    });
  }
  function wakeAgain() {
    if (token && !wakingNow) startWaking();
  }

  // ---------- noticing the tutor has gone to sleep (owner's request, 3 Dec 2026) ----------
  // Every 5 minutes while the page is showing, and when he comes back to the tab, the Worker is asked
  // whether the Codespace is still running. The Worker answers from GitHub, so this never wakes the
  // Codespace or keeps it awake. If it has stopped, the light says Resting; tapping it wakes the tutor.
  const SLEEP_CHECK_MS = 5 * 60_000;
  let wakingNow = false;
  let lastCheck = 0;
  let sleepTimer = null;
  async function checkAsleep({ force = false } = {}) {
    if (!token || !ready || wakingNow || doc.hidden) return;
    if (!force && Date.now() - lastCheck < 60_000) return;
    lastCheck = Date.now();
    const r = await workerRequest({ workerUrl: config.workerUrl, path: "status", token });
    if (!ready || wakingNow) return;
    if (r.kind === "auth") { signedOut(); return; }
    if (r.kind === "ok" && typeof r.body?.state === "string" && r.body.state !== "Available") tutorResting();
  }
  function tutorResting() {
    waker?.stop?.();
    ready = false;
    setStatus("offline");
    setTutorParts("waiting");
    setText(els.note, CHAT_TEXT.resting);
    render();
  }
  els.tutorCheck?.addEventListener("click", () => {
    if (!token || wakingNow) return;
    setText(els.note, "");
    startWaking();
  });
  doc.addEventListener("visibilitychange", () => {
    if (doc.hidden) return;
    setTopAway(false);
    checkAsleep({ force: true });
  });
  els.wakeRetry.addEventListener("click", () => {
    if (!token) return;
    setText(els.note, "");
    startWaking();
  });

  // ---------- start ----------
  function startSession(pass) {
    token = pass.token;
    sharedComputer = pass.payload?.shared === true;
    els.signIn.hidden = true;
    els.shell.hidden = false;
    // WP-159: Today is the first step of this visit's history
    if (!trail.length) remember();
    accessibility.start({ token, shared: sharedComputer }).catch(() => {});
    // the display name he chose shows in the menu; the tab title and icon stay "Study" (public)
    workerRequest({ workerUrl: config.workerUrl, path: "snapshot", token })
      .then((r) => { if (r.kind === "ok") side?.setAppName?.(r.body?.appName); }).catch(() => {});
    render();
    side.render();
    loadMenu();
    capture?.start(token);
    notebook?.start(token);
    startWaking();
    if (sleepTimer) win.clearInterval?.(sleepTimer);
    sleepTimer = win.setInterval?.(() => checkAsleep(), SLEEP_CHECK_MS) ?? null;
  }

  // WP-167 (A-043): screenshots shared from Android's share menu wait in the service worker's cache
  // until he's signed in (owner's choice 3A), then go straight off as one brief (1A, 2B, 4A). He
  // still checks the details before a task is made.
  let sharing = false;
  async function pickUpShared() {
    if (sharing || !win.caches) return;
    sharing = true;
    try {
      const { files, extra } = await takeShared(win.caches);
      if (!files.length || !token) return;
      newChat();
      render();
      let file = files[0];
      if (files.length > 1) {
        try { file = await joinImages(files); } catch { file = null; }
      }
      if (!file) { setText(els.note, SHARE_TEXT.unreadable); await clearShared(win.caches); return; }
      const label = files.length > 1 ? SHARE_TEXT.labelJoined(files.length) : SHARE_TEXT.label;
      const { sent } = await cards.addFiles([file], "gallery", { label, excerpt: "" });
      if (sent) await clearShared(win.caches);
      if (extra) setText(els.note, SHARE_TEXT.tooMany);
    } finally {
      sharing = false;
    }
  }

  // WP-167: the service worker receives screenshots shared from Android's share menu
  win.navigator?.serviceWorker?.register?.("sw.js")?.catch?.(() => {});
  // the share opens ./?shared=1; tidy the address so a reload doesn't look like a new share
  if (/[?&]shared=1\b/.test(win.location?.search ?? "")) win.history?.replaceState?.(null, "", win.location.pathname + (win.location.hash ?? ""));
  // coming back from sign-in: take the pass (or error) out of the address bar straight away
  const fragment = readFragment(win.location?.hash ?? "");
  if (fragment) {
    win.history?.replaceState?.(null, "", win.location.pathname + win.location.search);
    if (fragment.error) { showSignIn(fragment.error); return { state: () => ({ view, ready }) }; }
    const checked = checkNewPass(fragment.pass, ROLE);
    if (checked.error) { showSignIn(checked.error); return { state: () => ({ view, ready }) }; }
    savePass({ token: fragment.pass, payload: checked.payload, local, session });
  }
  const pass = loadPass({ role: ROLE, local, session });
  if (!pass?.token) {
    showSignIn(pass?.expired ? "pass-expired" : undefined);
    return { state: () => ({ view, ready }) };
  }
  startSession(pass);
  pickUpShared();
  return { state: () => ({ view, ready, conv, menu: menuData }) };
}

if (typeof document !== "undefined" && document.getElementById("shell")) initChat();
