// WP-117b (A-019): wording and small rules for Review my work on the page. No DOM here, so the rules
// can be tested in Node. DRAFT_MAX and DRAFT_FILES copy server/domain/drafts.js DRAFT_LIMITS
// (checked by test/drafts-screen.test.js).
import { whenLabel } from "./menu.js";

export const DRAFT_MAX = 60_000;
export const DRAFT_FILES = 10;
export const REASON_MAX = 1000; // copy of DRAFT_LIMITS.reason
export const DRAFT_POLL = Object.freeze({ stepMs: 4000, limitMs: 5 * 60_000 });

export const DRAFT_TEXT = Object.freeze({
  heading: "Your draft",
  revisedHeading: "Your revised version",
  intro: "Add your draft and the tutor will give you feedback against the question. It won't rewrite it.",
  pasteLabel: "Paste your draft",
  pasteHint: "All of it, as it is. Spelling isn't part of this review.",
  filesLabel: "Or add it as a file or photos",
  filesHint: "A Word file, a PDF, PowerPoint slides, or photos of the pages (up to 10).",
  chooseFiles: "Choose a file or photos",
  chosen: (n) => (n === 1 ? "1 file chosen" : `${n} files chosen`),
  clearFiles: "Remove",
  send: "Get feedback",
  cancel: "Cancel",
  needSomething: "Paste your draft, or choose a file or photos, first.",
  tooLong: `That's more than ${DRAFT_MAX.toLocaleString("en-GB")} characters. Add the part you most want feedback on.`,
  tooMany: `Choose up to ${DRAFT_FILES} files or photos.`,
  bothGiven: "Use either the pasted text or the files, not both.",
  saving: "Saving your draft…",
  sending: "Sending your files…",
  reading: "Reading your draft. This takes a moment…",
  slow: "It's still being read. It'll be under “Your drafts” on the task page, with Get feedback, once it's ready.",
  reviewing: "The tutor is reading your draft against the question. This can take a minute or two…",
  unreadable: "Your draft couldn't be read. Try photos of the pages, or paste it instead.",
  sendFailed: "Couldn't send your files. Check your connection, then try again.",
  feedbackHeading: (version) => `Feedback on draft ${version}`,
  strength: "What's working",
  improvements: "What to work on",
  tryThis: "Try this:",
  illustration: "The idea, shown on a different topic",
  closeHeading: "Close to text the tutor wrote",
  closeHint: "These sentences are very close to something the tutor or an AI summary wrote for this task. Put them in your own words before you hand it in.",
  closeLine: (m) => `“${m.excerpt}” (close to ${m.from})`,
  askHint: "Ask about any of this in the chat. Spelling has its own check.",
  // WP-165 (A-040 §4): I don't agree, once per point
  disagree: "I don't agree",
  disagreeLabel: "What makes you think so?",
  disagreeHint: "Say why, in your own words. You can do this once for each point.",
  disagreeSend: "Send",
  disagreeNeed: "Write your reason first.",
  disagreeTooLong: `Keep it under ${REASON_MAX.toLocaleString("en-GB")} characters.`,
  weighing: "The tutor is weighing up your reason…",
  withdrawn: "Withdrawn",
  questioned: "You questioned this",
  youSaid: (r) => `You said: “${r}”`,
  yourCall: "Your call. It's worth asking your teacher too.",
  // WP-164 (A-040 §3): comparing drafts
  sinceHeading: (v) => `Since your last draft (draft ${v})`,
  verdicts: Object.freeze({ addressed: "Addressed", partly: "Partly", "not-yet": "Not yet" }),
  changes: "What changed",
  words: (n, limit) => `${n === 1 ? "1 word" : `${n.toLocaleString("en-GB")} words`}${Number.isInteger(limit) ? ` (limit ${limit.toLocaleString("en-GB")})` : ""}`,
  // WP-163 (A-040 §2): the feedback pinned to his words
  showMarked: "Show my draft with feedback",
  markedHint: "Your words, unchanged. Each number marks where an improvement applies; select it to read the improvement.",
  markedLoading: "Loading your draft…",
  markedFailed: "Couldn't load your draft. Try again in a moment.",
  showInDraft: "Show in my draft",
  notPlaced: "These words weren't found in your draft, so this one has no marker.",
  markLabel: (n, title) => `Improvement ${n}: ${title}`,
  download: "Download with comments (Word)",
  downloading: "Making your file…",
  downloaded: (name) => `Saved ${name}.`,
  downloadFailed: "Couldn't make the file. Try again in a moment.",
  revise: "Submit a revised version",
  // the task panel's list
  panelHeading: "Your drafts for this task",
  deleteDraft: "Delete this draft",
  panelCount: (n) => (n === 0 ? "Your drafts for this task" : `Your drafts for this task (${n})`),
  none: "No drafts yet.",
  add: "Add a draft",
  getFeedback: "Get feedback",
  showFeedback: "Show the feedback",
  stateReading: "Still being read…",
  stateFailed: "Couldn't be read.",
  loading: "Loading your drafts…",
  wait: "Your drafts appear once the tutor is ready.",
});

/** "Draft 2 · 640 words · Today": a line for the task panel's list. */
export function draftLine(d, now = new Date()) {
  const words = Number.isInteger(d?.wordCount) ? DRAFT_TEXT.words(d.wordCount, d.wordLimit) : null;
  return [d?.title ?? `Draft ${d?.version ?? ""}`.trim(), words, whenLabel(d?.createdAt, now)].filter(Boolean).join(" · ");
}

/**
 * What he gave, checked before anything is sent: { text } or { files }, or { error }.
 * text: the pasted text; files: the files chosen.
 */
export function draftInput({ text = "", files = [] } = {}) {
  const pasted = String(text ?? "").trim();
  const chosen = Array.from(files ?? []);
  if (pasted && chosen.length) return { error: DRAFT_TEXT.bothGiven };
  if (chosen.length > DRAFT_FILES) return { error: DRAFT_TEXT.tooMany };
  if (chosen.length) return { files: chosen };
  if (!pasted) return { error: DRAFT_TEXT.needSomething };
  if (pasted.length > DRAFT_MAX) return { error: DRAFT_TEXT.tooLong };
  return { text: pasted };
}

/** The feedback as plain parts for drawing: { heading, strengths, items (n, id, title, detail, action), illustration, message, close }. */
export function feedbackParts(f) {
  if (!f) return null;
  return {
    heading: DRAFT_TEXT.feedbackHeading(f.version),
    strengths: (Array.isArray(f.strengths) ? f.strengths : [f.strength]).filter((x) => typeof x === "string" && x),
    items: (Array.isArray(f.items) ? f.items : []).map((i, k) => ({
      n: k + 1,
      id: i.id ?? null,
      title: i.ao ? `${i.title} (${i.ao})` : i.title,
      detail: i.detail || "",
      action: i.action ? `${DRAFT_TEXT.tryThis} ${i.action}` : "",
      challenge: i.challenge && ["withdrawn", "kept"].includes(i.challenge.outcome) ? i.challenge : null,
    })),
    illustration: f.illustration || null,
    message: f.message || null,
    // WP-164: the word count against the limit, and the verdicts on the earlier version's improvements
    words: Number.isInteger(f.wordCount) ? DRAFT_TEXT.words(f.wordCount, f.wordLimit) : null,
    wordNote: f.wordNote && typeof f.wordNote.text === "string" ? f.wordNote : null,
    since: f.since && Array.isArray(f.since.verdicts) ? {
      heading: DRAFT_TEXT.sinceHeading(f.since.fromVersion),
      verdicts: f.since.verdicts.filter((v) => DRAFT_TEXT.verdicts[v.verdict]).map((v) => ({ verdict: v.verdict, label: DRAFT_TEXT.verdicts[v.verdict], title: v.title || "", why: v.why || "" })),
      changes: f.since.changes || null,
    } : null,
    close: (Array.isArray(f.pasteMatches) ? f.pasteMatches : []).map(DRAFT_TEXT.closeLine),
  };
}

/**
 * WP-163 (A-040 §2): his text cut into pieces for drawing: [{ text }] and [{ text, n }] for marked words.
 * marks: [{ n, start, end }] from the server, in text order with no overlaps; anything out of order is skipped.
 */
export function markedPieces(text, marks = []) {
  const src = String(text ?? "");
  const out = [];
  let at = 0;
  for (const m of Array.isArray(marks) ? marks : []) {
    if (!Number.isInteger(m?.start) || !Number.isInteger(m?.end) || m.start < at || m.end <= m.start || m.end > src.length) continue;
    if (m.start > at) out.push({ text: src.slice(at, m.start) });
    out.push({ text: src.slice(m.start, m.end), n: m.n });
    at = m.end;
  }
  if (at < src.length || !out.length) out.push({ text: src.slice(at) });
  return out;
}
