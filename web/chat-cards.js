// WP-132a (A-013 §6): what the "+" menu adds to a chat. A photo, file or pasted task is sent as now
// (photos and files to the Worker inbox, pasted text to the paste route), read by the tutor, then
// shown as a "Check the details" card in the chat; confirming it creates the task and links the chat
// to it. "Add a source" is a short card for the chat's task. WP-117b: "Add my draft" is a card in a
// Review my work chat: he pastes his draft or adds it as a file or photos, the tutor reviews it, and the
// feedback is shown in the card. Cards live on the page only: the task, its upload, the source, the
// draft and its feedback are what the server keeps. Built with textContent only.
import { CAPTURE_MESSAGES, FILE_ACCEPT, failureMessage, newClientId, prepareCapture, sendCapture, uploadIdFor } from "./shared/capture.js";
import { DRAFT_MAX, DRAFT_POLL, DRAFT_TEXT, draftInput } from "./shared/drafts.js";
import { feedbackCard, pinnedFor, challengeFor } from "./task-drafts.js";
import { createSpellCheck } from "./spelling.js";
import {
  ANCHOR_LABELS, CHECK_MESSAGES, KIND_LABELS, OFFERED_KINDS, WORK_TYPES, WORK_TYPE_LABELS, checkPlan, chipText, confirmationBody,
  formatDeadline, initialChips, initialUndone, pasteBody,
} from "./shared/task-check.js";
import { apiErrorMessage } from "./shared/api.js";
import { make } from "./side-menu.js";

export const CARD_TEXT = Object.freeze({
  pasted: "Pasted task",
  photo: "Photo of a task",
  sent: "Your photo or file",
  file: "File",
  sending: "Sending…",
  arriving: "Sent. The tutor will read it in a moment…",
  reading: CHECK_MESSAGES.reading,
  waitingTutor: "Sent. It'll be read once the tutor's ready.",
  slow: "This is taking longer than usual. It'll be in Photos & files once it's read.",
  checkHeading: "Check the details",
  checkIntro: "I read this from what you sent. Change anything that's wrong, then add it.",
  title: "Title",
  due: "When is it due?",
  dueHint: "Leave it blank if you don't know yet.",
  question: "The question",
  details: "Key details",
  // WP-135 (A-015 §1): all optional
  more: "More about the task (all optional)",
  kind: "What is it for?",
  workType: "What kind of work is it?",
  marks: "Marks available",
  wordCount: "Word count",
  markScheme: "Mark scheme or level descriptors",
  markSchemeHint: "Paste it if you have it. It helps the tutor see what the marker looks for.",
  notSure: "Not sure",
  add: "Add to my tasks",
  adding: "Adding…",
  added: (title) => `Added to your tasks: “${title}”.`,
  already: CHECK_MESSAGES.alreadyAdded,
  notBrief: CHECK_MESSAGES.notBrief,
  sourceHeading: "Add a source you found yourself",
  sourceTitle: "Title",
  sourceAuthor: "Author or publisher, if you know it",
  sourceLink: "Link, if it has one",
  sourceAdd: "Add this source",
  sourceAdded: (title) => `Source added: “${title}”. It's on the task's page.`,
  needTitle: "Please give it a title.",
  cancel: "Cancel",
  sendFailed: "Couldn't send it. Check your connection, then add it again.",
  prompt: "Added. What do you think the question is asking you to do? Have a go in a sentence, however rough.",
});

const POLL_MS = 3000;
const POLL_LIMIT_MS = 4 * 60_000;
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextKey = 0;

/**
 * api: the tutor's calls; getToken(): the pass; isReady(): the tutor answers; onChange(): redraw;
 * onAdded(task): a task was confirmed. onReviewed(taskId): a draft was reviewed.
 * Returns { addPaste, addFiles, addSource, addDraft, list, render, clear }.
 */
export function createChatCards({
  doc = document, api, workerUrl, getToken, isReady = () => true, resizeImage, onChange = () => {}, onAdded = () => {},
  onReviewed = () => {}, sleep = defaultSleep, now = () => Date.now(),
}) {
  let cards = [];
  let generation = 0;
  const change = () => onChange();

  function newCard(fields) {
    // at: when it was added, so the chat shows cards and messages in the order they happened
    const card = { key: `card-${(nextKey += 1)}`, at: now(), state: "sending", message: "", ...fields };
    cards.push(card);
    change();
    return card;
  }

  /** Follows an upload until it is read: 404 while it travels from the inbox; "processing" while read. */
  async function follow(card) {
    const mine = generation;
    const started = now();
    for (;;) {
      if (mine !== generation) return;
      if (now() - started > POLL_LIMIT_MS) { card.state = "note"; card.message = CARD_TEXT.slow; change(); return; }
      if (!isReady()) {
        card.state = "note"; card.message = CARD_TEXT.waitingTutor; change();
        await sleep(POLL_MS);
        continue;
      }
      const r = await api.openUpload(card.uploadId);
      if (mine !== generation) return;
      if (r.kind === "ok" && r.body?.upload) {
        const view = r.body.upload;
        if (view.status === "processing") {
          card.state = "note"; card.message = CARD_TEXT.reading; change();
        } else if (view.taskId) {
          card.state = "note"; card.message = CARD_TEXT.already; change(); return;
        } else if (view.status === "failed") {
          card.state = "note"; card.message = failureMessage(view.failureReason); change(); return;
        } else if (view.contentKind !== "brief" || !view.proposal) {
          card.state = "note"; card.message = CARD_TEXT.notBrief; change(); return;
        } else {
          const plan = checkPlan(view, initialUndone(view));
          card.view = view;
          const v = plan.values;
          card.values = {
            title: v.title ?? "", deadline: v.deadline ?? "", question: v.question ?? "",
            kind: v.kind ?? "", workType: v.workType ?? "", marks: v.marks ?? "", wordCount: v.wordCount ?? "", markScheme: v.markScheme ?? "",
          };
          // open when the brief gave any of them, so he sees what was read
          card.moreOpen = ["kind", "workType", "marks", "wordCount", "markScheme"].some((k) => v[k] !== null && v[k] !== undefined && v[k] !== "");
          card.state = "check";
          change();
          return;
        }
      } else if (r.kind === "http" && r.status === 404) {
        card.state = "note"; card.message = CARD_TEXT.arriving; change();
      } else if (r.kind === "auth") {
        card.state = "note"; card.message = apiErrorMessage(r); change(); return;
      }
      await sleep(POLL_MS);
    }
  }

  // ---------- adding ----------
  async function addPaste(text, deadline) {
    const checked = pasteBody({ text, deadline });
    if (checked.error) return { error: checked.error, field: checked.field };
    const clientId = newClientId({ source: "paste" });
    const card = newCard({ kind: "task", label: CARD_TEXT.pasted, excerpt: checked.text.slice(0, 280) });
    const r = await api.pasteBrief({ clientId, text: checked.text, deadline: checked.deadline });
    if (r.kind !== "ok") { card.state = "note"; card.message = apiErrorMessage(r); change(); return { ok: false }; }
    card.uploadId = r.body?.upload?.id ?? uploadIdFor(clientId);
    follow(card);
    return { ok: true };
  }

  // WP-167: label (a shared screenshot) and the count sent, so a share is cleared only once it's gone
  async function addFiles(files, source, { label, excerpt } = {}) {
    let sentCount = 0;
    for (const file of Array.from(files ?? [])) {
      const clientId = newClientId({ source });
      const card = newCard({ kind: "task", label: label ?? (source === "file" ? CARD_TEXT.file : CARD_TEXT.photo), excerpt: excerpt ?? file?.name ?? "" });
      let prepared;
      try { prepared = await prepareCapture({ file, resizeImage }); } catch { prepared = { error: "unreadable" }; }
      if (prepared?.error) { card.state = "note"; card.message = CAPTURE_MESSAGES[prepared.error] ?? CAPTURE_MESSAGES.unreadable; change(); continue; }
      const sent = await sendCapture({
        workerUrl, token: getToken(), clientId, mimeType: prepared.mimeType, source, contentKind: "brief",
        capturedAt: new Date(now()).toISOString(), base64: prepared.base64,
      });
      if (sent.kind !== "ok") { card.state = "note"; card.message = sent.kind === "tooBig" ? CAPTURE_MESSAGES.tooBig : sent.kind === "auth" ? apiErrorMessage(sent) : CARD_TEXT.sendFailed; change(); continue; }
      card.uploadId = uploadIdFor(clientId);
      sentCount += 1;
      follow(card);
    }
    return { sent: sentCount };
  }

  // WP-134a: a photo or file sent earlier (from Photos & files), followed to Check the details
  function addUpload(uploadId) {
    const card = newCard({ kind: "task", label: CARD_TEXT.sent, excerpt: "" });
    card.uploadId = uploadId;
    follow(card);
    return card;
  }

  function addSource(taskId) {
    return newCard({ kind: "source", taskId, state: "form", values: { title: "", author: "", url: "" } });
  }

  // ---------- drafts (WP-117b, A-019) ----------
  function addDraft(taskId, { revised = false } = {}) {
    // WP-118: Check my spelling on what he pasted, and the Spelling and punctuation panel beside the review
    return newCard({
      kind: "draft", taskId, revised, state: "form", values: { text: "" }, files: [],
      spellBefore: createSpellCheck({ api, onChange: change }), spell: createSpellCheck({ api, onChange: change }),
    });
  }

  // Waits until the files are read (the draft says "reading" until then), then asks for the review.
  async function awaitRead(card) {
    const mine = generation;
    const started = now();
    for (;;) {
      if (mine !== generation) return false;
      if (now() - started > DRAFT_POLL.limitMs) { card.state = "note"; card.message = DRAFT_TEXT.slow; change(); return false; }
      const r = await api.listDrafts(card.taskId);
      if (mine !== generation) return false;
      if (r.kind === "auth") { card.state = "note"; card.message = apiErrorMessage(r); change(); return false; }
      const d = r.kind === "ok" ? (r.body?.drafts ?? []).find((x) => x.id === card.draftId) : null;
      if (d?.state === "ready") return true;
      if (d?.state === "failed") { card.state = "form"; card.files = []; card.message = DRAFT_TEXT.unreadable; change(); return false; }
      await sleep(DRAFT_POLL.stepMs);
    }
  }

  async function reviewCard(card) {
    card.state = "reviewing"; card.message = ""; change();
    // B1: the spelling check runs beside the review, every time; its panel starts closed
    if (card.spell.state.status === "idle") card.spell.run({ taskId: card.taskId, draftId: card.draftId });
    const r = await api.reviewDraft(card.taskId, card.draftId);
    if (r.kind !== "ok" || !r.body?.feedback) { card.state = "retry"; card.message = apiErrorMessage(r); change(); return; }
    card.state = "feedback";
    card.feedback = r.body.feedback;
    card.pin = {};
    card.challenge = {};
    change();
    onReviewed(card.taskId);
  }

  async function sendDraft(card) {
    if (card.state !== "form") return;
    const given = draftInput({ text: card.values.text, files: card.files });
    if (given.error) { card.message = given.error; change(); return; }
    card.message = "";
    let r;
    if (given.text) {
      card.state = "saving"; card.excerpt = given.text.slice(0, 280); change();
      r = await api.addDraft(card.taskId, { text: given.text });
    } else {
      card.state = "sending"; card.excerpt = given.files.map((f) => f?.name).filter(Boolean).join(", "); change();
      const ids = [];
      for (const file of given.files) {
        const source = String(file?.type ?? "").startsWith("image/") ? "gallery" : "file";
        const clientId = newClientId({ source });
        let prepared;
        try { prepared = await prepareCapture({ file, resizeImage }); } catch { prepared = { error: "unreadable" }; }
        if (prepared?.error) { card.state = "form"; card.message = CAPTURE_MESSAGES[prepared.error] ?? CAPTURE_MESSAGES.unreadable; change(); return; }
        const sent = await sendCapture({
          workerUrl, token: getToken(), clientId, mimeType: prepared.mimeType, source, contentKind: "own",
          capturedAt: new Date(now()).toISOString(), base64: prepared.base64,
        });
        if (sent.kind !== "ok") {
          card.state = "form";
          card.message = sent.kind === "tooBig" ? CAPTURE_MESSAGES.tooBig : sent.kind === "auth" ? apiErrorMessage(sent) : DRAFT_TEXT.sendFailed;
          change();
          return;
        }
        ids.push(clientId);
      }
      r = await api.addDraft(card.taskId, { files: ids });
    }
    if (r.kind !== "ok" || !r.body?.draft?.id) { card.state = "form"; card.message = apiErrorMessage(r); change(); return; }
    card.draftId = r.body.draft.id;
    card.version = r.body.draft.version;
    if (r.body.draft.state !== "ready") {
      card.state = "reading"; change();
      if (!(await awaitRead(card))) return;
    }
    await reviewCard(card);
  }

  function draftForm(card) {
    const form = make(doc, "form", { className: "card-form", attrs: { novalidate: "", "aria-labelledby": `${card.key}-h` } });
    form.append(make(doc, "h3", { text: card.revised ? DRAFT_TEXT.revisedHeading : DRAFT_TEXT.heading, attrs: { id: `${card.key}-h` } }));
    form.append(make(doc, "p", { className: "hint", text: DRAFT_TEXT.intro }));
    const textId = `${card.key}-text`;
    form.append(
      make(doc, "label", { text: DRAFT_TEXT.pasteLabel, attrs: { for: textId } }),
      make(doc, "p", { className: "hint", text: DRAFT_TEXT.pasteHint, attrs: { id: `${textId}-hint` } }),
    );
    const area = make(doc, "textarea", { attrs: { id: textId, rows: "8", maxlength: String(DRAFT_MAX), "aria-describedby": `${textId}-hint` } });
    area.value = card.values.text;
    area.addEventListener("input", () => { card.values.text = area.value; });
    form.append(area);
    form.append(card.spellBefore.render(doc, `${card.key}-before`, { body: () => ({ text: area.value, taskId: card.taskId }) }));
    const filesId = `${card.key}-files`;
    form.append(
      make(doc, "label", { text: DRAFT_TEXT.filesLabel, attrs: { for: filesId } }),
      make(doc, "p", { className: "hint", text: DRAFT_TEXT.filesHint, attrs: { id: `${filesId}-hint` } }),
    );
    if (card.files.length) {
      const row = make(doc, "p", { className: "draft-files" });
      row.append(make(doc, "span", { text: `${DRAFT_TEXT.chosen(card.files.length)} ` }));
      const remove = make(doc, "button", { className: "link-button", text: DRAFT_TEXT.clearFiles, attrs: { type: "button" } });
      remove.addEventListener("click", () => { card.files = []; change(); });
      row.append(remove);
      form.append(row);
    } else {
      const input = make(doc, "input", { attrs: { id: filesId, type: "file", multiple: "", accept: FILE_ACCEPT, "aria-describedby": `${filesId}-hint` } });
      input.addEventListener("change", () => { card.files = Array.from(input.files ?? []); card.message = ""; change(); });
      form.append(input);
    }
    const send = make(doc, "button", { className: "primary", text: DRAFT_TEXT.send, attrs: { type: "submit" } });
    send.disabled = !isReady();
    const cancel = make(doc, "button", { className: "secondary", text: DRAFT_TEXT.cancel, attrs: { type: "button" } });
    cancel.addEventListener("click", () => { cards = cards.filter((c) => c !== card); change(); });
    const row = make(doc, "div", { className: "dialog-actions" });
    row.append(send, cancel);
    form.append(row);
    if (card.message) form.append(make(doc, "p", { className: "card-error", text: card.message, attrs: { role: "alert" } }));
    form.addEventListener("submit", (e) => { e?.preventDefault?.(); return sendDraft(card); });
    return form;
  }

  function draftBody(card) {
    const box = make(doc, "div", { className: "card" });
    if (card.state === "form") { box.append(draftForm(card)); return box; }
    const waiting = { saving: DRAFT_TEXT.saving, sending: DRAFT_TEXT.sending, reading: DRAFT_TEXT.reading, reviewing: DRAFT_TEXT.reviewing };
    if (waiting[card.state]) { box.append(make(doc, "p", { className: "hint", text: waiting[card.state], attrs: { role: "status" } })); return box; }
    if (card.state === "note") { box.append(make(doc, "p", { className: "hint", text: card.message })); return box; }
    if (card.state === "retry") {
      box.append(make(doc, "p", { className: "card-error", text: card.message, attrs: { role: "alert" } }));
      const again = make(doc, "button", { className: "secondary", text: DRAFT_TEXT.send, attrs: { type: "button" } });
      again.disabled = !isReady();
      again.addEventListener("click", () => reviewCard(card));
      box.append(again);
      return box;
    }
    // WP-163 (A-040 §2): his draft with the improvements pinned to his words, and the Word download
    card.pin ??= {};
    const pinned = card.draftId ? pinnedFor({ api, doc, taskId: card.taskId, draftId: card.draftId, id: `${card.key}-pin`, state: card.pin, redraw: change, failed: (r) => apiErrorMessage(r) }) : null;
    // WP-165 (choice 2A): I don't agree on the latest draft's feedback only
    card.challenge ??= {};
    const newer = cards.some((c) => c !== card && c.taskId === card.taskId && c.feedback && c.feedback.version > (card.feedback?.version ?? 0));
    const challenge = card.feedback?.id && card.feedback.outcome === "reviewed" && !newer
      ? challengeFor({ api, doc, taskId: card.taskId, feedbackId: card.feedback.id, id: `${card.key}-ch`, state: card.challenge, redraw: change, failed: (r) => apiErrorMessage(r), onFeedback: (view) => { card.feedback = view; } })
      : null;
    box.append(feedbackCard(doc, card.feedback, { id: `${card.key}-fb`, pinned, challenge }));
    box.append(card.spell.render(doc, `${card.key}-spell`, { panel: true, body: { taskId: card.taskId, draftId: card.draftId } }));
    box.append(make(doc, "p", { className: "hint", text: DRAFT_TEXT.askHint }));
    const revise = make(doc, "button", { className: "secondary", text: DRAFT_TEXT.revise, attrs: { type: "button", id: `${card.key}-revise` } });
    revise.addEventListener("click", () => {
      const next = addDraft(card.taskId, { revised: true });
      setTimeout(() => doc.getElementById?.(`${next.key}-text`)?.focus?.(), 0);
    });
    box.append(revise);
    return box;
  }

  // ---------- confirming ----------
  async function addTask(card) {
    if (card.state !== "check") return;
    const plan = checkPlan(card.view, initialUndone(card.view));
    const c = card.values;
    const values = {
      ...plan.values, title: c.title, deadline: c.deadline || null, question: c.question,
      kind: c.kind || null, workType: c.workType || null, marks: c.marks, wordCount: c.wordCount,
      markScheme: c.markScheme, markSchemeEdited: c.markScheme !== (plan.values.markScheme ?? ""),
    };
    const built = confirmationBody({
      values, chips: initialChips(card.view.proposal), undone: initialUndone(card.view), questionEdited: card.values.question !== (plan.values.question ?? ""),
    });
    if (built.errors) { card.message = built.errors[0].message; change(); return; }
    card.state = "adding"; card.message = ""; change();
    const r = await api.confirmUpload(card.uploadId, built.body);
    const taskId = r.kind === "ok" ? r.body?.task?.id : r.status === 409 ? r.body?.taskId : null;
    if (!taskId) { card.state = "check"; card.message = apiErrorMessage(r); change(); return; }
    card.state = "done";
    card.message = CARD_TEXT.added(card.values.title);
    change();
    onAdded({ id: taskId, title: card.values.title, stage: r.body?.task?.stage ?? "not-started" });
  }

  async function saveSource(card) {
    const title = card.values.title.replace(/\s+/g, " ").trim();
    if (!title) { card.message = CARD_TEXT.needTitle; change(); return; }
    card.state = "adding"; change();
    const body = { title, taskId: card.taskId };
    if (card.values.author.trim()) body.author = card.values.author.trim();
    if (card.values.url.trim()) body.url = card.values.url.trim();
    const r = await api.addOwnSource(body);
    if (r.kind !== "ok") { card.state = "form"; card.message = apiErrorMessage(r); change(); return; }
    card.state = "done";
    card.message = CARD_TEXT.sourceAdded(title);
    change();
  }

  // ---------- drawing ----------
  function field(card, name, label, { type = "text", hint = null, area = false, inputmode = null } = {}) {
    const id = `${card.key}-${name}`;
    const parts = [make(doc, "label", { text: label, attrs: { for: id } })];
    if (hint) parts.push(make(doc, "p", { className: "hint", text: hint, attrs: { id: `${id}-hint` } }));
    const attrs = { id, ...(area ? { rows: "3" } : { type }), ...(hint ? { "aria-describedby": `${id}-hint` } : {}), ...(inputmode ? { inputmode, min: "0" } : {}) };
    const input = make(doc, area ? "textarea" : "input", { attrs });
    input.value = card.values[name] ?? "";
    input.addEventListener("input", () => { card.values[name] = input.value; });
    parts.push(input);
    if (type === "date") {
      const uk = make(doc, "p", { className: "hint", text: formatDeadline(input.value) });
      input.addEventListener("input", () => { uk.textContent = formatDeadline(input.value); });
      parts.push(uk);
    }
    return parts;
  }

  function choice(card, name, label, options, labels) {
    const id = `${card.key}-${name}`;
    const select = make(doc, "select", { attrs: { id } });
    for (const value of ["", ...options]) {
      const o = make(doc, "option", { text: value ? labels[value] ?? value : CARD_TEXT.notSure, attrs: { value } });
      if ((card.values[name] ?? "") === value) o.setAttribute("selected", "");
      select.append(o);
    }
    select.value = card.values[name] ?? "";
    select.addEventListener("change", () => { card.values[name] = select.value; });
    return [make(doc, "label", { text: label, attrs: { for: id } }), select];
  }

  // WP-135: what it's for, the kind of work, marks, word count and mark scheme, all optional
  function moreDetails(card) {
    const box = make(doc, "details", { className: "more card-more" });
    if (card.moreOpen) box.setAttribute("open", "");
    box.open = card.moreOpen === true;
    box.addEventListener("toggle", () => { card.moreOpen = box.open === true; });
    box.append(make(doc, "summary", { text: CARD_TEXT.more }));
    // an older task's kind stays choosable; new ones are offered the current list
    const kinds = card.values.kind && !OFFERED_KINDS.includes(card.values.kind) ? [...OFFERED_KINDS, card.values.kind] : OFFERED_KINDS;
    box.append(...choice(card, "kind", CARD_TEXT.kind, kinds, KIND_LABELS));
    box.append(...choice(card, "workType", CARD_TEXT.workType, WORK_TYPES, WORK_TYPE_LABELS));
    box.append(...field(card, "marks", CARD_TEXT.marks, { type: "number", inputmode: "numeric" }));
    box.append(...field(card, "wordCount", CARD_TEXT.wordCount, { type: "number", inputmode: "numeric" }));
    box.append(...field(card, "markScheme", CARD_TEXT.markScheme, { area: true, hint: CARD_TEXT.markSchemeHint }));
    return box;
  }

  function render(card) {
    const li = make(doc, "li", { className: "message chat-card", attrs: { id: card.key, tabindex: "-1" } });
    if (card.kind === "draft") {
      if (card.excerpt) {
        const you = make(doc, "div", { className: "message-you" });
        const p = make(doc, "p");
        p.append(make(doc, "span", { className: "card-label", text: card.version ? `Draft ${card.version}` : DRAFT_TEXT.heading }));
        p.append(make(doc, "span", { className: "card-excerpt", text: card.excerpt }));
        you.append(p);
        li.append(you);
      }
      li.append(draftBody(card));
      return li;
    }
    if (card.kind === "task") {
      const you = make(doc, "div", { className: "message-you" });
      const p = make(doc, "p");
      p.append(make(doc, "span", { className: "card-label", text: card.label }));
      if (card.excerpt) p.append(make(doc, "span", { className: "card-excerpt", text: card.excerpt }));
      you.append(p);
      li.append(you);
    }
    const box = make(doc, "div", { className: "card" });
    if (card.state === "sending") box.append(make(doc, "p", { className: "hint", text: CARD_TEXT.sending }));
    else if (card.state === "note" || card.state === "done") box.append(make(doc, "p", { className: card.state === "done" ? "card-done" : "hint", text: card.message }));
    else if (card.kind === "task") {
      const form = make(doc, "form", { className: "card-form", attrs: { novalidate: "", "aria-labelledby": `${card.key}-h` } });
      form.append(make(doc, "h3", { text: CARD_TEXT.checkHeading, attrs: { id: `${card.key}-h` } }), make(doc, "p", { className: "hint", text: CARD_TEXT.checkIntro }));
      form.append(...field(card, "title", CARD_TEXT.title));
      form.append(...field(card, "deadline", CARD_TEXT.due, { type: "date", hint: CARD_TEXT.dueHint }));
      form.append(...field(card, "question", CARD_TEXT.question, { area: true }));
      const chips = initialChips(card.view?.proposal).filter((c) => c.type !== "question");
      if (chips.length) {
        form.append(make(doc, "p", { className: "card-sub", text: CARD_TEXT.details }));
        const ul = make(doc, "ul", { className: "card-details" });
        for (const c of chips) ul.append(make(doc, "li", { text: `${ANCHOR_LABELS[c.type] ?? c.type}: ${chipText(c, card.values.question)}` }));
        form.append(ul);
      }
      form.append(moreDetails(card));
      const add = make(doc, "button", { className: "primary", text: card.state === "adding" ? CARD_TEXT.adding : CARD_TEXT.add, attrs: { type: "submit" } });
      add.disabled = card.state === "adding";
      const row = make(doc, "div", { className: "dialog-actions" });
      row.append(add);
      form.append(row);
      if (card.message) form.append(make(doc, "p", { className: "card-error", text: card.message, attrs: { role: "alert" } }));
      form.addEventListener("submit", (e) => { e?.preventDefault?.(); return addTask(card); });
      box.append(form);
    } else {
      const form = make(doc, "form", { className: "card-form", attrs: { novalidate: "", "aria-labelledby": `${card.key}-h` } });
      form.append(make(doc, "h3", { text: CARD_TEXT.sourceHeading, attrs: { id: `${card.key}-h` } }));
      form.append(...field(card, "title", CARD_TEXT.sourceTitle), ...field(card, "author", CARD_TEXT.sourceAuthor), ...field(card, "url", CARD_TEXT.sourceLink, { type: "url" }));
      const add = make(doc, "button", { className: "primary", text: card.state === "adding" ? CARD_TEXT.adding : CARD_TEXT.sourceAdd, attrs: { type: "submit" } });
      add.disabled = card.state === "adding";
      const cancel = make(doc, "button", { className: "secondary", text: CARD_TEXT.cancel, attrs: { type: "button" } });
      cancel.addEventListener("click", () => { cards = cards.filter((c) => c !== card); change(); });
      const row = make(doc, "div", { className: "dialog-actions" });
      row.append(add, cancel);
      form.append(row);
      if (card.message) form.append(make(doc, "p", { className: "card-error", text: card.message, attrs: { role: "alert" } }));
      form.addEventListener("submit", (e) => { e?.preventDefault?.(); return saveSource(card); });
      box.append(form);
    }
    li.append(box);
    return li;
  }

  return {
    addPaste, addFiles, addSource, addUpload, addDraft,
    list: () => cards,
    render,
    clear() { generation += 1; cards = []; },
  };
}
