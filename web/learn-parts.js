// WP-119b (A-023 §2, §4): the Learn something parts of the chat page. The start card (WP-160: the Learn
// and revise picker) and the question card (his answer, one tap for how sure he is, Check my answer).
// Built with textContent only; nothing is kept on the device.
import { make } from "./notebook-parts.js";
import { masteryLabel } from "./shared/revision.js";

export const LEARN_TEXT = Object.freeze({
  heading: "What would you like to learn or revise?",
  subject: "Subject",
  // WP-160 (A-039 §3): Unit, then Topic, each with a "the lot" choice
  unit: "Unit",
  topic: "Topic",
  wholeSubject: "Whole subject",
  allInUnit: "All topics in this unit",
  allInSubject: "All topics in this subject",
  reviseAll: (name) => `Revise all of ${name}`,
  oneTopicFor: "To learn something new, review a topic or try an exam question, choose one topic.",
  switchLabel: "Learn or revise",
  suggestedTag: "Suggested",
  loadingTopics: "Loading the topics…",
  // WP-150 (A-027 §2): the two ways into a topic
  learnTopic: "Learn this topic",
  reviseTopic: "Revise this topic",
  learnMode: "Learn",
  reviseMode: "Revise",
  orType: "Or just type what you'd like to learn below.",
  quick: "Quick introduction",
  quickDesc: "A short explanation to get you started.",
  sources: "Find useful sources",
  sourcesDesc: "Good places to read or watch more.",
  carryOn: "Continue previous work",
  carryOnDesc: "Pick up your last chat on this topic.",
  test: "Test my knowledge",
  testDesc: "A few questions to see what you know already.",
  testText: (t) => `Test my knowledge of ${t}.`,
  // Revise this topic (A-027 §3): Review the topic, blurt first
  review: "Review the topic",
  reviewDesc: "Write down what you remember, then see an overview that shows the gaps.",
  blurtBack: "Back to the choices",
  carryOnRevise: "Continue previous revision",
  blurtLabel: (t) => `Write down everything you remember about ${t}. Rough notes are fine.`,
  blurtHint: "Recalling it first is what makes it stick. The overview will show what you missed.",
  blurtSend: "Show me the overview",
  blurtSkip: "Skip, just show it",
  reviewText: (t, blurt) => (blurt ? `Help me revise ${t}. Here's what I remember:\n\n${blurt}` : `Help me revise ${t}: give me an overview.`),
  // WP-151 (A-027 §4): quizzes from the question banks
  quiz: "Quiz",
  quizDesc: "Short questions, marked straight away.",
  setQuizDesc: "Questions from across these topics, leaning towards the ones you find hardest.",
  allTopics: "All topics",
  // WP-152 (A-029 §2): exam-style questions from the reviewed exam banks
  exam: "Exam question",
  examDesc: "A longer exam-style question, marked against the mark scheme.",
  // WP-154 (A-032): flashcards, his own and the tutor's
  flashcards: "Flashcards",
  flashDesc: "Cards that come back just as you're about to forget them.",
  flashSetDesc: "Today's cards from every topic here, mixed together.",
  mixedWeak: "My weak spots",
  weakLater: "Your weak spots show up here after a few quizzes.",
  quickText: (t) => `Give me a quick introduction to ${t}.`,
  sourcesText: (t) => `Find me some good sources to learn about ${t}.`,
  studyingNow: "(studying now)",
  // question cards
  question: (n, of, marks) => [n && of ? `Question ${n} of ${of}` : "Question", `${marks} mark${marks === 1 ? "" : "s"}`].join(" · "),
  answerLabel: "Your answer",
  sure: "How sure are you?",
  check: "Check my answer",
  needAnswer: "Write your answer first, however rough.",
  answered: "Answered.",
  right: "Right",
  notQuite: "Not quite",
  marks: (n) => `${n} mark${n === 1 ? "" : "s"}`,
  // WP-155 (A-031): labels, Surprise me and mock quizzes
  withLabel: (title, label) => (label ? `${title} · ${label}` : title),
  surprise: "Surprise me",
  surpriseHint: "Picks a topic that needs revising, and something to do on it.",
  surprising: "Choosing a topic…",
  suggested: (activity, reason) => `${reason} Suggested: ${activity}.`,
  activity: { quiz: "a quiz", exam: "an exam question", review: "Review the topic" },
  moreWays: "More ways to revise",
  // WP-160 (owner's request): exams and mocks are prepared for in the same way
  mocks: "Exams and mocks",
  mockQuiz: (title) => `Quiz on my mock topics: ${title}`,
  mockCheck: (title) => `Check the topics for “${title}” on its task to get a quiz on them.`,
});

// the build spec's four confidence levels (§13.4), as the server's CONFIDENCE words
export const CONFIDENCE_CHOICES = Object.freeze([
  ["guess", "Guess"], ["unsure", "Unsure"], ["fairly-sure", "Fairly sure"], ["knew-it", "Knew it"],
]);

function button(doc, text, { className = "secondary", onClick, attrs = {} } = {}) {
  const b = make(doc, "button", { className, text, attrs: { type: "button", ...attrs } });
  if (onClick) b.addEventListener("click", onClick);
  return b;
}

/**
 * WP-160 (A-039 §3): the Learn and revise picker. One card: Subject (chips; the last one he used comes
 * back on this device), Unit (or the whole subject), Topic (or all of them), then what to do.
 * - One topic: a Learn | Revise switch (owner's choice 4A: it opens on Revise when he has met the
 *   topic before, otherwise Learn), then activity cards.
 * - A whole unit or subject (1A, 2A): Quiz (All topics or My weak spots) and Flashcards across it.
 * - Lower down: Surprise me, and Exams and mocks (a quiz on each upcoming mock's confirmed topics).
 * state: { subject, units, topics, loading, unit, topic, mode, blurt, suggest, surprise }.
 * subjects: [{ id, label }]; canCarryOn(topicId, route) → boolean.
 * on: { pickSubject(id), pickUnit(id|null), pickTopic(topic|null), chooseMode(mode), quick(), sources(),
 * test(), carryOn(route), review(), sendReview(text), quiz(), exam(), flashcards(), startMixed(scope, id),
 * flashSet(scope, id), surprise(), chooseUnits() }.
 */
export function learnStart(doc, { state, subjects = [], canCarryOn = () => false, ready = true, nudge = null, quiz = null, on }) {
  const box = make(doc, "section", { className: "learn-start", attrs: { "aria-labelledby": "learn-start-h" } });
  box.append(make(doc, "h1", { text: LEARN_TEXT.heading, attrs: { id: "learn-start-h", tabindex: "-1" } }));
  // WP-155 (A-031 §1, §4): his label for a topic (Not started when the server has none for it)
  const labelOf = (id) => (quiz?.labels ? masteryLabel(quiz.labels[id] ?? "not-started") : "");
  const picker = make(doc, "div", { className: "learn-picker" });
  if (subjects.length) {
    const fs = make(doc, "fieldset", { className: "learn-subjects", attrs: { id: "learn-subject" } });
    fs.append(make(doc, "legend", { text: LEARN_TEXT.subject }));
    for (const s of subjects) {
      const b = button(doc, s.label, { className: "chip", onClick: () => on.pickSubject(state.subject === s.id ? null : s.id), attrs: { "aria-pressed": String(state.subject === s.id), "data-subject": s.id } });
      fs.append(b);
    }
    picker.append(fs);
  }
  if (state.loading) picker.append(make(doc, "p", { className: "hint", text: LEARN_TEXT.loadingTopics, attrs: { role: "status" } }));
  const units = Array.isArray(state.units) ? state.units : [];
  const unit = state.unit ? units.find((u) => u.id === state.unit) ?? null : null;
  const unitName = (u) => (u.code && u.code !== u.title ? `${u.code}: ${u.title}` : u.title);
  if (state.subject && !state.loading && Array.isArray(state.topics)) {
    if (units.filter((u) => u.id).length > 1) {
      picker.append(make(doc, "label", { text: LEARN_TEXT.unit, attrs: { for: "learn-unit" } }));
      const sel = make(doc, "select", { attrs: { id: "learn-unit" } });
      sel.append(make(doc, "option", { text: LEARN_TEXT.wholeSubject, attrs: { value: "" } }));
      for (const u of units.filter((x) => x.id)) {
        const o = make(doc, "option", { text: [unitName(u), u.current ? LEARN_TEXT.studyingNow : ""].filter(Boolean).join(" "), attrs: { value: u.id ?? "" } });
        if (u.id && u.id === state.unit) o.setAttribute("selected", "");
        sel.append(o);
      }
      sel.value = unit?.id ?? "";
      sel.addEventListener("change", () => on.pickUnit(sel.value || null));
      picker.append(sel);
    }
    picker.append(make(doc, "label", { text: LEARN_TEXT.topic, attrs: { for: "learn-topic" } }));
    const sel = make(doc, "select", { attrs: { id: "learn-topic" } });
    sel.append(make(doc, "option", { text: unit ? LEARN_TEXT.allInUnit : LEARN_TEXT.allInSubject, attrs: { value: "" } }));
    const option = (t) => {
      const o = make(doc, "option", { text: LEARN_TEXT.withLabel(t.title, labelOf(t.id)), attrs: { value: t.id } });
      if (t.id === state.topic?.id) o.setAttribute("selected", "");
      return o;
    };
    // WP-120 (owner's request): a whole subject's topics under unit headings, units he is studying now first
    if (unit) for (const t of unit.topics) sel.append(option(t));
    else if (units.length) {
      for (const u of units) {
        const group = make(doc, "optgroup", { attrs: { label: [unitName(u), u.current ? LEARN_TEXT.studyingNow : ""].filter(Boolean).join(" ") } });
        for (const t of u.topics) group.append(option(t));
        sel.append(group);
      }
    } else for (const t of state.topics) sel.append(option(t));
    sel.value = state.topic?.id ?? "";
    sel.addEventListener("change", () => {
      const all = units.length ? units.flatMap((u) => u.topics) : state.topics;
      on.pickTopic(all.find((t) => t.id === sel.value) ?? null);
    });
    picker.append(sel);
  }
  box.append(picker);
  if (state.topic) box.append(topicPart(doc, { state, quiz, ready, canCarryOn, labelOf, on }));
  else if (state.subject && !state.loading && Array.isArray(state.topics)) {
    const part = scopePart(doc, { state, unit, subjects, quiz, ready, on, unitName });
    if (part) box.append(part);
  }
  const more = revisionStart(doc, { state, quiz, ready, on });
  if (more) box.append(more);
  box.append(make(doc, "p", { className: "hint", text: LEARN_TEXT.orType }));
  // WP-120 (owner's choice B1): while his options aren't all chosen, a short prompt to choose them
  // (WP-160b, owner's request: at the foot of the card, just above his topics)
  if (nudge?.text) {
    const n = make(doc, "div", { className: "learn-nudge" });
    n.append(make(doc, "p", { text: nudge.text }), button(doc, nudge.button, { className: "link-button", onClick: on.chooseUnits }));
    box.append(n);
  }
  return box;
}

/** An activity: a big button with a title, a line on what it does, and Suggested when Surprise me chose it. */
function activity(doc, { id, title, desc, lead = false, suggested = false, ready, onClick }) {
  const b = make(doc, "button", { className: `activity${lead ? " lead" : ""}`, attrs: { type: "button", ...(id ? { id } : {}) } });
  b.append(make(doc, "span", { className: "activity-title", text: title }));
  if (suggested) b.append(make(doc, "span", { className: "activity-tag", text: LEARN_TEXT.suggestedTag }));
  if (desc) b.append(make(doc, "span", { className: "activity-desc", text: desc }));
  b.disabled = !ready;
  if (onClick) b.addEventListener("click", onClick);
  const li = make(doc, "li");
  li.append(b);
  return li;
}

/** One topic: Learn | Revise, then that side's activities (or the blurt card). */
function topicPart(doc, { state, quiz, ready, canCarryOn, labelOf, on }) {
  const t = state.topic;
  const part = make(doc, "div", { className: "learn-topic-part" });
  part.append(make(doc, "p", { className: "learn-chosen", text: LEARN_TEXT.withLabel(t.title, labelOf(t.id)) }));
  const sw = make(doc, "div", { className: "learn-switch", attrs: { role: "group", "aria-label": LEARN_TEXT.switchLabel } });
  for (const [mode, text, id] of [["learn", LEARN_TEXT.learnMode, "learn-learn"], ["revise", LEARN_TEXT.reviseMode, "learn-revise"]]) {
    const b = button(doc, text, { className: "seg", onClick: () => { if (state.mode !== mode) on.chooseMode(mode); }, attrs: { id, "aria-pressed": String(state.mode === mode) } });
    sw.append(b);
  }
  part.append(sw);
  // WP-155 (A-031 §3): what Surprise me suggested, and why
  const suggest = state.suggest?.topicId === t.id && state.mode === "revise" ? state.suggest : null;
  if (suggest) part.append(make(doc, "p", { className: "learn-suggest", text: LEARN_TEXT.suggested(LEARN_TEXT.activity[suggest.activity] ?? "", suggest.reason), attrs: { role: "status" } }));
  if (state.mode === "revise" && state.blurt) {
    part.append(blurtCard(doc, t, { ready, on }));
    part.append(button(doc, LEARN_TEXT.blurtBack, { className: "quiet", onClick: () => on.chooseMode("revise") }));
    return part;
  }
  const list = make(doc, "ul", { className: "learn-activities" });
  if (state.mode === "learn") {
    list.append(activity(doc, { id: "learn-quick", title: LEARN_TEXT.quick, desc: LEARN_TEXT.quickDesc, lead: true, ready, onClick: on.quick }));
    list.append(activity(doc, { id: "learn-sources", title: LEARN_TEXT.sources, desc: LEARN_TEXT.sourcesDesc, ready, onClick: on.sources }));
    list.append(activity(doc, { id: "learn-test", title: LEARN_TEXT.test, desc: LEARN_TEXT.testDesc, ready, onClick: on.test }));
    if (canCarryOn(t.id, "learn")) list.append(activity(doc, { id: "learn-carry-on", title: LEARN_TEXT.carryOn, desc: LEARN_TEXT.carryOnDesc, ready, onClick: () => on.carryOn("learn") }));
  } else {
    // WP-155: Surprise me's suggestion leads; otherwise Review the topic does
    const lead = suggest?.activity ?? "review";
    const opts = (a) => ({ lead: a === lead, suggested: suggest?.activity === a, ready });
    list.append(activity(doc, { id: "learn-review", title: LEARN_TEXT.review, desc: LEARN_TEXT.reviewDesc, ...opts("review"), onClick: on.review }));
    // WP-151 (B1: only what works): a quiz when the topic has bank questions
    if (quiz?.has?.(t.id)) list.append(activity(doc, { id: "learn-quiz", title: LEARN_TEXT.quiz, desc: LEARN_TEXT.quizDesc, ...opts("quiz"), onClick: on.quiz }));
    // WP-152 (A-029 §2): an exam question when the topic has some in a reviewed bank
    if (quiz?.hasExam?.(t.id)) list.append(activity(doc, { id: "learn-exam", title: LEARN_TEXT.exam, desc: LEARN_TEXT.examDesc, ...opts("exam"), onClick: on.exam }));
    // WP-154 (A-027 §2): always offered, since he can add his own cards
    if (on.flashcards) list.append(activity(doc, { id: "learn-flashcards", title: LEARN_TEXT.flashcards, desc: LEARN_TEXT.flashDesc, ...opts("flashcards"), onClick: on.flashcards }));
    if (canCarryOn(t.id, "revise")) list.append(activity(doc, { id: "learn-carry-on", title: LEARN_TEXT.carryOnRevise, desc: LEARN_TEXT.carryOnDesc, ready, onClick: () => on.carryOn("revise") }));
  }
  part.append(list);
  return part;
}

/** A whole unit or subject (owner's choices 1A, 2A): a quiz on all its topics or his weak spots, and flashcards. */
function scopePart(doc, { state, unit, subjects, quiz, ready, on, unitName }) {
  const scope = unit ? ["unit", unit.id] : ["subject", state.subject];
  const name = unit ? unitName(unit) : subjects.find((s) => s.id === state.subject)?.label ?? "";
  const part = make(doc, "div", { className: "learn-topic-part" });
  part.append(make(doc, "p", { className: "learn-chosen", text: LEARN_TEXT.reviseAll(name) }));
  const list = make(doc, "ul", { className: "learn-activities" });
  const qs = (quiz?.subjects ?? []).find((s) => s.qualId === state.subject);
  const qu = unit ? qs?.units?.find((u) => u.unitId === unit.id) : null;
  if (unit ? qu : qs) {
    const weak = unit ? Boolean(qu.weak) : Boolean(qs.weak);
    const li = make(doc, "li");
    const card = make(doc, "div", { className: "activity activity-group", attrs: { role: "group", "aria-labelledby": "learn-quiz-h" } });
    card.append(make(doc, "span", { className: "activity-title", text: LEARN_TEXT.quiz, attrs: { id: "learn-quiz-h" } }));
    card.append(make(doc, "span", { className: "activity-desc", text: LEARN_TEXT.setQuizDesc }));
    const row = make(doc, "div", { className: "actions" });
    const all = button(doc, LEARN_TEXT.allTopics, { className: "primary", onClick: () => on.startMixed(scope[0], scope[1]), attrs: { id: "learn-quiz-all" } });
    const weakB = button(doc, LEARN_TEXT.mixedWeak, { onClick: () => on.startMixed("weak", scope[1]), attrs: { id: "learn-quiz-weak", ...(weak ? {} : { "aria-describedby": "learn-weak-hint" }) } });
    all.disabled = !ready;
    weakB.disabled = !ready || !weak;
    row.append(all, weakB);
    card.append(row);
    if (!weak) card.append(make(doc, "span", { className: "activity-desc", text: LEARN_TEXT.weakLater, attrs: { id: "learn-weak-hint" } }));
    li.append(card);
    list.append(li);
  }
  if (on.flashSet) list.append(activity(doc, { id: "learn-flashcards", title: LEARN_TEXT.flashcards, desc: LEARN_TEXT.flashSetDesc, ready, onClick: () => on.flashSet(scope[0], scope[1], name) }));
  part.append(list);
  part.append(make(doc, "p", { className: "hint", text: LEARN_TEXT.oneTopicFor }));
  return part;
}

/**
 * WP-155 (A-031 §2, §3), WP-160: lower down, Surprise me and Exams and mocks (a quiz on each upcoming
 * mock's confirmed topics). state.surprise: { busy, message } kept by the caller in memory.
 * quiz.mocks: [{ taskId, title, confirmed, topics }].
 */
function revisionStart(doc, { state, quiz, ready, on }) {
  if (!quiz) return null;
  const box = make(doc, "section", { className: "learn-revision", attrs: { "aria-labelledby": "learn-more-h" } });
  box.append(make(doc, "h2", { text: LEARN_TEXT.moreWays, attrs: { id: "learn-more-h" } }));
  const list = make(doc, "ul", { className: "learn-activities learn-more" });
  const s = state.surprise ?? {};
  const go = activity(doc, { id: "learn-surprise", title: s.busy ? LEARN_TEXT.surprising : LEARN_TEXT.surprise, desc: LEARN_TEXT.surpriseHint, ready: ready && !s.busy, onClick: on.surprise });
  list.append(go);
  const mocks = (quiz.mocks ?? []).slice(0, 3);
  if (mocks.length) {
    const li = make(doc, "li");
    const card = make(doc, "div", { className: "activity activity-group", attrs: { role: "group", "aria-labelledby": "learn-mocks-h" } });
    card.append(make(doc, "span", { className: "activity-title", text: LEARN_TEXT.mocks, attrs: { id: "learn-mocks-h" } }));
    for (const m of mocks) {
      if (m.confirmed && m.topics) {
        const b = button(doc, LEARN_TEXT.mockQuiz(m.title), { onClick: () => on.startMixed("mock", m.taskId) });
        b.disabled = !ready;
        card.append(b);
      } else {
        card.append(make(doc, "span", { className: "activity-desc", text: LEARN_TEXT.mockCheck(m.title) }));
      }
    }
    li.append(card);
    list.append(li);
  }
  box.append(list);
  if (s.message) box.append(make(doc, "p", { className: "card-error", text: s.message, attrs: { role: "alert" } }));
  return box;
}

/** WP-150 (A-027 §3): blurt first. He writes what he remembers (or skips), then the overview shows the gaps. */
function blurtCard(doc, topic, { ready, on }) {
  const f = make(doc, "form", { className: "card-form learn-blurt", attrs: { novalidate: "" } });
  f.append(make(doc, "label", { text: LEARN_TEXT.blurtLabel(topic.title), attrs: { for: "learn-blurt" } }));
  f.append(make(doc, "p", { className: "hint", text: LEARN_TEXT.blurtHint, attrs: { id: "learn-blurt-hint" } }));
  const area = make(doc, "textarea", { attrs: { id: "learn-blurt", rows: "8", maxlength: "4000", "aria-describedby": "learn-blurt-hint" } });
  f.append(area);
  const row = make(doc, "div", { className: "actions" });
  const send = make(doc, "button", { className: "primary", text: LEARN_TEXT.blurtSend, attrs: { type: "submit" } });
  const skip = button(doc, LEARN_TEXT.blurtSkip, { onClick: () => on.sendReview("") });
  send.disabled = !ready;
  skip.disabled = !ready;
  row.append(send, skip);
  f.append(row);
  f.addEventListener("submit", (e) => { e.preventDefault?.(); on.sendReview(String(area.value ?? "").trim()); });
  return f;
}

/**
 * The question card under the reply that set it. q: { id, prompt, marks, number, of }; done: answered;
 * form: { text, confidence, message } kept by the caller in memory; on: { change(form), submit() }.
 */
export function questionCard(doc, q, { done = false, form = {}, ready = true, busy = false, on }) {
  const box = make(doc, "section", { className: "question-card", attrs: { "aria-labelledby": `q-${q.id}-h` } });
  box.append(make(doc, "p", { className: "card-sub", text: LEARN_TEXT.question(q.number, q.of, q.marks ?? 1), attrs: { id: `q-${q.id}-h` } }));
  box.append(make(doc, "p", { className: "question-prompt", text: q.prompt }));
  if (done) {
    box.append(make(doc, "p", { className: "hint", text: LEARN_TEXT.answered }));
    return box;
  }
  const f = make(doc, "form", { className: "card-form", attrs: { novalidate: "" } });
  f.append(make(doc, "label", { text: LEARN_TEXT.answerLabel, attrs: { for: `q-${q.id}-answer` } }));
  const area = make(doc, "textarea", { attrs: { id: `q-${q.id}-answer`, rows: "3", maxlength: "4000" } });
  area.value = form.text ?? "";
  area.addEventListener("input", () => on.change({ text: area.value }));
  f.append(area);
  const sure = make(doc, "fieldset", { className: "confidence" });
  sure.append(make(doc, "legend", { text: LEARN_TEXT.sure }));
  for (const [value, label] of CONFIDENCE_CHOICES) {
    const b = button(doc, label, { className: "chip", attrs: { id: `q-${q.id}-sure-${value}`, "aria-pressed": String(form.confidence === value) } });
    b.dataset.confidence = value;
    b.addEventListener("click", () => on.change({ confidence: form.confidence === value ? null : value }));
    sure.append(b);
  }
  f.append(sure);
  const go = make(doc, "button", { className: "primary", text: LEARN_TEXT.check, attrs: { type: "submit" } });
  go.disabled = busy || !ready;
  f.append(go);
  if (form.message) f.append(make(doc, "p", { className: "card-error", text: form.message, attrs: { role: "alert" } }));
  f.addEventListener("submit", (e) => { e?.preventDefault?.(); on.submit(); });
  box.append(f);
  return box;
}

/** "Right · 1 mark" or "Not quite" for the reply that marked his answer. */
export function markLine(answered) {
  if (!answered || (answered.correct !== true && answered.correct !== false)) return null;
  return [answered.correct ? LEARN_TEXT.right : LEARN_TEXT.notQuite, Number.isInteger(answered.marks) ? LEARN_TEXT.marks(answered.marks) : ""].filter(Boolean).join(" · ");
}
