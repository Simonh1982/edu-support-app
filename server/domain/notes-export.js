// WP-146 (A-021 §5, as amended by A-022 §1): Download my notes. A Word file made from his plan, on
// request, and never stored: a cover note, the question and a brief checklist, each plan section
// under a coloured heading with his own words (gathered thoughts keep their source tags, in grey) and
// the tutor's comment as a margin comment, his pinned notes and quotes, Not placed yet, and the gaps
// still to look into. Only his words, his sources' quoted words and the tutor's comments; never the
// AI summaries. The event holds counts only.
import { DomainError, notFound, recordId } from './fields.js';
import { readTask, KIND_LABELS, WORK_TYPE_LABELS } from './tasks.js';
import { readPlan } from './plan.js';
import { readEntry } from './notebook.js';
import { resolveLayout, sectionInfo } from './plan-layout.js';
import { buildDocx } from '../docx.js';
import { ukIso } from '../storage/records.js';

export const NOTES_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const NOTES_COLOURS = Object.freeze({ heading: '1F5FA8', tag: '767676', cover: 'EEF3F8' });
export const NOTES_TEXT = Object.freeze({
  title: (t) => `Your notes: ${t}`,
  cover: [
    'These are your own words, gathered from your plan and your chats. This is not a draft.',
    'The blue headings and the tutor’s comments in the margin are for you: remove them before you hand anything in.',
    'Can’t see the comments? In Word, choose Review, then Show Comments (or All Markup).',
    'If this is assessed coursework, tell your teacher you used the app to gather your notes.',
  ],
  question: 'The question',
  brief: 'The brief',
  commandWord: 'Command word',
  marks: 'Marks',
  wordCount: 'Word count',
  kind: 'Kind of work',
  aos: 'What the marker looks for (assessment objectives)',
  plan: 'Your plan',
  target: (n) => `about ${n.toLocaleString('en-GB')} words`,
  empty: 'Nothing written yet.',
  notes: 'Your notes and quotes',
  notPlaced: 'Not placed yet',
  notPlacedHint: 'Points from your chats you haven’t placed in your plan.',
  gaps: 'Still to look into',
  tutor: 'Tutor',
  noPlan: 'Write something in your plan first, then download your notes.',
});

// rough shares of the word count for the sections that become parts of the writing
const SHARES = Object.freeze({ introduction: 0.1, judgement: 0.1, otherView: 0.15 });
const REPEATING = /^(point|part|stage)\d+$/;

/** About how many words each written part could take: { key: words }, or {} without a word count. */
export function targetLengths(layout, wordCount) {
  if (!Number.isInteger(wordCount) || wordCount <= 0) return {};
  const repeats = layout.filter((k) => REPEATING.test(k));
  if (!repeats.length) return {};
  const fixed = layout.filter((k) => SHARES[k]);
  const rest = 1 - fixed.reduce((n, k) => n + SHARES[k], 0);
  const round = (n) => Math.max(10, Math.round(n / 10) * 10);
  return {
    ...Object.fromEntries(fixed.map((k) => [k, round(wordCount * SHARES[k])])),
    ...Object.fromEntries(repeats.map((k) => [k, round((wordCount * rest) / repeats.length)])),
  };
}

const TAG = /(\s*\[(?:research|planning|review) chat(?:, [^\]]{1,20})?\])\s*$/;

/** One line of his text as runs: his words, then any source tag in small grey text. */
function lineRuns(line) {
  const m = line.match(TAG);
  if (!m) return [{ text: line }];
  return [{ text: line.slice(0, m.index) }, { text: m[1], color: NOTES_COLOURS.tag, size: 18 }];
}

function qualificationFor(task, curriculum) {
  const quals = curriculum?.qualifications;
  if (!quals) return null;
  if (task.qualificationId && quals.get(task.qualificationId)) return quals.get(task.qualificationId);
  for (const id of task.topicIds ?? []) {
    const topic = curriculum.topics?.get?.(id);
    if (topic && quals.get(topic.qualId)) return quals.get(topic.qualId);
  }
  return null;
}

const firstWord = (q) => (String(q).trim().match(/^[A-Za-z]+/) ?? [''])[0].toLowerCase();
const clean = (t) => String(t ?? '').replace(/\r\n?/g, '\n');

/**
 * The notes for a task's plan as a Word file. ctx: { curriculum, now }.
 * Returns { filename, contentType, base64 }.
 */
export async function buildNotes(store, taskId, ctx = {}) {
  const id = recordId(taskId, 'taskId', { required: true });
  const task = await readTask(store, id);
  if (!task || task.deletedAt) throw notFound('Task');
  const plan = await readPlan(store, task.id);
  const layout = resolveLayout(plan, task);
  const hasWords = plan && (layout.some((k) => plan.sections?.[k]?.value) || (plan.proposals ?? []).length);
  if (!hasWords) throw new DomainError(409, NOTES_TEXT.noPlan);
  const now = ctx.now ?? new Date();
  const p = [];
  const comments = [];
  const heading = (text, { size = 28, before = 240, comment = null } = {}) => p.push({ runs: [{ text, bold: true, color: NOTES_COLOURS.heading, size }], before, after: 80, ...(comment !== null ? { comment } : {}) });
  const para = (runs, extra = {}) => p.push({ runs: Array.isArray(runs) ? runs : [{ text: runs }], ...extra });

  // cover note
  p.push({ runs: [{ text: NOTES_TEXT.title(task.title ?? ''), bold: true, size: 36 }], after: 160 });
  for (const line of NOTES_TEXT.cover) para([{ text: line, italic: true, size: 20 }], { shade: NOTES_COLOURS.cover, after: 40 });

  // the question and the brief
  const question = task.questionText?.value ?? '';
  if (question) { heading(NOTES_TEXT.question); for (const line of clean(question).split('\n')) para(line); }
  const qual = qualificationFor(task, ctx.curriculum ?? null);
  const word = firstWord(question);
  const command = qual?.commandWords?.find((c) => c.word.toLowerCase() === word) ?? null;
  const brief = [
    command ? `${NOTES_TEXT.commandWord}: ${command.word[0].toUpperCase()}${command.word.slice(1)}${command.meaning ? ` – ${command.meaning}` : ''}` : '',
    Number.isInteger(task.marks) ? `${NOTES_TEXT.marks}: ${task.marks}` : '',
    Number.isInteger(task.wordCount) ? `${NOTES_TEXT.wordCount}: ${task.wordCount.toLocaleString('en-GB')}` : '',
    WORK_TYPE_LABELS[task.workType] || KIND_LABELS[task.kind] ? `${NOTES_TEXT.kind}: ${[WORK_TYPE_LABELS[task.workType], KIND_LABELS[task.kind]].filter(Boolean).join(', ')}` : '',
  ].filter(Boolean);
  const aos = (qual?.aos ?? []).map((a) => {
    const r = a.record ?? {};
    const code = r.code ?? a.id;
    const text = r.description ?? r.text ?? r.title ?? '';
    return text ? `${code} – ${text}` : '';
  }).filter(Boolean);
  if (brief.length || aos.length) {
    heading(NOTES_TEXT.brief);
    for (const line of brief) para(`• ${line}`, { after: 40 });
    if (aos.length) {
      para([{ text: NOTES_TEXT.aos, bold: true }], { before: 80, after: 40 });
      for (const line of aos) para(`• ${line}`, { after: 40 });
    }
  }

  // his plan: coloured headings, his words, the tutor's comments in the margin
  heading(NOTES_TEXT.plan, { size: 32, before: 360 });
  const targets = targetLengths(layout, task.wordCount);
  const date = ukIso(now);
  for (const key of layout) {
    const text = clean(plan.sections?.[key]?.value ?? '');
    const leftover = (plan.thoughts ?? []).filter((t) => (layout.includes(t.section) ? t.section : 'otherNotes') === key && t.text?.value);
    if (key === 'otherNotes' && !text && !leftover.length) continue;
    const label = sectionInfo(key)?.label ?? key;
    const comment = plan.comments?.[key]?.value ?? '';
    let commentId = null;
    if (comment) {
      commentId = comments.length;
      comments.push({ id: commentId, author: NOTES_TEXT.tutor, initials: 'T', text: comment, date });
    }
    heading(targets[key] ? `${label} (${NOTES_TEXT.target(targets[key])})` : label, { size: 26, comment: commentId });
    const lines = [...(text ? text.split('\n') : []), ...leftover.map((t) => `${t.text.value} [${t.source?.route === 'plan' ? 'planning' : t.source?.route ?? 'research'} chat]`)];
    if (!lines.length) para([{ text: NOTES_TEXT.empty, italic: true, color: NOTES_COLOURS.tag }]);
    for (const line of lines) if (line.trim()) para(lineRuns(line));
  }

  // his pinned notes and quotes (never the AI's summaries)
  const pinned = [];
  for (const entryId of plan.pinned ?? []) {
    const e = await readEntry(store, entryId);
    if (!e || e.deletedAt || !e.text?.value || e.text.author === 'ai') continue;
    pinned.push(e);
  }
  if (pinned.length) {
    heading(NOTES_TEXT.notes);
    for (const e of pinned) {
      if (e.title) para([{ text: e.title, bold: true }], { after: 40 });
      if (e.type === 'quote') para([{ text: `“${clean(e.text.value)}”`, italic: true }], { indent: 360, after: e.citation ? 20 : 120 });
      else for (const line of clean(e.text.value).split('\n')) if (line.trim()) para(line, { indent: 360, after: 40 });
      if (e.citation) para([{ text: e.citation, color: NOTES_COLOURS.tag, size: 18 }], { indent: 360 });
    }
  }

  // points from his chats not placed yet, and what is still to look into
  const loose = (plan.proposals ?? []).filter((t) => !t.section && t.text?.value);
  if (loose.length) {
    heading(NOTES_TEXT.notPlaced);
    para([{ text: NOTES_TEXT.notPlacedHint, italic: true, color: NOTES_COLOURS.tag }]);
    for (const t of loose) para([{ text: `• ${t.text.value}` }, { text: ` [${t.source?.route === 'plan' ? 'planning' : t.source?.route ?? 'research'} chat]`, color: NOTES_COLOURS.tag, size: 18 }], { after: 40 });
  }
  const gaps = (plan.gaps ?? []).filter((g) => g && g.done !== true && g.text?.value);
  if (gaps.length) {
    heading(NOTES_TEXT.gaps);
    for (const g of gaps) para(`• ${g.text.value}`, { after: 40 });
  }

  const buffer = buildDocx({ paragraphs: p, comments, title: NOTES_TEXT.title(task.title ?? '') });
  await store.logEvent('plan.downloaded', { createdBy: 'learner', links: { taskId: task.id }, payload: { sections: layout.filter((k) => plan.sections?.[k]?.value).length, comments: comments.length, pinned: pinned.length } });
  const safe = String(task.title ?? 'notes').replace(/[^A-Za-z0-9 '()-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'notes';
  return { filename: `${safe} - notes.docx`, contentType: NOTES_TYPE, base64: buffer.toString('base64') };
}
