// WP-170 (A-044 §4, §5, §8): My week, the calendar of his study plan, and Today's sessions. A list of
// days on a phone, seven columns where there's room. Tapping a session opens one box with Start, I've
// done this, Move, Length, Swap and Skip; tapping a busy time changes it. Built with textContent only.
import { make } from "./notebook-parts.js";
import { busyTimeForm } from "./week-setup.js";
import { PART_NAMES, SESSION_LENGTHS } from "./shared/availability.js";
import { ukToday } from "./shared/upcoming.js";
import {
  PLAN_TEXT as T, cleanPlan, dayText, moveOptions, todaySessions, ukMinutes, weekDays, weekLetter, weekRange, weekTitle, whenText,
} from "./shared/planner.js";

const SUBJECT_COLOURS = 6;
const WIDE_EM = 52; // the seven columns need this much room, measured in the page's own text size

/**
 * api: { getStudyPlan(), changeSession(id, body), catchUp(), updateAvailability(body) }. subjects(): his
 * subjects in order ({ id, label }), for each one's colour and name. room(): the page's width in ems.
 * onStart(session), onTask(id), onSetUp(); onChange() after the plan changes (Today redraws).
 * Returns { element, load(), draw(), today(), resized(), setReady(ready), useSnapshot(plan), say(text), fresh(), clear() }.
 */
export function createWeekPage({ api, doc = document, subjects = () => [], room = () => 0, failed = () => "", now = () => new Date(), onStart = () => {}, onTask = () => {}, onSetUp = () => {}, onChange = () => {} }) {
  const element = make(doc, "div", { className: "page plan-page" });
  const dialog = make(doc, "dialog", { className: "plan-dialog settings-week", attrs: { "aria-labelledby": "plan-box-h" } });
  const status = make(doc, "p", { className: "status", attrs: { role: "status", id: "plan-status" } });
  const todayStatus = make(doc, "p", { className: "status", attrs: { role: "status", id: "plan-today-status" } });
  const say = (text) => { status.textContent = text; todayStatus.textContent = text; };
  let plan = null;
  let ready = false;
  let note = "";
  let offset = 0;
  let earlierOpen = false;
  let tightOpen = false;
  let opener = null; // the id of what opened the box, for the focus afterwards
  let saving = false;
  let asked = 0;

  const today = () => ukToday(now());
  const button = (text, { className = "quiet", id, label, onClick } = {}) => {
    const b = make(doc, "button", { className, text, attrs: { type: "button", ...(id ? { id } : {}), ...(label ? { "aria-label": label } : {}) } });
    if (onClick) b.addEventListener("click", onClick);
    return b;
  };
  const colourOf = (qualId) => {
    const i = subjects().findIndex((s) => s.id === qualId);
    return i < 0 ? "none" : String(i % SUBJECT_COLOURS);
  };
  const subjectOf = (qualId) => subjects().find((s) => s.id === qualId)?.label ?? "";
  const keyOf = (s) => `plan-${s.id ?? `${s.date}-${s.part}-${s.taskId ?? s.topicId ?? s.mockId}`}`;

  // ---------- a session, as a card ----------
  function sessionCard(s, { columns = false, where = "week" } = {}) {
    const id = `${where}-${keyOf(s)}`;
    const card = make(doc, "button", { className: "task-card plan-session", attrs: { type: "button", id, "data-subject": colourOf(s.qualId), "data-state": s.state, "aria-haspopup": "dialog" } });
    const words = make(doc, "span", { className: "task-card-words" });
    words.append(make(doc, "span", { className: "task-card-title", text: s.title }), make(doc, "span", { className: "plan-what", text: sentence(s.what) }));
    const facts = columns ? [PART_NAMES[s.part], T.short(s.length)] : [subjectOf(s.qualId), PART_NAMES[s.part], T.short(s.length)];
    words.append(make(doc, "span", { className: "task-card-sub", text: facts.filter(Boolean).join(" · ") }));
    if (T.states[s.state]) words.append(make(doc, "span", { className: "plan-state", text: T.states[s.state] }));
    card.append(words);
    card.addEventListener("click", () => openSession(s, id));
    return card;
  }

  // a missed session has "I did this" beside it (owner's choice 1A), for work the app didn't see
  function sessionRow(s, options = {}) {
    const li = make(doc, "li", { className: "plan-row" });
    li.append(sessionCard(s, options));
    if (s.state === "missed" && ready && s.id) {
      li.append(button(T.didIt, { label: T.didItLabel(s), onClick: () => change(s, { done: true }, T.ticked, { focus: `${options.where ?? "week"}-${keyOf(s)}` }) }));
    }
    return li;
  }

  // ---------- the box for one session, or one busy time ----------
  function openBox(from, parts) {
    opener = from;
    boxParts(parts);
    if (!dialog.isConnected) (doc.body ?? element).append(dialog);
    if (!dialog.open) dialog.showModal?.();
    dialog.querySelector?.("h2")?.focus?.();
  }
  const boxNote = make(doc, "p", { className: "status", attrs: { role: "status" } });
  function boxParts(parts) {
    boxNote.textContent = "";
    dialog.replaceChildren(...parts, boxNote);
  }
  function closeBox({ focus = true } = {}) {
    if (dialog.open) dialog.close();
    dialog.replaceChildren(); // nothing of his stays in the page after it closes
    const id = opener;
    opener = null;
    if (focus && id) (doc.getElementById(id) ?? doc.getElementById("plan-h") ?? doc.getElementById("plan-today-h"))?.focus?.();
  }
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); if (!saving) closeBox(); });
  // a tap outside the box closes it
  dialog.addEventListener("click", (e) => { if (e.target === dialog && !saving) closeBox(); });

  const heading = (text) => make(doc, "h2", { text, attrs: { id: "plan-box-h", tabindex: "-1" } });
  const row = (...buttons) => { const r = make(doc, "div", { className: "plan-choices" }); r.append(...buttons); return r; };
  const closeRow = (onBack = null) => {
    const r = make(doc, "div", { className: "plan-box-foot" });
    if (onBack) r.append(button(`‹ ${T.back}`, { onClick: onBack }));
    r.append(button(T.close, { onClick: () => closeBox() }));
    return r;
  };

  function openSession(s, from) { openBox(from, sessionParts(s)); }
  function sessionParts(s) {
    const show = (parts) => { boxParts(parts); dialog.querySelector?.("h2")?.focus?.(); };
    const home = () => show(sessionParts(s));
    const parts = [
      heading(s.title),
      make(doc, "p", { text: sentence(s.what) }),
      make(doc, "p", { className: "hint", text: [subjectOf(s.qualId), sentence(whenText(s, today())), T.minutes(s.length), T.states[s.state]].filter(Boolean).join(" · ") }),
    ];
    const past = s.date < today();
    if (s.state === "planned") parts.push(button(T.start, { className: "primary", id: "plan-start", onClick: () => { closeBox({ focus: false }); onStart(s); } }));
    if (!ready || !s.id) return [...parts, ...(s.state === "done" && !s.ticked ? [] : [make(doc, "p", { className: "hint", text: T.asleep })]), closeRow()];
    const choices = [];
    if (s.state === "skipped") {
      if (!past) choices.push(button(T.unskip, { onClick: () => change(s, { skipped: false }, T.unskipped) }));
    } else if (s.state === "done") {
      if (s.ticked) choices.push(button(T.undone, { onClick: () => change(s, { done: false }, T.unticked) }));
    } else {
      choices.push(button(T.done, { onClick: () => change(s, { done: true }, T.ticked) }));
      if (!past) {
        choices.push(
          button(T.move, { onClick: () => show(moveParts(s, home)) }), button(T.length, { onClick: () => show(lengthParts(s, home)) }),
          button(T.swap, { onClick: () => show(swapParts(s, home)) }), button(T.skip, { onClick: () => change(s, { skipped: true }, T.skipped) }),
        );
      }
    }
    if (choices.length) parts.push(row(...choices));
    return [...parts, closeRow()];
  }
  function moveParts(s, back) {
    const options = moveOptions(plan, s, { today: today(), nowMinutes: ukMinutes(now()) });
    if (!options.length) return [heading(T.moveHeading), make(doc, "p", { text: T.moveNone }), closeRow(back)];
    const ul = make(doc, "ul", { className: "card-list" });
    for (const o of options) {
      const li = make(doc, "li");
      const when = sentence(whenText(o, today()));
      li.append(choiceCard(when, [o.date > today() ? dayText(o.date) : "", o.planned ? T.already(o.planned) : ""].filter(Boolean).join(" · "), () => change(s, { date: o.date, part: o.part }, T.moved(whenText(o, today())))));
      ul.append(li);
    }
    return [heading(T.moveHeading), ul, closeRow(back)];
  }
  function lengthParts(s, back) {
    return [heading(T.lengthHeading), row(...SESSION_LENGTHS.map((n) => {
      const b = button(T.minutes(n), { onClick: () => (n === s.length ? back() : change(s, { length: n }, T.lengthened(n))) });
      if (n === s.length) b.setAttribute("aria-current", "true");
      return b;
    })), closeRow(back)];
  }
  function swapParts(s, back) {
    const tasks = plan.swap.tasks.filter((t) => t.taskId !== s.taskId);
    const topics = plan.swap.topics.filter((t) => t.topicId !== s.topicId);
    const parts = [heading(T.swapHeading)];
    const group = (label, items) => {
      if (!items.length) return;
      const ul = make(doc, "ul", { className: "card-list" });
      for (const [title, sub, swap] of items) { const li = make(doc, "li"); li.append(choiceCard(title, sub, () => change(s, { swap }, T.swapped(title)))); ul.append(li); }
      parts.push(make(doc, "h3", { className: "today-head", text: label }), ul);
    };
    group(T.swapTasks, tasks.map((t) => [t.title, t.deadline ? `${T.due} ${dayText(t.deadline, { short: true })}` : "", { taskId: t.taskId }]));
    group(T.swapTopics, topics.map((t) => [t.title, sentence(t.what), { topicId: t.topicId, activity: t.activity }]));
    if (parts.length === 1) parts.push(make(doc, "p", { text: T.swapNone }));
    return [...parts, closeRow(back)];
  }
  function choiceCard(title, sub, onClick) {
    const b = make(doc, "button", { className: "task-card", attrs: { type: "button" } });
    const words = make(doc, "span", { className: "task-card-words" });
    words.append(make(doc, "span", { className: "task-card-title", text: title }));
    if (sub) words.append(make(doc, "span", { className: "task-card-sub", text: sub }));
    b.append(words);
    b.addEventListener("click", onClick);
    return b;
  }

  function openBusy(b, from) {
    const values = { day: b.day, start: b.start, end: b.end, label: b.label, kind: b.kind, weeks: b.weeks ?? "both" };
    // found by what it says, not by its place: the plan may have loaded again while the box was open
    const plain = (list) => list.map(({ id, ...x }) => x);
    const others = (put = []) => {
      const all = plain(plan.availability.busy ?? []);
      const i = all.findIndex((x) => Object.entries(values).every(([k, v]) => (x[k] ?? "both") === v));
      return i < 0 ? [...all, ...put] : [...all.slice(0, i), ...put, ...all.slice(i + 1)];
    };
    const saved = (busy) => run(() => api.updateAvailability({ busy }), T.busySaved, { reload: true });
    if (!ready) { openBox(from, [heading(b.label), make(doc, "p", { text: `${b.start} to ${b.end}` }), make(doc, "p", { className: "hint", text: T.asleep }), closeRow()]); return; }
    const form = busyTimeForm({ doc, values, id: "plan-f", onCancel: () => closeBox(), onSave: (next) => saved(others([next])) });
    openBox(from, [heading(T.busyHeading), form, row(button(T.remove, { className: "quiet danger", onClick: () => saved(others()) }))]);
  }
  function openSchool(item, from) {
    const ul = make(doc, "ul", { className: "card-list" });
    for (const b of item.lessons) { const li = make(doc, "li"); li.append(choiceCard(b.label, `${b.start} to ${b.end}`, () => openBusy(b, from))); ul.append(li); }
    openBox(from, [heading(T.schoolHeading), ul, closeRow()]);
  }

  // ---------- saving ----------
  async function run(ask, message, { reload = false, focus = null } = {}) {
    if (saving || !ready) return;
    saving = true;
    boxNote.textContent = T.saving;
    if (!dialog.open) say(T.saving);
    let r = await ask();
    if (r.kind === "ok" && reload) r = await api.getStudyPlan();
    saving = false;
    const next = r.kind === "ok" ? cleanPlan(r.body?.plan) : null;
    if (!next) {
      const problem = (r.kind === "http" && typeof r.body?.error === "string" ? r.body.error : failed(r)) || T.failed;
      if (dialog.open) boxNote.textContent = problem; else say(problem);
      return;
    }
    plan = next;
    note = "";
    say(message);
    draw();
    onChange();
    if (dialog.open) closeBox();
    else (doc.getElementById(focus ?? "") ?? doc.getElementById("plan-h"))?.focus?.();
  }
  const change = (s, body, message, options) => run(() => api.changeSession(s.id, body), message, options);

  // ---------- the page ----------
  function statusPart() {
    const box = make(doc, "section", { className: "plan-status-card", attrs: { "aria-label": "How your plan is going" } });
    box.append(make(doc, "span", { className: "pill", text: plan.statusText, attrs: { "data-status": plan.status } }));
    const lines = [];
    if (plan.overdue.length) lines.push(T.overdue(plan.overdue.length));
    if (plan.missed > 0) lines.push(T.spread);
    if (lines.length) box.append(make(doc, "p", { text: lines.join(" ") }));
    // one is said outright; several fold, so the week itself stays near the top
    const tight = plan.cantFit.map((c) => make(doc, "p", { text: c.message }));
    if (tight.length > 1) {
      const fold = make(doc, "details", { className: "more" });
      fold.open = tightOpen;
      fold.addEventListener("toggle", () => { tightOpen = fold.open; });
      fold.append(make(doc, "summary", { text: T.noRoom(tight.length) }), ...tight);
      box.append(fold);
    } else box.append(...tight);
    if (plan.offerCatchUp && ready) {
      const r = make(doc, "div", { className: "plan-catch-up" });
      r.append(button(T.catchUp, { id: "plan-catch-up", onClick: () => { offset = 0; run(() => api.catchUp(), T.caughtUp); } }), make(doc, "span", { className: "hint", text: T.catchUpHint }));
      box.append(r);
    }
    return box;
  }

  function navPart() {
    const { min, max } = weekRange(plan);
    offset = Math.max(min, Math.min(max, offset));
    const go = (to, id) => () => { offset = to; draw(); const b = doc.getElementById(id); (b && !b.disabled ? b : doc.getElementById("plan-week-title"))?.focus?.(); };
    const nav = make(doc, "div", { className: "plan-nav" });
    const arrow = (text, label, to, id) => { const b = button(text, { className: "plan-arrow", id, label, onClick: go(to, id) }); b.disabled = to < min || to > max; return b; };
    const { name, range } = weekTitle(today(), offset);
    const title = make(doc, "h2", { className: "plan-week-title", attrs: { id: "plan-week-title", tabindex: "-1", "aria-live": "polite" } });
    title.append(make(doc, "span", { text: name }));
    const letter = weekLetter(plan, offset, today());
    const sub = [range, letter && (offset !== 0 || !ready) ? T.week(letter) : ""].filter(Boolean).join(" · ");
    if (sub) title.append(make(doc, "span", { className: "task-card-sub", text: sub }));
    nav.append(arrow("‹", T.earlierWeek, offset - 1, "plan-prev"), title, arrow("›", T.laterWeek, offset + 1, "plan-next"));
    const parts = [nav];
    if (offset !== 0) { const r = make(doc, "div", { className: "plan-now" }); r.append(button(T.backToNow, { onClick: go(0, "plan-week-title") })); parts.push(r); }
    // one tap puts Week A and B right if school gets out of step
    if (offset === 0 && plan.availability.twoWeeks && ready) {
      const chips = make(doc, "div", { className: "week-parts plan-letters", attrs: { role: "group", "aria-label": T.weekLabel } });
      for (const w of ["A", "B"]) {
        const chip = button(T.isWeek(w), { className: "chip", id: `plan-week-${w}`, onClick: () => { if (w !== letter) run(() => api.updateAvailability({ thisWeek: w }), T.busySaved, { reload: true, focus: `plan-week-${w}` }); } });
        chip.setAttribute("aria-pressed", letter === w ? "true" : "false");
        chips.append(chip);
      }
      parts.push(chips);
    }
    return parts;
  }

  function dayPart(d, columns) {
    const box = make(doc, "section", { className: `plan-day${d.today ? " is-today" : ""}`, attrs: { "aria-labelledby": `plan-day-${d.date}` } });
    const h = make(doc, "h3", { className: "plan-day-head", attrs: { id: `plan-day-${d.date}` } });
    h.append(make(doc, "span", { text: dayText(d.date, { short: columns }) }));
    if (d.today) h.append(make(doc, "span", { className: "pill", text: T.today, attrs: { "data-due": "soon" } }));
    box.append(h);
    const ul = make(doc, "ul", { className: "card-list" });
    const plainRow = (text) => { const li = make(doc, "li", { className: "plan-note", text }); ul.append(li); };
    if (d.off) plainRow(T.dayOff(d.off.label));
    if (d.holiday) plainRow(T.holiday(d.holiday.label));
    for (const t of d.due) {
      const li = make(doc, "li");
      const b = make(doc, "button", { className: "plan-due", attrs: { type: "button" } });
      b.append(make(doc, "span", { className: "pill", text: t.mock ? T.mock : T.due, attrs: { "data-due": d.past ? "late" : "soon" } }), make(doc, "span", { text: t.title }));
      b.addEventListener("click", () => onTask(t.taskId));
      li.append(b);
      ul.append(li);
    }
    d.items.forEach((item, i) => {
      if (item.type === "session") { ul.append(sessionRow(item.session, { columns })); return; }
      const li = make(doc, "li");
      const id = `plan-busy-${d.date}-${i}`;
      const label = item.type === "school" ? T.school : item.label;
      const b = make(doc, "button", { className: "plan-busy", attrs: { type: "button", id, "aria-haspopup": "dialog", "aria-label": T.busyChange({ label, start: item.start, end: item.end }) } });
      b.append(make(doc, "span", { className: "plan-busy-time", text: `${item.start}–${item.end}` }), make(doc, "span", { text: label }));
      b.addEventListener("click", () => (item.type === "school" ? openSchool(item, id) : openBusy(item.busy, id)));
      li.append(b);
      ul.append(li);
    });
    if (!ul.childNodes?.length) plainRow(T.nothing);
    box.append(ul);
    return box;
  }

  /** Redraws, keeping the keyboard's place. */
  function draw() {
    const at = element.contains?.(doc.activeElement) ? doc.activeElement.id : "";
    drawPage();
    if (at) doc.getElementById(at)?.focus?.({ preventScroll: true });
  }
  function drawPage() {
    const top = [make(doc, "h1", { text: T.heading, attrs: { id: "plan-h", tabindex: "-1" } })];
    if (!plan) {
      element.className = "page plan-page column";
      element.replaceChildren(...top, make(doc, "p", { className: "hint", text: note || T.loading, attrs: { role: "status" } }));
      return;
    }
    const columns = room() >= WIDE_EM;
    element.className = `page plan-page ${columns ? "plan-columns" : "column"}`;
    const parts = [...top, statusPart(), status, ...navPart()];
    const days = weekDays(plan, offset, today());
    const grid = make(doc, "div", { className: "plan-days" });
    // on a phone the page starts at today; the days already gone fold away
    const gone = columns || offset !== 0 ? [] : days.filter((d) => d.past);
    if (gone.length) {
      const fold = make(doc, "details", { className: "more plan-earlier" });
      fold.open = earlierOpen;
      fold.addEventListener("toggle", () => { earlierOpen = fold.open; });
      fold.append(make(doc, "summary", { text: T.earlierDays }), ...gone.map((d) => dayPart(d, false)));
      parts.push(fold);
    }
    grid.append(...days.filter((d) => !gone.includes(d)).map((d) => dayPart(d, columns)));
    parts.push(grid);
    const foot = make(doc, "div", { className: "plan-foot" });
    if (!(plan.availability.busy ?? []).length) foot.append(make(doc, "p", { className: "hint", text: T.noBusy }));
    foot.append(button(T.setUp, { onClick: () => onSetUp() }));
    parts.push(foot);
    element.replaceChildren(...parts);
  }

  /** Today's part of the home page (owner's choice 2B: all of today's sessions), or null before a plan loads. */
  function todayPart() {
    if (!plan) return null;
    const box = make(doc, "section", { className: "plan-today", attrs: { "aria-labelledby": "plan-today-h" } });
    const { sessions, next } = todaySessions(plan, today());
    box.append(make(doc, "h2", { className: "today-head", text: T.todayHeading, attrs: { id: "plan-today-h", tabindex: "-1" } }));
    if (sessions.length) {
      const ul = make(doc, "ul", { className: "card-list" });
      const first = sessions.find((s) => s.state === "planned");
      for (const s of sessions) {
        const li = make(doc, "li", { className: "plan-row" });
        li.append(sessionCard(s, { where: "today" }));
        if (s.state === "planned") li.append(button(T.start, { className: `plan-start${s === first ? " is-first" : ""}`, label: T.startLabel(s), onClick: () => onStart(s) }));
        ul.append(li);
      }
      box.append(ul);
    } else box.append(make(doc, "p", { className: "hint", text: [T.noneToday, next ? T.nextUp(next, whenText(next, today())) : ""].filter(Boolean).join(" ") }));
    box.append(todayStatus);
    return box;
  }

  async function load() {
    if (!ready) { draw(); return; }
    const mine = (asked += 1);
    const r = await api.getStudyPlan();
    if (mine !== asked || saving) return;
    const next = r.kind === "ok" ? cleanPlan(r.body?.plan) : null;
    if (next) { plan = next; note = ""; } else note = failed(r) || T.failed;
    if (!dialog.open) draw();
    onChange();
  }

  draw();
  return {
    element, load, draw, today: todayPart,
    /** Redraw if the page has crossed between a list and columns (the window changed size). */
    resized() { if (plan && (room() >= WIDE_EM) !== element.classList.contains("plan-columns") && !dialog.open) draw(); },
    setReady(value) { ready = value; if (!dialog.open) draw(); },
    /** The snapshot's plan while the tutor rests: only when nothing newer is here. */
    useSnapshot(raw) { if (!plan) { plan = cleanPlan(raw); if (!plan) note = T.asleep; draw(); } },
    say,
    /** Opened from the menu or Today: back to this week. */
    fresh() { say(""); offset = 0; earlierOpen = false; draw(); },
    clear() { asked += 1; plan = null; note = ""; offset = 0; earlierOpen = false; ready = false; saving = false; say(""); closeBox({ focus: false }); draw(); },
  };
}

function sentence(text) {
  const t = String(text ?? "");
  return t.charAt(0).toUpperCase() + t.slice(1);
}
