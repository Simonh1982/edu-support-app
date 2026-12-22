// WP-170 (A-044 §4, §8): My week and Today's sessions, on public examples only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PLAN_TEXT, cleanPlan, moveOptions, startOf, stateOn, todaySessions, weekDays, weekLetter, weekRange, weekTitle, whenText } from "../web/shared/planner.js";
import { getPlan, snapshotPlan, changeSession } from "../server/domain/planner.js";
import { STEP_TEXT } from "../server/derived/planner.js";
import { availabilityView } from "../server/domain/availability.js";
import { buildSnapshot } from "../server/storage/snapshot.js";
import { newRecord } from "../server/storage/records.js";
import { createWeekPage } from "../web/week.js";

const MON = "2027-03-01";
const every = { mon: ["evening"], tue: ["evening"], wed: ["evening"], thu: ["evening"], fri: ["evening"], sat: ["afternoon"], sun: ["afternoon"] };
const session = (over = {}) => ({ id: "ses_a", date: MON, part: "evening", length: 30, state: "planned", kind: "task", taskId: "task_coast", title: "Holderness coast essay", what: "research", step: "research", qualId: "geo", deadline: "2027-03-08", ...over });
const planOf = (over = {}, avail = {}) => cleanPlan({ today: MON, status: "on-track", statusText: "On track", sessions: [], missed: 0, availability: availabilityView({ study: every, length: 30, ...avail }), deadlines: [], overdue: [], cantFit: [], swap: { tasks: [], topics: [] }, ...over });

test("a week has seven days in time order, with a school day as one row, deadlines, days off and holidays", () => {
  const busy = [["08:45", "10:05", "Geography", "school"], ["13:30", "15:10", "Drama", "school"], ["16:00", "17:30", "Swimming", "activity"]].map(([start, end, label, kind]) => ({ day: "mon", start, end, label, kind, weeks: "both" }));
  const p = planOf({ sessions: [session()], deadlines: [{ taskId: "task_coast", title: "Holderness coast essay", deadline: "2027-03-03", mock: false }] },
    { busy, blocked: [{ date: "2027-03-05", label: "Trip" }], holidays: [{ start: "2027-03-08", end: "2027-03-12", label: "Break" }] });
  const days = weekDays(p, 0);
  assert.equal(days.length, 7);
  assert.deepEqual(days[0].items.map((i) => i.type), ["school", "busy", "session"]);
  assert.deepEqual([days[0].items[0].start, days[0].items[0].end, days[0].items[0].lessons.length], ["08:45", "15:10", 2]);
  assert.deepEqual([days[0].today, days[2].due.length, days[4].off.label], [true, 1, "Trip"]);
  assert.equal(weekDays(p, 1)[0].holiday.label, "Break");
  assert.deepEqual(weekDays(p, 1)[0].items.map((i) => i.busy?.label), ["Swimming"], "no school in a holiday");
});

test("week titles, letters, how far the arrows go, and when a session is", () => {
  const p = planOf({ sessions: [session({ date: "2027-02-23" }), session({ id: "ses_b", date: "2027-03-20" })] }, { cycle: { anchor: MON, week: "A" }, busy: [{ day: "mon", start: "08:45", end: "10:05", label: "Drama", kind: "school", weeks: "B" }] });
  assert.deepEqual([weekTitle(MON, 0), weekTitle(MON, 1).name, weekTitle(MON, 3).name], [{ name: "This week", range: "1 Mar to 7 Mar" }, "Next week", "22 Mar to 28 Mar"]);
  assert.deepEqual(weekRange(p), { min: -1, max: 2 });
  assert.equal(weekLetter(planOf(), 0), null, "no two-week timetable");
  assert.notEqual(weekLetter(p, 0), weekLetter(p, 1));
  assert.deepEqual([MON, "2027-03-02", "2027-03-04", "2027-03-20"].map((date) => whenText({ date, part: "evening" }, MON)), ["this evening", "tomorrow evening", "Thursday evening", "Sat 20 Mar, evening"]);
});

test("Today shows all of today's sessions but skipped ones; a day-old plan's session reads as missed", () => {
  const p = planOf({ sessions: [session(), session({ id: "b", state: "done" }), session({ id: "c", state: "skipped" }), session({ id: "d", date: "2027-03-02" })] });
  assert.deepEqual([todaySessions(p).sessions.map((s) => s.id), todaySessions(p).next.id], [["ses_a", "b"], "d"]);
  assert.equal(stateOn(session(), "2027-03-02"), "missed");
});

test("Start opens the right place for every step and activity", () => {
  const open = Object.fromEntries(Object.keys(STEP_TEXT).map((step) => [step, startOf(session({ step })).open]));
  assert.deepEqual(open, { understand: "chat", research: "chat", plan: "plan", draft: "drafts", make: "drafts", check: "drafts", start: "chat", carry: "chat", finish: "chat" });
  const topic = { taskId: null, topicId: "geo-1", step: null };
  assert.deepEqual(["quiz", "exam", "review"].map((activity) => startOf(session({ ...topic, activity })).open), ["quiz", "exam", "review"]);
  assert.deepEqual(startOf(session({ taskId: null, topicId: null, mockId: "task_mock", activity: "choose-topics" })), { open: "mock", taskId: "task_mock" });
});

test("Move offers only parts with room, before the deadline, and counts what's planned there", () => {
  const p = planOf({ sessions: [session({ deadline: "2027-03-04" }), session({ id: "b", date: "2027-03-02", length: 60 })] }, { busy: [{ day: "wed", start: "19:00", end: "22:20", label: "Rehearsal", kind: "activity", weeks: "both" }] });
  const options = moveOptions(p, p.sessions[0], { nowMinutes: 21 * 60 });
  assert.ok(options.length && options.every((o) => o.date < "2027-03-04"));
  assert.ok(!options.some((o) => o.date === "2027-03-03" && o.part === "evening"), "ten minutes isn't room");
  assert.ok(!options.some((o) => o.date === MON && o.part === "evening"), "not where it already is");
  assert.equal(options.find((o) => o.date === "2027-03-02" && o.part === "evening").planned, 60);
});

// ---------- with the server ----------
async function withStore(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "week-"));
  const store = {
    dir,
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), "utf8")); } catch (e) { if (e.code === "ENOENT") return null; throw e; } },
    async put(rel, v) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(v)); return v; },
    async logEvent() {},
  };
  const task = async (id, over) => store.put(`tasks/${id}/task.json`, { ...newRecord("task", { title: "Holderness coast essay", qualificationId: "geo", stage: "researching", deadline: "2027-03-12", kind: "coursework", workType: "essay", ...over }, { createdBy: "learner" }), id });
  const curriculum = { topics: new Map(), units: new Map(), qualifications: new Map() };
  const ctx = { curriculum, now: new Date("2027-03-01T12:00:00Z"), log: { log() {}, warn() {}, error() {} } };
  try { await fn({ dir, store, task, ctx, curriculum }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test("every place Move offers is one the server accepts; the plan carries deadlines and what Swap offers", () => withStore(async ({ store, task, ctx }) => {
  await task("task_coast0001");
  await task("task_mock00001", { title: "Paper 1 mock", kind: "assessment", workType: null });
  const plan = cleanPlan(await getPlan(store, ctx));
  assert.deepEqual(plan.deadlines.map((d) => d.mock).sort(), [false, true]);
  assert.deepEqual(plan.swap.tasks.map((t) => t.taskId), ["task_coast0001"], "a mock is swapped to by its topics");
  const s = plan.sessions.find((x) => x.taskId === "task_coast0001");
  const options = moveOptions(plan, s, { nowMinutes: 12 * 60 });
  assert.ok(options.length > 5);
  for (const { date, part } of options) await changeSession(store, s.id, { date, part }, ctx);
  await assert.rejects(changeSession(store, s.id, { swap: { taskId: "task_mock00001" } }, ctx), { status: 409 });
}));

test("the snapshot has a plan to look at, with no session ids, in the learner's part only", () => withStore(async ({ dir, store, task, ctx, curriculum }) => {
  await task("task_coast0001", { questionText: "SECRET-QUESTION" });
  const plan = await snapshotPlan(store, ctx);
  assert.ok(plan.sessions.length && plan.sessions.every((s) => s.id === null));
  const snap = await buildSnapshot({ dir, now: ctx.now, curriculum });
  assert.equal(snap.learner.plan.sessions.length, plan.sessions.length);
  assert.deepEqual([snap.learner.planStatus, snap.learner.nextSession.title], ["on-track", "Holderness coast essay"]);
  assert.deepEqual([snap.parent.planStatus, "plan" in snap.parent], [null, false]);
  assert.ok(!JSON.stringify(snap).includes("SECRET-QUESTION"));
}));

// ---------- the page ----------
class El {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.listeners = {}; this.dataset = {}; this.own = ""; this.className = ""; this.disabled = false; }
  get textContent() { return this.own + this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { this.own = String(v); this.children = []; }
  get childNodes() { return this.children; }
  get id() { return this.attrs.id ?? ""; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.own = ""; this.children = c; }
  addEventListener(k, f) { this.listeners[k] = f; }
  contains(x) { return this === x || this.children.some((c) => c.contains(x)); }
  all(f) { return [this, ...this.children.flatMap((c) => c.all(f))].filter(f); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() {}
}
const tick = () => new Promise((r) => { setTimeout(r, 0); });
function page({ plan, ...over }) {
  const body = new El("body");
  const doc = { createElement: (t) => new El(t), body, activeElement: null, getElementById: (id) => body.all((e) => e.id === id)[0] ?? null };
  const calls = [];
  const api = { getStudyPlan: async () => ({ kind: "ok", body: { plan } }), changeSession: async (id, b) => { calls.push([id, b]); return { kind: "ok", body: { plan } }; }, catchUp: async () => { calls.push(["catch-up"]); return { kind: "ok", body: { plan } }; }, updateAvailability: async (b) => { calls.push(["availability", b]); return { kind: "ok", body: {} }; } };
  const started = [];
  const week = createWeekPage({ api, doc, now: () => new Date("2027-03-01T12:00:00Z"), subjects: () => [{ id: "geo", label: "Geography" }], onStart: (s) => started.push(s.id), ...over });
  body.append(week.element);
  const press = (text, root = body) => { const b = root.all((e) => e.tagName === "BUTTON" && (e.textContent === text || e.attrs["aria-label"] === text)).at(-1); assert.ok(b, `a button: ${text}`); b.listeners.click(); return tick(); };
  const dialog = () => body.all((e) => e.tagName === "DIALOG")[0];
  return { week, body, calls, started, press, dialog };
}
const missed = () => session({ id: "ses_old", date: "2027-02-26", state: "missed" });

test("a session's box: Start, tick, Move, Length, Swap and Skip, one or two taps each", async () => {
  const plan = planOf({ sessions: [session()], swap: { tasks: [{ taskId: "task_t", title: "Tōhoku case study", deadline: null }], topics: [] } });
  const { week, body, calls, started, press, dialog } = page({ plan });
  week.setReady(true);
  await week.load();
  const open = () => body.all((e) => e.className.includes("plan-session"))[0].listeners.click();
  open();
  await press("Skip", dialog());
  open(); await press("Length", dialog()); await press("45 minutes", dialog());
  open(); await press("Move", dialog()); await dialog().all((e) => e.className === "task-card")[0].listeners.click(); await tick();
  open(); await press("Swap", dialog()); await dialog().all((e) => e.className === "task-card")[0].listeners.click(); await tick();
  open(); await press("I've done this", dialog());
  assert.deepEqual(calls.map(([id, b]) => [id, Object.keys(b).join()]), [["ses_a", "skipped"], ["ses_a", "length"], ["ses_a", "date,part"], ["ses_a", "swap"], ["ses_a", "done"]]);
  assert.equal(dialog().open, false, "the box closes after a change");
  open(); await press("Start", dialog());
  assert.deepEqual(started, ["ses_a"]);
});

test("a missed session has I did this; asleep, the plan shows but nothing can be changed", async () => {
  const plan = planOf({ sessions: [missed(), session()], status: "behind", statusText: "A little behind", offerCatchUp: true, missed: 1 });
  const { week, body, calls, press, dialog } = page({ plan });
  week.useSnapshot({ ...plan, sessions: plan.sessions.map((s) => ({ ...s, id: null })) });
  assert.match(body.textContent, /A little behind/);
  assert.equal(body.all((e) => e.textContent === PLAN_TEXT.catchUp).length, 0);
  body.all((e) => e.className.includes("plan-session"))[0].listeners.click();
  assert.match(dialog().textContent, /once the tutor is ready/);
  assert.equal(dialog().all((e) => e.textContent === "Move").length, 0);
  await press("Close", dialog());
  week.setReady(true);
  await week.load();
  await press("The week before");
  await press("I did this: Holderness coast essay");
  assert.deepEqual(calls, [["ses_old", { done: true }]]);
  await press("Catch up");
  assert.deepEqual(calls.at(-1), ["catch-up"]);
  week.clear();
  assert.doesNotMatch(body.textContent, /Holderness/, "nothing stays after signing out");
});

test("Today: every session with its own Start; none says what's next", async () => {
  const two = page({ plan: planOf({ sessions: [session(), session({ id: "ses_b", title: "Mappleton notes" })] }) });
  two.week.setReady(true); await two.week.load();
  const today = two.week.today();
  await two.press("Start: Mappleton notes", today);
  assert.deepEqual(two.started, ["ses_b"]);
  assert.doesNotMatch(today.textContent, /On track/, "the status is in My week only (owner's choice 3A)");
  const none = page({ plan: planOf({ sessions: [session({ date: "2027-03-02" })] }) });
  none.week.setReady(true); await none.week.load();
  assert.match(none.week.today().textContent, /Nothing planned today\. Next: tomorrow evening, Holderness coast essay\./);
});

test("a busy time is changed from the calendar, keeping the others", async () => {
  const busy = [["mon", "Swimming"], ["tue", "Football"]].map(([day, label]) => ({ day, start: "16:00", end: "17:30", label, kind: "activity", weeks: "both" }));
  const { week, body, calls, press, dialog } = page({ plan: planOf({}, { busy }) });
  week.setReady(true); await week.load();
  body.all((e) => e.className === "plan-busy")[0].listeners.click();
  await press("Remove it", dialog());
  await tick();
  assert.deepEqual(calls, [["availability", { busy: [{ day: "tue", start: "16:00", end: "17:30", label: "Football", kind: "activity", weeks: "both" }] }]]);
});

test("built with text only, a dialog, and subject colours that show on light and dark cards", () => {
  const src = readFileSync(new URL("../web/week.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|\bconfirm\s*\(|localStorage\./);
  assert.match(src, /showModal/);
  const css = readFileSync(new URL("../web/chat.css", import.meta.url), "utf8");
  const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const colours = [...css.matchAll(/--subject-\d: (#[0-9a-f]{6});/g)].map((m) => m[1]);
  assert.equal(colours.length, 6);
  for (const c of colours) { assert.ok(1.05 / (lum(c) + 0.05) >= 3, `${c} on white`); assert.ok((lum(c) + 0.05) / (lum("#1e1e1e") + 0.05) >= 3, `${c} on dark`); }
});

test("no two server calls on the page share a name (a second would silently replace the first)", () => {
  const names = [...readFileSync(new URL("../web/shared/api.js", import.meta.url), "utf8").matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]);
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
  assert.ok(names.includes("getPlan") && names.includes("getStudyPlan"));
});
