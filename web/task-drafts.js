// WP-117b (A-019): Review my work on the page. feedbackCard() draws a review (used in the chat card
// and in the task panel). createTaskDrafts() is the task panel's "Your drafts for this task" part: each
// version with its feedback, Get feedback for one not reviewed yet, and Add a draft / Submit a revised
// version, which opens the draft card in a Review my work chat. Built with textContent only; nothing is
// kept on the device.
import { DRAFT_TEXT, draftLine, feedbackParts } from "./shared/drafts.js";
import { make } from "./notebook-parts.js";
import { createSpellCheck } from "./spelling.js";
import { askDelete } from "./delete.js";

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

/** A review, as a section: what's working, what to work on (each with one action), the idea on another topic, close matches. */
export function feedbackCard(doc, feedback, { headingLevel = "h3", id = null } = {}) {
  const parts = feedbackParts(feedback);
  const box = make(doc, "section", { className: "feedback-card", attrs: id ? { "aria-labelledby": `${id}-h` } : {} });
  if (!parts) return box;
  box.append(make(doc, headingLevel, { text: parts.heading, attrs: id ? { id: `${id}-h` } : {} }));
  if (parts.message) box.append(make(doc, "p", { text: parts.message }));
  if (parts.strength) {
    box.append(make(doc, "p", { className: "card-sub", text: DRAFT_TEXT.strength }), make(doc, "p", { text: parts.strength }));
  }
  if (parts.items.length) {
    box.append(make(doc, "p", { className: "card-sub", text: DRAFT_TEXT.improvements }));
    const ol = make(doc, "ol", { className: "feedback-items" });
    for (const item of parts.items) {
      const li = make(doc, "li");
      li.append(make(doc, "p", { className: "feedback-title", text: item.title }), make(doc, "p", { text: item.detail }));
      if (item.action) li.append(make(doc, "p", { className: "feedback-action", text: item.action }));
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
        box.append(make(doc, "summary", { text: DRAFT_TEXT.showFeedback }), feedbackCard(doc, f, { headingLevel: "h4" }));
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
    await refresh();
  }

  return {
    show(id) {
      if (id !== taskId) { taskId = id; drafts = null; feedback = []; note = ""; open.clear(); spells.clear(); }
      els.box.hidden = false;
      refresh();
    },
    setTutor(on) {
      const was = ready;
      ready = on === true;
      if (ready && !was) refresh(); else draw();
    },
    refresh,
    clear() { generation += 1; taskId = null; drafts = null; feedback = []; note = ""; reviewing = null; open.clear(); spells.clear(); els.box.hidden = true; },
  };
}
