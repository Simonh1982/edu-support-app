// WP-151 (A-027 §4–§5; owner's choices A1, B2, C1, D1): the quiz screen. One question card at a time:
// A–D buttons (the server has already shuffled the options), True/False, or a box to type in; one tap for
// how sure he is on his first attempt at a question; Check; then whether he was right, the explanation,
// and for written answers the marking points (and the example answer, when the server sends one); Next.
// At the end: his marks by topic, with Revise this topic for the weaker ones. Built with textContent only.
import { make } from "./notebook-parts.js";
import { CONFIDENCE_CHOICES } from "./learn-parts.js";
import { renderGraphs } from "./graph.js";

export const QUIZ_TEXT = Object.freeze({
  heading: (quiz) => (quiz.scope === "topic" ? `Quiz: ${quiz.title}` : quiz.scope === "weak" ? `Weak spots: ${quiz.title}` : `Mixed quiz: ${quiz.title}`),
  progress: (n, of) => `Question ${n} of ${of}`,
  marks: (n) => `${n} mark${n === 1 ? "" : "s"}`,
  loading: "Getting your quiz ready…",
  failed: "The quiz couldn't be loaded. Try again in a minute.",
  answerLabel: "Your answer",
  unitHint: (unit) => `Give your answer in ${unit}.`,
  sure: "How sure are you?",
  check: "Check",
  checking: "Checking…",
  marking: "Marking your answer…",
  needAnswer: "Answer the question first.",
  isTrue: "True",
  isFalse: "False",
  correctTag: "correct answer",
  yourTag: "your answer",
  right: "Right",
  partly: (got, of) => `Partly right: ${got} of ${of} marks`,
  wrong: "Not quite",
  unmarked: "Compare your answer with the marking points below.",
  answerWas: (text) => `The answer: ${text}`,
  working: "Working",
  pointsHeading: "What the marker looks for",
  met: "(you made this point)",
  exampleHeading: "An example of a strong answer",
  next: "Next question",
  finish: "See how you did",
  summaryHeading: "How you did",
  total: (got, of) => `${got} out of ${of} marks`,
  topicLine: (t) => `${t.title}: ${t.got} of ${t.of} marks`,
  reviseTopic: "Revise this topic",
  again: "Another quiz like this",
  back: "Back to Learn and revise",
  none: "There are no questions in this quiz.",
});

const LETTERS = ["A", "B", "C", "D"];

/** Marks by topic for the summary: [{ topicId, title, got, of }], weakest first. */
export function quizSummary(items) {
  const byTopic = new Map();
  for (const it of items) {
    if (!it.result || it.result.marksAwarded === null || it.result.marksAwarded === undefined) continue;
    const t = byTopic.get(it.topicId) ?? { topicId: it.topicId, title: it.topicTitle ?? "This topic", got: 0, of: 0 };
    t.got += it.result.marksAwarded;
    t.of += it.result.marks;
    byTopic.set(it.topicId, t);
  }
  return [...byTopic.values()].sort((a, b) => a.got / a.of - b.got / b.of);
}

/** What the result line says. */
export function verdict(result) {
  if (result.correct === null || result.correct === undefined) return QUIZ_TEXT.unmarked;
  if (result.correct) return QUIZ_TEXT.right;
  if (result.marksAwarded > 0) return QUIZ_TEXT.partly(result.marksAwarded, result.marks);
  return QUIZ_TEXT.wrong;
}

/**
 * Returns { element, show(data), load(id), clear() }. api: { getQuiz(id), answerQuiz(id, body) }.
 * failed(result): wording for errors. onRevise({ id, title }), onAgain(scope, id), onExit().
 */
export function createQuizPage({ api, doc = document, failed = () => "", onRevise = () => {}, onAgain = () => {}, onExit = () => {}, now = () => Date.now() }) {
  const element = make(doc, "section", { className: "column page quiz-page", attrs: { "aria-labelledby": "quiz-h" } });
  let data = null; // { quiz, items }
  let note = "";
  let form = { choice: null, text: "", confidence: null };
  let showing = null; // the question whose result is on screen until Next
  let busy = false;
  let shownAt = now();

  const current = () => {
    if (!data) return null;
    if (showing) return data.items.find((it) => it.questionId === showing) ?? null;
    return data.items.find((it) => !it.result) ?? null;
  };
  const focus = (id) => doc.getElementById?.(id)?.focus?.();

  function choiceButtons(it) {
    const row = make(doc, "div", { className: `quiz-choices${it.type === "true-false" ? " quiz-tf" : ""}`, attrs: { role: "group", "aria-label": QUIZ_TEXT.answerLabel } });
    const choices = it.type === "mcq" ? it.options.map((o, i) => [i, `${LETTERS[i]}  ${o}`]) : [[true, QUIZ_TEXT.isTrue], [false, QUIZ_TEXT.isFalse]];
    for (const [value, label] of choices) {
      const b = make(doc, "button", { className: "quiz-choice", text: label, attrs: { type: "button", "aria-pressed": String(form.choice === value) } });
      if (it.result) {
        b.disabled = true;
        const right = it.type === "mcq" ? it.result.rightOption === value : it.result.rightAnswer === value;
        // in words as well as colour
        if (right) { b.className += " quiz-right"; b.textContent = `${label} (${QUIZ_TEXT.correctTag})`; }
        else if (it.result.chosen === value) { b.className += " quiz-wrong"; b.textContent = `${label} (${QUIZ_TEXT.yourTag})`; }
      } else {
        b.addEventListener("click", () => { form.choice = value; draw(); });
      }
      row.append(b);
    }
    return row;
  }

  function answerBox(it) {
    const wrap = make(doc, "div", { className: "quiz-answer" });
    const id = `quiz-answer-${it.questionId}`;
    wrap.append(make(doc, "label", { text: QUIZ_TEXT.answerLabel, attrs: { for: id } }));
    const written = it.type === "recall" || it.type === "apply";
    const box = make(doc, written ? "textarea" : "input", { attrs: { id, ...(written ? { rows: "5", maxlength: "4000" } : { type: "text", maxlength: "200", autocomplete: "off" }) } });
    // live check, 16 Dec 2026: no number-only keypad for calculations, since he needs letters for the unit
    box.value = it.result ? (it.result.given ?? form.text) : form.text;
    if (it.result) box.disabled = true;
    else box.addEventListener("input", () => { form.text = box.value; });
    wrap.append(box);
    if (it.unit && !it.result) wrap.append(make(doc, "p", { className: "hint", text: QUIZ_TEXT.unitHint(it.unit) }));
    return wrap;
  }

  function confidenceRow() {
    const fs = make(doc, "fieldset", { className: "quiz-sure" });
    fs.append(make(doc, "legend", { text: QUIZ_TEXT.sure }));
    for (const [value, label] of CONFIDENCE_CHOICES) {
      const b = make(doc, "button", { className: "chip", text: label, attrs: { type: "button", "aria-pressed": String(form.confidence === value), "data-confidence": value } });
      // WP-160: keep the keyboard on the button just pressed after the redraw
      b.addEventListener("click", () => { form.confidence = form.confidence === value ? null : value; draw(); element.querySelector?.(`[data-confidence="${value}"]`)?.focus?.(); });
      fs.append(b);
    }
    return fs;
  }

  function resultPart(it) {
    const r = it.result;
    const box = make(doc, "div", { className: `quiz-result ${r.correct ? "is-right" : r.correct === false ? "is-wrong" : ""}`, attrs: { role: "status" } });
    box.append(make(doc, "p", { className: "quiz-verdict", text: verdict(r), attrs: { id: "quiz-verdict", tabindex: "-1" } }));
    if (r.feedback) box.append(make(doc, "p", { text: r.feedback }));
    if (!r.correct && r.rightAnswer !== undefined && it.type !== "true-false") box.append(make(doc, "p", { className: "quiz-answer-was", text: QUIZ_TEXT.answerWas(String(r.rightAnswer)) }));
    if (r.working) box.append(make(doc, "p", { className: "card-sub", text: QUIZ_TEXT.working }), make(doc, "p", { text: r.working }));
    box.append(make(doc, "p", { className: "quiz-explanation", text: r.explanation }));
    if (Array.isArray(r.markingPoints)) {
      box.append(make(doc, "p", { className: "card-sub", text: QUIZ_TEXT.pointsHeading }));
      if (r.markingNote) box.append(make(doc, "p", { className: "hint", text: r.markingNote }));
      const ul = make(doc, "ul", { className: "quiz-points" });
      r.markingPoints.forEach((p, i) => {
        const met = (r.met ?? []).includes(i + 1);
        ul.append(make(doc, "li", { className: met ? "quiz-met" : undefined, text: met ? `${p} ${QUIZ_TEXT.met}` : p }));
      });
      box.append(ul);
    }
    if (r.exampleAnswer) box.append(make(doc, "p", { className: "card-sub", text: QUIZ_TEXT.exampleHeading }), make(doc, "p", { className: "quiz-example", text: r.exampleAnswer }));
    const last = data.items.every((x) => x.result);
    const next = make(doc, "button", { className: "primary", text: last ? QUIZ_TEXT.finish : QUIZ_TEXT.next, attrs: { type: "button", id: "quiz-next" } });
    next.addEventListener("click", () => { showing = null; form = { choice: null, text: "", confidence: null }; shownAt = now(); draw(); focus(data.items.every((x) => x.result) ? "quiz-summary-h" : "quiz-prompt"); });
    box.append(next);
    return box;
  }

  function summary() {
    const parts = [make(doc, "h2", { text: QUIZ_TEXT.summaryHeading, attrs: { id: "quiz-summary-h", tabindex: "-1" } })];
    const topics = quizSummary(data.items);
    const got = topics.reduce((n, t) => n + t.got, 0);
    const of = topics.reduce((n, t) => n + t.of, 0);
    parts.push(make(doc, "p", { className: "quiz-total", text: QUIZ_TEXT.total(got, of) }));
    const ul = make(doc, "ul", { className: "quiz-topics" });
    for (const t of topics) {
      const li = make(doc, "li");
      li.append(make(doc, "p", { text: QUIZ_TEXT.topicLine(t) }));
      if (t.got / t.of < 0.7) {
        const b = make(doc, "button", { className: "link-button", text: QUIZ_TEXT.reviseTopic, attrs: { type: "button" } });
        b.addEventListener("click", () => onRevise({ id: t.topicId, title: t.title }));
        li.append(b);
      }
      ul.append(li);
    }
    parts.push(ul);
    const row = make(doc, "div", { className: "actions" });
    const again = make(doc, "button", { className: "primary", text: QUIZ_TEXT.again, attrs: { type: "button" } });
    again.addEventListener("click", () => onAgain(data.quiz.scope, data.quiz.scopeId));
    const back = make(doc, "button", { className: "secondary", text: QUIZ_TEXT.back, attrs: { type: "button" } });
    back.addEventListener("click", () => onExit());
    row.append(again, back);
    parts.push(row);
    return parts;
  }

  async function check(it) {
    if (busy) return;
    const choice = it.type === "mcq" || it.type === "true-false";
    const answer = choice ? form.choice : form.text.trim();
    if (answer === null || answer === "") { note = QUIZ_TEXT.needAnswer; draw(); return; }
    busy = true;
    note = it.type === "recall" || it.type === "apply" ? QUIZ_TEXT.marking : QUIZ_TEXT.checking;
    draw();
    const r = await api.answerQuiz(data.quiz.id, { questionId: it.questionId, answer, ...(form.confidence ? { confidence: form.confidence } : {}), timeMs: Math.max(0, Math.round(now() - shownAt)) });
    busy = false;
    note = "";
    if (r.kind === "ok" && r.body?.result) {
      it.result = { ...r.body.result, chosen: choice ? form.choice : undefined, given: choice ? undefined : form.text };
      showing = it.questionId;
      draw();
      focus("quiz-verdict");
    } else {
      note = failed(r) || (typeof r.body?.error === "string" ? r.body.error : QUIZ_TEXT.failed);
      draw();
    }
  }

  function draw() {
    if (!data) {
      element.replaceChildren(make(doc, "h1", { text: "Quiz", attrs: { id: "quiz-h", tabindex: "-1" } }), make(doc, "p", { className: "hint", text: note || QUIZ_TEXT.loading, attrs: { role: "status" } }));
      return;
    }
    const parts = [make(doc, "h1", { text: QUIZ_TEXT.heading(data.quiz), attrs: { id: "quiz-h", tabindex: "-1" } })];
    if (!data.items.length) { element.replaceChildren(...parts, make(doc, "p", { text: QUIZ_TEXT.none })); return; }
    const it = current();
    if (!it) { element.replaceChildren(...parts, ...summary()); return; }
    const n = data.items.indexOf(it) + 1;
    const card = make(doc, "section", { className: "quiz-card", attrs: { "aria-labelledby": "quiz-prompt" } });
    card.append(make(doc, "p", { className: "card-sub", text: [QUIZ_TEXT.progress(n, data.items.length), QUIZ_TEXT.marks(it.marks)].join(" · ") }));
    if (data.quiz.scope !== "topic" && it.topicTitle) card.append(make(doc, "p", { className: "quiz-topic", text: it.topicTitle }));
    card.append(make(doc, "h2", { className: "quiz-prompt", text: it.prompt, attrs: { id: "quiz-prompt", tabindex: "-1" } }));
    // WP-153b: a data question's graph, with its source and figures table
    if (it.graph) {
      const g = renderGraphs(doc, [it.graph]);
      if (g) card.append(g);
    }
    card.append(it.type === "mcq" || it.type === "true-false" ? choiceButtons(it) : answerBox(it));
    if (!it.result) {
      if (it.askConfidence) card.append(confidenceRow());
      const b = make(doc, "button", { className: "primary", text: busy ? QUIZ_TEXT.checking : QUIZ_TEXT.check, attrs: { type: "button", id: "quiz-check" } });
      b.disabled = busy;
      b.addEventListener("click", () => check(it));
      card.append(b);
      if (note) card.append(make(doc, "p", { className: "status", text: note, attrs: { role: "status" } }));
    } else {
      card.append(resultPart(it));
    }
    element.replaceChildren(...parts, card);
  }

  return {
    element,
    /** Show a quiz the server has just started (no second request). */
    show(body) { data = body; note = ""; showing = null; form = { choice: null, text: "", confidence: null }; shownAt = now(); draw(); },
    async load(id) {
      if (data?.quiz?.id === id) { draw(); return; }
      data = null; note = ""; draw();
      const r = await api.getQuiz(id);
      if (r.kind === "ok" && r.body?.quiz) this.show(r.body);
      else { note = failed(r) || QUIZ_TEXT.failed; draw(); }
    },
    clear() { data = null; note = ""; showing = null; draw(); },
  };
}
