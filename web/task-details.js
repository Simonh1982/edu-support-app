// WP-135 (A-015 §1): the task panel's "Task details" part: what it's for, the kind of work, marks,
// word count and mark scheme. All optional; he can change or clear any of them. Built with
// textContent only. Optional part of the task panel: returns null if the page doesn't have it.
// Simon's task page fixes (4 Dec 2026): the due date is changed here too (blank clears it), and the
// panel's "Change the due date" link opens this part at that field.
import {
  CHECK_MESSAGES, KIND_LABELS, OFFERED_KINDS, TASK_LIMITS, WORK_TYPES, WORK_TYPE_LABELS,
} from "./shared/task-check.js";
import { make } from "./notebook-parts.js";

export const DETAILS_TEXT = Object.freeze({
  heading: "Task details",
  deadline: "Due date",
  deadlineHint: "Leave it blank if there's no due date.",
  badDeadline: "Choose a real date, or leave it blank.",
  none: "Task details: none added yet (all optional)",
  kind: "What is it for?",
  workType: "What kind of work is it?",
  marks: "Marks available",
  wordCount: "Word count",
  markScheme: "Mark scheme or level descriptors",
  markSchemeHint: "Paste it if you have it. It helps the tutor see what the marker looks for.",
  notSure: "Not sure",
  save: "Save the details",
  saving: "Saving…",
  saved: "Details saved.",
  nothing: "Nothing has changed.",
  wait: "You can change these once the tutor is ready.",
  failed: "That didn't save. Please try again.",
});

const textOf = (v) => (typeof v === "string" ? v : typeof v?.value === "string" ? v.value : "");

/** The form's values for a task (blank for anything not set). */
export function detailValues(task) {
  const t = task ?? {};
  return {
    deadline: typeof t.deadline === "string" ? t.deadline : "",
    kind: typeof t.kind === "string" ? t.kind : "",
    workType: typeof t.workType === "string" ? t.workType : "",
    marks: Number.isInteger(t.marks) ? String(t.marks) : "",
    wordCount: Number.isInteger(t.wordCount) ? String(t.wordCount) : "",
    markScheme: textOf(t.markScheme),
  };
}

/** "Task details: Essay or extended writing · 1,500 words · 20 marks · mark scheme added", or the none line. */
export function detailsSummary(task) {
  const v = detailValues(task);
  const parts = [
    WORK_TYPE_LABELS[v.workType], KIND_LABELS[v.kind],
    v.wordCount ? `${Number(v.wordCount).toLocaleString("en-GB")} words` : "",
    v.marks ? `${v.marks} ${v.marks === "1" ? "mark" : "marks"}` : "",
    v.markScheme.trim() ? "mark scheme added" : "",
  ].filter(Boolean);
  return parts.length ? `${DETAILS_TEXT.heading}: ${parts.join(" · ")}` : DETAILS_TEXT.none;
}

const whole = (text) => {
  const t = String(text ?? "").trim();
  if (!t) return null;
  return /^\d{1,7}$/.test(t) ? Number(t) : Number.NaN;
};

/**
 * The PATCH body for what he changed: { body } | { unchanged: true } | { error }. A blank field
 * clears it. The mark scheme is sent only when he changed it, so one read from the brief keeps its author.
 */
export function detailsChanges(values, task) {
  const before = detailValues(task);
  const body = {};
  const deadline = String(values.deadline ?? "").trim();
  if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return { error: DETAILS_TEXT.badDeadline };
  if (deadline !== before.deadline) body.deadline = deadline || null;
  for (const key of ["kind", "workType"]) {
    if ((values[key] ?? "") !== before[key]) body[key] = values[key] || null;
  }
  for (const [key, max, message] of [["marks", TASK_LIMITS.marks, CHECK_MESSAGES.badMarks], ["wordCount", TASK_LIMITS.wordCount, CHECK_MESSAGES.badWordCount]]) {
    const n = whole(values[key]);
    if (n !== null && !(n <= max)) return { error: message };
    if (String(values[key] ?? "").trim() !== before[key]) body[key] = n;
  }
  const scheme = String(values.markScheme ?? "").trim();
  if (scheme.length > TASK_LIMITS.markScheme) return { error: CHECK_MESSAGES.markSchemeTooLong };
  if (scheme !== before.markScheme.trim()) body.markScheme = scheme || null;
  return Object.keys(body).length ? { body } : { unchanged: true };
}

/**
 * api.updateTask(id, body); failed(result) → a message ("" when the panel handles it, e.g. signed out);
 * onSaved(task) after a save. Returns { show(taskId, task), setTutor(ready), clear() } or null.
 */
export function createTaskDetails({ api, doc = document, failed = () => "", onSaved = () => {} }) {
  const byId = (id) => doc.getElementById(id);
  const els = { box: byId("task-panel-details"), label: byId("task-panel-details-label"), body: byId("task-panel-details-body"), status: byId("task-panel-details-status") };
  if (Object.values(els).some((el) => !el)) return null;
  const dueChange = byId("task-panel-due-change");
  dueChange?.addEventListener("click", () => {
    els.box.open = true;
    byId("task-details-deadline")?.focus?.();
  });
  let current = null; // { taskId, task, values }
  let ready = false;
  let busy = false;
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  function select(key, options, labels) {
    const id = `task-details-${key}`;
    const el = make(doc, "select", { attrs: { id } });
    for (const value of ["", ...options]) el.append(make(doc, "option", { text: value ? labels[value] ?? value : DETAILS_TEXT.notSure, attrs: { value } }));
    el.value = current.values[key];
    el.disabled = !ready || busy;
    el.addEventListener("change", () => { current.values[key] = el.value; });
    return [make(doc, "label", { text: DETAILS_TEXT[key], attrs: { for: id } }), el];
  }
  function input(key, { area = false, hint = null } = {}) {
    const id = `task-details-${key}`;
    const parts = [make(doc, "label", { text: DETAILS_TEXT[key], attrs: { for: id } })];
    if (hint) parts.push(make(doc, "p", { className: "hint", text: hint, attrs: { id: `${id}-hint` } }));
    const attrs = area
      ? { id, rows: "4", maxlength: String(TASK_LIMITS.markScheme), ...(hint ? { "aria-describedby": `${id}-hint` } : {}) }
      : key === "deadline" ? { id, type: "date", ...(hint ? { "aria-describedby": `${id}-hint` } : {}) }
      : { id, type: "number", inputmode: "numeric", min: "0" };
    const el = make(doc, area ? "textarea" : "input", { attrs });
    el.value = current.values[key];
    el.disabled = !ready || busy;
    el.addEventListener("input", () => { current.values[key] = el.value; });
    parts.push(el);
    return parts;
  }

  function render() {
    if (!current) return;
    setText(els.label, detailsSummary(current.task));
    const kinds = current.values.kind && !OFFERED_KINDS.includes(current.values.kind) ? [...OFFERED_KINDS, current.values.kind] : OFFERED_KINDS;
    const save = make(doc, "button", { className: "primary", text: busy ? DETAILS_TEXT.saving : DETAILS_TEXT.save, attrs: { type: "button" } });
    save.disabled = !ready || busy;
    save.addEventListener("click", () => saveDetails());
    const row = make(doc, "div", { className: "actions" });
    row.append(save);
    els.body.replaceChildren(
      ...input("deadline", { hint: DETAILS_TEXT.deadlineHint }),
      ...select("kind", kinds, KIND_LABELS), ...select("workType", WORK_TYPES, WORK_TYPE_LABELS),
      ...input("marks"), ...input("wordCount"), ...input("markScheme", { area: true, hint: DETAILS_TEXT.markSchemeHint }), row,
    );
    if (!ready && !busy) setText(els.status, DETAILS_TEXT.wait);
    else if (els.status.textContent === DETAILS_TEXT.wait) setText(els.status, "");
  }

  async function saveDetails() {
    if (!current || !ready || busy) return;
    const mine = current;
    const change = detailsChanges(mine.values, mine.task);
    if (change.unchanged) { setText(els.status, DETAILS_TEXT.nothing); return; }
    if (change.error) { setText(els.status, change.error); return; }
    busy = true;
    setText(els.status, DETAILS_TEXT.saving);
    render();
    const result = await api.updateTask(mine.taskId, change.body);
    busy = false;
    if (current !== mine) return;
    if (result.kind === "ok" && result.body?.task) {
      mine.task = result.body.task;
      mine.values = detailValues(mine.task);
      setText(els.status, DETAILS_TEXT.saved);
      onSaved(mine.task);
    } else {
      const message = failed(result);
      setText(els.status, result.kind === "auth" ? "" : message || DETAILS_TEXT.failed);
    }
    render();
  }

  return {
    /** The loaded Task record (or null while it loads; the part stays hidden until then). */
    show(taskId, task) {
      if (!task) { els.box.hidden = true; if (dueChange) dueChange.hidden = true; current = null; return; }
      if (current?.taskId === taskId && current.task === task) return;
      const sameTask = current?.taskId === taskId;
      current = { taskId, task, values: sameTask && !busy ? current.values : detailValues(task) };
      if (!sameTask) { els.box.open = false; setText(els.status, ""); }
      els.box.hidden = false;
      if (dueChange) dueChange.hidden = false;
      render();
    },
    setTutor(isReady) { ready = isReady === true; render(); },
    clear() { current = null; busy = false; els.box.hidden = true; if (dueChange) dueChange.hidden = true; els.body.replaceChildren(); setText(els.status, ""); },
  };
}

