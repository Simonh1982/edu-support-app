// WP-154 (A-027 §8, A-032): the flashcards screen for one topic. Start shows what's due and new; a
// session shows one card at a time: the front, Show the answer, then Got it or Not yet (Not yet comes
// back once more at the end of the session). See all cards lists them with who wrote each, when it
// comes back, Edit and Delete (the shared Delete asks first). Add a card is his own; from a notebook
// note the back starts as the note's text. Works only while the tutor is ready (A-032 §3).
// Built with textContent only.
import { make } from "./notebook-parts.js";
import { askDelete } from "./delete.js";
import { longDateText } from "./shared/upcoming.js";

export const FLASH_TEXT = Object.freeze({
  heading: (title) => (title ? `Flashcards: ${title}` : "Flashcards"),
  loading: "Getting your cards…",
  failed: "The cards couldn't be loaded. Try again in a minute.",
  counts: (c) => `${c.due} due today · ${c.new} new · ${c.later} coming back later`,
  start: (n) => `Start (${n} ${n === 1 ? "card" : "cards"})`,
  nothing: "Nothing to practise today. Come back tomorrow, or add a card of your own.",
  add: "Add a card",
  all: "See all cards",
  back: "Back to Learn and revise",
  backToStart: "Back to the start",
  progress: (n, of) => `Card ${n} of ${of}`,
  show: "Show the answer",
  got: "Got it",
  notYet: "Not yet",
  done: (got, notYet) => `Done: ${got} got it, ${notYet} not yet.`,
  doneHint: "Not yet cards come back tomorrow. The ones you got come back after longer each time.",
  own: "Your card",
  tutor: "Tutor's card",
  edited: "Tutor's card, edited by you",
  fromNote: "from your notebook",
  isNew: "New",
  dueToday: "Due today",
  next: (date) => `Comes back ${longDateText(date).replace(/ \d{4}$/, "")}`,
  answer: "The answer",
  edit: "Edit",
  delete: "Delete",
  none: "No cards on this topic yet. Add one of your own.",
  setNone: "No cards here yet. Choose one topic to add cards of your own.",
  setNothing: "Nothing to practise today across these topics. Come back tomorrow.",
  setHint: "Cards from every topic here, mixed. Choose one topic to add or see its cards.",
  frontLabel: "Front: the question or prompt",
  backLabel: "Back: the answer",
  topicLabel: "Topic",
  pickTopic: "Choose a topic",
  save: "Save the card",
  saving: "Saving…",
  cancel: "Cancel",
  needBoth: "Write both sides of the card.",
  needTopic: "Choose a topic for the card.",
  saveFailed: "That didn't save. Please try again.",
});
export const FLASH_FIELD_LIMITS = Object.freeze({ front: 300, back: 1000 });

/** "Your card", "Tutor's card" or "Tutor's card, edited by you", with "from your notebook" when made from a note. */
export function authorLabel(card) {
  const who = card.kind === "own" ? FLASH_TEXT.own : card.edited ? FLASH_TEXT.edited : FLASH_TEXT.tutor;
  return card.fromNote ? `${who} · ${FLASH_TEXT.fromNote}` : who;
}

/** "New", "Due today" or "Comes back Friday 12 December". */
export function whenText(card) {
  if (card.isNew) return FLASH_TEXT.isNew;
  if (card.due) return FLASH_TEXT.dueToday;
  return card.nextDate ? FLASH_TEXT.next(card.nextDate) : "";
}

/**
 * api: { listFlashcards(topicId), listFlashcardSet(scope, id), flashcardTopics(), createFlashcard(body), updateFlashcard(id, body),
 * reviewFlashcard(id, body) }; failed(result) → a message; onExit() back to Learn and Revise.
 * Returns { element, open(topic, { add? }), reload(), clear() }.
 */
export function createFlashcardsPage({ api, doc = document, failed = () => "", onExit = () => {} }) {
  const element = make(doc, "section", { className: "column page flash-page", attrs: { "aria-labelledby": "flash-h" } });
  let topic = null; // { id, title } or null (a note with no topic)
  let set = null; // WP-160: { scope: unit | subject, id, title } for a session across many topics
  let data = null; // the server's { topic, cards, session, counts }
  let mode = "start"; // start | session | done | all | form
  let queue = []; // card ids still to show this session
  let requeued = new Set();
  let place = 0;
  let total = 0;
  let showBack = false;
  let tally = { got: 0, notYet: 0 };
  let form = null; // { id?, front, back, noteId?, topicId? }
  let topics = null; // for a card with no topic: [{ id, title, group }]
  let note = "";
  let busy = false;
  const focus = (id) => doc.getElementById?.(id)?.focus?.();
  const cardById = (id) => data?.cards?.find((c) => c.id === id) ?? null;
  const btn = (text, onClick, { className = "secondary", id = null, disabled = false } = {}) => {
    const b = make(doc, "button", { className, text, attrs: { type: "button", ...(id ? { id } : {}) } });
    b.disabled = disabled || busy;
    b.addEventListener("click", onClick);
    return b;
  };
  const errorOf = (r, fallback) => failed(r) || (typeof r?.body?.error === "string" ? r.body.error : fallback);

  function startView() {
    const parts = [];
    if (!data) { parts.push(make(doc, "p", { className: "hint", text: FLASH_TEXT.loading, attrs: { role: "status" } })); return parts; }
    // WP-160b: when the cards couldn't be loaded, only the error shows (not "0 due" and "no cards")
    if (data.failed) return parts;
    parts.push(make(doc, "p", { className: "card-sub", text: FLASH_TEXT.counts(data.counts) }));
    if (set) {
      const empty = !data.counts.due && !data.counts.new && !data.counts.later;
      parts.push(make(doc, "p", { className: "hint", text: data.session.length ? FLASH_TEXT.setHint : empty ? FLASH_TEXT.setNone : FLASH_TEXT.setNothing }));
      if (data.session.length) {
        const row = make(doc, "div", { className: "actions" });
        row.append(btn(FLASH_TEXT.start(data.session.length), () => startSession(), { className: "primary", id: "flash-start" }));
        parts.push(row);
      }
      return parts;
    }
    if (!data.session.length) parts.push(make(doc, "p", { className: "hint", text: data.cards.length ? FLASH_TEXT.nothing : FLASH_TEXT.none }));
    const row = make(doc, "div", { className: "actions" });
    if (data.session.length) row.append(btn(FLASH_TEXT.start(data.session.length), () => startSession(), { className: "primary", id: "flash-start" }));
    row.append(btn(FLASH_TEXT.add, () => openForm({}), { id: "flash-add" }));
    if (data.cards.length) row.append(btn(FLASH_TEXT.all, () => { mode = "all"; draw(); focus("flash-h"); }));
    parts.push(row);
    return parts;
  }

  function sessionView() {
    const card = cardById(queue[0]);
    if (!card) return [];
    const box = make(doc, "section", { className: "quiz-card flash-card", attrs: { "aria-labelledby": "flash-front" } });
    box.append(make(doc, "p", { className: "card-sub", text: [FLASH_TEXT.progress(place, total), card.topicTitle, authorLabel(card)].filter(Boolean).join(" · ") }));
    box.append(make(doc, "h2", { className: "quiz-prompt flash-text", text: card.front, attrs: { id: "flash-front", tabindex: "-1" } }));
    if (!showBack) {
      box.append(btn(FLASH_TEXT.show, () => { showBack = true; draw(); focus("flash-answer"); }, { className: "primary", id: "flash-show" }));
    } else {
      const back = make(doc, "div", { className: "flash-back", attrs: { id: "flash-answer", tabindex: "-1" } });
      back.append(make(doc, "p", { className: "card-sub", text: FLASH_TEXT.answer }), make(doc, "p", { className: "flash-text", text: card.back }));
      box.append(back);
      const row = make(doc, "div", { className: "actions" });
      row.append(btn(FLASH_TEXT.got, () => mark("got"), { className: "primary", id: "flash-got" }), btn(FLASH_TEXT.notYet, () => mark("not-yet"), { id: "flash-not-yet" }));
      box.append(row);
    }
    return [box];
  }

  function doneView() {
    const row = make(doc, "div", { className: "actions" });
    if (!set) row.append(btn(FLASH_TEXT.all, () => { mode = "all"; draw(); focus("flash-h"); }));
    row.append(btn(FLASH_TEXT.back, () => onExit(), { className: "primary", id: "flash-exit" }));
    return [
      make(doc, "p", { className: "flash-done", text: FLASH_TEXT.done(tally.got, tally.notYet), attrs: { id: "flash-done", tabindex: "-1" } }),
      make(doc, "p", { className: "hint", text: FLASH_TEXT.doneHint }),
      row,
    ];
  }

  function allView() {
    const ul = make(doc, "ul", { className: "flash-list" });
    for (const c of data?.cards ?? []) {
      const li = make(doc, "li", { className: "quiz-card" });
      li.append(make(doc, "p", { className: "card-sub", text: `${authorLabel(c)} · ${whenText(c)}` }));
      li.append(make(doc, "p", { className: "flash-text flash-front", text: c.front }));
      const d = make(doc, "details", { className: "more" });
      d.append(make(doc, "summary", { text: FLASH_TEXT.answer }), make(doc, "p", { className: "flash-text", text: c.back }));
      li.append(d);
      const row = make(doc, "div", { className: "actions" });
      row.append(btn(FLASH_TEXT.edit, () => openForm({ id: c.id, front: c.front, back: c.back }), { className: "link-button" }));
      const del = btn(FLASH_TEXT.delete, () => askDelete(doc, { type: "flashcard", id: c.id, name: c.front.slice(0, 60), opener: del }), { className: "link-button" });
      row.append(del);
      li.append(row);
      ul.append(li);
    }
    const row = make(doc, "div", { className: "actions" });
    row.append(btn(FLASH_TEXT.add, () => openForm({})), btn(FLASH_TEXT.backToStart, () => { mode = "start"; draw(); focus("flash-h"); }));
    return [ul, row];
  }

  function formView() {
    const f = make(doc, "form", { className: "card-form flash-form", attrs: { novalidate: "" } });
    if (!topic) {
      f.append(make(doc, "label", { text: FLASH_TEXT.topicLabel, attrs: { for: "flash-topic" } }));
      const select = make(doc, "select", { attrs: { id: "flash-topic" } });
      select.append(make(doc, "option", { text: FLASH_TEXT.pickTopic, attrs: { value: "" } }));
      const groups = new Map();
      for (const t of topics ?? []) {
        if (!groups.has(t.group)) { const g = make(doc, "optgroup", { attrs: { label: t.group } }); groups.set(t.group, g); select.append(g); }
        groups.get(t.group).append(make(doc, "option", { text: t.title, attrs: { value: t.id } }));
      }
      select.value = form.topicId ?? "";
      select.addEventListener("change", () => { form.topicId = select.value || null; });
      f.append(select);
    }
    for (const key of ["front", "back"]) {
      const id = `flash-${key}`;
      f.append(make(doc, "label", { text: key === "front" ? FLASH_TEXT.frontLabel : FLASH_TEXT.backLabel, attrs: { for: id } }));
      const area = make(doc, "textarea", { attrs: { id, rows: key === "front" ? "3" : "6", maxlength: String(FLASH_FIELD_LIMITS[key]) } });
      area.value = form[key] ?? "";
      area.addEventListener("input", () => { form[key] = area.value; });
      f.append(area);
    }
    const row = make(doc, "div", { className: "actions" });
    const save = make(doc, "button", { className: "primary", text: busy ? FLASH_TEXT.saving : FLASH_TEXT.save, attrs: { type: "submit" } });
    save.disabled = busy;
    row.append(save, btn(FLASH_TEXT.cancel, () => { form = null; mode = topic ? (data?.cards?.length ? "all" : "start") : "start"; draw(); if (!topic) onExit(); }));
    f.append(row);
    f.addEventListener("submit", (e) => { e?.preventDefault?.(); saveForm(); });
    return [f];
  }

  function draw() {
    const parts = [make(doc, "h1", { text: FLASH_TEXT.heading(topic?.title ?? set?.title ?? data?.topic?.title), attrs: { id: "flash-h", tabindex: "-1" } })];
    if (mode === "session") parts.push(...sessionView());
    else if (mode === "done") parts.push(...doneView());
    else if (mode === "all") parts.push(...allView());
    else if (mode === "form") parts.push(...formView());
    else parts.push(...startView());
    if (note) parts.push(make(doc, "p", { className: "card-error", text: note, attrs: { role: "alert" } }));
    if (mode !== "done" && mode !== "form") parts.push(btn(FLASH_TEXT.back, () => onExit(), { className: "quiet" }));
    element.replaceChildren(...parts);
  }

  function startSession() {
    queue = [...data.session];
    requeued = new Set();
    total = queue.length;
    place = 1;
    tally = { got: 0, notYet: 0 };
    showBack = false;
    mode = "session";
    note = "";
    draw();
    focus("flash-front");
  }

  async function mark(result) {
    const id = queue.shift();
    if (!id) return;
    if (result === "got") tally.got += 1; else tally.notYet += 1;
    // A-032 §2: Not yet comes back once more at the end of this session
    if (result === "not-yet" && !requeued.has(id)) { requeued.add(id); queue.push(id); total += 1; }
    showBack = false;
    place += 1;
    const card = cardById(id);
    const r = await api.reviewFlashcard(id, { result });
    if (r.kind === "ok" && r.body?.card && card) {
      // a tutor's card gets its own record the first time; later marks use its new id
      const fresh = r.body.card;
      Object.assign(card, fresh);
      if (fresh.id !== id) queue = queue.map((q) => (q === id ? fresh.id : q));
      requeued = new Set([...requeued].map((q) => (q === id ? fresh.id : q)));
    } else if (r.kind !== "ok") {
      note = errorOf(r, FLASH_TEXT.saveFailed);
    }
    if (!queue.length) { mode = "done"; draw(); focus("flash-done"); return; }
    draw();
    focus("flash-front");
  }

  async function openForm(values) {
    form = { front: "", back: "", ...values, topicId: topic?.id ?? values.topicId ?? null };
    mode = "form";
    note = "";
    if (!topic && topics === null) {
      topics = [];
      const r = await api.flashcardTopics();
      topics = r.kind === "ok" && Array.isArray(r.body?.topics) ? r.body.topics : [];
      if (r.kind !== "ok") note = errorOf(r, FLASH_TEXT.failed);
    }
    draw();
    focus(topic ? "flash-front" : "flash-topic");
  }

  async function saveForm() {
    if (busy || !form) return;
    const front = String(form.front ?? "").trim();
    const back = String(form.back ?? "").trim();
    if (!front || !back) { note = FLASH_TEXT.needBoth; draw(); return; }
    const topicId = topic?.id ?? form.topicId;
    if (!topicId) { note = FLASH_TEXT.needTopic; draw(); return; }
    busy = true; note = ""; draw();
    const r = form.id
      ? await api.updateFlashcard(form.id, { front, back })
      : await api.createFlashcard({ topicId, front, back, ...(form.noteId ? { noteId: form.noteId } : {}) });
    busy = false;
    if (r.kind === "ok" && r.body?.card) {
      form = null;
      if (!topic) topic = { id: topicId, title: topics?.find((t) => t.id === topicId)?.title ?? "" };
      await load();
      mode = "all";
      draw();
      focus("flash-h");
    } else {
      note = errorOf(r, FLASH_TEXT.saveFailed);
      draw();
    }
  }

  async function load() {
    if (!topic && !set) return;
    const r = set ? await api.listFlashcardSet(set.scope, set.id) : await api.listFlashcards(topic.id);
    if (r.kind === "ok" && Array.isArray(r.body?.cards)) {
      data = r.body;
      if (topic && r.body.topic?.title) topic.title = r.body.topic.title;
      if (set && r.body.set?.title) set.title = r.body.set.title;
    } else {
      data = data ?? { cards: [], session: [], counts: { due: 0, new: 0, later: 0 }, failed: true };
      note = errorOf(r, FLASH_TEXT.failed);
    }
  }

  return {
    element,
    /** topic: { id, title? } or null; add: { back, noteId } opens Add a card straight away (from a note).
     *  WP-160: { scope: "unit" | "subject", id, title? } deals one session across all its topics. */
    async open(t, { add = null } = {}) {
      set = t?.id && (t.scope === "unit" || t.scope === "subject") ? { scope: t.scope, id: t.id, title: t.title ?? "" } : null;
      topic = t?.id && !set ? { id: t.id, title: t.title ?? "" } : null;
      data = null; mode = "start"; queue = []; note = ""; busy = false; form = null;
      draw();
      if (topic || set) await load();
      if (add) { await openForm({ back: String(add.back ?? "").slice(0, FLASH_FIELD_LIMITS.back), noteId: add.noteId ?? null }); return; }
      draw();
      focus("flash-h");
    },
    /** After a delete: the list again. */
    async reload() { if (!topic && !set) return; await load(); if (mode === "session") mode = set ? "start" : "all"; draw(); },
    clear() { topic = null; set = null; data = null; mode = "start"; queue = []; form = null; note = ""; element.replaceChildren(); },
  };
}
