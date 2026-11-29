// WP-118 (§9.3, A-001): Check my spelling, and the Spelling and punctuation panel beside a review.
// createSpellCheck() keeps one check's result in memory (never stored) and draws it: a list of
// suggestions, each with the surrounding words and a Copy button; he makes the fix himself. The panel
// starts closed (owner's choice B1). Built with textContent only.
import { SPELL_TEXT, suggestionLine } from "./shared/spelling.js";
import { apiErrorMessage } from "./shared/api.js";
import { make } from "./notebook-parts.js";

/**
 * api: { checkSpelling(body) }. onChange(): redraw. copy(text): clipboard (navigator.clipboard by default).
 * Returns { run(body), state, render(doc, key, { panel? }) }. body: { text, taskId? } or { taskId, draftId }.
 */
export function createSpellCheck({ api, onChange = () => {}, copy = null }) {
  const state = { status: "idle", suggestions: [], message: "", part: false, open: false, copied: null };
  const toClipboard = copy ?? ((text) => globalThis.navigator?.clipboard?.writeText?.(text));
  let generation = 0;

  async function run(body) {
    if (state.status === "checking") return;
    if (body && "text" in body && !String(body.text ?? "").trim()) { state.status = "error"; state.message = SPELL_TEXT.needText; onChange(); return; }
    const mine = ++generation;
    state.status = "checking"; state.message = ""; state.copied = null; onChange();
    const r = await api.checkSpelling(body);
    if (mine !== generation) return;
    if (r.kind !== "ok" || !Array.isArray(r.body?.suggestions)) { state.status = "error"; state.message = apiErrorMessage(r); onChange(); return; }
    state.status = "done";
    state.suggestions = r.body.suggestions;
    state.part = r.body.checked === "part";
    onChange();
  }

  function list(doc, key) {
    const out = [];
    if (state.status === "checking") out.push(make(doc, "p", { className: "hint", text: SPELL_TEXT.checking, attrs: { role: "status" } }));
    if (state.status === "error") out.push(make(doc, "p", { className: "card-error", text: state.message, attrs: { role: "alert" } }));
    if (state.status !== "done") return out;
    if (!state.suggestions.length) out.push(make(doc, "p", { text: SPELL_TEXT.none, attrs: { role: "status" } }));
    else {
      out.push(make(doc, "p", { className: "hint", text: SPELL_TEXT.intro }));
      const ul = make(doc, "ul", { className: "spelling-list", attrs: { "aria-label": SPELL_TEXT.panel } });
      state.suggestions.forEach((s, n) => {
        const li = make(doc, "li");
        li.append(make(doc, "p", { className: "spelling-line", text: `${SPELL_TEXT.types[s.type] ?? SPELL_TEXT.types.spelling}: ${suggestionLine(s)}` }));
        if (s.context) li.append(make(doc, "p", { className: "hint spelling-context", text: s.context }));
        const b = make(doc, "button", { className: "secondary", text: state.copied === n ? SPELL_TEXT.copied : SPELL_TEXT.copy, attrs: { type: "button", id: `${key}-copy-${n}`, "aria-label": SPELL_TEXT.copyLabel(s.suggestion) } });
        b.addEventListener("click", async () => {
          try { await toClipboard(s.suggestion); } catch { /* the words are on screen to copy by hand */ }
          state.copied = n;
          onChange();
        });
        li.append(b);
        ul.append(li);
      });
      out.push(ul);
    }
    if (state.part) out.push(make(doc, "p", { className: "hint", text: SPELL_TEXT.part }));
    return out;
  }

  /**
   * As a button ("Check my spelling", then the results under it), or with panel: { body } as the
   * closed "Spelling and punctuation (n)" panel (B1), where body is what to check again.
   */
  function render(doc, key, { body, panel = false } = {}) {
    if (panel) {
      const box = make(doc, "details", { className: "more spelling-panel" });
      if (state.open) box.setAttribute("open", "");
      box.open = state.open;
      box.addEventListener("toggle", () => { state.open = box.open === true; });
      const count = state.status === "done" ? SPELL_TEXT.panelCount(state.suggestions.length) : SPELL_TEXT.panel;
      box.append(make(doc, "summary", { text: count }), ...list(doc, key));
      if (state.status === "error" || state.part) box.append(again(doc, key, body));
      return box;
    }
    const box = make(doc, "div", { className: "spelling-check" });
    box.append(again(doc, key, body), ...list(doc, key));
    return box;
  }

  function again(doc, key, body) {
    const b = make(doc, "button", { className: "secondary", text: state.status === "idle" ? SPELL_TEXT.button : SPELL_TEXT.again, attrs: { type: "button", id: `${key}-spell` } });
    b.disabled = state.status === "checking";
    b.addEventListener("click", () => run(typeof body === "function" ? body() : body));
    return b;
  }

  return { run, state, render, reset() { generation += 1; Object.assign(state, { status: "idle", suggestions: [], message: "", part: false, copied: null }); } };
}
