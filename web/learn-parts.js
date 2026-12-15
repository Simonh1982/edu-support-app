// WP-119b (A-023 §2, §4): the Learn something parts of the chat page. The start card (recent topics,
// choose a subject and topic, or just type; then Quick introduction, Find useful sources or Continue
// previous work) and the question card (his answer, one tap for how sure he is, Check my answer).
// Built with textContent only; nothing is kept on the device.
import { make } from "./notebook-parts.js";
import { masteryLabel } from "./shared/revision.js";

export const LEARN_TEXT = Object.freeze({
  heading: "What would you like to learn or revise?",
  recent: "Recent topics",
  choose: "Choose a subject and topic",
  subject: "Subject",
  topic: "Topic",
  pickSubject: "Choose a subject",
  pickTopic: "Choose a topic",
  loadingTopics: "Loading the topics…",
  // WP-150 (A-027 §2): the two ways into a topic
  learnTopic: "Learn this topic",
  reviseTopic: "Revise this topic",
  learnMode: "Learn",
  reviseMode: "Revise",
  orType: "Or just type what you'd like to learn below.",
  chosen: (t, mode) => (mode === "revise" ? `Revise: ${t}` : mode === "learn" ? `Learn: ${t}` : `Topic: ${t}`),
  change: "Change topic",
  quick: "Quick introduction",
  sources: "Find useful sources",
  carryOn: "Continue previous work",
  test: "Test my knowledge",
  testText: (t) => `Test my knowledge of ${t}.`,
  // Revise this topic (A-027 §3): Review the topic, blurt first
  review: "Review the topic",
  carryOnRevise: "Continue previous revision",
  blurtLabel: (t) => `Write down everything you remember about ${t}. Rough notes are fine.`,
  blurtHint: "Recalling it first is what makes it stick. The overview will show what you missed.",
  blurtSend: "Show me the overview",
  blurtSkip: "Skip, just show it",
  reviewText: (t, blurt) => (blurt ? `Help me revise ${t}. Here's what I remember:\n\n${blurt}` : `Help me revise ${t}: give me an overview.`),
  backToChoice: "Learn or revise instead",
  // WP-151 (A-027 §4): quizzes from the question banks
  quiz: "Quiz",
  // WP-152 (A-029 §2): exam-style questions from the reviewed exam banks
  exam: "Exam question",
  // WP-154 (A-032): flashcards, his own and the tutor's
  flashcards: "Flashcards",
  mixed: "Mixed quiz",
  mixedIntro: "Questions from across a unit or a whole subject, leaning towards the topics you find hardest.",
  mixedSubject: "Subject",
  mixedWhat: "Questions from",
  mixedUnit: "One unit",
  mixedWhole: "The whole subject",
  mixedWeak: "My weak spots",
  mixedWeakNone: "My weak spots (after a few quizzes)",
  mixedPickUnit: "Unit",
  mixedStart: "Start the quiz",
  quickText: (t) => `Give me a quick introduction to ${t}.`,
  sourcesText: (t) => `Find me some good sources to learn about ${t}.`,
  learnThis: "Learn this topic",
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
  mocks: "Your mocks",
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
 * The start card. state: { topic: { id, title } | null, mode: null | "learn" | "revise", blurt: boolean,
 * subject, topics: [..] | null, units, loading }. recent: [{ id, title }]; subjects: [{ id, label }];
 * canCarryOn(topicId, route) → boolean. on: { pickTopic(topic, mode?), chooseMode(mode), pickSubject(id),
 * clearTopic(), quick(), sources(), test(), carryOn(route), review(), sendReview(text), chooseUnits() }.
 */
export function learnStart(doc, { state, recent = [], subjects = [], canCarryOn = () => false, ready = true, nudge = null, quiz = null, on }) {
  const box = make(doc, "section", { className: "learn-start", attrs: { "aria-labelledby": "learn-start-h" } });
  box.append(make(doc, "h1", { text: LEARN_TEXT.heading, attrs: { id: "learn-start-h", tabindex: "-1" } }));
  // WP-155 (A-031 §1, §4): his label for a topic (Not started when the server has none for it)
  const labelOf = (id) => (quiz?.labels ? masteryLabel(quiz.labels[id] ?? "not-started") : "");
  // WP-120 (owner's choice B1): while his options aren't all chosen, a short prompt to choose them
  if (nudge?.text) {
    const n = make(doc, "div", { className: "learn-nudge" });
    n.append(make(doc, "p", { text: nudge.text }), button(doc, nudge.button, { className: "link-button", onClick: on.chooseUnits }));
    box.append(n);
  }
  if (state.topic) {
    const t = state.topic;
    box.append(make(doc, "p", { className: "learn-chosen", text: LEARN_TEXT.withLabel(LEARN_TEXT.chosen(t.title, state.mode), labelOf(t.id)) }));
    // WP-155 (A-031 §3): what Surprise me suggested, and why
    if (state.suggest?.topicId === t.id && state.mode === "revise") {
      box.append(make(doc, "p", { className: "learn-suggest", text: LEARN_TEXT.suggested(LEARN_TEXT.activity[state.suggest.activity] ?? "", state.suggest.reason), attrs: { role: "status" } }));
    }
    const row = make(doc, "div", { className: "learn-options" });
    if (!state.mode) {
      // WP-150 (A-027 §2): learn it, or revise it
      // WP-158: two equal choices, so neither is the filled button
      row.append(button(doc, LEARN_TEXT.learnTopic, { className: "secondary", onClick: () => on.chooseMode("learn"), attrs: { id: "learn-learn" } }));
      row.append(button(doc, LEARN_TEXT.reviseTopic, { className: "secondary", onClick: () => on.chooseMode("revise"), attrs: { id: "learn-revise" } }));
    } else if (state.mode === "learn") {
      row.append(button(doc, LEARN_TEXT.quick, { className: "primary", onClick: on.quick, attrs: { id: "learn-quick" } }));
      row.append(button(doc, LEARN_TEXT.sources, { onClick: on.sources }));
      row.append(button(doc, LEARN_TEXT.test, { onClick: on.test, attrs: { id: "learn-test" } }));
      if (canCarryOn(t.id, "learn")) row.append(button(doc, LEARN_TEXT.carryOn, { onClick: () => on.carryOn("learn") }));
    } else if (!state.blurt) {
      // WP-155: Surprise me's suggestion leads; otherwise Review the topic does
      const lead = state.suggest?.topicId === t.id ? state.suggest.activity : "review";
      const cls = (activity) => (activity === lead ? "primary" : "secondary");
      row.append(button(doc, LEARN_TEXT.review, { className: cls("review"), onClick: on.review, attrs: { id: "learn-review" } }));
      // WP-151 (B1: only what works): a quiz when the topic has bank questions
      if (quiz?.has?.(t.id)) row.append(button(doc, LEARN_TEXT.quiz, { className: cls("quiz"), onClick: on.quiz, attrs: { id: "learn-quiz" } }));
      // WP-152 (A-029 §2): an exam question when the topic has some in a reviewed bank
      if (quiz?.hasExam?.(t.id)) row.append(button(doc, LEARN_TEXT.exam, { className: cls("exam"), onClick: on.exam, attrs: { id: "learn-exam" } }));
      // WP-154 (A-027 §2): always offered, since he can add his own cards
      if (on.flashcards) row.append(button(doc, LEARN_TEXT.flashcards, { className: cls("flashcards"), onClick: on.flashcards, attrs: { id: "learn-flashcards" } }));
      if (canCarryOn(t.id, "revise")) row.append(button(doc, LEARN_TEXT.carryOnRevise, { onClick: () => on.carryOn("revise") }));
    }
    for (const b of row.children) b.disabled = !ready;
    if (row.children.length) box.append(row);
    if (state.mode === "revise" && state.blurt) box.append(blurtCard(doc, t, { ready, on }));
    const links = make(doc, "div", { className: "learn-links" });
    if (state.mode) links.append(button(doc, LEARN_TEXT.backToChoice, { className: "quiet", onClick: () => on.chooseMode(null) }));
    links.append(button(doc, LEARN_TEXT.change, { className: "quiet", onClick: on.clearTopic }));
    box.append(links);
  } else {
    const extra = revisionStart(doc, { state, quiz, ready, on });
    if (extra) box.append(extra);
    if (recent.length) {
      box.append(make(doc, "p", { className: "card-sub", text: LEARN_TEXT.recent }));
      const ul = make(doc, "ul", { className: "learn-recent" });
      for (const t of recent) {
        const li = make(doc, "li");
        li.append(button(doc, t.title, { className: "chip", onClick: () => on.pickTopic(t) }));
        ul.append(li);
      }
      box.append(ul);
    }
    if (subjects.length) {
      const pick = make(doc, "details", { className: "more learn-choose" });
      if (state.subject) { pick.setAttribute("open", ""); pick.open = true; }
      pick.append(make(doc, "summary", { text: LEARN_TEXT.choose }));
      pick.append(make(doc, "label", { text: LEARN_TEXT.subject, attrs: { for: "learn-subject" } }));
      const subject = make(doc, "select", { attrs: { id: "learn-subject" } });
      for (const s of [{ id: "", label: LEARN_TEXT.pickSubject }, ...subjects]) {
        const o = make(doc, "option", { text: s.label, attrs: { value: s.id } });
        if ((state.subject ?? "") === s.id) o.setAttribute("selected", "");
        subject.append(o);
      }
      subject.value = state.subject ?? "";
      subject.addEventListener("change", () => on.pickSubject(subject.value || null));
      pick.append(subject);
      if (state.loading) pick.append(make(doc, "p", { className: "hint", text: LEARN_TEXT.loadingTopics, attrs: { role: "status" } }));
      if (state.subject && Array.isArray(state.topics) && state.topics.length) {
        pick.append(make(doc, "label", { text: LEARN_TEXT.topic, attrs: { for: "learn-topic" } }));
        const topic = make(doc, "select", { attrs: { id: "learn-topic" } });
        topic.append(make(doc, "option", { text: LEARN_TEXT.pickTopic, attrs: { value: "" } }));
        // WP-120 (owner's request): topics under bold unit headings, units he is studying now first
        if (Array.isArray(state.units) && state.units.length) {
          for (const u of state.units) {
            const heading = [u.code && u.code !== u.title ? `${u.code}: ${u.title}` : u.title, u.current ? LEARN_TEXT.studyingNow : ""].filter(Boolean).join(" ");
            const group = make(doc, "optgroup", { attrs: { label: heading } });
            for (const t of u.topics) group.append(make(doc, "option", { text: LEARN_TEXT.withLabel(t.title, labelOf(t.id)), attrs: { value: t.id } }));
            topic.append(group);
          }
        } else {
          for (const t of state.topics) topic.append(make(doc, "option", { text: LEARN_TEXT.withLabel(t.title, labelOf(t.id)), attrs: { value: t.id } }));
        }
        // WP-150 (A-027 §2): "Use this topic" becomes Learn this topic and Revise this topic
        const both = make(doc, "div", { className: "learn-options" });
        const go = (mode) => { const t = state.topics.find((x) => x.id === topic.value); if (t) on.pickTopic(t, mode); };
        const learnB = button(doc, LEARN_TEXT.learnTopic, { className: "secondary", onClick: () => go("learn") });
        const reviseB = button(doc, LEARN_TEXT.reviseTopic, { className: "secondary", onClick: () => go("revise") });
        learnB.disabled = true;
        reviseB.disabled = true;
        topic.addEventListener("change", () => { learnB.disabled = !topic.value; reviseB.disabled = !topic.value; });
        both.append(learnB, reviseB);
        pick.append(topic, both);
      }
      box.append(pick);
    }
    const mixed = mixedQuiz(doc, { state, subjects, quiz, ready, on });
    if (mixed) box.append(mixed);
  }
  box.append(make(doc, "p", { className: "hint", text: LEARN_TEXT.orType }));
  return box;
}

/**
 * WP-155 (A-031 §2, §3): Surprise me, and a quiz on each upcoming mock's confirmed topics. state.surprise:
 * { busy, message } kept by the caller in memory. quiz.mocks: [{ taskId, title, confirmed, topics }].
 */
function revisionStart(doc, { state, quiz, ready, on }) {
  if (!quiz) return null;
  const box = make(doc, "div", { className: "learn-revision" });
  const s = state.surprise ?? {};
  const go = button(doc, s.busy ? LEARN_TEXT.surprising : LEARN_TEXT.surprise, { className: "primary", onClick: on.surprise, attrs: { id: "learn-surprise", "aria-describedby": "learn-surprise-hint" } });
  go.disabled = !ready || Boolean(s.busy);
  box.append(go, make(doc, "p", { className: "hint", text: LEARN_TEXT.surpriseHint, attrs: { id: "learn-surprise-hint" } }));
  if (s.message) box.append(make(doc, "p", { className: "card-error", text: s.message, attrs: { role: "alert" } }));
  const mocks = (quiz.mocks ?? []).slice(0, 3);
  if (mocks.length) {
    box.append(make(doc, "p", { className: "card-sub", text: LEARN_TEXT.mocks }));
    for (const m of mocks) {
      if (m.confirmed && m.topics) {
        const b = button(doc, LEARN_TEXT.mockQuiz(m.title), { onClick: () => on.startMixed("mock", m.taskId) });
        b.disabled = !ready;
        box.append(b);
      } else {
        box.append(make(doc, "p", { className: "hint", text: LEARN_TEXT.mockCheck(m.title) }));
      }
    }
  }
  return box;
}

/**
 * WP-151 (A-027 §4, owner's choice D1): a mixed quiz. A subject with bank questions, then one unit, the
 * whole subject, or his weak spots. state.mixed: { qualId, what, unitId } kept by the caller in memory.
 */
function mixedQuiz(doc, { state, subjects, quiz, ready, on }) {
  const available = (quiz?.subjects ?? []).map((s) => ({ ...s, label: subjects.find((x) => x.id === s.qualId)?.label ?? s.qualId }));
  if (!available.length) return null;
  const m = state.mixed ?? {};
  const pick = make(doc, "details", { className: "more learn-choose learn-mixed" });
  if (m.qualId) { pick.setAttribute("open", ""); pick.open = true; }
  pick.append(make(doc, "summary", { text: LEARN_TEXT.mixed }), make(doc, "p", { className: "hint", text: LEARN_TEXT.mixedIntro }));
  pick.append(make(doc, "label", { text: LEARN_TEXT.mixedSubject, attrs: { for: "mixed-subject" } }));
  const subject = make(doc, "select", { attrs: { id: "mixed-subject" } });
  for (const s of [{ qualId: "", label: LEARN_TEXT.pickSubject }, ...available]) {
    const o = make(doc, "option", { text: s.label, attrs: { value: s.qualId } });
    if ((m.qualId ?? "") === s.qualId) o.setAttribute("selected", "");
    subject.append(o);
  }
  subject.value = m.qualId ?? "";
  subject.addEventListener("change", () => on.mixed({ qualId: subject.value || null, what: null, unitId: null }));
  pick.append(subject);
  const chosen = available.find((s) => s.qualId === m.qualId);
  if (chosen) {
    const fs = make(doc, "fieldset", { className: "learn-mixed-what" });
    fs.append(make(doc, "legend", { text: LEARN_TEXT.mixedWhat }));
    for (const [value, label] of [["unit", LEARN_TEXT.mixedUnit], ["subject", LEARN_TEXT.mixedWhole], ["weak", chosen.weak ? LEARN_TEXT.mixedWeak : LEARN_TEXT.mixedWeakNone]]) {
      const id = `mixed-${value}`;
      const row = make(doc, "div", { className: "unit-choice" });
      const radio = make(doc, "input", { attrs: { type: "radio", name: "mixed-what", id, value } });
      radio.checked = m.what === value;
      if (radio.checked) radio.setAttribute("checked", "");
      radio.disabled = value === "weak" && !chosen.weak;
      radio.addEventListener("change", () => on.mixed({ ...m, what: value }));
      row.append(radio, make(doc, "label", { text: label, attrs: { for: id } }));
      fs.append(row);
    }
    pick.append(fs);
    if (m.what === "unit") {
      pick.append(make(doc, "label", { text: LEARN_TEXT.mixedPickUnit, attrs: { for: "mixed-unit" } }));
      const unit = make(doc, "select", { attrs: { id: "mixed-unit" } });
      for (const u of [{ unitId: "", title: LEARN_TEXT.mixedPickUnit }, ...chosen.units]) {
        const o = make(doc, "option", { text: u.code && u.code !== u.title ? `${u.code}: ${u.title}` : u.title, attrs: { value: u.unitId } });
        if ((m.unitId ?? "") === u.unitId) o.setAttribute("selected", "");
        unit.append(o);
      }
      unit.value = m.unitId ?? "";
      unit.addEventListener("change", () => on.mixed({ ...m, unitId: unit.value || null }));
      pick.append(unit);
    }
    const start = button(doc, LEARN_TEXT.mixedStart, { className: "primary", attrs: { id: "mixed-start" } });
    const scope = m.what === "unit" ? (m.unitId ? ["unit", m.unitId] : null) : m.what === "subject" ? ["subject", chosen.qualId] : m.what === "weak" ? ["weak", chosen.qualId] : null;
    start.disabled = !ready || !scope;
    start.addEventListener("click", () => { if (scope) on.startMixed(scope[0], scope[1]); });
    pick.append(start);
  }
  return pick;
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
    const b = button(doc, label, { className: "chip", attrs: { "aria-pressed": String(form.confidence === value) } });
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
