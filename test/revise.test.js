// WP-150 (A-027): Revise this topic. The revise route: its own skill (Review the topic, blurt first),
// the Learn knowledge checks and the open-task rule, revision resources, never suggested from a message,
// and chats labelled Revise. Real public examples only (plate tectonics: hazard profiles).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { LEARN_INSTRUCTION, MODEL_ANSWER_NO } from '../server/domain/knowledge.js';
import { ROUTES } from '../server/ai/prompt.js';
import { needsCheck, FALLBACK_REPLIES } from '../server/ai/check.js';
import { webInstruction, REVISE_WEB_INSTRUCTION, WEB_ROUTES } from '../server/ai/sources.js';
import { BOOK_ROUTES } from '../server/domain/books.js';
import { chatName } from '../server/domain/menu.js';
import { MENU_TEXT } from '../web/shared/menu.js';
import { HELP_LABELS } from '../web/chat-app.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const QUESTION = { prompt: 'Name two factors that make up a hazard profile.', type: 'recall', marks: 2, markingPoints: ['Any two of magnitude, speed of onset, duration, areal extent, frequency, spatial predictability'], ao: 'AO1', number: 1, of: 3 };
const curriculum = {
  qualifications: new Map([['demo-geo', { id: 'demo-geo', title: 'Geography', units: [], topics: [], aos: [], commandWords: [] }]]),
  topics: new Map([['demo-geo-1-5', { id: 'demo-geo-1-5', qualId: 'demo-geo', unitId: null, title: 'Tectonic hazard profiles', record: { id: 'demo-geo-1-5', title: 'Tectonic hazard profiles' } }]]),
};

async function setup({ route = 'revise', verdicts = [false], suggest = 'revise' } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp150-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const seen = [];
  const checks = [];
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: ({ system, prompt }) => {
        seen.push({ system, prompt });
        return JSON.stringify({ reply: 'You got magnitude and speed of onset. **Missed:** areal extent and spatial predictability. First question:', replyType: 'explanation', taskSpecific: false, sources: [], wellbeingLevel: 0, question: QUESTION });
      },
      [MODELS.light]: () => JSON.stringify({ route: suggest, wellbeingLevel: 0 }),
      [MODELS.checker]: () => { const v = verdicts[Math.min(checks.length, verdicts.length - 1)]; checks.push(v); return JSON.stringify({ leak: v, reason: 'invented' }); },
    },
  });
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => curriculum,
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const conv = (await call('POST', '/api/conversations', { route, topicId: 'demo-geo-1-5' })).body.conversation;
  const say = (body) => call('POST', `/api/conversations/${conv.id}/messages`, body);
  const files = async (folder) => {
    const out = [];
    const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) { const p = path.join(d, e.name); if (e.isDirectory()) await walk(p); else out.push(JSON.parse(await readFile(p, 'utf8'))); } };
    await walk(path.join(dir, folder));
    return out;
  };
  return { store, call, conv, say, seen, checks, files, done: () => rm(dir, { recursive: true, force: true }) };
}

test('revise is a route of its own: its skill, the Learn knowledge checks, his blurt saved, the question saved', async () => {
  assert.ok(ROUTES.includes('revise'));
  const s = await setup();
  try {
    assert.equal(s.conv.route, 'revise');
    const r = await s.say({ text: "Help me revise Tectonic hazard profiles. Here's what I remember:\n\nMagnitude, speed of onset." });
    assert.equal(r.status, 201);
    assert.match(s.seen[0].system, /Route skill: Revise this topic/);
    assert.ok(s.seen[0].prompt.includes(LEARN_INSTRUCTION), 'question cards, as in Learn');
    assert.equal(r.body.turn.question.prompt, QUESTION.prompt);
    const [q] = await s.files('questions');
    assert.equal(q.topicId, 'demo-geo-1-5');
    const turns = (await s.files('ai-turns')).filter((t) => t.role === 'conversation');
    assert.equal(turns[0].feature, 'revise');
    assert.match(turns[0].learnerText.value, /Magnitude, speed of onset/, 'his blurt is kept like any message (D1)');
    assert.equal(s.checks.length, 0, 'no open task: not checked');
    const a = await s.say({ text: 'Magnitude and areal extent', answerTo: q.id, confidence: 'fairly-sure' });
    assert.equal(a.status, 201);
    assert.equal((await s.files('answers'))[0].confidence, 'fairly-sure');
  } finally { await s.done(); }
});

test('revise on a topic with an open task: the tutor is told, the reply is checked, no model answer', async () => {
  const s = await setup();
  try {
    await s.call('POST', '/api/tasks', { title: 'Hazard profiles essay', questionText: 'Compare the hazard profiles of the 2010 Haiti and Chile earthquakes.', topicIds: ['demo-geo-1-5'] });
    const q = (await s.say({ text: 'Help me revise Tectonic hazard profiles: give me an overview.' })).body.turn.question;
    assert.match(s.seen.at(-1).prompt, /Compare the hazard profiles of the 2010 Haiti and Chile earthquakes/);
    assert.equal(s.checks.length, 1);
    await s.say({ text: 'magnitude', answerTo: q.id, confidence: 'unsure' });
    assert.ok(s.seen.at(-1).prompt.includes(MODEL_ANSWER_NO));
  } finally { await s.done(); }
  assert.equal(needsCheck({ route: 'revise', taskId: 't_1' }), true);
  assert.equal(needsCheck({ route: 'revise' }), false);
  assert.match(FALLBACK_REPLIES.revise, /held it back\. Here's a next step instead:/);
});

test('revision resources: books and preferred sites first, then revision notes, self-test tools and exam practice', () => {
  assert.ok(WEB_ROUTES.includes('revise') && BOOK_ROUTES.includes('revise'));
  const w = webInstruction({ route: 'revise', preferred: ['www.bbc.co.uk'] });
  assert.ok(w.startsWith(REVISE_WEB_INSTRUCTION));
  assert.match(w, /self-marking quiz, flashcards or a question bank/);
  assert.match(w, /past-paper questions on the topic, with mark schemes/);
  assert.match(w, /Preferred sites for "Revise"[^\n]*bbc\.co\.uk/);
});

test('revise is never suggested from a message: only its button starts it', async () => {
  const s = await setup({ suggest: 'revise' });
  try {
    const r = await s.call('POST', '/api/route', { message: 'Can you help me revise plate boundaries?' });
    assert.equal(r.body.route, null);
    assert.ok(!r.body.options.includes('revise'));
  } finally { await s.done(); }
});

test('the revise skill: blurt first and mark what was missed, an exam-focused overview, full explanations, then a check', () => {
  const skill = read('skills/revise/SKILL.md');
  for (const re of [/^# Route skill: Revise this topic/m, /what they remember/, /\*\*Missed:\*\*/, /specification\s+covers/, /common mistakes/, /command words/,
    /full explanation\s+straight away/, /two or three questions,\s+\*\*one at a time\*\*/, /books first/, /past-paper questions with\s+mark schemes/,
    /never the task itself/, /at most one question/i]) assert.match(skill, re);
  assert.doesNotMatch(skill, /break/i, 'no break prompt (A-027 §11)');
});

test('chats are labelled Learn or Revise (C1); chat names on a task say revise', () => {
  assert.equal(HELP_LABELS.revise, 'Revise');
  assert.equal(HELP_LABELS.learn, 'Learn');
  assert.equal(MENU_TEXT.chipLearn, 'Learn and revise');
  assert.deepEqual(MENU_TEXT.routeWord, { learn: 'Learn', revise: 'Revise' });
  // WP-159: the menu names every chat's kind of help, Learn and Revise included
  assert.equal(MENU_TEXT.kindWord.revise, 'Revise');
  assert.match(read('web/side-menu.js'), /MENU_TEXT\.kindWord\[c\.route\] \?\? \(c\.taskId \? "" : MENU_TEXT\.noTask\)/);
  assert.equal(chatName({ route: 'revise' }, { title: 'Hazard profiles essay' }), 'Hazard profiles essay – revise');
});
