// WP-117b (A-019): Review my work on the page. feedbackCard() draws a review (used in the chat card
// and in the task panel). createTaskDrafts() is the task panel's "Your drafts for this task" part: each
// version with its feedback, Get feedback for one not reviewed yet, and Add a draft / Submit a revised
// version, which opens the draft card in a Review my work chat. Built with textContent only; nothing is
// kept on the device.
import { DRAFT_TEXT, draftLine, feedbackParts, markedPieces } from "./shared/drafts.js";
import { make } from "./notebook-parts.js";
import { createSpellCheck } from "./spelling.js";
import { askDelete } from "./delete.js";

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

/**
 * WP-163 (A-040 §2): the pinned draft's controller for one reviewed draft. state is kept by the caller
 * (so it survives a redraw): { open, loading, result: { text, marks }, error, note, busy }.
 */
export function pinnedFor({ api, doc = document, taskId, draftId, id, state, redraw = () => {}, failed = () => "" }) {
  const base = `api/tasks/${encodeURIComponent(taskId)}/drafts/${encodeURIComponent(draftId)}`;
  const focus = (elId) => setTimeout(() => { const el = doc.getElementById?.(elId); el?.scrollIntoView?.({ block: "center" }); el?.focus?.(); }, 0);
  async function load() {
    if (state.loading) return;
    state.loading = true;
    state.error = "";
    redraw();
    const r = await api.call(`${base}/marked`);
    state.loading = false;
    if (r.kind === "ok" && typeof r.body?.text === "string") state.result = { text: r.body.text, marks: Array.isArray(r.body.marks) ? r.body.marks : [] };
    else state.error = failed(r) || DRAFT_TEXT.markedFailed;
    redraw();
  }
  return {
    state,
    id,
    load,
    async show(n) {
      state.open = true;
      if (!state.result) await load(); else redraw();
      focus(`${id}-m${n}`);
    },
    back(n) { focus(`${id}-i${n}`); },
    async download() {
      if (state.busy) return;
      state.busy = true;
      state.note = DRAFT_TEXT.downloading;
      redraw();
      const r = await api.call(`${base}/download`);
      state.busy = false;
      const file = r.kind === "ok" ? r.body?.file : null;
      state.note = file && saveFile(doc, file) ? DRAFT_TEXT.downloaded(file.filename) : (r.kind === "ok" ? DRAFT_TEXT.downloadFailed : failed(r) || DRAFT_TEXT.downloadFailed);
      redraw();
    },
  };
}

// A file from the server ({ filename, contentType, base64 }) handed to the browser to save; nothing kept.
function saveFile(doc, file) {
  if (typeof file?.base64 !== "string") return false;
  try {
    const bytes = Uint8Array.from(globalThis.atob(file.base64), (c) => c.charCodeAt(0));
    const url = globalThis.URL.createObjectURL(new globalThis.Blob([bytes], { type: file.contentType }));
    const a = doc.createElement("a");
    a.href = url;
    a.download = file.filename;
    doc.body?.append?.(a);
    a.click();
    a.remove?.();
    setTimeout(() => globalThis.URL.revokeObjectURL(url), 10_000);
    return true;
  } catch {
    return false;
  }
}

// The fold with his draft, the improvements' numbered marks (each a link to its improvement) and the download.
function markedFold(doc, parts, pinned) {
  const { state, id } = pinned;
  const box = make(doc, "details", { className: "more draft-pinned" });
  if (state.open) box.setAttribute("open", "");
  box.open = Boolean(state.open);
  box.addEventListener("toggle", () => {
    state.open = box.open;
    if (box.open && !state.result && !state.loading) pinned.load();
  });
  box.append(make(doc, "summary", { text: DRAFT_TEXT.showMarked }));
  if (state.loading) box.append(make(doc, "p", { className: "hint", text: DRAFT_TEXT.markedLoading, attrs: { role: "status" } }));
  if (state.error) box.append(make(doc, "p", { className: "card-error", text: state.error, attrs: { role: "alert" } }));
  if (state.result) {
    box.append(make(doc, "p", { className: "hint", text: DRAFT_TEXT.markedHint }));
    const text = make(doc, "p", { className: "draft-marked" });
    for (const piece of markedPieces(state.result.text, state.result.marks)) {
      if (!piece.n) { text.append(make(doc, "span", { text: piece.text })); continue; }
      const item = parts.items[piece.n - 1];
      text.append(make(doc, "mark", { text: piece.text, attrs: { id: `${id}-m${piece.n}`, tabindex: "-1" } }));
      const link = make(doc, "a", { className: "pin-num", text: String(piece.n), attrs: { href: `#${id}-i${piece.n}`, "aria-label": DRAFT_TEXT.markLabel(piece.n, item?.title ?? "") } });
      link.addEventListener("click", (e) => { e?.preventDefault?.(); pinned.back(piece.n); });
      text.append(link);
    }
    box.append(text);
  }
  const row = make(doc, "div", { className: "actions" });
  const dl = make(doc, "button", { className: "secondary", text: DRAFT_TEXT.download, attrs: { type: "button" } });
  dl.disabled = Boolean(state.busy);
  dl.addEventListener("click", () => pinned.download());
  row.append(dl);
  box.append(row);
  if (state.note) box.append(make(doc, "p", { className: "hint", text: state.note, attrs: { role: "status" } }));
  return box;
}

/**
 * A review, as a section: what's working, what to work on (each with one action), the idea on another topic,
 * close matches. With `pinned` (WP-163), each improvement links to its words in his draft and back.
 */
export function feedbackCard(doc, feedback, { headingLevel = "h3", id = null, pinned = null } = {}) {
  const parts = feedbackParts(feedback);
  const box = make(doc, "section", { className: "feedback-card", attrs: id ? { "aria-labelledby": `${id}-h` } : {} });
  if (!parts) return box;
  box.append(make(doc, headingLevel, { text: parts.heading, attrs: id ? { id: `${id}-h` } : {} }));
  if (parts.words) box.append(make(doc, "p", { className: "hint feedback-words", text: parts.words }));
  // WP-164 follow-up: the code's line when he is well under or over the limit
  if (parts.wordNote) box.append(make(doc, "p", { className: "feedback-word-note", text: parts.wordNote.text, attrs: { "data-kind": parts.wordNote.kind } }));
  if (parts.message) box.append(make(doc, "p", { text: parts.message }));
  // WP-164 (choice 3A): what happened to the earlier version's improvements, first
  if (parts.since && (parts.since.verdicts.length || parts.since.changes)) {
    const since = make(doc, "div", { className: "feedback-since" });
    since.append(make(doc, "p", { className: "card-sub", text: parts.since.heading }));
    if (parts.since.verdicts.length) {
      const ul = make(doc, "ul");
      for (const v of parts.since.verdicts) {
        const li = make(doc, "li");
        const top = make(doc, "p");
        top.append(make(doc, "span", { className: "verdict", text: v.label, attrs: { "data-verdict": v.verdict } }), make(doc, "span", { className: "feedback-title", text: ` ${v.title}` }));
        li.append(top);
        if (v.why) li.append(make(doc, "p", { text: v.why }));
        ul.append(li);
      }
      since.append(ul);
    }
    if (parts.since.changes) since.append(make(doc, "p", { className: "card-sub", text: DRAFT_TEXT.changes }), make(doc, "p", { text: parts.since.changes }));
    box.append(since);
  }
  if (parts.strengths.length) {
    box.append(make(doc, "p", { className: "card-sub", text: DRAFT_TEXT.strength }));
    if (parts.strengths.length === 1) box.append(make(doc, "p", { text: parts.strengths[0] }));
    else {
      const ul = make(doc, "ul", { className: "feedback-strengths" });
      for (const x of parts.strengths) ul.append(make(doc, "li", { text: x }));
      box.append(ul);
    }
  }
  const pin = pinned && parts.items.length ? pinned : null;
  const placed = pin?.state.result ? new Set(pin.state.result.marks.map((m) => m.n)) : null;
  if (parts.items.length) {
    box.append(make(doc, "p", { className: "card-sub", text: DRAFT_TEXT.improvements }));
    const ol = make(doc, "ol", { className: "feedback-items" });
    for (const item of parts.items) {
      const li = make(doc, "li", { attrs: pin ? { id: `${pin.id}-i${item.n}`, tabindex: "-1" } : {} });
      li.append(make(doc, "p", { className: "feedback-title", text: item.title }), make(doc, "p", { text: item.detail }));
      if (item.action) li.append(make(doc, "p", { className: "feedback-action", text: item.action }));
      if (pin && placed && !placed.has(item.n)) li.append(make(doc, "p", { className: "hint", text: DRAFT_TEXT.notPlaced }));
      else if (pin) {
        const b = make(doc, "button", { className: "link-button", text: DRAFT_TEXT.showInDraft, attrs: { type: "button" } });
        b.addEventListener("click", () => pin.show(item.n));
        li.append(b);
      }
      ol.append(li);
    }
    box.append(ol);
  }
  if (parts.illustration) {
    box.append(make(doc, "p", { className: "card-sub", text: DRAFT_TEXT.illustration }), make(doc, "p", { className: "feedback-illustration", text: parts.illustration }));
  }
  if (parts.close.length) {
    const close = make(doc, "div", { className: "feedback-close", attrs: { role: "note" } });
    close.append(make(doc, "p", { className: "card-sub", text: DRAFT_TEXT.closeHeading }), make(doc, "p", { className: "hint", text: DRAFT_TEXT.closeHint }));
    const ul = make(doc, "ul");
    for (const line of parts.close) ul.append(make(doc, "li", { text: line }));
    close.append(ul);
    box.append(close);
  }
  if (pin) box.append(markedFold(doc, parts, pin));
  return box;
}

/**
 * Returns { show(taskId), setTutor(ready), refresh(), clear() }, or null without the part.
 * failed(result): the panel's error wording (signs out on "auth"). onAdd(taskId): open the draft card.
 */
export function createTaskDrafts({ api, doc = document, failed = () => "", onAdd = () => {}, now = () => new Date() }) {
  const byId = (id) => doc.getElementById(id);
  const els = { box: byId("task-panel-drafts"), label: byId("task-panel-drafts-label"), status: byId("task-panel-drafts-status"), body: byId("task-panel-drafts-body") };
  if (Object.values(els).some((el) => !el)) return null;

  let ready = false;
  let taskId = null;
  let generation = 0;
  let drafts = null; // [draft views], null until loaded
  let feedback = []; // [feedback views]
  let reviewing = null; // the draft id being reviewed
  let note = "";
  const open = new Set(); // draft ids whose feedback is shown
  const spells = new Map(); // WP-118: draft id → its spelling check (memory only)
  const pins = new Map(); // WP-163: draft id → its pinned-draft state (memory only)
  const pinOf = (draftId) => {
    if (!pins.has(draftId)) pins.set(draftId, {});
    return pinnedFor({ api, doc, taskId, draftId, id: `tp-${draftId}`, state: pins.get(draftId), redraw: () => draw(), failed });
  };
  const spellOf = (id) => { if (!spells.has(id)) spells.set(id, createSpellCheck({ api, onChange: () => draw() })); return spells.get(id); };

  function draw() {
    const list = drafts ?? [];
    setText(els.label, drafts ? DRAFT_TEXT.panelCount(list.length) : DRAFT_TEXT.panelHeading);
    let status = reviewing ? DRAFT_TEXT.reviewing : note;
    if (!status && !ready && !drafts) status = DRAFT_TEXT.wait;
    else if (!status && !drafts) status = DRAFT_TEXT.loading;
    else if (!status && list.length === 0) status = DRAFT_TEXT.none;
    setText(els.status, status);
    const ul = make(doc, "ul", { className: "draft-list" });
    for (const d of [...list].reverse()) {
      const li = make(doc, "li", { className: "draft-item" });
      li.append(make(doc, "p", { className: "draft-line", text: draftLine(d, now()) }));
      const f = feedback.filter((x) => x.draftId === d.id).at(-1);
      if (d.state === "reading") li.append(make(doc, "p", { className: "hint", text: DRAFT_TEXT.stateReading }));
      else if (d.state === "failed") li.append(make(doc, "p", { className: "hint", text: DRAFT_TEXT.stateFailed }));
      else if (f) {
        const box = make(doc, "details", { className: "more" });
        if (open.has(d.id)) box.setAttribute("open", "");
        box.open = open.has(d.id);
        box.addEventListener("toggle", () => { if (box.open) open.add(d.id); else open.delete(d.id); });
        box.append(make(doc, "summary", { text: DRAFT_TEXT.showFeedback }), feedbackCard(doc, f, { headingLevel: "h4", id: `tp-${d.id}-fb`, pinned: pinOf(d.id) }));
        box.append(spellOf(d.id).render(doc, `draft-${d.id}`, { body: { taskId, draftId: d.id } }));
        li.append(box);
      } else {
        const b = make(doc, "button", { className: "secondary", text: DRAFT_TEXT.getFeedback, attrs: { type: "button" } });
        b.disabled = !ready || reviewing !== null;
        b.addEventListener("click", () => review(d));
        li.append(b);
      }
      // WP-122: Delete this draft (the page asks first)
      if (ready) {
        const del = make(doc, "button", { className: "link-button", text: DRAFT_TEXT.deleteDraft, attrs: { type: "button" } });
        del.addEventListener("click", () => askDelete(doc, { type: "draft", id: d.id, taskId, name: d.title, opener: del }));
        li.append(del);
      }
      ul.append(li);
    }
    const add = make(doc, "button", { className: "primary", text: list.length ? DRAFT_TEXT.revise : DRAFT_TEXT.add, attrs: { type: "button" } });
    add.disabled = !ready;
    add.addEventListener("click", () => { if (taskId) onAdd(taskId); });
    const row = make(doc, "div", { className: "actions" });
    row.append(add);
    els.body.replaceChildren(ul, row);
  }

  async function refresh() {
    const mine = ++generation;
    if (!taskId || !ready) { draw(); return; }
    const r = await api.listDrafts(taskId);
    if (mine !== generation) return;
    if (r.kind !== "ok") { note = failed(r); draw(); return; }
    drafts = Array.isArray(r.body?.drafts) ? r.body.drafts : [];
    feedback = Array.isArray(r.body?.feedback) ? r.body.feedback : [];
    note = "";
    draw();
  }

  async function review(d) {
    if (!ready || reviewing) return;
    const mine = taskId;
    reviewing = d.id;
    note = "";
    draw();
    const r = await api.reviewDraft(mine, d.id);
    reviewing = null;
    if (taskId !== mine) return;
    if (r.kind !== "ok") { note = failed(r); draw(); return; }
    open.add(d.id);
    pins.delete(d.id);
    await refresh();
  }

  return {
    show(id) {
      if (id !== taskId) { taskId = id; drafts = null; feedback = []; note = ""; open.clear(); spells.clear(); pins.clear(); }
      els.box.hidden = false;
      refresh();
    },
    setTutor(on) {
      const was = ready;
      ready = on === true;
      if (ready && !was) refresh(); else draw();
    },
    refresh,
    clear() { generation += 1; taskId = null; drafts = null; feedback = []; note = ""; reviewing = null; open.clear(); spells.clear(); pins.clear(); els.box.hidden = true; },
  };
}
