// WP-116: the task panel's "Your plan for this task" part (build spec §9.2): the planning sections
// (WP-137, A-016: fitted to the kind of work by the tutor, from a fixed library; he can add and remove
// them, and each saves when he leaves it), each answered in his own words; notebook entries pinned beside the plan as references
// (never copied in, §29); and gaps to look into, his own or the tutor's questions from "What's
// missing?". Needs the tutor; nothing is kept on the device except what he is typing, in memory.
import { GAP_MAX, PLAN_TEXT, planChanges, checkGap } from "./shared/plan.js";
import { KIND_LABELS, notebookQuery } from "./shared/notebook.js";
import { make } from "./notebook-parts.js";
import { createSpellCheck } from "./spelling.js";

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function button(doc, text, { className = "secondary", action, label } = {}) {
  const b = make(doc, "button", { className, text, attrs: { type: "button" } });
  if (action) b.dataset.action = action;
  if (label) b.setAttribute("aria-label", label);
  return b;
}

/**
 * Returns { show(taskId, { open }), setTutor(ready), refresh(), clear() }, or null without the part.
 * failed(result) gives the panel's error wording (and signs out on "auth").
 */
export function createTaskPlan({ api, doc = document, failed = () => "" }) {
  const byId = (id) => doc.getElementById(id);
  const els = { box: byId("task-panel-plan"), body: byId("task-panel-plan-body"), status: byId("task-panel-plan-status") };
  if (Object.values(els).some((el) => !el)) return null;

  let ready = false;
  let taskId = null;
  let generation = 0;
  let plan = null; // the saved plan from the server
  let notes = []; // the task's notebook entries, for pinning
  let draft = {}; // what he has typed, by section key
  let gapDraft = "";
  let busy = false;
  let finding = false;
  let fitting = false;
  let autoFitted = null; // the task the tutor was asked to fit, once per task
  let addChoice = "";
  // WP-118: Check my spelling on the plan (memory only)
  const spell = createSpellCheck({ api, onChange: () => render() });
  // his words in every section, as shown (what he has typed, else what is saved), with their labels
  const planWords = () => layoutOf()
    .map(({ key, label }) => [label, draft[key] ?? plan?.sections?.[key] ?? ""])
    .filter(([, text]) => String(text).trim())
    .map(([label, text]) => `${label}\n${text}`)
    .join("\n\n");

  const layoutOf = () => (Array.isArray(plan?.layout) ? plan.layout : []);
  const dirty = () => plan && layoutOf().some(({ key }) => (draft[key] ?? plan.sections[key] ?? "") !== (plan.sections[key] ?? ""));

  // redrawing replaces the boxes, so the one he is in keeps his place (an autosave runs as he moves on)
  function render() {
    const active = doc.activeElement;
    const keep = active && typeof active.id === "string" && els.body.contains?.(active)
      ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;
    draw();
    if (keep) {
      const again = byId(keep.id);
      if (again && again !== active) {
        again.focus?.({ preventScroll: true });
        if (typeof keep.start === "number") { try { again.setSelectionRange(keep.start, keep.end); } catch { /* not a text box */ } }
      }
    }
  }

  function draw() {
    els.box.hidden = !taskId;
    if (!taskId) return;
    if (!plan) {
      els.body.replaceChildren(make(doc, "p", { className: "hint", text: ready ? "" : PLAN_TEXT.viewOnly }));
      return;
    }
    const parts = [make(doc, "p", { className: "hint", text: PLAN_TEXT.intro })];

    // WP-137: older plans, or changed task details, can be fitted to the kind of work again
    if (plan.canRefit && ready) {
      const fitBox = make(doc, "div", { className: "plan-fit" });
      fitBox.append(make(doc, "p", { className: "hint", text: PLAN_TEXT.fitNote }));
      const b = button(doc, fitting ? PLAN_TEXT.fitting : PLAN_TEXT.fit, { action: "fit-layout" });
      b.disabled = busy || fitting;
      b.addEventListener("click", () => fit(true));
      fitBox.append(b);
      parts.push(fitBox);
    }

    // the sections, his words only
    const form = make(doc, "form", { className: "plan-form", attrs: { novalidate: "" } });
    for (const { key, label, hint, max } of layoutOf()) {
      const id = `plan-${key}`;
      form.append(make(doc, "label", { text: label, attrs: { for: id } }));
      if (hint) form.append(make(doc, "p", { className: "hint", text: hint, attrs: { id: `${id}-hint` } }));
      const area = make(doc, "textarea", { attrs: { id, rows: key === "mainPoint" ? "2" : "4", maxlength: String(max ?? 3000), ...(hint ? { "aria-describedby": `${id}-hint` } : {}) } });
      area.value = draft[key] ?? plan.sections[key] ?? "";
      area.readOnly = !ready;
      area.addEventListener("input", () => {
        draft[key] = area.value;
        setText(els.status, dirty() ? PLAN_TEXT.unsaved : "");
      });
      // WP-137: saved as he leaves the box, so the tutor always sees what he has written
      // after the tap that moved him on has finished, so the redraw keeps the box he tapped
      area.addEventListener("change", () => { setTimeout(() => { if (dirty()) saveSections({ auto: true }); }, 0); });
      form.append(area);
      if (key !== "otherNotes" && ready) {
        const remove = make(doc, "button", { className: "link-button", text: PLAN_TEXT.removeSection, attrs: { type: "button", "aria-label": `${PLAN_TEXT.removeSection}: ${label}` } });
        remove.dataset.action = "remove-section";
        remove.disabled = busy;
        remove.addEventListener("click", () => removeSection(key));
        form.append(remove);
      }
    }
    if (ready && Array.isArray(plan.canAdd) && plan.canAdd.length) {
      const addRow = make(doc, "div", { className: "plan-add" });
      addRow.append(make(doc, "label", { text: PLAN_TEXT.addSection, attrs: { for: "plan-add-section" } }));
      const select = make(doc, "select", { attrs: { id: "plan-add-section" } });
      // WP-138: grouped under a heading for each kind of work, so the long list is easy to scan
      let group = null;
      let parent = select;
      for (const { key, label, group: heading } of plan.canAdd) {
        if (heading && heading !== group) {
          group = heading;
          parent = make(doc, "optgroup", { attrs: { label: heading } });
          select.append(parent);
        }
        parent.append(make(doc, "option", { text: label, attrs: { value: key } }));
      }
      select.value = plan.canAdd.some((x) => x.key === addChoice) ? addChoice : plan.canAdd[0].key;
      addChoice = select.value;
      select.addEventListener("change", () => { addChoice = select.value; });
      const add = button(doc, PLAN_TEXT.addSectionButton, { action: "add-section", label: PLAN_TEXT.addSection });
      add.disabled = busy;
      add.addEventListener("click", () => addSection(select.value));
      addRow.append(select, add);
      form.append(addRow);
    }
    const row = make(doc, "div", { className: "actions" });
    const save = make(doc, "button", { className: "primary", text: busy ? PLAN_TEXT.saving : PLAN_TEXT.save, attrs: { type: "submit" } });
    save.dataset.action = "save-plan";
    save.disabled = busy || !ready;
    row.append(save);
    form.append(row);
    form.addEventListener("submit", (event) => {
      event?.preventDefault?.();
      return saveSections();
    });
    parts.push(form);
    // WP-118: Check my spelling on every written section, right under the boxes (live check: it was
    // easy to miss at the bottom); results shown, never stored
    if (ready) parts.push(spell.render(doc, "plan", { body: () => ({ text: planWords(), taskId }) }));

    // pinned references
    parts.push(make(doc, "h4", { text: PLAN_TEXT.pinnedHeading }));
    if (plan.pinned.length) {
      const list = make(doc, "ul", { className: "plan-pins" });
      for (const p of plan.pinned) {
        const li = make(doc, "li");
        li.append(make(doc, "p", { className: "source-kind", text: KIND_LABELS[p.type] ?? "" }));
        li.append(make(doc, "p", { text: p.title || KIND_LABELS[p.type] }));
        if (p.citation) li.append(make(doc, "p", { className: "hint", text: p.citation }));
        const b = button(doc, PLAN_TEXT.unpin, { action: "unpin", label: `${PLAN_TEXT.unpin}: ${p.title ?? ""}` });
        b.disabled = busy || !ready;
        b.addEventListener("click", () => send({ pin: { entryId: p.id, pinned: false } }));
        li.append(b);
        list.append(li);
      }
      parts.push(list);
    } else {
      parts.push(make(doc, "p", { className: "hint", text: PLAN_TEXT.pinnedNone }));
    }
    const pinnedIds = new Set(plan.pinned.map((p) => p.id));
    const canPin = notes.filter((n) => !pinnedIds.has(n.id));
    if (ready) {
      // shown openly: a folded section reads as a plain heading here (WP-115c live check)
      const pinBox = make(doc, "div", { className: "plan-pin-from" });
      pinBox.append(make(doc, "h4", { text: PLAN_TEXT.pinHeading }));
      if (canPin.length) {
        const list = make(doc, "ul", { className: "plan-pins" });
        for (const n of canPin) {
          const li = make(doc, "li");
          li.append(make(doc, "p", { className: "source-kind", text: KIND_LABELS[n.type] ?? "" }));
          li.append(make(doc, "p", { text: n.title || KIND_LABELS[n.type] }));
          const b = button(doc, PLAN_TEXT.pin, { action: "pin", label: `${PLAN_TEXT.pin}: ${n.title ?? ""}` });
          b.disabled = busy;
          b.addEventListener("click", () => send({ pin: { entryId: n.id, pinned: true } }));
          li.append(b);
          list.append(li);
        }
        pinBox.append(list);
      } else {
        pinBox.append(make(doc, "p", { className: "hint", text: PLAN_TEXT.pinNone }));
      }
      parts.push(pinBox);
    }

    // gaps
    parts.push(make(doc, "h4", { text: PLAN_TEXT.gapsHeading }));
    if (plan.gaps.length) {
      const list = make(doc, "ul", { className: "plan-gaps" });
      for (const g of plan.gaps) {
        const li = make(doc, "li", { className: g.done ? "gap-done" : "" });
        if (g.author === "ai") li.append(make(doc, "p", { className: "source-kind", text: PLAN_TEXT.fromTutor }));
        const id = `gap-${g.id}`;
        const tick = make(doc, "input", { attrs: { type: "checkbox", id } });
        tick.checked = g.done;
        tick.disabled = busy || !ready;
        tick.addEventListener("change", () => send({ gap: { id: g.id, done: tick.checked } }));
        const label = make(doc, "label", { className: "gap-label", text: g.text, attrs: { for: id } });
        const line = make(doc, "div", { className: "gap-line" });
        line.append(tick, label);
        li.append(line);
        const remove = button(doc, PLAN_TEXT.remove, { action: "remove-gap", label: `${PLAN_TEXT.remove}: ${g.text}` });
        remove.disabled = busy || !ready;
        remove.addEventListener("click", () => send({ gap: { id: g.id, remove: true } }));
        li.append(remove);
        list.append(li);
      }
      parts.push(list);
    } else {
      parts.push(make(doc, "p", { className: "hint", text: PLAN_TEXT.gapsNone }));
    }
    if (ready) {
      const add = make(doc, "form", { className: "gap-form", attrs: { novalidate: "" } });
      add.append(make(doc, "label", { text: PLAN_TEXT.gapLabel, attrs: { for: "plan-gap-new" } }));
      add.append(make(doc, "p", { className: "hint", text: PLAN_TEXT.gapHint, attrs: { id: "plan-gap-new-hint" } }));
      const input = make(doc, "input", { attrs: { id: "plan-gap-new", type: "text", maxlength: String(GAP_MAX), autocomplete: "off", "aria-describedby": "plan-gap-new-hint" } });
      input.value = gapDraft;
      input.addEventListener("input", () => { gapDraft = input.value; });
      add.append(input);
      const r = make(doc, "div", { className: "actions" });
      const b = make(doc, "button", { className: "secondary", text: PLAN_TEXT.addGap, attrs: { type: "submit" } });
      b.dataset.action = "add-gap";
      b.disabled = busy;
      r.append(b);
      add.append(r);
      add.addEventListener("submit", (event) => {
        event?.preventDefault?.();
        const checked = checkGap(input.value);
        if (checked.error) {
          setText(els.status, checked.error);
          return undefined;
        }
        return send({ addGap: checked.text }, () => { gapDraft = ""; });
      });
      parts.push(add);
      parts.push(make(doc, "p", { className: "hint", text: PLAN_TEXT.findHint }));
      const r2 = make(doc, "div", { className: "actions" });
      const find = button(doc, finding ? PLAN_TEXT.finding : PLAN_TEXT.findGaps, { action: "find-gaps" });
      find.disabled = busy || finding;
      find.addEventListener("click", findGaps);
      r2.append(find);
      parts.push(r2);
    }
    els.body.replaceChildren(...parts);
  }

  async function load() {
    const mine = ++generation;
    if (!taskId || !ready) {
      render();
      return;
    }
    const [p, n] = await Promise.all([api.getPlan(taskId), api.listNotebook(notebookQuery({ taskId }))]);
    if (mine !== generation) return;
    if (p.kind === "ok" && p.body?.plan) {
      plan = p.body.plan;
    } else {
      setText(els.status, failed(p) || PLAN_TEXT.failed);
    }
    notes = n.kind === "ok" && Array.isArray(n.body?.entries) ? n.body.entries : [];
    render();
    // WP-137 (A-016 §2): no plan yet, so the tutor fits the sections to the task (once per task)
    if (plan && !plan.layoutChosen && autoFitted !== taskId) {
      autoFitted = taskId;
      await fit(false);
    }
  }

  async function fit(refresh) {
    if (fitting || busy || !ready || !taskId) return;
    if (refresh && dirty()) await saveSections({ auto: true });
    const mine = generation;
    fitting = true;
    setText(els.status, PLAN_TEXT.fitting);
    render();
    const result = await api.fitPlanLayout(taskId, { refresh });
    fitting = false;
    if (mine !== generation) return;
    if (result.kind === "ok" && result.body?.plan) {
      plan = result.body.plan;
      setText(els.status, "");
    } else {
      setText(els.status, failed(result) || (typeof result.body?.error === "string" ? result.body.error : PLAN_TEXT.failed));
    }
    render();
  }

  async function addSection(key) {
    if (!key) return;
    if (dirty()) await saveSections({ auto: true });
    await send({ addSection: key }, () => { addChoice = ""; });
  }

  async function removeSection(key) {
    if (dirty()) await saveSections({ auto: true });
    await send({ removeSection: key }, () => {
      delete draft[key];
      setText(els.status, PLAN_TEXT.removed);
    });
  }

  async function send(body, after = () => {}, { auto = false } = {}) {
    if (busy || !ready || !taskId) return;
    busy = true;
    render();
    const result = await api.updatePlan(taskId, body);
    busy = false;
    if (result.kind === "ok" && result.body?.plan) {
      plan = result.body.plan;
      after();
      if (body.sections) {
        // keep anything typed since this save began
        for (const [k, v] of Object.entries(body.sections)) if ((draft[k] ?? "").trim() === v) delete draft[k];
        setText(els.status, auto ? PLAN_TEXT.autosaved : PLAN_TEXT.saved);
      }
    } else {
      setText(els.status, failed(result) || (typeof result.body?.error === "string" ? result.body.error : PLAN_TEXT.failed));
    }
    render();
  }

  function saveSections({ auto = false } = {}) {
    if (!plan) return undefined;
    const merged = Object.fromEntries(layoutOf().map(({ key }) => [key, draft[key] ?? plan.sections[key] ?? ""]));
    const changes = planChanges(merged, plan.sections, layoutOf());
    if (changes.error) {
      setText(els.status, changes.error);
      byId(`plan-${changes.field}`)?.focus();
      return undefined;
    }
    if (!Object.keys(changes.sections).length) {
      setText(els.status, PLAN_TEXT.saved);
      return undefined;
    }
    return send({ sections: changes.sections }, () => {}, { auto });
  }

  async function findGaps() {
    if (finding || busy || !ready || !taskId) return;
    // his latest words count: save first
    if (dirty()) await saveSections();
    finding = true;
    setText(els.status, PLAN_TEXT.finding);
    render();
    const result = await api.findGaps(taskId);
    finding = false;
    if (result.kind === "ok") {
      if (result.body?.plan) plan = result.body.plan;
      setText(els.status, result.body?.message ?? "");
    } else {
      setText(els.status, failed(result) || (typeof result.body?.error === "string" ? result.body.error : PLAN_TEXT.failed));
    }
    render();
  }

  // ---------- public ----------
  function show(id, { open = false } = {}) {
    if (id !== taskId) spell.reset();
    taskId = typeof id === "string" ? id : null;
    plan = null;
    notes = [];
    draft = {};
    gapDraft = "";
    busy = false;
    finding = false;
    fitting = false;
    addChoice = "";
    els.box.open = open;
    setText(els.status, "");
    return load();
  }

  function setTutor(isReady) {
    const was = ready;
    ready = isReady;
    if (ready && !was) return load();
    render();
    return undefined;
  }

  function clear() {
    generation += 1;
    taskId = null;
    plan = null;
    els.body.replaceChildren();
    els.box.hidden = true;
  }

  // refresh keeps what he is typing; it reloads the saved plan and the notes to pin
  return { show, setTutor, refresh: load, clear, open: () => { els.box.open = true; } };
}
