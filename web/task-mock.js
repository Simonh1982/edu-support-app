// WP-155 (A-031 §2): the task panel's "Topics in this mock" part, for a task of kind "Mock, test or
// assessment". The app ticks the topics of the units he is studying now; he unticks any that aren't in
// it and confirms. Confirmed topics come first when he revises, and Revise offers a quiz on them.
// Built with textContent only. Optional part of the task panel: returns null if the page doesn't have it.
import { make } from "./notebook-parts.js";

export const MOCK_TEXT = Object.freeze({
  heading: "Topics in this mock",
  unconfirmed: "Topics in this mock: please check them",
  confirmedCount: (n) => `Topics in this mock: ${n} ${n === 1 ? "topic" : "topics"}`,
  intro: "We've ticked the topics you're studying now. Untick any that aren't in this mock, then confirm. They'll come first when you revise.",
  introConfirmed: "These topics come first when you revise. Change the ticks and confirm again if the mock changes.",
  subject: "Subject",
  pickSubject: "Choose a subject",
  needSubject: "Choose the subject first.",
  studyingNow: "(studying now)",
  all: "Tick all",
  none: "Untick all",
  confirm: "Confirm these topics",
  saving: "Saving…",
  saved: "Topics confirmed.",
  needOne: "Tick at least one topic.",
  loading: "Loading the topics…",
  failed: "The topics couldn't be loaded. Try again in a minute.",
  saveFailed: "That didn't save. Please try again.",
  wait: "You can choose these once the tutor is ready.",
});

/** The PATCH body for his ticks: { body } or { error }. */
export function mockChanges(view, ticked) {
  const ids = [...ticked].filter((id) => (view?.units ?? []).some((u) => u.topics.some((t) => t.id === id)));
  if (!view?.qualId) return { error: MOCK_TEXT.needSubject };
  if (!ids.length) return { error: MOCK_TEXT.needOne };
  return { body: { mockTopicIds: ids, mockConfirmed: true, qualificationId: view.qualId } };
}

/**
 * api.mockTopics(taskId, qualId?), api.updateTask(id, body); failed(result) → a message ("" when the
 * panel handles it); onSaved(task) after a save. Returns { show(taskId, task), setTutor(ready), clear() } or null.
 */
export function createTaskMock({ api, doc = document, failed = () => "", onSaved = () => {} }) {
  const byId = (id) => doc.getElementById(id);
  const els = { box: byId("task-panel-mock"), label: byId("task-panel-mock-label"), body: byId("task-panel-mock-body"), status: byId("task-panel-mock-status") };
  if (Object.values(els).some((el) => !el)) return null;
  let current = null; // { taskId, task, view, ticked: Set, loading }
  let ready = false;
  let busy = false;
  const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

  async function load(qualId = null) {
    const mine = current;
    if (!mine || !ready) return;
    mine.loading = true;
    render();
    const result = await api.mockTopics(mine.taskId, qualId);
    if (current !== mine) return;
    mine.loading = false;
    if (result.kind === "ok" && Array.isArray(result.body?.units)) {
      mine.view = result.body;
      mine.ticked = new Set(result.body.units.flatMap((u) => u.topics.filter((t) => t.checked).map((t) => t.id)));
      setText(els.status, "");
    } else {
      const message = failed(result);
      setText(els.status, result.kind === "auth" ? "" : message || MOCK_TEXT.failed);
    }
    render();
  }

  function render() {
    if (!current) return;
    const confirmed = current.task?.mockConfirmed === true;
    const count = Array.isArray(current.task?.mockTopicIds) ? current.task.mockTopicIds.length : 0;
    setText(els.label, confirmed && count ? MOCK_TEXT.confirmedCount(count) : MOCK_TEXT.unconfirmed);
    const parts = [make(doc, "p", { className: "hint", text: confirmed ? MOCK_TEXT.introConfirmed : MOCK_TEXT.intro })];
    const v = current.view;
    if (!ready && !v) {
      parts.push(make(doc, "p", { className: "hint", text: MOCK_TEXT.wait }));
    } else if (current.loading && !v) {
      parts.push(make(doc, "p", { className: "hint", text: MOCK_TEXT.loading, attrs: { role: "status" } }));
    } else if (v) {
      if (!v.qualId || !current.task?.qualificationId) {
        const id = "task-mock-subject";
        const select = make(doc, "select", { attrs: { id } });
        for (const s of [{ id: "", label: MOCK_TEXT.pickSubject }, ...(v.subjects ?? [])]) select.append(make(doc, "option", { text: s.label, attrs: { value: s.id } }));
        select.value = v.qualId ?? "";
        select.disabled = !ready || busy;
        select.addEventListener("change", () => { if (select.value) load(select.value); });
        parts.push(make(doc, "label", { text: MOCK_TEXT.subject, attrs: { for: id } }), select);
      }
      for (const [i, u] of v.units.entries()) {
        const fs = make(doc, "fieldset", { className: "mock-unit" });
        fs.append(make(doc, "legend", { text: [u.code && u.code !== u.title ? `${u.code}: ${u.title}` : u.title, u.current ? MOCK_TEXT.studyingNow : ""].filter(Boolean).join(" ") }));
        const row = make(doc, "div", { className: "actions" });
        for (const [text, on] of [[MOCK_TEXT.all, true], [MOCK_TEXT.none, false]]) {
          const b = make(doc, "button", { className: "link-button", text, attrs: { type: "button" } });
          b.disabled = !ready || busy;
          b.addEventListener("click", () => { for (const t of u.topics) (on ? current.ticked.add(t.id) : current.ticked.delete(t.id)); render(); });
          row.append(b);
        }
        fs.append(row);
        for (const [j, t] of u.topics.entries()) {
          const id = `task-mock-${i}-${j}`;
          const line = make(doc, "div", { className: "unit-choice" });
          const box = make(doc, "input", { attrs: { type: "checkbox", id, value: t.id } });
          box.checked = current.ticked.has(t.id);
          if (box.checked) box.setAttribute("checked", "");
          box.disabled = !ready || busy;
          box.addEventListener("change", () => { if (box.checked) current.ticked.add(t.id); else current.ticked.delete(t.id); });
          line.append(box, make(doc, "label", { text: t.title, attrs: { for: id } }));
          fs.append(line);
        }
        parts.push(fs);
      }
      if (v.qualId) {
        const save = make(doc, "button", { className: "primary", text: busy ? MOCK_TEXT.saving : MOCK_TEXT.confirm, attrs: { type: "button" } });
        save.disabled = !ready || busy;
        save.addEventListener("click", () => confirmTopics());
        const row = make(doc, "div", { className: "actions" });
        row.append(save);
        parts.push(row);
      }
    }
    els.body.replaceChildren(...parts);
  }

  async function confirmTopics() {
    if (!current || !ready || busy) return;
    const mine = current;
    const change = mockChanges(mine.view, mine.ticked);
    if (change.error) { setText(els.status, change.error); return; }
    busy = true;
    setText(els.status, MOCK_TEXT.saving);
    render();
    const result = await api.updateTask(mine.taskId, change.body);
    busy = false;
    if (current !== mine) return;
    if (result.kind === "ok" && result.body?.task) {
      mine.task = result.body.task;
      setText(els.status, MOCK_TEXT.saved);
      onSaved(mine.task);
    } else {
      const message = failed(result);
      setText(els.status, result.kind === "auth" ? "" : message || MOCK_TEXT.saveFailed);
    }
    render();
  }

  function hide() {
    current = null;
    busy = false;
    els.box.hidden = true;
    els.body.replaceChildren();
    setText(els.status, "");
  }

  return {
    /** The loaded Task record; shown only for a mock, test or assessment. */
    show(taskId, task) {
      if (!task || task.kind !== "assessment") { hide(); return; }
      if (current?.taskId === taskId) {
        if (current.task !== task) { current.task = task; render(); }
        return;
      }
      current = { taskId, task, view: null, ticked: new Set(), loading: false };
      setText(els.status, "");
      els.box.hidden = false;
      // until he has confirmed them, the part opens so he sees the proposal
      els.box.open = task.mockConfirmed !== true;
      if (els.box.open) els.box.setAttribute("open", ""); else els.box.removeAttribute?.("open");
      render();
      load();
    },
    setTutor(isReady) {
      const was = ready;
      ready = isReady === true;
      if (ready && !was && current && !current.view && !current.loading) load();
      else render();
    },
    clear: hide,
  };
}
