// WP-116: Plan my answer (build spec §9.2, §23.6, Appendix A.4 "Plan"). One plan per task, at
// tasks/<taskId>/plan.json. Its sections hold only his own words; notebook entries are pinned to it
// as references, never inserted; gaps that need more research are his, or questions the AI asks
// after reading his plan (checked first, and never answers). His main point becomes the task's
// thesis anchor, because it is his own words. Events hold IDs and counts only, never text.
import { newRecord, updateRecord } from '../storage/records.js';
import { DomainError, bad, notFound, plainObject, onlyKeys, recordId, textField, flag } from './fields.js';
import { readTask, withTaskLock, addAnchor, updateAnchor, removeAnchor, TASK_LIMITS } from './tasks.js';
import { readEntry } from './notebook.js';
import { buildRequest, loadProfileSettings, clip } from '../ai/prompt.js';
import { parseJsonReply } from '../ai/json.js';
import { errorSummary } from '../ai/copilot.js';
import { liveCheck, askChecker, CHECK_FEATURE } from '../ai/check.js';
import { saveAiTurn, aiTurnPath } from './work.js';
import {
  LAYOUT_FEATURE, LAYOUT_LIMITS, addable, chooseLayout, cleanLayout, layoutFingerprint, parseInstance, resolveLayout, sectionInfo,
} from './plan-layout.js';

// The §9.2 planning prompts, in order. The screen shows the question; the plan keeps his answer.
export const PLAN_SECTIONS = Object.freeze([
  Object.freeze({ key: 'mainPoint', label: 'What is your main point?' }),
  Object.freeze({ key: 'evidence', label: 'What evidence supports it?' }),
  Object.freeze({ key: 'otherView', label: 'Is there another view?' }),
  Object.freeze({ key: 'answersQuestion', label: 'How does this answer the question?' }),
  Object.freeze({ key: 'judgement', label: 'What judgement can you justify?' }),
]);
export const PLAN_KEYS = Object.freeze(PLAN_SECTIONS.map((s) => s.key));
export const PLAN_LIMITS = Object.freeze({ section: 3000, gaps: 12, gapText: 300, pins: 20, aiGaps: 3, thoughts: 60, proposals: 30, leftOut: 500 });
// WP-145 (A-021): what he can do with a gathered thought
export const THOUGHT_ACTIONS = Object.freeze(['keep', 'move', 'leave', 'remove']);
export const GAPS_FEATURE = 'plan-gaps';
export const GAPS_TIMEOUT_MS = 60_000;
export const PLAN_MESSAGES = Object.freeze({
  notReady: "The tutor isn't ready yet. Your plan is saved; try again in a minute.",
  failed: "The tutor couldn't look at your plan just now. Please try again.",
  needPlan: 'Write something in your plan first, then ask what is missing.',
  tooClose: "I couldn't suggest gaps without getting too close to your answer. Look again at the question: what would you need to show?",
  noGaps: "Nothing obvious is missing. Check each point has evidence you could name.",
  gapsFull: `A plan can list up to ${PLAN_LIMITS.gaps} gaps. Tick off or remove some first.`,
  // WP-137 (A-016)
  notInLayout: 'That section is not in this plan. Add it first.',
  cantAdd: 'That section is already in the plan, or is not one you can add.',
  cantRemove: "Other notes can't be removed.",
  otherNotesFull: `Other notes would be over ${LAYOUT_LIMITS.otherNotes.toLocaleString('en-GB')} characters. Tidy them first, then remove the section.`,
  notInNotebook: 'That notebook entry is no longer there.',
  // WP-145 (A-021)
  chooseSection: 'Choose a section for this thought first.',
  alreadyKept: 'That thought is already in your plan.',
  notKept: 'That thought is not in your plan yet.',
  thoughtsFull: `A plan can hold up to ${PLAN_LIMITS.thoughts} gathered thoughts. Remove some first.`,
  alreadyAdded: 'That is already in your plan.',
  boxFull: (label) => `“${label}” is too full to add that. Tidy it first, or choose another section.`,
});

// The tutor's job when he asks "What's missing?": questions about what to find out, nothing else.
export const GAPS_INSTRUCTION = [
  "Read the student's plan in <learner_draft> and the task. List up to three gaps that need more research",
  'or thought, each as one short question about what they still need to find out or decide (for example',
  '"What evidence shows how far the defences have worked?"). Never answer the questions, never suggest',
  'content, arguments, examples or a judgement, and never write sentences they could put in their plan.',
  'If nothing important is missing, give no gaps.',
].join('\n');
export const GAPS_CONTRACT = 'Reply with JSON only: {"gaps": ["question", "…"]}';

export const planPath = (taskId) => `tasks/${taskId}/plan.json`;
const links = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined));

export async function readPlan(store, taskId) {
  if (!recordId(taskId, 'taskId')) return null;
  const plan = await store.read(planPath(taskId));
  return plan && !plan.deletedAt ? foldThoughts(plan) : null;
}

const ROUTE_TAGS = Object.freeze({ research: 'research chat', plan: 'planning chat', review: 'review chat' });

/** "[research chat, 30 Nov]": where a kept thought came from, in UK time (A-022 §1). */
export function sourceTag(source) {
  const at = new Date(source?.at ?? '');
  const day = Number.isNaN(at.getTime()) ? '' : new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short' }).format(at);
  return `[${[ROUTE_TAGS[source?.route] ?? 'chat', day].filter(Boolean).join(', ')}]`;
}

/**
 * A-022 §1: his words go into the box: added at the end of the section's text, on a new line, with
 * their source tag. Returns the new sections, or null if the box would go over its limit.
 */
export function addToBox(sections, key, text, source) {
  const line = `${text} ${sourceTag(source)}`;
  const before = sections?.[key]?.value ?? '';
  const value = before ? `${before}\n${line}` : line;
  if (value.length > sectionMax(key)) return null;
  return { ...(sections ?? {}), [key]: { value, author: 'learner' } };
}

/**
 * A-022 §1: thoughts kept under a box before WP-145b move into the box (worked out on each read, and
 * saved with the plan's next change). One that would overfill its box stays where it was.
 */
export function foldThoughts(plan) {
  if (!Array.isArray(plan?.thoughts) || !plan.thoughts.length) return plan;
  const layout = resolveLayout(plan);
  let sections = plan.sections ?? {};
  const left = [];
  const used = [];
  for (const t of plan.thoughts) {
    const next = t.text?.value ? addToBox(sections, sectionIn(t.section, layout), t.text.value, t.source) : null;
    if (next) { sections = next; used.push(t.turnId); } else left.push(t);
  }
  return { ...plan, sections, thoughts: left, leftOut: [...new Set([...(plan.leftOut ?? []), ...used])].slice(-PLAN_LIMITS.leftOut) };
}

async function requireTask(store, taskId) {
  const id = recordId(taskId, 'taskId', { required: true });
  const task = await readTask(store, id);
  if (!task || task.deletedAt) throw notFound('Task');
  return task;
}

// WP-137: a new plan starts with the task's default layout (the tutor's choice replaces it, see fitLayout)
function emptyPlan(task, now, layout = null) {
  return newRecord('plan', {
    taskId: task.id,
    sections: {},
    layout: layout ?? resolveLayout(null, task),
    layoutFor: layoutFingerprint(task),
    layoutBy: layout ? 'tutor' : 'default',
    pinned: [],
    gaps: [],
    sharedWithParent: null,
  }, { createdBy: 'learner', now });
}

const sectionMax = (key) => (key === 'otherNotes' ? LAYOUT_LIMITS.otherNotes : PLAN_LIMITS.section);

/**
 * Sections that leave the layout keep his words: their text is added to Other notes, under its label.
 * Returns the new sections, or throws when Other notes would be too long.
 */
function keepRemovedText(sections, layout) {
  const out = { ...sections };
  const moved = [];
  for (const [key, value] of Object.entries(sections)) {
    if (key === 'otherNotes' || layout.includes(key) || !value?.value) continue;
    moved.push(`${sectionInfo(key)?.label ?? key}: ${value.value}`);
    delete out[key];
  }
  if (moved.length) {
    const text = [out.otherNotes?.value ?? '', ...moved].filter(Boolean).join('\n\n');
    if (text.length > LAYOUT_LIMITS.otherNotes) throw bad(PLAN_MESSAGES.otherNotesFull);
    out.otherNotes = { value: text, author: 'learner' };
  }
  return out;
}

/**
 * The plan for the screen: its layout (label, hint and limit for each section), his words in each,
 * the sections he can add, whether the layout could be fitted to the task again, pinned entries and gaps.
 */
export async function planView(store, plan, taskId, task = null) {
  const p = plan ?? { taskId, sections: {}, pinned: [], gaps: [] };
  const layout = resolveLayout(plan, task);
  const pinned = [];
  for (const id of p.pinned ?? []) {
    const entry = await readEntry(store, id);
    if (entry) pinned.push({ id: entry.id, type: entry.type, title: entry.title ?? null, author: entry.text?.author ?? null, citation: entry.citation ?? null });
  }
  return {
    id: p.id ?? null,
    taskId: p.taskId ?? taskId,
    sections: Object.fromEntries(layout.map((k) => [k, p.sections?.[k]?.value ?? ''])),
    // WP-145 (A-021): his kept thoughts under each section, the tutor's proposals waiting for him, and
    // the tutor's comment for each section; a section that has left the layout shows under Other notes
    thoughts: Object.fromEntries(layout.map((k) => [k, (p.thoughts ?? []).filter((t) => sectionIn(t.section, layout) === k).map(thoughtView)])),
    proposals: (p.proposals ?? []).map((t) => ({ ...thoughtView(t), section: t.section ? sectionIn(t.section, layout) : null })),
    comments: Object.fromEntries(layout.filter((k) => p.comments?.[k]?.value).map((k) => [k, p.comments[k].value])),
    layout: layout.map((k) => { const { group, ...info } = sectionInfo(k); return { ...info, max: sectionMax(k) }; }),
    // WP-138: grouped under headings in the Add a section list
    canAdd: addable(layout).map(({ key, label, group }) => ({ key, label, group })),
    // no saved plan yet: the tutor can choose; older plans and changed task details can be fitted again
    layoutChosen: Boolean(plan && Array.isArray(plan.layout) && plan.layout.length),
    canRefit: Boolean(plan && (!Array.isArray(plan.layout) || (task && plan.layoutFor !== layoutFingerprint(task)))),
    pinned,
    gaps: (p.gaps ?? []).map((g) => ({ id: g.id, text: g.text?.value ?? '', author: g.text?.author ?? null, done: g.done === true })),
    updatedAt: p.updatedAt ?? null,
  };
}

function sectionIn(key, layout) { return layout.includes(key) ? key : 'otherNotes'; }
// A-022 §3: a fixed development label, and the later suggestion this one is an earlier version of
const thoughtView = (t) => ({ id: t.id, text: t.text?.value ?? '', source: t.source ?? null, cut: t.cut === true, level: t.level ?? null, earlierOf: t.earlierOf ?? null });

/**
 * WP-145 (A-021 §1; A-022 §1): keep a proposed thought (its words go into the box: the proposal's
 * section, or the one he chooses), move a proposal to another section, leave a proposal out, or remove
 * a thought kept under a box before WP-145b that didn't fit into it. Kept, left-out and removed messages
 * are never proposed again. Returns the changes for the plan.
 */
export function applyThought(current, body, layout, { now = new Date() } = {}) {
  plainObject(body, 'thought');
  onlyKeys(body, ['id', 'action', 'section'], 'thought');
  const id = recordId(body.id, 'thought id', { required: true });
  if (!THOUGHT_ACTIONS.includes(body.action)) throw bad(`thought action must be one of: ${THOUGHT_ACTIONS.join(', ')}`);
  const section = body.section === undefined || body.section === null || body.section === '' ? null : body.section;
  if (section !== null && !layout.includes(section)) throw bad(PLAN_MESSAGES.notInLayout);
  const proposals = current.proposals ?? [];
  const thoughts = current.thoughts ?? [];
  const leftOut = current.leftOut ?? [];
  const proposal = proposals.find((t) => t.id === id);
  const kept = thoughts.find((t) => t.id === id);
  if (!proposal && !kept) throw notFound('Thought');
  const without = (list) => list.filter((t) => t.id !== id);
  const leave = (t) => [...new Set([...leftOut, t.turnId])].slice(-PLAN_LIMITS.leftOut);
  if (body.action === 'keep') {
    if (!proposal) throw new DomainError(409, PLAN_MESSAGES.alreadyKept);
    const where = section ?? proposal.section;
    if (!where) throw bad(PLAN_MESSAGES.chooseSection);
    const sections = addToBox(current.sections, where, proposal.text?.value ?? '', proposal.source);
    if (!sections) throw bad(PLAN_MESSAGES.boxFull(sectionInfo(where)?.label ?? where));
    // an earlier version of this point stays on offer, no longer under it
    const rest = without(proposals).map((t) => (t.earlierOf === id ? { ...t, earlierOf: null } : t));
    return { sections, proposals: rest, leftOut: leave(proposal), keptInto: where };
  }
  if (body.action === 'move') {
    if (!proposal) throw new DomainError(409, PLAN_MESSAGES.alreadyKept);
    return { proposals: proposals.map((t) => (t.id === id ? updateRecord(t, { section }, { now }) : t)) };
  }
  if (body.action === 'leave') {
    if (!proposal) throw new DomainError(409, PLAN_MESSAGES.alreadyKept);
    return { proposals: without(proposals).map((t) => (t.earlierOf === id ? { ...t, earlierOf: null } : t)), leftOut: leave(proposal) };
  }
  if (!kept) throw new DomainError(409, PLAN_MESSAGES.notKept);
  return { thoughts: without(thoughts), leftOut: leave(kept) };
}

const squash = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

/**
 * WP-147 (A-022 §5): the tutor's "Add to [section]" offers, kept only when the words are his own, word
 * for word (spaces aside) from his latest message, at least three words, in a section of the plan
 * (not Other notes). At most three, no repeats. Returns [{ section, text }].
 */
export function checkPlanAdds(raw, message, layout) {
  const said = squash(message);
  const out = [];
  for (const a of Array.isArray(raw) ? raw : []) {
    const text = squash(a?.excerpt ?? a?.text);
    const section = typeof a?.section === 'string' ? a.section : '';
    if (!layout.includes(section) || section === 'otherNotes') continue;
    if ((text.match(/\S+/g) ?? []).length < 3 || !said.includes(text)) continue;
    if (out.some((x) => x.section === section && x.text === text)) continue;
    out.push({ section, text });
    if (out.length >= 3) break;
  }
  return out;
}

/** His main point is his thesis: one thesis anchor on the task, kept in step with it (§23.6). */
async function syncThesis(store, taskId, mainPoint, { now }) {
  const task = await readTask(store, taskId);
  const thesis = (task?.anchors ?? []).find((a) => a.type === 'thesis' && a.text?.author === 'learner');
  const text = mainPoint ? clip(mainPoint, TASK_LIMITS.anchorText) : '';
  if (!text) {
    if (thesis) await removeAnchor(store, taskId, thesis.id, { now });
    return;
  }
  if (!thesis) await addAnchor(store, taskId, { type: 'thesis', text: { value: text, author: 'learner' } }, { now });
  else if (thesis.text?.value !== text) await updateAnchor(store, taskId, thesis.id, { text: { value: text, author: 'learner' } }, { now });
}

/**
 * Changes his plan. body: any of
 *   sections: { mainPoint?, evidence?, otherView?, answersQuestion?, judgement? } (his words; '' clears);
 *   pin: { entryId, pinned } (a notebook entry as a reference);
 *   addGap: text (a gap he noted); gap: { id, done?, remove? }.
 */
export async function updatePlan(store, taskId, body, { now = new Date() } = {}) {
  plainObject(body, 'plan');
  onlyKeys(body, ['sections', 'pin', 'addGap', 'gap', 'addSection', 'removeSection', 'thought', 'addFromChat'], 'plan');
  const task = await requireTask(store, taskId);
  let mainPointChanged = false;
  const result = await withTaskLock(`plan:${task.id}`, async () => {
    const current = (await readPlan(store, task.id)) ?? emptyPlan(task, now);
    const changes = {};
    let layout = resolveLayout(current, task);
    // WP-137 (A-016 §3): he can add a section from the library, or remove one (its words go to Other notes)
    if (body.addSection !== undefined) {
      const key = typeof body.addSection === 'string' ? body.addSection : '';
      if (!addable(layout).some((x) => x.key === key)) throw bad(PLAN_MESSAGES.cantAdd);
      layout = cleanLayout([...layout.filter((k) => k !== 'otherNotes'), key]);
      changes.layout = layout;
    }
    if (body.removeSection !== undefined) {
      const key = typeof body.removeSection === 'string' ? body.removeSection : '';
      if (key === 'otherNotes') throw bad(PLAN_MESSAGES.cantRemove);
      if (!layout.includes(key)) throw bad(PLAN_MESSAGES.notInLayout);
      layout = layout.filter((k) => k !== key);
      changes.layout = layout;
      changes.sections = keepRemovedText(current.sections ?? {}, layout);
      mainPointChanged = key === 'mainPoint' && Boolean(current.sections?.mainPoint?.value);
    }
    if (body.sections !== undefined) {
      plainObject(body.sections, 'sections');
      const sections = { ...(changes.sections ?? current.sections ?? {}) };
      for (const key of Object.keys(body.sections)) {
        if (!layout.includes(key)) throw bad(PLAN_MESSAGES.notInLayout);
        const value = body.sections[key];
        sections[key] = value === '' || value === null ? null
          : textField(value, key, { max: sectionMax(key), authors: ['learner'], defaultAuthor: 'learner' });
      }
      mainPointChanged = mainPointChanged || (sections.mainPoint?.value ?? '') !== (current.sections?.mainPoint?.value ?? '');
      changes.sections = sections;
    }
    if (body.pin !== undefined) {
      plainObject(body.pin, 'pin');
      onlyKeys(body.pin, ['entryId', 'pinned'], 'pin');
      const entryId = recordId(body.pin.entryId, 'entryId', { required: true });
      const pinned = flag(body.pin.pinned, 'pinned', true);
      if (pinned && !(await readEntry(store, entryId))) throw new DomainError(404, PLAN_MESSAGES.notInNotebook);
      const was = current.pinned ?? [];
      changes.pinned = pinned ? [...new Set([...was, entryId])].slice(-PLAN_LIMITS.pins) : was.filter((id) => id !== entryId);
    }
    if (body.addGap !== undefined) {
      const text = textField(body.addGap, 'addGap', { max: PLAN_LIMITS.gapText, authors: ['learner'], defaultAuthor: 'learner', required: true });
      const gaps = current.gaps ?? [];
      if (gaps.length >= PLAN_LIMITS.gaps) throw bad(PLAN_MESSAGES.gapsFull);
      changes.gaps = [...gaps, newRecord('gap', { text, done: false }, { createdBy: 'learner', now })];
    }
    if (body.gap !== undefined) {
      plainObject(body.gap, 'gap');
      onlyKeys(body.gap, ['id', 'done', 'remove'], 'gap');
      const id = recordId(body.gap.id, 'gap id', { required: true });
      const gaps = changes.gaps ?? current.gaps ?? [];
      if (!gaps.some((g) => g.id === id)) throw notFound('Gap');
      changes.gaps = flag(body.gap.remove, 'remove', false)
        ? gaps.filter((g) => g.id !== id)
        : gaps.map((g) => (g.id === id ? updateRecord(g, { done: flag(body.gap.done, 'done', g.done === true) }, { now }) : g));
    }
    // WP-147 (A-022 §5): he taps "Add to [section]" under a planning reply: his words from that message go into the box
    if (body.addFromChat !== undefined) {
      plainObject(body.addFromChat, 'addFromChat');
      onlyKeys(body.addFromChat, ['turnId', 'index'], 'addFromChat');
      const turnId = recordId(body.addFromChat.turnId, 'turnId', { required: true });
      const index = Number.isInteger(body.addFromChat.index) ? body.addFromChat.index : -1;
      const turn = await store.read(aiTurnPath(turnId));
      const offer = turn && turn.taskId === task.id && turn.feature === 'plan' && Array.isArray(turn.planAdds) ? turn.planAdds[index] : null;
      if (!offer?.text?.value) throw notFound('That suggestion');
      if (offer.added === true) throw new DomainError(409, PLAN_MESSAGES.alreadyAdded);
      const where = sectionIn(offer.section, layout);
      const sections = addToBox(changes.sections ?? current.sections, where, offer.text.value, { route: 'plan', at: turn.createdAt });
      if (!sections) throw bad(PLAN_MESSAGES.boxFull(sectionInfo(where)?.label ?? where));
      changes.sections = sections;
      changes.leftOut = [...new Set([...(current.leftOut ?? []), turn.id])].slice(-PLAN_LIMITS.leftOut);
      if (where === 'mainPoint') mainPointChanged = true;
      await store.put(aiTurnPath(turn.id), { ...turn, planAdds: turn.planAdds.map((a, i) => (i === index ? { ...a, added: true } : a)) });
    }
    if (body.thought !== undefined) {
      const { keptInto, ...thoughtChanges } = applyThought({ ...current, sections: changes.sections ?? current.sections }, body.thought, layout, { now });
      Object.assign(changes, thoughtChanges);
      if (keptInto === 'mainPoint') mainPointChanged = true;
    }
    const next = updateRecord(current, changes, { now });
    await store.put(planPath(task.id), next);
    await store.logEvent('plan.updated', {
      createdBy: 'learner',
      links: { taskId: task.id },
      payload: {
        sections: resolveLayout(next, task).filter((k) => next.sections?.[k]).length,
        pinned: (next.pinned ?? []).length,
        gaps: (next.gaps ?? []).length,
        thoughts: (next.thoughts ?? []).length,
        ...(body.thought ? { thought: body.thought.action } : {}),
        ...(body.addFromChat ? { fromChat: true } : {}),
      },
    });
    return next;
  });
  if (mainPointChanged) await syncThesis(store, task.id, result.sections?.mainPoint?.value ?? '', { now });
  return planView(store, result, task.id, task);
}

/**
 * WP-137 (A-016 §2–§3): the tutor fits the plan's sections to the task. With no plan yet it chooses
 * (or the default rule does); refresh fits an existing plan again (an older five-section plan, or
 * after the task details changed). His words are always kept: text in sections that leave the
 * layout moves to Other notes. Returns the plan view.
 */
export async function fitLayout(store, taskId, ctx = {}, { refresh = false } = {}) {
  const task = await requireTask(store, taskId);
  const now = ctx.now ?? new Date();
  const before = await readPlan(store, task.id);
  if (before && !refresh) return planView(store, before, task.id, task);
  const chosen = await chooseLayout(task, ctx);
  if (chosen.model) {
    await saveAiTurn(store, { feature: LAYOUT_FEATURE, role: 'light', model: chosen.model, taskId: task.id, latencyMs: chosen.ms ?? 0, success: chosen.by === 'tutor' }, { now });
  }
  let mainPointGone = false;
  const result = await withTaskLock(`plan:${task.id}`, async () => {
    const current = await readPlan(store, task.id);
    if (current && !refresh) return current;
    const next = current
      ? updateRecord(current, {
        layout: chosen.layout,
        layoutFor: layoutFingerprint(task),
        layoutBy: chosen.by,
        sections: keepRemovedText(current.sections ?? {}, chosen.layout),
      }, { now })
      : emptyPlan(task, now, chosen.by === 'tutor' ? chosen.layout : null);
    mainPointGone = Boolean(current?.sections?.mainPoint?.value) && !chosen.layout.includes('mainPoint');
    await store.put(planPath(task.id), next);
    await store.logEvent('plan.layout', { createdBy: 'learner', links: { taskId: task.id }, payload: { by: chosen.by, sections: next.layout.length } });
    return next;
  });
  if (mainPointGone) await syncThesis(store, task.id, '', { now });
  ctx.log?.log?.(`[plan] layout: ${chosen.by}, ${result.layout?.length ?? 0} sections`);
  return planView(store, result, task.id, task);
}

/**
 * His first attempt in Plan my answer is his main point in one sentence (§21.1): it starts the plan
 * when the plan has no main point yet. Never overwrites what he has written in the plan.
 */
export async function mainPointFromAttempt(store, taskId, text, { now = new Date() } = {}) {
  if (!taskId || typeof text !== 'string' || !text.trim()) return false;
  const plan = await readPlan(store, taskId);
  if (plan?.sections?.mainPoint?.value) return false;
  await updatePlan(store, taskId, { sections: { mainPoint: clip(text.trim(), PLAN_LIMITS.section) } }, { now });
  return true;
}

/** The plan as text for the tutor, his words only, in his section order. */
export function planText(plan) {
  if (!plan) return '';
  return resolveLayout(plan)
    .map((k) => (plan.sections?.[k]?.value ? `${sectionInfo(k)?.label ?? k}\n${plan.sections[k].value}` : ''))
    .filter(Boolean).join('\n\n');
}

/**
 * WP-136 (A-015 §2): his plan as the planning tutor reads it: each section he has written, which are
 * still empty, and his open gaps. Only his own words (and the gaps' questions). '' when there is no plan.
 */
export function planForTutor(plan) {
  if (!plan) return '';
  // WP-145 (A-021 §4): his kept thoughts, word for word from his chats, under their section
  const layout = resolveLayout(plan);
  const thoughtsIn = (k) => (plan.thoughts ?? []).filter((t) => sectionIn(t.section, layout) === k && t.text?.value).map((t) => `- ${t.text.value}`);
  const written = layout.map((k) => {
    const text = plan.sections?.[k]?.value ?? '';
    const gathered = thoughtsIn(k);
    if (!text && !gathered.length) return '';
    return [`${sectionInfo(k)?.label ?? k}`, text, gathered.length ? `Gathered from their chats:\n${gathered.join('\n')}` : ''].filter(Boolean).join('\n');
  }).filter(Boolean).join('\n\n');
  const empty = layout.filter((k) => k !== 'otherNotes' && !plan.sections?.[k]?.value && !thoughtsIn(k).length).map((k) => sectionInfo(k)?.label ?? k);
  const gaps = (plan.gaps ?? []).filter((g) => g && g.done !== true && g.text?.value).map((g) => `- ${g.text.value}`);
  return [
    written,
    empty.length ? `Not written yet: ${empty.join(' / ')}` : '',
    gaps.length ? `Gaps to look into:\n${gaps.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

/** { gaps: [string] } from the tutor's reply, or null. Short questions only. */
export function parseGaps(text) {
  const raw = parseJsonReply(text);
  if (!raw || !Array.isArray(raw.gaps)) return null;
  return raw.gaps
    .filter((g) => typeof g === 'string' && g.trim())
    .map((g) => g.replace(/\s+/g, ' ').trim().slice(0, PLAN_LIMITS.gapText))
    .slice(0, PLAN_LIMITS.aiGaps);
}

/**
 * "What's missing?": the tutor reads his plan and the task, and lists up to three gaps as questions.
 * The questions pass the live check before they are saved (§23.5); if they fail twice, none are.
 * Returns { outcome: saved|none|too-close, message?, plan }.
 */
export async function findGaps(store, taskId, ctx = {}) {
  const task = await requireTask(store, taskId);
  const plan = await readPlan(store, task.id);
  const written = planText(plan);
  if (!written) throw new DomainError(409, PLAN_MESSAGES.needPlan);
  const handle = ctx.getAi?.() ?? null;
  if (!handle?.ai || !handle.models?.conversation) throw new DomainError(503, PLAN_MESSAGES.notReady);
  const log = ctx.log ?? console;
  const now = ctx.now ?? new Date();
  const settings = await loadProfileSettings({ storageDir: store.dir });
  const taskPart = { question: task.questionText?.value ?? '', anchors: (task.anchors ?? []).map((a) => ({ kind: a.type, text: a.text?.value ?? '' })) };
  const ask = async (extra = '') => {
    const took = ctx.aiCeiling ? ctx.aiCeiling.take() : { ok: true };
    if (!took.ok) throw new DomainError(429, took.message || PLAN_MESSAGES.failed);
    const { system, prompt } = await buildRequest({
      route: 'plan', settings, task: taskPart, draft: written,
      instruction: [GAPS_INSTRUCTION, extra].filter(Boolean).join('\n'), contract: GAPS_CONTRACT,
    });
    let reply;
    try {
      reply = await handle.ai.ask({ model: handle.models.conversation, system, prompt, timeoutMs: GAPS_TIMEOUT_MS });
    } catch (err) {
      log.error(`[plan] gaps call failed: ${errorSummary(err)}`);
      throw new DomainError(502, PLAN_MESSAGES.failed);
    }
    const gaps = parseGaps(reply.text);
    if (!gaps) throw new DomainError(502, PLAN_MESSAGES.failed);
    return { gaps, model: reply.model ?? handle.models.conversation, ms: reply.ms ?? 0 };
  };
  const first = await ask();
  let chosen = first;
  let checkResult = null;
  const checks = [];
  if (first.gaps.length) {
    let second = null;
    const checked = await liveCheck({
      answer: { reply: first.gaps.join('\n'), taskSpecific: true, model: first.model, ms: first.ms },
      route: 'plan',
      check: (reply) => askChecker({ ai: handle.ai, model: handle.models?.checker, task: taskPart, reply, writing: written, ceiling: ctx.aiCeiling, log }),
      regenerate: async () => {
        second = await ask('Important: an earlier list went too far. Ask only what they need to find out; give no content at all.');
        return { reply: second.gaps.join('\n'), taskSpecific: true, model: second.model, ms: second.ms };
      },
      log,
    });
    checkResult = checked.checkResult;
    checks.push(...checked.checks);
    if (checkResult === 'regenerated') chosen = second;
  }
  await saveAiTurn(store, {
    feature: GAPS_FEATURE, role: 'conversation', model: chosen.model, taskId: task.id, latencyMs: first.ms + (chosen === first ? 0 : chosen.ms),
    success: true, checkResult,
  }, { now });
  for (const c of checks) {
    if (c.model) await saveAiTurn(store, { feature: CHECK_FEATURE, role: 'checker', model: c.model, taskId: task.id, latencyMs: c.ms, success: c.leak !== null }, { now });
  }
  log.log(`[plan] gaps: ${checkResult === 'fallback' ? 'too close' : `${chosen.gaps.length} found`}`);
  if (checkResult === 'fallback') {
    await store.logEvent('plan.gaps', { createdBy: 'learner', links: { taskId: task.id }, payload: { outcome: 'too-close', count: 0 } });
    return { outcome: 'too-close', message: PLAN_MESSAGES.tooClose, plan: await planView(store, plan, task.id, task) };
  }
  if (!chosen.gaps.length) {
    await store.logEvent('plan.gaps', { createdBy: 'learner', links: { taskId: task.id }, payload: { outcome: 'none', count: 0 } });
    return { outcome: 'none', message: PLAN_MESSAGES.noGaps, plan: await planView(store, plan, task.id, task) };
  }
  const saved = await withTaskLock(`plan:${task.id}`, async () => {
    const current = (await readPlan(store, task.id)) ?? emptyPlan(task, now);
    // the AI's earlier open questions are replaced; his own gaps and ticked ones stay
    const kept = (current.gaps ?? []).filter((g) => g.text?.author !== 'ai' || g.done === true);
    const room = Math.max(0, PLAN_LIMITS.gaps - kept.length);
    const added = chosen.gaps.slice(0, room).map((g) => newRecord('gap', { text: { value: g, author: 'ai' }, done: false }, { createdBy: 'ai', now }));
    const next = updateRecord(current, { gaps: [...kept, ...added] }, { now });
    await store.put(planPath(task.id), next);
    return next;
  });
  await store.logEvent('plan.gaps', { createdBy: 'learner', links: links({ taskId: task.id }), payload: { outcome: 'saved', count: chosen.gaps.length } });
  return { outcome: 'saved', message: null, plan: await planView(store, saved, task.id, task) };
}

