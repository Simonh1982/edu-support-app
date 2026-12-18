// WP-121 (build spec §30, §32, §33; owner's choices A1, B1, C1): Settings' own sections. Accessibility
// and "How the tutor presents things" save each change at once (accessibility shows straight away);
// "What the app knows about you" says what's kept, what the tutor is sent, when the parent is told and
// for how long things are kept. Learner only; built with textContent only.
import { make } from "./notebook-parts.js";
import { ACCESSIBILITY_DEFAULTS, normaliseAccessibility } from "./shared/accessibility.js";
import { ACCESSIBILITY_CHOICES, PRESENTATION_CHOICES, SETTINGS_TEXT, choiceText } from "./shared/settings.js";

/**
 * Settings' folding sections (Simon's request, 1 Dec 2026): a <details> whose <summary> holds the
 * section's heading (id: the id the section is labelled by), so the page is a short list to open.
 * The body element is moved inside and keeps redrawing itself; the fold is made once, so it stays
 * open or closed while he moves around the app.
 */
export function settingsFold(doc, { id, heading, body }) {
  const fold = make(doc, "details", { className: "settings-fold" });
  const summary = make(doc, "summary");
  summary.append(make(doc, "h2", { text: heading, attrs: { id } }));
  fold.append(summary, body);
  return fold;
}

/** The folds in page order: Accessibility, presentation, subjects and units, when you study (WP-168), what the app knows. */
export function settingsFolds(doc, settingsPage, unitsElement, unitsHeading, weekElement = null, weekHeading = "") {
  return {
    ...(weekElement ? { week: settingsFold(doc, { id: "settings-week-h", heading: weekHeading, body: weekElement }) } : {}),
    access: settingsFold(doc, { id: "settings-access-h", heading: SETTINGS_TEXT.accessHeading, body: settingsPage.access }),
    present: settingsFold(doc, { id: "settings-present-h", heading: SETTINGS_TEXT.presentHeading, body: settingsPage.present }),
    units: settingsFold(doc, { id: "units-h", heading: unitsHeading, body: unitsElement }),
    knows: settingsFold(doc, { id: "settings-knows-h", heading: SETTINGS_TEXT.knowsHeading, body: settingsPage.knows }),
  };
}

/**
 * Returns { access, present, knows, load(), clear() }: three sections to place on the page.
 * api: { getSettings(), updateSettings(body) }. onAccessibility(settings): show these settings now.
 * failed(result): wording for errors ("" after signing out).
 */
export function createSettingsPage({ api, doc = document, onAccessibility = () => {}, failed = () => "" }) {
  const section = (id, cls) => make(doc, "section", { className: `settings-section ${cls}`, attrs: { "aria-labelledby": id } });
  const access = section("settings-access-h", "settings-access");
  const present = section("settings-present-h", "settings-present");
  const knows = section("settings-knows-h", "settings-knows");
  let data = null; // { accessibility, presentation, labels, retention }
  let note = "";
  // the status lines stay put, so a save never redraws the fields (keyboard focus stays where it is)
  const status = { access: null, present: null };
  const statusLine = () => make(doc, "p", { className: "status", attrs: { role: "status" } });
  let queue = Promise.resolve();

  function select(id, label, options, value, onChange) {
    const row = make(doc, "div", { className: "settings-field" });
    const box = make(doc, "select", { attrs: { id } });
    for (const [v, text] of options) {
      const o = make(doc, "option", { text, attrs: { value: v } });
      if (v === value) { o.selected = true; o.setAttribute("selected", ""); }
      box.append(o);
    }
    box.value = value;
    box.addEventListener("change", () => onChange(box.value));
    row.append(make(doc, "label", { text: label, attrs: { for: id } }), box);
    return row;
  }

  function drawAccess() {
    const parts = [];
    if (!data) { access.replaceChildren(...parts); return; }
    parts.push(make(doc, "p", { className: "hint", text: SETTINGS_TEXT.accessIntro }));
    const a = data.accessibility;
    for (const entry of ACCESSIBILITY_CHOICES) {
      parts.push(select(`settings-${entry.key}`, entry.label, Object.entries(entry.choices), a[entry.key], (v) => save("access", { [entry.key]: v })));
    }
    const row = make(doc, "div", { className: "settings-check" });
    const tick = make(doc, "input", { attrs: { type: "checkbox", id: "settings-reducedMotion", "aria-describedby": "settings-motion-hint" } });
    tick.checked = a.reducedMotion === true;
    if (tick.checked) tick.setAttribute("checked", "");
    tick.addEventListener("change", () => save("access", { reducedMotion: tick.checked }));
    row.append(tick, make(doc, "label", { text: SETTINGS_TEXT.motion, attrs: { for: "settings-reducedMotion" } }));
    parts.push(row, make(doc, "p", { className: "hint", text: SETTINGS_TEXT.motionHint, attrs: { id: "settings-motion-hint" } }));
    const reset = make(doc, "button", { className: "secondary", text: SETTINGS_TEXT.reset, attrs: { type: "button", id: "settings-reset" } });
    reset.addEventListener("click", () => {
      save("access", { ...ACCESSIBILITY_DEFAULTS });
      drawAccess(); // the fields show the standard choices again
      doc.getElementById?.("settings-reset")?.focus?.();
    });
    status.access ??= statusLine();
    parts.push(reset, status.access);
    access.replaceChildren(...parts);
  }

  function drawPresent() {
    const parts = [];
    if (!data) { present.replaceChildren(...parts); return; }
    parts.push(make(doc, "p", { className: "hint", text: SETTINGS_TEXT.presentIntro }));
    for (const entry of PRESENTATION_CHOICES) {
      const options = [["", SETTINGS_TEXT.noPreference], ...Object.entries(entry.choices)];
      parts.push(select(`settings-${entry.key}`, entry.label, options, data.presentation[entry.key] ?? "", (v) => save("present", { [entry.key]: v || null })));
    }
    status.present ??= statusLine();
    parts.push(status.present);
    present.replaceChildren(...parts);
  }

  function drawKnows() {
    const parts = [];
    if (!data) { knows.replaceChildren(...parts); return; }
    const T = SETTINGS_TEXT;
    const labels = data.labels;
    const list = (items) => { const ul = make(doc, "ul"); for (const t of items) ul.append(make(doc, "li", { text: t })); return ul; };
    parts.push(
      make(doc, "h3", { text: T.keptHeading }), list(T.kept), make(doc, "p", { text: T.keptWhere }),
      make(doc, "h3", { text: T.tutorHeading }), make(doc, "p", { text: T.tutor }),
      make(doc, "h3", { text: T.alertsHeading(labels) }), make(doc, "p", { text: T.alerts(labels) }), make(doc, "p", { className: "hint", text: T.alertsNote }),
      make(doc, "h3", { text: T.seesHeading(labels) }), make(doc, "p", { text: T.sees(labels) }),
      make(doc, "h3", { text: T.howLongHeading }), list(T.howLong(data.retention)),
      make(doc, "h3", { text: T.deleteHeading }), make(doc, "p", { text: T.deleting(labels) }),
    );
    knows.replaceChildren(...parts);
  }

  function draw() {
    drawAccess();
    drawPresent();
    drawKnows();
    if (!data) access.append(make(doc, "p", { className: "hint", text: note || SETTINGS_TEXT.loading, attrs: { role: "status" } }));
  }

  // One change at a time, in order. Accessibility shows at once; a failed save says so.
  function save(part, changes) {
    if (!data) return queue;
    const key = part === "access" ? "accessibility" : "presentation";
    if (part === "access") {
      data.accessibility = normaliseAccessibility({ ...data.accessibility, ...changes });
      onAccessibility(data.accessibility);
    } else {
      for (const [k, v] of Object.entries(changes)) { if (v === null) delete data.presentation[k]; else data.presentation[k] = v; }
    }
    const line = status[part];
    if (line) line.textContent = SETTINGS_TEXT.saving;
    queue = queue.then(async () => {
      const r = await api.updateSettings({ [key]: changes });
      if (line) line.textContent = r.kind === "ok" ? SETTINGS_TEXT.saved : (failed(r) || SETTINGS_TEXT.saveFailed);
    });
    return queue;
  }

  async function load() {
    data = null; note = ""; status.access = null; status.present = null; draw();
    const r = await api.getSettings();
    if (r.kind === "ok" && r.body?.accessibility && r.body?.labels && r.body?.retention) {
      data = {
        accessibility: normaliseAccessibility(r.body.accessibility),
        presentation: { ...(r.body.presentation ?? {}) },
        labels: r.body.labels,
        retention: r.body.retention,
      };
      onAccessibility(data.accessibility); // the saved settings are the truth
    } else {
      note = failed(r) || SETTINGS_TEXT.failed;
    }
    draw();
  }

  draw();
  return { access, present, knows, load, clear() { data = null; note = ""; draw(); } };
}
