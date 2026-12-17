// WP-162b (A-040 §1; owner's choices 16–17 Dec 2026): the project page. A card on the Tasks page,
// "Your <subject> project", opens it: the stage he sets, the log under the qualification's headings
// (add, edit and delete entries; Check this entry; download the log as a Word file) and the
// project's tasks. Entries are his words only. While the tutor rests the page shows the stage and
// the log's headings and dates from the snapshot, never entry text.
import { make } from "./side-menu.js";

export const PROJECT_TEXT = Object.freeze({
  cardTitle: (label) => `Your ${label} project`,
  cardSub: (stage, last) => [stage, last ? `last logged ${last}` : "nothing logged yet"].filter(Boolean).join(" · "),
  stageLabel: "Stage",
  logHeading: "Your log",
  logHint: "Write each entry in your own words, as things happen. Your log is assessed, so it must be your own work.",
  entries: (n) => (n === 1 ? "1 entry" : `${n} entries`),
  addHere: "Add an entry here",
  add: "Add an entry",
  download: "Download the log (Word)",
  downloading: "Making your log…",
  downloaded: (name) => `Saved ${name}.`,
  downloadFailed: "Couldn't make the log. Try again in a moment.",
  tasksHeading: "Tasks for your project",
  noTasks: "No tasks yet. Add one from the Tasks page, for example your proposal or your report.",
  resting: "Your entries open when the tutor is ready. You can see the dates of your entries here.",
  edited: (d) => `edited ${d}`,
  check: "Check this entry",
  checking: "Checking…",
  edit: "Edit",
  remove: "Delete",
  strength: "What's working",
  suggestions: "Try this",
  questions: "Think about",
  feedbackNote: "Use these ideas in your own words.",
  formHeading: (edit) => (edit ? "Edit your entry" : "New entry"),
  headingField: "Heading",
  dateField: "Date",
  textField: "Your entry",
  taskField: "Task (optional)",
  noTask: "No task",
  save: "Save entry",
  saving: "Saving…",
  cancel: "Cancel",
  left: (n) => `${n} characters left`,
  saved: "Entry saved.",
  needText: "Write your entry first.",
  deleteHeading: "Delete this entry?",
  deleteWhat: (heading, date) => `Your ${heading} entry from ${date} will be deleted. This can't be undone.`,
  keep: "Keep it",
  deleted: "Entry deleted.",
  failed: "Something went wrong. Try again in a moment.",
  notFound: "That project couldn't be found.",
});

// the server's STAGE_LABELS (server/domain/projects.js), checked by test/project-screen.test.js
export const PROJECT_STAGE_NAMES = Object.freeze({
  proposal: "Proposal", planning: "Planning", research: "Research", development: "Development", review: "Review", presentation: "Presentation",
});

const ENTRY_MAX = 5000;
const SHOW_LEFT_FROM = 4500;
const LONG = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const longDay = (day) => (/^\d{4}-\d{2}-\d{2}/.test(day ?? "") ? LONG.format(new Date(`${String(day).slice(0, 10)}T12:00:00Z`)) : "");
const ukToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());

/** The Tasks page card for one project: { id, label, stage, stageLabel, lastDate }. */
export function projectCard(doc, p, onOpen) {
  const b = make(doc, "button", { className: "task-card project-card", attrs: { type: "button" } });
  const words = make(doc, "span", { className: "task-card-words" });
  words.append(
    make(doc, "span", { className: "task-card-title", text: PROJECT_TEXT.cardTitle(p.label) }),
    make(doc, "span", { className: "task-card-sub", text: PROJECT_TEXT.cardSub(p.stageLabel ?? "", p.lastDate ? longDay(p.lastDate) : "") }),
  );
  b.append(words, make(doc, "span", { className: "task-card-go", text: "›", attrs: { "aria-hidden": "true" } }));
  b.addEventListener("click", () => onOpen(p.id));
  return b;
}

/**
 * The project page. api: createApi(); isReady(): the tutor is awake; snapshotFor(qualId): the
 * snapshot's copy ({ stage, log: [{ id, heading, date, edited }] }) or null; labelFor(qualId): the
 * subject's label; failed(result): a message for a failed call; onOpenTask(id); onSignedOut();
 * onChange(): something changed (the Tasks card may need refreshing); rerender(): draw the page again.
 */
export function createProjectPage({
  doc = document, api, isReady = () => false, snapshotFor = () => null, labelFor = () => "", failed = () => "",
  onOpenTask = () => {}, onSignedOut = () => {}, onChange = () => {}, rerender = () => {},
}) {
  let qualId = null;
  let data = null; // the server's page, when the tutor is ready
  let loading = false;
  let note = "";
  let form = null; // { id|null, heading, date, text, taskId, saving, error }
  const feedback = new Map(); // entry id → { busy, result, error }
  const openHeadings = new Set();
  let downloading = false;
  let downloadNote = "";
  let generation = 0;

  const dialog = make(doc, "dialog", { className: "project-dialog", attrs: { "aria-labelledby": "project-delete-heading" } });
  const dHeading = make(doc, "h2", { text: PROJECT_TEXT.deleteHeading, attrs: { id: "project-delete-heading" } });
  const dWhat = make(doc, "p");
  const dStatus = make(doc, "p", { className: "status", attrs: { role: "status", "aria-live": "polite" } });
  const dActions = make(doc, "div", { className: "dialog-actions" });
  const dKeep = make(doc, "button", { className: "primary", text: PROJECT_TEXT.keep, attrs: { type: "button" } });
  const dDelete = make(doc, "button", { className: "secondary danger", text: PROJECT_TEXT.remove, attrs: { type: "button" } });
  dActions.append(dKeep, dDelete);
  dialog.append(dHeading, dWhat, dStatus, dActions);
  doc.body?.append?.(dialog);
  let deleting = null; // { entry, opener }
  const closeDialog = () => { if (dialog.open) dialog.close(); deleting?.opener?.focus?.(); deleting = null; };
  dKeep.addEventListener("click", closeDialog);
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); closeDialog(); });
  dDelete.addEventListener("click", async () => {
    if (!deleting) return;
    dDelete.disabled = true;
    const r = await api.call(`${base()}/log/${encodeURIComponent(deleting.entry.id)}`, { method: "DELETE" });
    dDelete.disabled = false;
    if (r.kind === "auth") { closeDialog(); onSignedOut(); return; }
    if (r.kind !== "ok") { dStatus.textContent = errorOf(r); return; }
    feedback.delete(deleting.entry.id);
    deleting = null;
    if (dialog.open) dialog.close();
    note = PROJECT_TEXT.deleted;
    await load(qualId);
    onChange();
  });

  const base = () => `api/projects/${encodeURIComponent(qualId ?? "")}`;
  const errorOf = (r) => (typeof r.body?.error === "string" ? r.body.error : failed(r) || PROJECT_TEXT.failed);
  const headingLabel = (key) => data?.headings?.find((h) => h.key === key)?.label ?? key;

  async function load(id) {
    qualId = id;
    const mine = ++generation;
    if (!isReady()) { data = null; rerender(); return; }
    loading = true;
    const r = await api.call(base());
    loading = false;
    if (mine !== generation) return;
    if (r.kind === "auth") { onSignedOut(); return; }
    if (r.kind !== "ok") { data = null; note = r.status === 404 ? PROJECT_TEXT.notFound : errorOf(r); rerender(); return; }
    data = r.body;
    rerender();
  }

  /** Opens the project page fresh (form and feedback cleared). */
  function open(id) {
    if (id !== qualId) { form = null; feedback.clear(); openHeadings.clear(); downloadNote = ""; }
    note = "";
    return load(id);
  }

  async function setStage(stage) {
    if (!data || data.project.stage === stage) return;
    const r = await api.call(base(), { method: "PATCH", body: { stage } });
    if (r.kind === "auth") return onSignedOut();
    if (r.kind !== "ok") { note = errorOf(r); rerender(); return; }
    data = { ...data, project: { ...data.project, stage: r.body.stage } };
    note = "";
    rerender();
    onChange();
  }

  function startForm(entry = null, heading = null) {
    form = entry
      ? { id: entry.id, heading: entry.heading, date: entry.date, text: entry.text, taskId: entry.taskId ?? "", saving: false, error: "" }
      : { id: null, heading: heading ?? data?.headings?.[0]?.key ?? "aims", date: ukToday(), text: "", taskId: "", saving: false, error: "" };
    openHeadings.add(form.heading);
    note = "";
    rerender();
    doc.getElementById?.("project-entry-text")?.focus?.();
  }

  async function saveForm() {
    if (!form || form.saving) return;
    if (!form.text.trim()) { form.error = PROJECT_TEXT.needText; rerender(); return; }
    form.saving = true;
    form.error = "";
    rerender();
    const body = { heading: form.heading, date: form.date, text: form.text, taskId: form.taskId || null };
    const r = form.id
      ? await api.call(`${base()}/log/${encodeURIComponent(form.id)}`, { method: "PATCH", body })
      : await api.call(`${base()}/log`, { method: "POST", body });
    if (r.kind === "auth") return onSignedOut();
    if (r.kind !== "ok") { form.saving = false; form.error = errorOf(r); rerender(); return; }
    if (form.id) feedback.delete(form.id);
    openHeadings.add(form.heading);
    form = null;
    note = PROJECT_TEXT.saved;
    await load(qualId);
    onChange();
  }

  async function checkEntry(entry) {
    const f = { busy: true, result: null, error: "" };
    feedback.set(entry.id, f);
    rerender();
    const r = await api.call(`${base()}/log/${encodeURIComponent(entry.id)}/check`, { method: "POST", body: {}, timeout: 90_000 });
    f.busy = false;
    if (r.kind === "auth") return onSignedOut();
    if (r.kind === "ok") f.result = r.body;
    else f.error = errorOf(r);
    rerender();
  }

  async function download() {
    if (downloading) return;
    downloading = true;
    downloadNote = PROJECT_TEXT.downloading;
    rerender();
    const r = await api.call(`${base()}/log/download`);
    downloading = false;
    if (r.kind === "auth") return onSignedOut();
    const file = r.kind === "ok" ? r.body?.log : null;
    if (file && typeof file.base64 === "string") {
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
        downloadNote = PROJECT_TEXT.downloaded(file.filename);
      } catch {
        downloadNote = PROJECT_TEXT.downloadFailed;
      }
    } else downloadNote = errorOf(r) || PROJECT_TEXT.downloadFailed;
    rerender();
  }

  // ---------- drawing ----------
  const button = (text, cls, onClick, attrs = {}) => {
    const b = make(doc, "button", { className: cls, text, attrs: { type: "button", ...attrs } });
    b.addEventListener("click", onClick);
    return b;
  };

  function formEl() {
    const box = make(doc, "form", { className: "project-form", attrs: { "aria-labelledby": "project-form-heading", novalidate: "" } });
    box.addEventListener("submit", (e) => { e.preventDefault(); saveForm(); });
    box.append(make(doc, "h3", { text: PROJECT_TEXT.formHeading(Boolean(form.id)), attrs: { id: "project-form-heading" } }));
    const field = (label, id, control) => {
      const wrap = make(doc, "div", { className: "field" });
      wrap.append(make(doc, "label", { text: label, attrs: { for: id } }), control);
      return wrap;
    };
    const heading = make(doc, "select", { attrs: { id: "project-entry-heading" } });
    for (const h of data.headings) {
      const o = make(doc, "option", { text: h.label, attrs: { value: h.key } });
      if (h.key === form.heading) o.selected = true;
      heading.append(o);
    }
    heading.addEventListener("change", () => { form.heading = heading.value; });
    const date = make(doc, "input", { attrs: { id: "project-entry-date", type: "date", max: ukToday(), value: form.date } });
    date.value = form.date;
    date.addEventListener("change", () => { form.date = date.value; });
    const text = make(doc, "textarea", { attrs: { id: "project-entry-text", rows: "8", maxlength: String(ENTRY_MAX), "aria-describedby": "project-entry-left" } });
    text.value = form.text;
    const left = make(doc, "p", { className: "hint", attrs: { id: "project-entry-left", "aria-live": "polite" } });
    const showLeft = () => { left.textContent = form.text.length >= SHOW_LEFT_FROM ? PROJECT_TEXT.left(ENTRY_MAX - form.text.length) : ""; };
    showLeft();
    text.addEventListener("input", () => { form.text = text.value; showLeft(); });
    const task = make(doc, "select", { attrs: { id: "project-entry-task" } });
    task.append(make(doc, "option", { text: PROJECT_TEXT.noTask, attrs: { value: "" } }));
    for (const t of data.tasks ?? []) {
      const o = make(doc, "option", { text: t.title ?? "", attrs: { value: t.id } });
      if (t.id === form.taskId) o.selected = true;
      task.append(o);
    }
    task.addEventListener("change", () => { form.taskId = task.value; });
    box.append(field(PROJECT_TEXT.headingField, "project-entry-heading", heading), field(PROJECT_TEXT.dateField, "project-entry-date", date), field(PROJECT_TEXT.textField, "project-entry-text", text), left);
    if ((data.tasks ?? []).length) box.append(field(PROJECT_TEXT.taskField, "project-entry-task", task));
    if (form.error) box.append(make(doc, "p", { className: "status error", text: form.error, attrs: { role: "alert" } }));
    const actions = make(doc, "div", { className: "actions" });
    const save = make(doc, "button", { className: "primary", text: form.saving ? PROJECT_TEXT.saving : PROJECT_TEXT.save, attrs: { type: "submit" } });
    save.disabled = form.saving;
    actions.append(save, button(PROJECT_TEXT.cancel, "secondary", () => { form = null; rerender(); }));
    box.append(actions);
    return box;
  }

  function feedbackEl(entry) {
    const f = feedback.get(entry.id);
    if (!f) return null;
    const box = make(doc, "div", { className: "project-feedback", attrs: { role: "status", "aria-live": "polite" } });
    if (f.busy) { box.append(make(doc, "p", { className: "hint", text: PROJECT_TEXT.checking })); return box; }
    if (f.error) { box.append(make(doc, "p", { className: "status error", text: f.error })); return box; }
    const r = f.result ?? {};
    if (r.message) box.append(make(doc, "p", { className: "hint", text: r.message }));
    const part = (title, items) => {
      if (!items.length) return;
      box.append(make(doc, "h4", { text: title }));
      const ul = make(doc, "ul");
      for (const x of items) ul.append(make(doc, "li", { text: x }));
      box.append(ul);
    };
    part(PROJECT_TEXT.strength, r.strength ? [r.strength] : []);
    part(PROJECT_TEXT.suggestions, r.suggestions ?? []);
    part(PROJECT_TEXT.questions, r.questions ?? []);
    box.append(make(doc, "p", { className: "hint", text: PROJECT_TEXT.feedbackNote }));
    return box;
  }

  function entryEl(entry, ready) {
    const art = make(doc, "article", { className: "project-entry" });
    const when = make(doc, "p", { className: "meta" });
    when.append(make(doc, "strong", { text: longDay(entry.date) }));
    if (entry.editedAt || entry.edited) when.append(make(doc, "span", { text: ` · ${PROJECT_TEXT.edited(entry.editedAt ? longDay(entry.editedAt) : "").trim()}` }));
    art.append(when);
    if (!ready) return art;
    art.append(make(doc, "p", { className: "project-entry-text", text: entry.text }));
    const actions = make(doc, "div", { className: "actions" });
    const busy = feedback.get(entry.id)?.busy;
    const check = button(busy ? PROJECT_TEXT.checking : PROJECT_TEXT.check, "secondary", () => checkEntry(entry));
    check.disabled = Boolean(busy);
    const del = button(PROJECT_TEXT.remove, "quiet", () => {
      deleting = { entry, opener: del };
      dWhat.textContent = PROJECT_TEXT.deleteWhat(headingLabel(entry.heading), longDay(entry.date));
      dStatus.textContent = "";
      dialog.showModal?.();
      dKeep.focus?.();
    }, { "aria-label": `${PROJECT_TEXT.remove} the entry from ${longDay(entry.date)}` });
    actions.append(check, button(PROJECT_TEXT.edit, "quiet", () => startForm(entry), { "aria-label": `${PROJECT_TEXT.edit} the entry from ${longDay(entry.date)}` }), del);
    art.append(actions);
    const fb = feedbackEl(entry);
    if (fb) art.append(fb);
    return art;
  }

  /** The page for the current project. */
  function render() {
    const col = make(doc, "div", { className: "column page project-page" });
    const label = labelFor(qualId) || "EPQ";
    col.append(make(doc, "h1", { text: PROJECT_TEXT.cardTitle(label), attrs: { tabindex: "-1" } }));
    const ready = isReady() && data;
    const snap = ready ? null : snapshotFor(qualId);
    if (ready && data.project.title) col.append(make(doc, "p", { className: "meta", text: data.project.title }));
    if (!ready) col.append(make(doc, "p", { className: "hint", text: loading ? PROJECT_TEXT.checking : PROJECT_TEXT.resting }));
    if (note) col.append(make(doc, "p", { className: "status", text: note, attrs: { role: "status" } }));
    const stages = ready ? data.stages : null;
    const stage = ready ? data.project.stage : snap?.stage;

    // the stage he sets (choice 2A)
    if (stages) {
      const card = make(doc, "div", { className: "project-section" });
      card.append(make(doc, "h2", { text: PROJECT_TEXT.stageLabel, attrs: { id: "project-stage-heading" } }));
      const row = make(doc, "div", { className: "menu-subjects page-subjects", attrs: { role: "group", "aria-labelledby": "project-stage-heading" } });
      for (const s of stages) row.append(button(s.label, "menu-subject", () => setStage(s.key), { "aria-pressed": String(s.key === stage) }));
      card.append(row);
      col.append(card);
    }

    // the log
    const logCard = make(doc, "div", { className: "project-section project-log" });
    logCard.append(make(doc, "h2", { text: PROJECT_TEXT.logHeading }), make(doc, "p", { className: "hint", text: PROJECT_TEXT.logHint }));
    const headings = ready ? data.headings : HEADINGS_FALLBACK;
    const entries = ready ? data.log : (snap?.log ?? []);
    for (const h of headings) {
      const mine = entries.filter((e) => e.heading === h.key).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const d = make(doc, "details", { className: "more" });
      if (openHeadings.has(h.key)) { d.setAttribute("open", ""); d.open = true; }
      d.addEventListener("toggle", () => { if (d.open) openHeadings.add(h.key); else openHeadings.delete(h.key); });
      d.append(make(doc, "summary", { text: `${h.label} (${PROJECT_TEXT.entries(mine.length)})` }));
      if (h.prompt) d.append(make(doc, "p", { className: "hint", text: h.ao ? `${h.prompt} (${h.ao})` : h.prompt }));
      for (const e of mine) d.append(entryEl(e, ready));
      if (ready && form && !form.id && form.heading === h.key) d.append(formEl());
      else if (ready && form?.id && mine.some((e) => e.id === form.id)) d.append(formEl());
      else if (ready) d.append(button(PROJECT_TEXT.addHere, "quiet", () => startForm(null, h.key)));
      logCard.append(d);
    }
    if (ready) {
      const actions = make(doc, "div", { className: "actions" });
      const add = button(PROJECT_TEXT.add, "primary", () => startForm(null, null));
      const dl = button(downloading ? PROJECT_TEXT.downloading : PROJECT_TEXT.download, "secondary", download);
      dl.disabled = downloading || !entries.length;
      actions.append(add, dl);
      logCard.append(actions);
      if (downloadNote) logCard.append(make(doc, "p", { className: "status", text: downloadNote, attrs: { role: "status" } }));
    }
    col.append(logCard);

    // the project's tasks
    if (ready) {
      const t = make(doc, "div", { className: "project-section" });
      t.append(make(doc, "h2", { text: PROJECT_TEXT.tasksHeading }));
      if (!data.tasks.length) t.append(make(doc, "p", { className: "hint", text: PROJECT_TEXT.noTasks }));
      else {
        const ul = make(doc, "ul", { className: "card-list" });
        for (const task of data.tasks) {
          const li = make(doc, "li");
          li.append(button(task.title ?? "", "task-card", () => onOpenTask(task.id)));
          ul.append(li);
        }
        t.append(ul);
      }
      col.append(t);
    }
    return col;
  }

  return { open, load, render, get qualId() { return qualId; } };
}

// The headings' names while the tutor rests (the same order and names as the server's LOG_HEADINGS;
// checked by test/project-screen.test.js).
export const HEADINGS_FALLBACK = Object.freeze([
  { key: "aims", label: "Aims and proposal" },
  { key: "plan", label: "Planning" },
  { key: "research", label: "Research and resources" },
  { key: "advice", label: "Advice and what you did" },
  { key: "changes", label: "Decisions and changes" },
  { key: "review", label: "Review of the product" },
  { key: "presentation", label: "The presentation" },
]);
