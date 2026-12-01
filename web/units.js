// WP-120 (A-005; build spec §6): "Your subjects and units" in Settings. For each subject: compulsory
// units (locked), his optional units (exactly the number required; one from each either/or pair), and
// "Studying now" for the units he studies. An incomplete choice is said plainly. Learner only; what he
// has ticked is kept in memory until he saves. Built with textContent only.
import { make } from "./notebook-parts.js";

export const UNITS_TEXT = Object.freeze({
  heading: "Your subjects and units",
  intro: "Choose your options and tick what you're studying now. The tutor puts those topics first.",
  loading: "Loading your subjects…",
  failed: "Your subjects couldn't be loaded. Try again in a minute.",
  compulsory: "Everyone studies these",
  options: (n) => (n ? `Your options: choose ${n}` : "Your options"),
  pair: "Choose one",
  notDecided: "Not decided yet",
  now: "Studying now",
  save: "Save",
  saving: "Saving…",
  saved: "Saved.",
  complete: "All your options are chosen.",
  incomplete: (chosen, of) => `You've chosen ${chosen} of ${of} options. Until you choose them all, the tutor treats every unit as possible.`,
  limit: (n) => `You can choose ${n}. Untick one to choose another.`,
  nudge: (labels) => `Your ${labels.join(" and ")} options aren't all chosen yet. You can choose them in Settings.`,
  nudgeButton: "Choose my options",
});

const unitName = (u) => (u.code && u.code !== u.title ? `${u.code}: ${u.title}` : u.title ?? u.id);

/** Subjects whose optional units aren't all chosen: [label]. */
export function incompleteSubjects(subjects) {
  return (Array.isArray(subjects) ? subjects : []).filter((s) => s && s.complete === false).map((s) => s.label);
}

/**
 * Returns { element, load(), clear() }. api: { listUnits(), updateUnits(qualId, body) }.
 * onSaved(): after a save (the menu and topic lists may change). failed(result): wording for errors.
 */
export function createUnitsPage({ api, doc = document, onSaved = () => {}, failed = () => "" }) {
  const element = make(doc, "section", { className: "units-page", attrs: { "aria-labelledby": "units-h" } });
  let subjects = null;
  let note = "";
  const drafts = new Map(); // qualId → { optional: Set, current: Set, busy, message }

  function draftOf(s) {
    if (!drafts.has(s.qualId)) {
      drafts.set(s.qualId, {
        optional: new Set(s.units.filter((u) => u.kind === "optional" && u.selected).map((u) => u.id)),
        current: new Set(s.units.filter((u) => u.current).map((u) => u.id)),
        busy: false, message: "",
      });
    }
    return drafts.get(s.qualId);
  }

  function nowBox(s, u, d) {
    const id = `unit-now-${u.id}`;
    const row = make(doc, "div", { className: "unit-now" });
    const box = make(doc, "input", { attrs: { type: "checkbox", id } });
    box.checked = d.current.has(u.id);
    if (box.checked) box.setAttribute("checked", "");
    box.addEventListener("change", () => { if (box.checked) d.current.add(u.id); else d.current.delete(u.id); });
    row.append(box, make(doc, "label", { text: UNITS_TEXT.now, attrs: { for: id } }));
    return row;
  }

  function subjectPart(s) {
    const d = draftOf(s);
    const box = make(doc, "section", { className: "units-subject", attrs: { "aria-labelledby": `units-${s.qualId}-h` } });
    box.append(make(doc, "h3", { text: s.label, attrs: { id: `units-${s.qualId}-h` } }));
    const optional = s.units.filter((u) => u.kind === "optional");
    if (optional.length) box.append(make(doc, "p", { className: s.complete ? "hint" : "units-incomplete", text: s.complete ? UNITS_TEXT.complete : UNITS_TEXT.incomplete(s.chosen, s.toChoose ?? optional.length), attrs: { role: "status" } }));

    const mandatory = s.units.filter((u) => u.kind === "mandatory");
    if (mandatory.length) {
      box.append(make(doc, "h4", { text: UNITS_TEXT.compulsory }));
      const ul = make(doc, "ul", { className: "units-list" });
      for (const u of mandatory) {
        const li = make(doc, "li");
        li.append(make(doc, "p", { className: "unit-name", text: unitName(u) }), nowBox(s, u, d));
        ul.append(li);
      }
      box.append(ul);
    }

    if (optional.length) {
      box.append(make(doc, "h4", { text: UNITS_TEXT.options(s.toChoose) }));
      const grouped = new Set(s.groups.flat());
      // either/or pairs: one radio group each, with "Not decided yet"
      for (const [i, all] of s.groups.entries()) {
        const group = all.filter((id) => s.units.some((x) => x.id === id));
        if (group.length < 2) continue;
        const fs = make(doc, "fieldset", { className: "units-pair" });
        fs.append(make(doc, "legend", { text: UNITS_TEXT.pair }));
        const name = `units-${s.qualId}-pair-${i}`;
        for (const id of [...group, ""]) {
          const u = s.units.find((x) => x.id === id);
          const rid = `${name}-${id || "none"}`;
          const row = make(doc, "div", { className: "unit-choice" });
          const radio = make(doc, "input", { attrs: { type: "radio", name, id: rid, value: id } });
          radio.checked = id ? d.optional.has(id) : !group.some((g) => d.optional.has(g));
          if (radio.checked) radio.setAttribute("checked", "");
          radio.addEventListener("change", () => {
            for (const g of group) { d.optional.delete(g); d.current.delete(g); }
            if (id) d.optional.add(id);
            render();
          });
          row.append(radio, make(doc, "label", { text: u ? unitName(u) : UNITS_TEXT.notDecided, attrs: { for: rid } }));
          fs.append(row);
          if (u && d.optional.has(id)) fs.append(nowBox(s, u, d));
        }
        box.append(fs);
      }
      // options not in a pair: tick up to the number required
      const free = optional.filter((u) => !grouped.has(u.id));
      if (free.length) {
        const ul = make(doc, "ul", { className: "units-list" });
        const full = s.toChoose !== null && d.optional.size >= s.toChoose;
        for (const u of free) {
          const li = make(doc, "li");
          const id = `unit-opt-${u.id}`;
          const row = make(doc, "div", { className: "unit-choice" });
          const tick = make(doc, "input", { attrs: { type: "checkbox", id } });
          tick.checked = d.optional.has(u.id);
          if (tick.checked) tick.setAttribute("checked", "");
          tick.disabled = !tick.checked && full;
          tick.addEventListener("change", () => {
            if (tick.checked) d.optional.add(u.id); else { d.optional.delete(u.id); d.current.delete(u.id); }
            render();
          });
          row.append(tick, make(doc, "label", { text: unitName(u), attrs: { for: id } }));
          li.append(row);
          if (d.optional.has(u.id)) li.append(nowBox(s, u, d));
          ul.append(li);
        }
        box.append(ul);
        if (full) box.append(make(doc, "p", { className: "hint", text: UNITS_TEXT.limit(s.toChoose) }));
      }
    }

    const save = make(doc, "button", { className: "primary", text: d.busy ? UNITS_TEXT.saving : UNITS_TEXT.save, attrs: { type: "button" } });
    save.disabled = d.busy;
    save.addEventListener("click", () => saveSubject(s));
    box.append(save);
    if (d.message) box.append(make(doc, "p", { className: "status", text: d.message, attrs: { role: "status" } }));
    return box;
  }

  function render() {
    // the heading "Your subjects and units" (id units-h) is in the Settings fold around this section
    const parts = [make(doc, "p", { className: "hint", text: UNITS_TEXT.intro })];
    if (!subjects) parts.push(make(doc, "p", { className: "hint", text: note || UNITS_TEXT.loading, attrs: { role: "status" } }));
    else for (const s of subjects) parts.push(subjectPart(s));
    element.replaceChildren(...parts);
  }

  async function saveSubject(s) {
    const d = draftOf(s);
    if (d.busy) return;
    d.busy = true; d.message = ""; render();
    const r = await api.updateUnits(s.qualId, { optional: [...d.optional], current: [...d.current] });
    d.busy = false;
    if (r.kind === "ok" && r.body?.subject) {
      subjects = subjects.map((x) => (x.qualId === s.qualId ? r.body.subject : x));
      drafts.delete(s.qualId);
      draftOf(r.body.subject).message = UNITS_TEXT.saved;
      onSaved();
    } else {
      d.message = failed(r) || (typeof r.body?.error === "string" ? r.body.error : UNITS_TEXT.failed);
    }
    render();
  }

  async function load() {
    subjects = null; note = ""; drafts.clear(); render();
    const r = await api.listUnits();
    if (r.kind === "ok" && Array.isArray(r.body?.subjects)) subjects = r.body.subjects;
    else note = failed(r) || UNITS_TEXT.failed;
    render();
  }

  render();
  return { element, load, clear() { subjects = null; drafts.clear(); render(); } };
}
