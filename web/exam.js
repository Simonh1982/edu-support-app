// WP-152 (A-029): the exam-question screen. From a topic's Revise options: the topic's exam questions,
// shortest first, each with its marks, a suggested time and whether he has tried it; then one question
// (with its figure, if it has one) and a box for his answer; Mark my answer; then his mark (and level), what
// earned marks and what would gain more, the mark scheme with the points he made, the examiner's tip, and
// the model answer with notes on why it earns its marks (not on a topic with an open task of his, A-029 §1).
// Built with textContent only.
import { make } from "./notebook-parts.js";
import { renderGraphs } from "./graph.js";

export const EXAM_TEXT = Object.freeze({
  heading: (title) => (title ? `Exam questions: ${title}` : "Exam questions"),
  loading: "Getting the questions…",
  failed: "The exam questions couldn't be loaded. Try again in a minute.",
  choose: "Choose a question. Shorter ones first; the longer ones need a planned, balanced answer.",
  // WP-155 (owner's fix): "1 mark", "about 1 minute"
  meta: (marks, minutes) => `${marks} ${marks === 1 ? "mark" : "marks"} · about ${minutes} ${minutes === 1 ? "minute" : "minutes"}`,
  notTried: "Not tried yet",
  // WP-156 (A-030): a real past-paper question says so, on the list and on the question
  pastPaper: (p) => `Real past paper: ${p.series}, Paper ${p.paper}, question ${p.question}`,
  tried: (q) => (q.lastMarks === null ? "Tried before" : `Last time: ${q.lastMarks} out of ${q.marks}`),
  start: "Answer this question",
  timeHint: (minutes) => `In the exam you'd have about ${minutes} ${minutes === 1 ? "minute" : "minutes"} for this. Take the time you need here.`,
  answerLabel: "Your answer",
  words: (n) => `${n} word${n === 1 ? "" : "s"}`,
  mark: "Mark my answer",
  marking: "Marking your answer. A long answer can take a minute or two.",
  needAnswer: "Write your answer first.",
  yourMark: (got, of) => `Your mark: ${got} out of ${of}`,
  level: (n, of) => (n === 0 ? "Not yet at Level 1" : `Level ${n} of ${of}`),
  unmarked: "The marker isn't available just now. Compare your answer with the mark scheme below and decide your own mark.",
  strengths: "What earned marks",
  improve: "To gain more marks",
  schemeHeading: "The mark scheme",
  levelLine: (l) => `Level ${l.level} (${l.marks[0]} to ${l.marks[1]} marks)`,
  capHeading: "Knowledge without assessment",
  pointsHeading: "Points the marker looks for",
  pointsNote: "A guide, not a checklist: other relevant, accurate points also earn credit.",
  aoHeading: (ao) => (ao === "AO1" ? "Knowledge and understanding (AO1)" : ao === "AO2" ? "Applying it: links, interpretation and judgement (AO2)" : ao === "AO3" ? "Skills: data and calculations (AO3)" : ao),
  made: "(you made this point)",
  levelGuide: "What lifts an answer to the top level",
  tip: "Examiner's tip",
  modelHeading: "A model answer",
  notesHeading: "Why it earns its marks",
  modelHidden: "There's no model answer here because you have a piece of work on this topic in progress. Use the mark scheme instead.",
  // WP-157: a past-paper figure's picture (photo, map or chart from the paper), with its description
  pictureLoading: "Loading the picture…",
  pictureFailed: "The picture couldn't be loaded, so here is its description.",
  description: "Description of the figure",
  enlarge: "Enlarge the picture",
  // WP-153i (A-035): data-response questions; real data is drawn from the checked library with its source
  data: "Data question",
  illustrative: "Illustrative figures: simplified or made up for practice, not checked data",
  close: "Close",
  another: "Another question on this topic",
  back: "Back to Learn and Revise",
});

/** A figure's text: rows written "a | b | c" become a table; other lines are paragraphs. */
export function figureParts(text) {
  const lines = String(text ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const rows = [];
  const notes = [];
  for (const l of lines) (l.includes(" | ") ? rows : notes).push(l);
  return { rows: rows.map((r) => r.split(" | ").map((c) => c.trim())), notes };
}

export const wordCount = (text) => (String(text ?? "").trim().match(/\S+/g) ?? []).length;

/**
 * Returns { element, choose(topic), clear() }. api: { examQuestions(topicId), startExam(body),
 * answerExam(id, body) }. failed(result): wording for errors. onExit().
 */
export function createExamPage({ api, doc = document, failed = () => "", onExit = () => {}, now = () => Date.now() }) {
  const element = make(doc, "section", { className: "column page exam-page", attrs: { "aria-labelledby": "exam-h" } });
  let topic = null; // { id, title }
  let list = null; // the topic's questions
  let exam = null; // { exam, result }
  let text = "";
  let note = "";
  let busy = false;
  let shownAt = now();
  const pictures = new Map(); // exam id -> data URL, or "" when it couldn't be loaded

  async function loadPicture(id) {
    if (pictures.has(id)) return;
    pictures.set(id, null);
    const r = await api.examFigure(id).catch(() => null);
    const ok = r?.kind === "ok" && /^image\/(jpeg|png)$/.test(r.body?.type ?? "") && typeof r.body?.data === "string";
    pictures.set(id, ok ? `data:${r.body.type};base64,${r.body.data}` : "");
    if (exam?.exam?.id === id) draw();
  }

  function enlarge(src, title) {
    const dlg = make(doc, "dialog", { className: "exam-zoom", attrs: { "aria-label": title } });
    const close = make(doc, "button", { className: "secondary", text: EXAM_TEXT.close, attrs: { type: "button" } });
    const scroll = make(doc, "div", { className: "exam-zoom-scroll", attrs: { tabindex: "0", role: "region", "aria-label": title } });
    scroll.append(make(doc, "img", { attrs: { src, alt: title } }));
    const row = make(doc, "div", { className: "dialog-actions" });
    row.append(close);
    dlg.append(scroll, row);
    close.addEventListener("click", () => dlg.close());
    dlg.addEventListener("close", () => { dlg.remove(); focus("exam-enlarge"); });
    element.append(dlg);
    if (typeof dlg.showModal === "function") { dlg.showModal(); close.focus(); }
  }

  const focus = (id) => doc.getElementById?.(id)?.focus?.();
  const heading = () => make(doc, "h1", { text: EXAM_TEXT.heading(topic?.title), attrs: { id: "exam-h", tabindex: "-1" } });

  function chooser() {
    const parts = [make(doc, "p", { className: "hint", text: EXAM_TEXT.choose })];
    const ul = make(doc, "ul", { className: "exam-list" });
    for (const q of list) {
      const li = make(doc, "li", { className: "quiz-card" });
      if (q.pastPaper) li.append(make(doc, "p", { className: "exam-past", text: EXAM_TEXT.pastPaper(q.pastPaper) }));
      if (q.data) li.append(make(doc, "p", { className: "exam-past", text: EXAM_TEXT.data }));
      if (q.illustrative) li.append(make(doc, "p", { className: "exam-past", text: EXAM_TEXT.illustrative }));
      li.append(make(doc, "p", { className: "card-sub", text: `${EXAM_TEXT.meta(q.marks, q.minutes)} · ${q.tries ? EXAM_TEXT.tried(q) : EXAM_TEXT.notTried}` }));
      li.append(make(doc, "p", { className: "exam-list-prompt", text: q.prompt }));
      const b = make(doc, "button", { className: q.tries ? "secondary" : "primary", text: EXAM_TEXT.start, attrs: { type: "button" } });
      b.disabled = busy;
      b.addEventListener("click", () => begin(q.questionId));
      li.append(b);
      ul.append(li);
    }
    parts.push(ul);
    if (note) parts.push(make(doc, "p", { className: "status", text: note, attrs: { role: "status" } }));
    parts.push(backRow(false));
    return parts;
  }

  function figure(f) {
    const box = make(doc, "figure", { className: "exam-figure" });
    // a dataset graph carries its own title, so the caption isn't repeated
    if (!f.graph) box.append(make(doc, "figcaption", { text: f.title }));
    if (f.illustrative) box.append(make(doc, "p", { className: "exam-past", text: EXAM_TEXT.illustrative }));
    if (f.graph) {
      const g = renderGraphs(doc, [f.graph]);
      if (g) box.append(g);
    }
    let target = box;
    if (f.image) {
      const id = exam.exam.id;
      const src = pictures.get(id);
      if (src === undefined) loadPicture(id);
      if (src) {
        box.append(make(doc, "img", { className: "exam-picture", attrs: { src, alt: f.title, "aria-describedby": "exam-figure-desc" } }));
        const b = make(doc, "button", { className: "link-button", text: EXAM_TEXT.enlarge, attrs: { type: "button", id: "exam-enlarge" } });
        b.addEventListener("click", () => enlarge(src, f.title));
        box.append(b);
        target = make(doc, "details", { className: "exam-desc" });
        target.append(make(doc, "summary", { text: EXAM_TEXT.description }));
        box.append(target);
      } else {
        box.append(make(doc, "p", { className: "hint", text: src === "" ? EXAM_TEXT.pictureFailed : EXAM_TEXT.pictureLoading, attrs: { role: "status" } }));
      }
    }
    const desc = make(doc, "div", { attrs: { id: "exam-figure-desc" } });
    target.append(desc);
    const { rows, notes } = figureParts(f.text ?? "");
    if (rows.length) {
      const scroll = make(doc, "div", { className: "exam-table", attrs: { tabindex: "0", role: "region", "aria-label": f.title } });
      const table = make(doc, "table");
      rows.forEach((cells, i) => {
        const tr = make(doc, "tr");
        for (const c of cells) tr.append(make(doc, i === 0 ? "th" : "td", { text: c, attrs: i === 0 ? { scope: "col" } : {} }));
        table.append(tr);
      });
      scroll.append(table);
      desc.append(scroll);
    }
    for (const n of notes) desc.append(make(doc, "p", { text: n }));
    return box;
  }

  function question() {
    const e = exam.exam;
    const card = make(doc, "section", { className: "quiz-card", attrs: { "aria-labelledby": "exam-prompt" } });
    if (e.pastPaper) card.append(make(doc, "p", { className: "exam-past", text: EXAM_TEXT.pastPaper(e.pastPaper) }));
    card.append(make(doc, "p", { className: "card-sub", text: EXAM_TEXT.meta(e.marks, e.minutes) }));
    if (e.figure) card.append(figure(e.figure));
    card.append(make(doc, "h2", { className: "quiz-prompt", text: e.prompt, attrs: { id: "exam-prompt", tabindex: "-1" } }));
    const done = Boolean(exam.result);
    if (!done || text) {
      const wrap = make(doc, "div", { className: "quiz-answer" });
      wrap.append(make(doc, "label", { text: EXAM_TEXT.answerLabel, attrs: { for: "exam-answer" } }));
      const box = make(doc, "textarea", { attrs: { id: "exam-answer", rows: e.marks >= 12 ? "14" : e.marks >= 6 ? "9" : "5", maxlength: "12000", "aria-describedby": "exam-words" } });
      box.value = text;
      const count = make(doc, "p", { className: "hint", text: EXAM_TEXT.words(wordCount(text)), attrs: { id: "exam-words" } });
      if (done || busy) box.disabled = true;
      else box.addEventListener("input", () => { text = box.value; count.textContent = EXAM_TEXT.words(wordCount(text)); });
      wrap.append(box, count);
      card.append(wrap);
    }
    if (!done) {
      card.append(make(doc, "p", { className: "hint", text: EXAM_TEXT.timeHint(e.minutes) }));
      const b = make(doc, "button", { className: "primary", text: EXAM_TEXT.mark, attrs: { type: "button", id: "exam-mark" } });
      b.disabled = busy;
      b.addEventListener("click", () => mark());
      card.append(b);
      if (note) card.append(make(doc, "p", { className: "status", text: note, attrs: { role: "status" } }));
    } else {
      card.append(resultPart(exam.result));
    }
    return [card];
  }

  function resultPart(r) {
    const box = make(doc, "div", { className: `quiz-result${r.unmarked ? "" : r.marksAwarded === r.marks ? " is-right" : ""}`, attrs: { role: "status" } });
    if (r.unmarked) box.append(make(doc, "p", { className: "quiz-verdict", text: EXAM_TEXT.unmarked, attrs: { id: "exam-verdict", tabindex: "-1" } }));
    else {
      const verdict = [EXAM_TEXT.yourMark(r.marksAwarded, r.marks), r.level !== null && r.levels ? EXAM_TEXT.level(r.level, r.levels) : ""].filter(Boolean).join(" · ");
      box.append(make(doc, "p", { className: "quiz-verdict", text: verdict, attrs: { id: "exam-verdict", tabindex: "-1" } }));
      if (r.strengths) box.append(make(doc, "p", { className: "card-sub", text: EXAM_TEXT.strengths }), make(doc, "p", { text: r.strengths }));
      if (r.improve) box.append(make(doc, "p", { className: "card-sub", text: EXAM_TEXT.improve }), make(doc, "p", { text: r.improve }));
    }
    box.append(make(doc, "h3", { text: EXAM_TEXT.schemeHeading }));
    if (r.tariff?.marking === "points") box.append(make(doc, "p", { text: r.tariff.rule }));
    if (r.tariff?.marking === "levels") {
      const ul = make(doc, "ul", { className: "exam-levels" });
      for (const l of r.tariff.levels) {
        const li = make(doc, "li", { className: r.level === l.level ? "quiz-met" : undefined });
        li.append(make(doc, "p", { className: "card-sub", text: EXAM_TEXT.levelLine(l) }));
        const d = make(doc, "ul");
        for (const x of l.descriptor) d.append(make(doc, "li", { text: x }));
        li.append(d);
        ul.append(li);
      }
      box.append(ul);
      if (r.tariff.cap) box.append(make(doc, "p", { className: "card-sub", text: EXAM_TEXT.capHeading }), make(doc, "p", { text: r.tariff.cap }));
    }
    if (r.markingNote) box.append(make(doc, "p", { className: "hint", text: r.markingNote }));
    if (Array.isArray(r.points) && r.points.length) {
      box.append(make(doc, "p", { className: "card-sub", text: EXAM_TEXT.pointsHeading }), make(doc, "p", { className: "hint", text: EXAM_TEXT.pointsNote }));
      for (const ao of [...new Set(r.points.map((p) => p.ao))]) {
        box.append(make(doc, "p", { className: "exam-ao", text: EXAM_TEXT.aoHeading(ao) }));
        const ul = make(doc, "ul", { className: "quiz-points" });
        for (const p of r.points.filter((x) => x.ao === ao)) {
          const met = (r.met ?? []).includes(p.n);
          ul.append(make(doc, "li", { className: met ? "quiz-met" : undefined, text: met ? `${p.text} ${EXAM_TEXT.made}` : p.text }));
        }
        box.append(ul);
      }
    }
    if (r.levelGuide) box.append(make(doc, "p", { className: "card-sub", text: EXAM_TEXT.levelGuide }), make(doc, "p", { text: r.levelGuide }));
    if (r.examinerTip) box.append(make(doc, "p", { className: "card-sub", text: EXAM_TEXT.tip }), make(doc, "p", { text: r.examinerTip }));
    box.append(make(doc, "h3", { text: EXAM_TEXT.modelHeading }));
    if (r.modelHidden || !r.modelAnswer) box.append(make(doc, "p", { text: EXAM_TEXT.modelHidden }));
    else {
      for (const para of r.modelAnswer.split(/\n\s*\n/)) box.append(make(doc, "p", { className: "quiz-example", text: para.trim() }));
      if (Array.isArray(r.modelNotes) && r.modelNotes.length) {
        box.append(make(doc, "p", { className: "card-sub", text: EXAM_TEXT.notesHeading }));
        const ul = make(doc, "ul", { className: "quiz-points" });
        for (const n of r.modelNotes) ul.append(make(doc, "li", { text: n }));
        box.append(ul);
      }
    }
    box.append(backRow(true));
    return box;
  }

  function backRow(withAnother) {
    const row = make(doc, "div", { className: "actions" });
    if (withAnother) {
      const again = make(doc, "button", { className: "primary", text: EXAM_TEXT.another, attrs: { type: "button", id: "exam-another" } });
      again.addEventListener("click", () => choose(topic));
      row.append(again);
    }
    const back = make(doc, "button", { className: "secondary", text: EXAM_TEXT.back, attrs: { type: "button" } });
    back.addEventListener("click", () => onExit());
    row.append(back);
    return row;
  }

  function draw() {
    const parts = [heading()];
    if (exam) parts.push(...question());
    else if (list) parts.push(...chooser());
    else parts.push(make(doc, "p", { className: "hint", text: note || EXAM_TEXT.loading, attrs: { role: "status" } }));
    element.replaceChildren(...parts);
  }

  async function begin(questionId) {
    if (busy) return;
    busy = true; note = ""; draw();
    const r = await api.startExam({ topicId: topic.id, questionId });
    busy = false;
    if (r.kind === "ok" && r.body?.exam) {
      exam = r.body; text = ""; shownAt = now(); draw(); focus("exam-prompt");
    } else {
      note = failed(r) || (typeof r.body?.error === "string" ? r.body.error : EXAM_TEXT.failed);
      draw();
    }
  }

  async function mark() {
    if (busy) return;
    if (!text.trim()) { note = EXAM_TEXT.needAnswer; draw(); focus("exam-answer"); return; }
    busy = true; note = EXAM_TEXT.marking; draw();
    const r = await api.answerExam(exam.exam.id, { answer: text, timeMs: Math.max(0, Math.round(now() - shownAt)) });
    busy = false; note = "";
    if (r.kind === "ok" && r.body?.result) {
      exam = { ...exam, result: r.body.result };
      draw();
      focus("exam-verdict");
    } else {
      note = failed(r) || (typeof r.body?.error === "string" ? r.body.error : EXAM_TEXT.failed);
      draw();
    }
  }

  async function choose(t) {
    topic = { id: t.id, title: t.title };
    list = null; exam = null; text = ""; note = ""; busy = false;
    draw();
    const r = await api.examQuestions(t.id);
    if (r.kind === "ok" && Array.isArray(r.body?.questions)) {
      list = r.body.questions;
      if (r.body.topic?.title) topic.title = r.body.topic.title;
    } else note = failed(r) || (typeof r.body?.error === "string" ? r.body.error : EXAM_TEXT.failed);
    draw();
    focus("exam-h");
  }

  return {
    element,
    choose,
    /** Show an attempt the server has just started (used by tests and when coming back to one). */
    show(body) { exam = body; list = list ?? []; text = ""; note = ""; busy = false; shownAt = now(); draw(); },
    clear() { topic = null; list = null; exam = null; text = ""; note = ""; draw(); },
  };
}
