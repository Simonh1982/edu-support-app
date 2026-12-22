// WP-168 (A-044 §9–§11): Settings' "When you study". Read my week (timetable screenshots and his
// commitments, read by the tutor, then Check your week before anything is saved), his busy times by
// day (add, change, remove), the parts of each day he'll study in, session length, sessions a day
// and days he can't study. Each change saves at once. Built with textContent only.
import { make } from "./notebook-parts.js";
import {
  AVAILABILITY_LIMITS, AVAILABILITY_TEXT as T, BUSY_KINDS, BUSY_KIND_NAMES, DAYS, DAY_NAMES, PARTS, PART_NAMES,
  DAY_PARTS, SESSION_LENGTHS, WEEKS, WEEK_NAMES, addDays, minutes,
} from "./shared/availability.js";
import { HELPLINES, TALK_MESSAGES } from "./shared/conversation.js";
import { prepareCapture } from "./shared/capture.js";

const ukDateText = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};

function fields(doc) {
  return {
    field(id, label, control) {
      const row = make(doc, "div", { className: "settings-field" });
      row.append(make(doc, "label", { text: label, attrs: { for: id } }), control);
      return row;
    },
    select(id, options, value) {
      const box = make(doc, "select", { attrs: { id } });
      for (const [v, text] of options) {
        const o = make(doc, "option", { text, attrs: { value: String(v) } });
        if (String(v) === String(value)) o.setAttribute("selected", "");
        box.append(o);
      }
      box.value = String(value);
      return box;
    },
  };
}

/** The form for one busy time (Settings, and My week's dialog). onSave gets { day, start, end, label, kind, weeks }. */
export function busyTimeForm({ doc, values: v, onSave, onCancel, id = "week-f" }) {
  const { field, select } = fields(doc);
  const form = make(doc, "form", { className: "week-form" });
  const day = select(`${id}-day`, DAYS.map((d) => [d, DAY_NAMES[d]]), v.day);
  const start = make(doc, "input", { attrs: { type: "time", id: `${id}-start`, value: v.start, step: "300" } });
  const end = make(doc, "input", { attrs: { type: "time", id: `${id}-end`, value: v.end, step: "300" } });
  const label = make(doc, "input", { attrs: { type: "text", id: `${id}-label`, maxlength: String(AVAILABILITY_LIMITS.label), value: v.label } });
  const kind = select(`${id}-kind`, BUSY_KINDS.map((k) => [k, BUSY_KIND_NAMES[k]]), v.kind);
  const weeks = select(`${id}-weeks`, WEEKS.map((w) => [w, WEEK_NAMES[w]]), v.weeks ?? "both");
  const problem = make(doc, "p", { className: "hint", attrs: { role: "status" } });
  const times = make(doc, "div", { className: "week-times" });
  times.append(field(`${id}-start`, T.from, start), field(`${id}-end`, T.to, end));
  const row = make(doc, "div", { className: "button-row" });
  const cancel = make(doc, "button", { className: "secondary", text: T.cancel, attrs: { type: "button" } });
  cancel.addEventListener("click", onCancel);
  row.append(make(doc, "button", { className: "primary", text: T.save, attrs: { type: "submit" } }), cancel);
  form.append(field(`${id}-day`, T.day, day), times, field(`${id}-label`, T.what, label), field(`${id}-kind`, T.kind, kind), field(`${id}-weeks`, T.weeks, weeks), problem, row);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const next = { day: day.value, start: start.value, end: end.value, label: label.value.trim(), kind: kind.value, weeks: weeks.value };
    if (!next.label) { problem.textContent = T.labelMissing; label.focus(); return; }
    if (!(minutes(next.end) > minutes(next.start))) { problem.textContent = T.timesWrong; end.focus(); return; }
    onSave(next);
  });
  return form;
}

/**
 * Returns { element, load(), clear() }. api: { getAvailability(), updateAvailability(body),
 * readWeek(body) }. resizeImage: the capture screen's (A-002). failed(result): error wording.
 */
export function createWeekSetup({ api, doc = document, resizeImage, failed = () => "" }) {
  const element = make(doc, "section", { className: "settings-section settings-week", attrs: { "aria-labelledby": "settings-week-h" } });
  let data = null; // the saved availability
  let note = "";
  let check = null; // { busy, unclear } while he checks what was read
  let editing = null; // { list: "saved" | "check", index (-1 for new), values }
  let pictures = []; // { file } chosen for Read my week
  let words = "";
  let readNote = "";
  let care = 0; // the wellbeing level of a disclosure in his words
  let checkWeek = null; // which week this is, chosen while checking a two-week timetable
  let busyNow = false;
  const status = make(doc, "p", { className: "status", attrs: { role: "status" } });
  let queue = Promise.resolve();

  const button = (text, { className = "secondary", id, onClick } = {}) => {
    const b = make(doc, "button", { className, text, attrs: { type: "button", ...(id ? { id } : {}) } });
    if (onClick) b.addEventListener("click", onClick);
    return b;
  };
  const { field, select } = fields(doc);

  function save(changes, then) {
    status.textContent = T.saving;
    queue = queue.then(async () => {
      const r = await api.updateAvailability(changes);
      if (r.kind === "ok" && r.body?.availability) {
        data = r.body.availability;
        status.textContent = T.saved;
        then?.();
      } else {
        status.textContent = failed(r) || T.saveFailed;
      }
      draw();
    });
    return queue;
  }

  // ---------- Read my week ----------
  async function readWeek() {
    if (busyNow) return;
    const chosen = pictures.slice(0, AVAILABILITY_LIMITS.images);
    if (!chosen.length && !words.trim()) { readNote = T.readHint; draw(); return; }
    busyNow = true; readNote = T.reading; care = 0; draw();
    const images = [];
    for (const file of chosen) {
      let prepared;
      try { prepared = await prepareCapture({ file, resizeImage }); } catch { prepared = { error: "unreadable" }; }
      if (prepared?.error || !prepared?.image) { busyNow = false; readNote = T.unreadable; draw(); return; }
      images.push({ mimeType: prepared.mimeType, data: prepared.base64 });
    }
    const r = await api.readWeek({ images, ...(words.trim() ? { text: words.trim() } : {}) });
    busyNow = false;
    if (r.kind === "ok" && r.body?.disclosure) {
      care = r.body.disclosure.wellbeingLevel ?? 2; readNote = ""; words = "";
    } else if (r.kind === "ok" && r.body?.proposal) {
      check = { busy: r.body.proposal.busy.map((b) => ({ ...b })), unclear: r.body.proposal.unclear ?? null };
      readNote = ""; pictures = []; words = ""; editing = null;
    } else {
      readNote = (r.kind === "http" && typeof r.body?.error === "string" ? r.body.error : failed(r)) || T.saveFailed;
    }
    draw();
    doc.getElementById?.(check ? "week-check-h" : "week-read")?.focus?.();
  }

  function careBox() {
    const box = make(doc, "div", { className: "care" });
    box.append(make(doc, "p", { text: T.care }));
    if (care >= 3) {
      box.append(make(doc, "p", { className: "care-heading", text: TALK_MESSAGES.careHeading }));
      const list = make(doc, "ul");
      for (const line of HELPLINES) {
        const li = make(doc, "li");
        li.append(make(doc, "strong", { text: `${line.name}: ` }), make(doc, "a", { text: line.how, attrs: { href: line.href } }));
        list.append(li);
      }
      box.append(list);
    }
    return box;
  }

  function readPart() {
    const box = make(doc, "div", { className: "week-read" });
    box.append(make(doc, "h3", { text: T.readHeading }), make(doc, "p", { className: "hint", text: T.readHint }));
    const input = make(doc, "input", { attrs: { type: "file", id: "week-pictures", accept: "image/*", multiple: "" } });
    input.addEventListener("change", () => {
      const files = Array.from(input.files ?? []);
      pictures = files.slice(0, AVAILABILITY_LIMITS.images);
      readNote = files.length > AVAILABILITY_LIMITS.images ? T.tooMany : "";
      draw();
    });
    box.append(field("week-pictures", T.pictures, input));
    if (pictures.length) box.append(make(doc, "p", { className: "hint", text: T.picturesChosen(pictures.length) }));
    const text = make(doc, "textarea", { attrs: { id: "week-words", rows: "3", maxlength: String(AVAILABILITY_LIMITS.text), "aria-describedby": "week-words-hint" } });
    text.value = words;
    text.addEventListener("input", () => { words = text.value; });
    box.append(field("week-words", T.commitments, text), make(doc, "p", { className: "hint", text: T.commitmentsHint, attrs: { id: "week-words-hint" } }));
    const go = button(T.read, { className: "primary", id: "week-read", onClick: readWeek });
    if (busyNow) go.setAttribute("disabled", "");
    box.append(go);
    if (readNote) box.append(make(doc, "p", { className: "hint", text: readNote, attrs: { role: "status" } }));
    if (care) box.append(careBox());
    return box;
  }

  // ---------- busy times ----------
  function busyForm(list) {
    return busyTimeForm({
      doc, values: editing.values,
      onCancel: () => { editing = null; draw(); },
      onSave: (next) => {
        const items = [...list];
        if (editing.index >= 0) items[editing.index] = next; else items.push(next);
        const where = editing.list;
        editing = null;
        if (where === "check") { check.busy = items; draw(); return; }
        save({ busy: items.map(({ id, ...b }) => b) });
      },
    });
  }

  function busyList(list, where) {
    const box = make(doc, "div", { className: "week-busy" });
    if (!list.length) box.append(make(doc, "p", { className: "hint", text: T.busyNone }));
    for (const d of DAYS) {
      const today = list.map((b, i) => ({ b, i })).filter(({ b }) => b.day === d);
      if (!today.length) continue;
      box.append(make(doc, "h4", { text: DAY_NAMES[d] }));
      const ul = make(doc, "ul", { className: "week-list" });
      for (const { b, i } of today) {
        const li = make(doc, "li");
        li.append(make(doc, "span", { className: "week-item", text: `${b.label}${T.weekLabel(b.weeks)}, ${b.start} to ${b.end}` }));
        const change = button(T.change, { className: "quiet", onClick: () => { editing = { list: where, index: i, values: { ...b } }; draw(); doc.getElementById?.("week-f-day")?.focus?.(); } });
        change.setAttribute("aria-label", `${T.change} ${b.label}, ${DAY_NAMES[d]}`);
        const remove = button(T.remove, { className: "quiet", onClick: () => {
          const items = list.filter((_, j) => j !== i);
          if (where === "check") { check.busy = items; draw(); } else save({ busy: items.map(({ id, ...x }) => x) });
        } });
        remove.setAttribute("aria-label", `${T.remove} ${b.label}, ${DAY_NAMES[d]}`);
        li.append(change, remove);
        ul.append(li);
      }
      box.append(ul);
    }
    if (editing?.list === where) box.append(busyForm(list));
    else box.append(button(T.add, { id: `week-add-${where}`, onClick: () => {
      editing = { list: where, index: -1, values: { day: "mon", start: "16:00", end: "17:00", label: "", kind: "activity", weeks: "both" } };
      draw(); doc.getElementById?.("week-f-day")?.focus?.();
    } }));
    return box;
  }

  function checkPart() {
    const box = make(doc, "div", { className: "week-check" });
    box.append(make(doc, "h3", { text: T.checkHeading, attrs: { id: "week-check-h", tabindex: "-1" } }), make(doc, "p", { text: T.checkIntro }));
    if (check.unclear) box.append(make(doc, "p", { className: "hint", text: `${T.unclear} ${check.unclear}` }));
    box.append(busyList(check.busy, "check"));
    // a two-week timetable: which week is this one (owner's choice 1A, 18 Dec)
    if (check.busy.some((b) => b.weeks === "A" || b.weeks === "B")) box.append(cyclePicker(checkWeek ?? data.weekNow, (w) => { checkWeek = w; draw(); doc.getElementById?.(`week-cycle-${w}`)?.focus?.(); }));
    const row = make(doc, "div", { className: "button-row" });
    row.append(
      button(T.saveWeek, { className: "primary", id: "week-save", onClick: () => save({ busy: check.busy.map(({ id, ...b }) => b), ...(checkWeek ? { thisWeek: checkWeek } : {}) }, () => { check = null; checkWeek = null; }) }),
      button(T.cancel, { onClick: () => { check = null; editing = null; draw(); } }),
    );
    box.append(row);
    return box;
  }

  // ---------- Week A or B, and school holidays (owner's choices 1A, 3A, 18 Dec) ----------
  function cyclePicker(current, choose) {
    const set = make(doc, "fieldset", { className: "week-day week-cycle" });
    set.append(make(doc, "legend", { text: T.cycleHeading }), make(doc, "p", { className: "hint", text: T.cycleHint }));
    const chips = make(doc, "div", { className: "week-parts" });
    for (const w of ["A", "B"]) {
      const chip = button(T.thisWeek(w), { className: "chip", id: `week-cycle-${w}`, onClick: () => choose(w) });
      chip.setAttribute("aria-pressed", current === w ? "true" : "false");
      chips.append(chip);
    }
    set.append(chips);
    if (!current) set.append(make(doc, "p", { className: "hint", text: T.cycleUnset }));
    else set.append(make(doc, "p", { className: "hint", text: T.nextWeek(current === "A" ? "B" : "A") }));
    return set;
  }

  function holidaysPart() {
    const box = make(doc, "div", { className: "week-off" });
    box.append(make(doc, "h3", { text: T.holidaysHeading }), make(doc, "p", { className: "hint", text: T.holidaysHint }));
    if (!data.holidays.length) box.append(make(doc, "p", { className: "hint", text: T.holidaysNone }));
    else {
      const ul = make(doc, "ul", { className: "week-list" });
      for (const h of data.holidays) {
        const li = make(doc, "li");
        const when = `${ukDateText(h.start)} to ${ukDateText(h.end)}`;
        const remove = button(T.remove, { className: "quiet", onClick: () => save({ holidays: data.holidays.filter((x) => x !== h) }) });
        remove.setAttribute("aria-label", `${T.remove} ${when}`);
        li.append(make(doc, "span", { className: "week-item", text: h.label ? `${h.label}: ${when}` : when }), remove);
        ul.append(li);
      }
      box.append(ul);
    }
    const form = make(doc, "form", { className: "week-form" });
    const start = make(doc, "input", { attrs: { type: "date", id: "week-hol-start", required: "" } });
    const end = make(doc, "input", { attrs: { type: "date", id: "week-hol-end", required: "" } });
    const what = make(doc, "input", { attrs: { type: "text", id: "week-hol-what", maxlength: String(AVAILABILITY_LIMITS.label) } });
    const problem = make(doc, "p", { className: "hint", attrs: { role: "status" } });
    const times = make(doc, "div", { className: "week-times" });
    times.append(field("week-hol-start", T.holidayFrom, start), field("week-hol-end", T.holidayTo, end));
    form.append(times, field("week-hol-what", T.holidayWhat, what), problem, make(doc, "button", { className: "secondary", text: T.addHoliday, attrs: { type: "submit" } }));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const ok = /^\d{4}-\d{2}-\d{2}$/.test(start.value) && /^\d{4}-\d{2}-\d{2}$/.test(end.value)
        && end.value >= start.value && addDays(start.value, AVAILABILITY_LIMITS.holidayDays) >= end.value;
      if (!ok) { problem.textContent = T.holidayWrong; end.focus(); return; }
      save({ holidays: [...data.holidays, { start: start.value, end: end.value, ...(what.value.trim() ? { label: what.value.trim() } : {}) }] });
    });
    box.append(form);
    return box;
  }

  // ---------- when he'll study ----------
  function studyPart() {
    const box = make(doc, "div", { className: "week-study" });
    box.append(make(doc, "h3", { text: T.studyHeading }), make(doc, "p", { className: "hint", text: T.studyHint }));
    for (const d of DAYS) {
      const set = make(doc, "fieldset", { className: "week-day" });
      set.append(make(doc, "legend", { text: DAY_NAMES[d] }));
      const chips = make(doc, "div", { className: "week-parts" });
      for (const p of DAY_PARTS[d]) {
        const on = (data.study[d] ?? []).includes(p);
        const chip = button(PART_NAMES[p], { className: "chip", id: `week-${d}-${p}`, onClick: () => {
          const parts = on ? data.study[d].filter((x) => x !== p) : [...(data.study[d] ?? []), p];
          save({ study: { ...data.study, [d]: parts } }, () => doc.getElementById?.(`week-${d}-${p}`)?.focus?.());
        } });
        chip.setAttribute("aria-pressed", on ? "true" : "false");
        chips.append(chip);
      }
      set.append(chips);
      box.append(set);
    }
    const length = select("week-length", SESSION_LENGTHS.map((n) => [n, T.minutes(n)]), data.length);
    length.addEventListener("change", () => save({ length: Number(length.value) }));
    const perDay = select("week-perday", Array.from({ length: AVAILABILITY_LIMITS.perDayMax }, (_, i) => [i + 1, String(i + 1)]), data.perDay);
    perDay.addEventListener("change", () => save({ perDay: Number(perDay.value) }));
    box.append(field("week-length", T.length, length), field("week-perday", T.perDay, perDay));
    return box;
  }

  // ---------- days off ----------
  function offPart() {
    const box = make(doc, "div", { className: "week-off" });
    box.append(make(doc, "h3", { text: T.offHeading }), make(doc, "p", { className: "hint", text: T.offHint }));
    if (!data.blocked.length) box.append(make(doc, "p", { className: "hint", text: T.offNone }));
    else {
      const ul = make(doc, "ul", { className: "week-list" });
      for (const b of data.blocked) {
        const li = make(doc, "li");
        const words = b.label ? `${ukDateText(b.date)}: ${b.label}` : ukDateText(b.date);
        const remove = button(T.remove, { className: "quiet", onClick: () => save({ blocked: data.blocked.filter((x) => x.date !== b.date) }) });
        remove.setAttribute("aria-label", `${T.remove} ${ukDateText(b.date)}`);
        li.append(make(doc, "span", { className: "week-item", text: words }), remove);
        ul.append(li);
      }
      box.append(ul);
    }
    const form = make(doc, "form", { className: "week-form" });
    const date = make(doc, "input", { attrs: { type: "date", id: "week-off-date", required: "" } });
    const why = make(doc, "input", { attrs: { type: "text", id: "week-off-why", maxlength: String(AVAILABILITY_LIMITS.label) } });
    form.append(field("week-off-date", T.date, date), field("week-off-why", T.why, why), make(doc, "button", { className: "secondary", text: T.addDay, attrs: { type: "submit" } }));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) { date.focus(); return; }
      save({ blocked: [...data.blocked, { date: date.value, ...(why.value.trim() ? { label: why.value.trim() } : {}) }] });
    });
    box.append(form);
    return box;
  }

  function draw() {
    if (!data) {
      element.replaceChildren(make(doc, "p", { className: "hint", text: note || T.loading, attrs: { role: "status" } }));
      return;
    }
    const parts = [make(doc, "p", { className: "hint", text: T.intro })];
    if (check) parts.push(checkPart());
    else parts.push(readPart(), make(doc, "h3", { text: T.busyHeading }), busyList(data.busy, "saved"));
    if (!check && data.twoWeeks) parts.push(cyclePicker(data.weekNow, (w) => save({ thisWeek: w }, () => doc.getElementById?.(`week-cycle-${w}`)?.focus?.())));
    parts.push(studyPart(), offPart(), holidaysPart(), status);
    element.replaceChildren(...parts);
  }

  async function load() {
    data = null; note = ""; check = null; editing = null; status.textContent = ""; draw();
    const r = await api.getAvailability();
    if (r.kind === "ok" && r.body?.availability) data = r.body.availability;
    else note = failed(r) || T.failed;
    draw();
  }

  draw();
  return { element, load, clear() { data = null; note = ""; check = null; checkWeek = null; editing = null; pictures = []; words = ""; care = 0; draw(); } };
}
