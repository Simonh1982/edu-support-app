// WP-117a (A-019): Review my work on the server. Draft versions, the review with its own safety check,
// feedback items, the paste check, review chats reading the latest draft, and PowerPoint files.
// Real public examples only (the Holderness coast; Shakespeare's Macbeth).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { FALLBACK_REPLIES } from '../server/ai/check.js';
import { REVIEW_CHECK_SYSTEM, REVIEW_STRICT_INSTRUCTION, pasteMatches, parseReview, feedbackPath, draftPath, reviewScale, reviewInstruction, findQuote, pinQuotes, reviewText, limitLine, wordNote, parseChallenge, CHALLENGE_YOUR_CALL, CHALLENGE_MESSAGES } from '../server/domain/drafts.js';
import { extractDocument, readPptx, PPTX_TYPE, DOCX_TYPE } from '../server/documents.js';
import { openZip } from '../server/zip.js';
import { buildSnapshot } from '../server/storage/snapshot.js';
import { INBOX_TYPES } from '../server/storage/inbox.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const DRAFT = 'Holderness is the fastest eroding coastline in Europe. At Mappleton two rock groynes were built in 1991 to protect the village and the road. '
  + 'The groynes trapped sand and the beach got wider. South of the groynes the cliffs eroded faster than before.';
const AI_TEXT = 'The Holderness coast is made of soft boulder clay, which is why the cliffs retreat by around two metres every year on average.';
const REVIEW = {
  strength: 'You use precise evidence: the date and the number of groynes at Mappleton.',
  improvements: [
    { title: 'Judge how far it worked', quote: 'the beach got wider', detail: '"the beach got wider" describes an effect; the question rewards a judgement on success.', action: 'Add a sentence saying how successful it was, and for whom.', ao: 'AO3' },
    { title: 'Weigh the costs', detail: 'Your last sentence notes faster erosion to the south but leaves it there.', action: 'Say whether that cost outweighs the benefit.', ao: null },
  ],
  illustration: 'On a different topic: "The congestion charge cut traffic, but mainly for those who could not afford to pay, so its success was uneven."',
  taskSpecific: true,
};

async function setup({ verdicts = [false], review = () => JSON.stringify(REVIEW) } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp117a-'));
  const logs = [];
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const reviews = [];
  const checks = [];
  const tutor = [];
  const ai = createMockAi({
    replies: {
      [MODELS.review]: ({ system, prompt }) => { reviews.push({ system, prompt }); return review(reviews.length, prompt); },
      [MODELS.conversation]: ({ prompt }) => { tutor.push(prompt); return JSON.stringify({ reply: AI_TEXT, replyType: 'feedback', taskSpecific: true, sources: [], wellbeingLevel: 0 }); },
      [MODELS.light]: () => JSON.stringify({ route: 'review', wellbeingLevel: 0 }),
      [MODELS.checker]: ({ system }) => { const v = verdicts[Math.min(checks.length, verdicts.length - 1)]; checks.push(system); return JSON.stringify({ leak: v, reason: 'invented' }); },
    },
  });
  const alerts = [];
  const call = (method, url, body) => handleApi({
    wellbeing: { alert: (level) => alerts.push(level) },
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => ({ qualifications: new Map(), topics: new Map() }),
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log: (m) => logs.push(m), error: () => {}, warn: () => {} },
  });
  const task = (await call('POST', '/api/tasks', { title: 'Holderness coast essay', questionText: 'Assess the success of coastal management along the Holderness coast.', workType: 'essay', marks: 20 })).body.task;
  return { dir, store, call, task, reviews, checks, tutor, logs, alerts, done: () => rm(dir, { recursive: true, force: true }) };
}

test('drafts are numbered versions of his own words; the list shows no text; events hold no text', async () => {
  const s = await setup();
  try {
    const one = await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: DRAFT });
    assert.equal(one.status, 201);
    assert.deepEqual([one.body.draft.version, one.body.draft.title, one.body.draft.wordCount, one.body.draft.reviewed], [1, 'Draft 1', 43, false]);
    const saved = await s.store.read(draftPath(s.task.id, one.body.draft.id));
    assert.deepEqual(saved.text, { value: DRAFT, author: 'learner' });
    for (const k of ['id', 'createdAt', 'updatedAt', 'createdBy', 'schemaVersion']) assert.ok(k in saved, k);
    const two = await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: `${DRAFT} Revised.` });
    assert.equal(two.body.draft.version, 2);
    const list = await s.call('GET', `/api/tasks/${s.task.id}/drafts`);
    assert.deepEqual(list.body.drafts.map((d) => d.version), [1, 2]);
    assert.ok(!JSON.stringify(list.body).includes('Mappleton'), 'no draft text in the list');
    assert.ok(!JSON.stringify(s.store.events).includes('Mappleton'), 'no text in events');
    assert.equal((await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: '  ' })).status, 400);
    assert.equal((await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: DRAFT, extra: 1 })).status, 400);
    assert.equal((await s.call('POST', '/api/tasks/t_missing1/drafts', { text: DRAFT })).status, 404);
  } finally { await s.done(); }
});

test('a draft from a file he sent: only once it is read, his words as written', async () => {
  const s = await setup();
  try {
    const up = (id, extra) => s.store.put(`uploads/${id}.json`, { id, ...extra });
    await up('up_reading001', { status: 'processing' });
    await up('up_done000001', { status: 'done', extractedText: { value: DRAFT, author: 'source' } });
    assert.equal((await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { uploadId: 'up_reading001' })).status, 409);
    assert.equal((await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { uploadId: 'up_nothere001' })).status, 404);
    const r = await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { uploadId: 'up_done000001' });
    assert.equal(r.status, 201);
    assert.equal(r.body.draft.sourceUpload, 'up_done000001');
    assert.equal((await s.store.read(draftPath(s.task.id, r.body.draft.id))).text.author, 'learner');
  } finally { await s.done(); }
});

test('the review: one Opus call with the question, his plan and draft; strength, up to three improvements, saved as feedback', async () => {
  const s = await setup();
  try {
    await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { sections: { mainPoint: 'Groynes helped Mappleton but moved the problem south' } });
    const d = (await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: DRAFT })).body.draft;
    const r = await s.call('POST', `/api/tasks/${s.task.id}/drafts/${d.id}/review`);
    assert.equal(r.status, 200);
    const f = r.body.feedback;
    assert.deepEqual(f.strengths, [REVIEW.strength]);
    assert.deepEqual(f.items.map((i) => i.quote), ['the beach got wider', null]);
    assert.deepEqual(f.items.map((i) => [i.priority, i.title, i.ao]), [[1, 'Judge how far it worked', 'AO3'], [2, 'Weigh the costs', null]]);
    assert.equal(f.title, 'Draft 1: Judge how far it worked');
    const { system, prompt } = s.reviews[0];
    assert.match(system, /# Route skill: Review my work/);
    assert.match(prompt, /<learner_draft>Holderness is the fastest/);
    assert.match(prompt, /<learner_plan>[\s\S]*Groynes helped Mappleton[\s\S]*<\/learner_plan>/);
    assert.match(prompt, /Never write or reword a sentence for their draft/);
    assert.match(prompt, /The draft is 43 words \(counted by the app/);
    assert.match(prompt, /Give one specific strength,\nthen up to 3 improvements/);
    assert.deepEqual(s.checks, [REVIEW_CHECK_SYSTEM]);
    const saved = await s.store.read(feedbackPath(s.task.id, f.id));
    assert.deepEqual([saved.createdBy, saved.items[0].detail.author, saved.items[0].quote.author, saved.checkResult, saved.outcome], ['ai', 'ai', 'learner', 'passed', 'reviewed']);
    const ev = s.store.events.find((e) => e.type === 'draft.reviewed');
    assert.deepEqual(ev.payload, { version: 1, words: 43, strengths: 1, items: 2, pinned: 1, pasteMatches: 0, checkResult: 'passed' });
    const list = (await s.call('GET', `/api/tasks/${s.task.id}/drafts`)).body;
    assert.deepEqual([list.drafts[0].reviewed, list.feedback[0].id], [true, f.id]);
    // the snapshot lists the feedback by title only, never its text or the draft's
    const snap = JSON.stringify(await buildSnapshot({ dir: s.dir }));
    assert.ok(snap.includes('Judge how far it worked'));
    assert.ok(!snap.includes('Mappleton') && !snap.includes('describes an effect'));
  } finally { await s.done(); }
});

test('WP-164: a revision is compared with the latest reviewed version: both drafts, verdicts, what changed, the limit by code', async () => {
  const revised = { ...REVIEW, improvements: [{ title: 'Use a second place', quote: 'Overall it was a partial success', detail: 'One place makes the judgement narrow.', action: 'Compare with Hornsea.', ao: 'AO2' }],
    since: { verdicts: [{ n: 1, verdict: 'addressed', why: 'You now judge how far it worked.' }, { n: 2, verdict: 'not-yet', why: 'The cost to the south is still left there.' }, { n: 2, verdict: 'partly', why: 'duplicate' }, { n: 9, verdict: 'partly', why: 'no such point' }],
      changes: 'You added a closing judgement, which takes it to 49 words.' } };
  const s = await setup({ review: (n) => JSON.stringify(n === 1 ? REVIEW : revised) });
  try {
    await s.call('PATCH', `/api/tasks/${s.task.id}`, { wordCount: 45 });
    const d1 = (await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: DRAFT })).body.draft;
    await s.call('POST', `/api/tasks/${s.task.id}/drafts/${d1.id}/review`);
    await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: `${DRAFT} Revised once.` }); // version 2: never reviewed
    const d3 = (await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: `${DRAFT} Overall it was a partial success.` })).body.draft;
    const f = (await s.call('POST', `/api/tasks/${s.task.id}/drafts/${d3.id}/review`)).body.feedback;
    const first = s.reviews[0].prompt;
    const p = s.reviews[1].prompt;
    assert.ok(!first.includes('This is version') && !first.includes('<learner_earlier_draft>'));
    assert.match(first, /The draft is 43 words[\s\S]*The task's word limit is 45, so it is 2 words under\./);
    assert.match(p, /<learner_earlier_draft>Holderness is the fastest[\s\S]*<\/learner_earlier_draft>/);
    assert.match(p, /This is version 3, a revision of version 1 \(given in <learner_earlier_draft>\)\.\nVersion 1 was 43 words/);
    assert.match(p, /1\. Judge how far it worked\n   Where: "the beach got wider"\n   "the beach got wider" describes[\s\S]*Try this: Add a sentence/);
    assert.match(p, /so it is 4 words over\./);
    assert.ok(!first.includes('this line about length'), 'within 10% under: no line');
    assert.match(p, /The app shows them this line about length: "You're 4 words over your limit of 45\. Tighten[\s\S]*what to tighten or cut/);
    assert.deepEqual(f.wordNote, { kind: 'over', text: "You're 4 words over your limit of 45. Tighten your writing so you don't lose marks: cut repetition and anything that doesn't answer the question." });
    assert.match(p, /Do not repeat any of these as a new improvement/);
    assert.match(p, /"since": \{"verdicts"/);
    assert.deepEqual(f.since.verdicts.map((v) => [v.n, v.itemId, v.title, v.verdict]), [[1, 'fi_1', 'Judge how far it worked', 'addressed'], [2, 'fi_2', 'Weigh the costs', 'not-yet']]);
    assert.deepEqual([f.since.fromVersion, f.since.fromWords, f.since.changes, f.wordCount, f.wordLimit], [1, 43, 'You added a closing judgement, which takes it to 49 words.', 49, 45]);
    const saved = await s.store.read(feedbackPath(s.task.id, f.id));
    assert.deepEqual([saved.since.verdicts[0].why.author, saved.since.changes.author], ['ai', 'ai']);
    const ev = s.store.events.filter((e) => e.type === 'draft.reviewed').at(-1);
    assert.deepEqual([ev.payload.compared, ev.payload.addressed, ev.payload.partly, ev.payload.notYet], [1, 1, 0, 1]);
    const list = (await s.call('GET', `/api/tasks/${s.task.id}/drafts`)).body;
    assert.deepEqual(list.drafts.map((d) => [d.version, d.wordLimit]), [[1, 45], [2, 45], [3, 45]]);
    const zip = openZip(Buffer.from((await s.call('GET', `/api/tasks/${s.task.id}/drafts/${d3.id}/download`)).body.file.base64, 'base64'));
    assert.match(zip.read('word/comments.xml').toString('utf8'), /Since draft 1[\s\S]*Judge how far it worked: Addressed\. You now judge[\s\S]*What changed: You added/);
    assert.ok(!JSON.stringify(s.store.events).includes('closing judgement'), 'events hold counts only');
  } finally { await s.done(); }
});

test('WP-164: a held-back or first review has no comparison; the verdicts are checked like the rest', async () => {
  assert.equal(parseReview(JSON.stringify({ ...REVIEW, since: { verdicts: [{ n: 1, verdict: 'addressed', why: 'x' }] } })).since, null, 'no earlier review, no verdicts');
  const p = parseReview(JSON.stringify({ ...REVIEW, since: { verdicts: [{ n: 1, verdict: 'done' }, { n: 2, verdict: 'partly' }], changes: '' } }), { earlier: 2 });
  assert.deepEqual(p.since, { verdicts: [{ n: 2, verdict: 'partly', why: '' }], changes: null });
  assert.match(reviewText(p), /Earlier point 2: partly/);
  assert.equal(limitLine(1180, 1000), "The task's word limit is 1,000, so it is 180 words over.");
  assert.equal(limitLine(1000, 1000), "The task's word limit is 1,000, so it is exactly at the limit.");
});

test('a review that fails its check is written again with stricter instructions; twice, the fixed reply is saved instead', async () => {
  const again = await setup({ verdicts: [true, false] });
  try {
    const d = (await again.call('POST', `/api/tasks/${again.task.id}/drafts`, { text: DRAFT })).body.draft;
    const r = await again.call('POST', `/api/tasks/${again.task.id}/drafts/${d.id}/review`);
    assert.equal(r.body.feedback.outcome, 'reviewed');
    assert.ok(again.reviews[1].prompt.includes(REVIEW_STRICT_INSTRUCTION));
  } finally { await again.done(); }
  const held = await setup({ verdicts: [true] });
  try {
    const d = (await held.call('POST', `/api/tasks/${held.task.id}/drafts`, { text: DRAFT })).body.draft;
    const f = (await held.call('POST', `/api/tasks/${held.task.id}/drafts/${d.id}/review`)).body.feedback;
    assert.deepEqual([f.outcome, f.items.length, f.strengths, f.message, f.title], ['held-back', 0, [], FALLBACK_REPLIES.review, 'Feedback on draft 1']);
    const saved = JSON.stringify(await held.store.read(feedbackPath(held.task.id, f.id)));
    assert.ok(!saved.includes('Judge how far'), 'the failed review is never saved');
  } finally { await held.done(); }
  for (const allowed of ['quote a few of the student', 'suggest an action', 'clearly different topic']) assert.ok(REVIEW_CHECK_SYSTEM.includes(allowed), allowed);
  for (const leak of ['writes a replacement sentence', 'rewords or reorders', 'about the task\'s own anchors']) assert.ok(REVIEW_CHECK_SYSTEM.includes(leak), leak);
});

test('a reply the review cannot use is a clear error, and the draft stays saved', async () => {
  const s = await setup({ review: () => 'not json' });
  try {
    const d = (await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: DRAFT })).body.draft;
    const r = await s.call('POST', `/api/tasks/${s.task.id}/drafts/${d.id}/review`);
    assert.equal(r.status, 502);
    assert.match(r.body.error, /Your draft is saved/);
    assert.equal((await s.call('GET', `/api/tasks/${s.task.id}/drafts`)).body.drafts.length, 1);
  } finally { await s.done(); }
  assert.equal(parseReview('{"strength":"x","improvements":[{"title":"a","detail":"b"},{"title":"c","detail":"d"},{"title":"e","detail":"f"},{"title":"g","detail":"h"}]}', { items: 3 }).items.length, 3);
  assert.equal(parseReview('{"improvements":[{"title":"no detail"}]}'), null);
});

test('the paste check: sentences close to AI text for the task are listed; his own words are not', async () => {
  assert.deepEqual(pasteMatches(DRAFT, [{ text: AI_TEXT, label: 'a tutor reply' }]), []);
  const copied = `${DRAFT} The Holderness coast is made of soft boulder clay, which is why the cliffs retreat by around two metres every year.`;
  const m = pasteMatches(copied, [{ text: AI_TEXT, label: 'a tutor reply' }]);
  assert.deepEqual(m, [{ excerpt: 'The Holderness coast is made of soft boulder…', from: 'a tutor reply' }]);
  assert.deepEqual(pasteMatches('Short one. Also short.', [{ text: 'Short one. Also short.', label: 'x' }]), [], 'short sentences are skipped');
  const s = await setup();
  try {
    const conv = (await s.call('POST', '/api/conversations', { route: 'research', taskId: s.task.id })).body.conversation;
    await s.call('POST', `/api/conversations/${conv.id}/messages`, { text: 'Why do the cliffs erode so fast?' });
    const d = (await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: copied })).body.draft;
    const f = (await s.call('POST', `/api/tasks/${s.task.id}/drafts/${d.id}/review`)).body.feedback;
    assert.equal(f.pasteMatches.length, 1);
    assert.equal(f.pasteMatches[0].from, 'a tutor reply');
  } finally { await s.done(); }
});

test('review chats answer straight away and read his latest draft and its feedback; the skill keeps the line', async () => {
  const s = await setup();
  try {
    const d = (await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: DRAFT })).body.draft;
    await s.call('POST', `/api/tasks/${s.task.id}/drafts/${d.id}/review`);
    const conv = (await s.call('POST', '/api/conversations', { route: 'review', taskId: s.task.id })).body.conversation;
    const r = await s.call('POST', `/api/conversations/${conv.id}/messages`, { text: 'What do you mean by judge how far it worked?' });
    assert.equal(r.body.turn.action, 'message', 'no attempt first: the draft is his go');
    assert.match(s.tutor.at(-1), /<learner_draft>Holderness is the fastest/);
    assert.match(s.tutor.at(-1), /The feedback the student was given on their latest draft[\s\S]*Judge how far it worked/);
  } finally { await s.done(); }
  const skill = read('skills/review/SKILL.md');
  for (const line of ['clearly different topic', 'Reword their sentences', 'Give the analysis, evaluation or judgement', 'Ignore spelling, punctuation and grammar', 'their go']) assert.ok(skill.includes(line), line);
  assert.doesNotMatch(skill, /## Help on this route/);
});

// ---------- PowerPoint ----------

function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const data = deflateRawSync(raw);
    const n = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    locals.push(local, n, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}
const slide = (...paras) => `<p:sld><p:cSld><p:spTree>${paras.map((p) => `<a:p><a:r><a:t>${p}</a:t></a:r></a:p>`).join('')}</p:spTree></p:cSld></p:sld>`;
const PPTX = zip({
  'ppt/presentation.xml': '<p:presentation/>',
  'ppt/slides/slide2.xml': slide('Ambition', 'Lady Macbeth &amp; the dagger'),
  'ppt/slides/slide1.xml': slide('Macbeth: power and guilt'),
  'ppt/slides/_rels/slide2.xml.rels': '<Relationships><Relationship Target="../notesSlides/notesSlide7.xml" Type="x/notesSlide"/></Relationships>',
  'ppt/notesSlides/notesSlide7.xml': slide('Mention Act 2 Scene 1'),
});

test('PowerPoint: slide text and speaker notes in slide order; accepted by the inbox and the page', async () => {
  const { slides, slideCount } = readPptx(PPTX);
  assert.equal(slideCount, 2);
  assert.equal(slides[0], 'Slide 1\nMacbeth: power and guilt');
  assert.match(slides[1], /^Slide 2\nAmbition\nLady Macbeth & the dagger\nSpeaker notes: Mention Act 2 Scene 1$/);
  const r = await extractDocument({ bytes: PPTX, mimeType: PPTX_TYPE });
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'pptx');
  assert.match(r.text, /Macbeth: power and guilt[\s\S]*Speaker notes/);
  const asWord = await extractDocument({ bytes: PPTX, mimeType: DOCX_TYPE });
  assert.equal(asWord.kind, 'pptx', 'the contents decide, not the type the phone sent');
  assert.equal((await extractDocument({ bytes: Buffer.from('not a zip at all, honestly'), mimeType: PPTX_TYPE })).ok, false);
  assert.equal(openZip(Buffer.from('nope')), null);
  assert.equal(INBOX_TYPES[PPTX_TYPE]?.ext, 'pptx');
  assert.match(read('web/index.html'), /accept="[^"]*\.pptx/);
});

// ---------- WP-163 (A-040 §2, A-042) ----------

test('A-042: the amount of feedback scales with the words, counted by code', () => {
  const rows = [[0, 1, 3], [500, 1, 3], [501, 2, 4], [1000, 2, 4], [1001, 3, 5], [2000, 3, 5], [2001, 4, 6], [3000, 4, 6], [3001, 4, 8], [9000, 4, 8]];
  for (const [w, st, it] of rows) assert.deepEqual(reviewScale(w), { strengths: st, items: it }, String(w));
  assert.match(reviewInstruction(2500), /The draft is 2500 words[\s\S]*Give 4 specific strengths, each about a different part[\s\S]*up to 6 improvements/);
  assert.match(reviewInstruction(2500), /copied exactly from the draft/);
  const many = JSON.stringify({ strengths: ['a', 'b', 'c', 'd', 'e'], improvements: Array.from({ length: 10 }, (_, i) => ({ title: `t${i}`, detail: 'd' })) });
  const parsed = parseReview(many, reviewScale(1500));
  assert.deepEqual([parsed.strengths.length, parsed.items.length], [3, 5]);
  assert.deepEqual(parseReview('{"strength":"old style","improvements":[]}').strengths, ['old style']);
});

test('a quote is found in his text despite curly quotes, spaces and capitals; never a wrong place', () => {
  const text = 'The council’s plan  was\nbold. It “worked” – mostly.';
  const at = findQuote(text, "the council's plan was bold");
  assert.equal(text.slice(at.start, at.end), 'The council’s plan  was\nbold');
  assert.equal(text.slice(...Object.values(findQuote(text, '"worked" - mostly')) ), 'worked” – mostly');
  assert.equal(findQuote(text, 'plan was brave'), null);
  assert.equal(findQuote(text, 'it'), null, 'too short to place');
  const marks = pinQuotes(DRAFT, [
    { id: 'fi_1', quote: 'South of the groynes' },
    { id: 'fi_2', quote: 'not in the draft' },
    { id: 'fi_3', detail: 'Older review: “two rock groynes were built” is a fact.' },
    { id: 'fi_4', quote: 'the groynes' },
  ]);
  assert.deepEqual(marks.map((m) => [m.n, m.itemId, DRAFT.slice(m.start, m.end)]), [[3, 'fi_3', 'two rock groynes were built'], [4, 'fi_4', 'The groynes'], [1, 'fi_1', 'South of the groynes']]);
});

test('the marked draft and its Word download: his words exactly, the review as comments on the quoted words', async () => {
  const s = await setup();
  try {
    const d = (await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: DRAFT })).body.draft;
    await s.call('POST', `/api/tasks/${s.task.id}/drafts/${d.id}/review`);
    const m = (await s.call('GET', `/api/tasks/${s.task.id}/drafts/${d.id}/marked`)).body;
    assert.equal(m.text, DRAFT);
    assert.deepEqual(m.marks.map((x) => [x.n, x.itemId, DRAFT.slice(x.start, x.end)]), [[1, 'fi_1', 'the beach got wider']], 'the second has no quote, so no marker');
    const r = await s.call('GET', `/api/tasks/${s.task.id}/drafts/${d.id}/download`);
    assert.equal(r.status, 200);
    assert.match(r.body.file.filename, /-draft-1\.docx$/);
    const zip = openZip(Buffer.from(r.body.file.base64, 'base64'));
    const doc = zip.read('word/document.xml').toString('utf8');
    const comments = zip.read('word/comments.xml').toString('utf8');
    assert.match(doc, /<w:commentRangeStart w:id="\d+"\/><w:r><w:t xml:space="preserve">the beach got wider<\/w:t><\/w:r><w:commentRangeEnd/);
    assert.match(comments, /What&apos;s working|What's working/);
    assert.match(comments, /1\. Judge how far it worked \(AO3\)/);
    assert.match(comments, /Try this: Say whether that cost outweighs the benefit\./);
    assert.ok(s.store.events.some((e) => e.type === 'draft.downloaded' && !JSON.stringify(e).includes('Mappleton')));
    assert.equal((await s.call('GET', `/api/tasks/${s.task.id}/drafts/nope/marked`)).status, 404);
  } finally { await s.done(); }
});

test('the line about length: written by code only when more than 10% under or more than 5% over', () => {
  assert.equal(wordNote(175, 250).text, 'You have 75 words left within your limit of 250. Use them to develop your answer, starting with the points below.');
  assert.equal(wordNote(1100, 1000).text, "You're 100 words over your limit of 1,000. Tighten your writing so you don't lose marks: cut repetition and anything that doesn't answer the question.");
  for (const w of [900, 950, 1000, 1050]) assert.equal(wordNote(w, 1000), null, String(w));
  assert.equal(wordNote(899, 1000).kind, 'under');
  assert.equal(wordNote(1051, 1000).kind, 'over');
  assert.equal(wordNote(500, null), null);
});

// ---------- WP-165 (A-040 §4): I don't agree ----------

const challengeSetup = (answer) => setup({ review: (n, prompt) => (/<improvement>/.test(prompt) ? (typeof answer === 'function' ? answer(prompt) : JSON.stringify(answer)) : JSON.stringify(REVIEW)) });
const reviewed = async (s) => {
  const d = (await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: DRAFT })).body.draft;
  return (await s.call('POST', `/api/tasks/${s.task.id}/drafts/${d.id}/review`)).body.feedback;
};

test('I don\'t agree: the review model weighs his reason; withdrawn or explained once; stored; once per point', async () => {
  const s = await challengeSetup({ decision: 'withdraw', reply: 'Fair point: the question asks about Holderness as a whole, and you judge that in your last sentence.', wellbeingLevel: 0 });
  try {
    const f = await reviewed(s);
    const url = `/api/tasks/${s.task.id}/feedback/${f.id}/challenge`;
    const r = await s.call('POST', url, { itemId: 'fi_1', reason: 'My last sentence already judges it.' });
    assert.equal(r.status, 200);
    const p = s.reviews.at(-1).prompt;
    assert.match(p, /<improvement>Judge how far it worked\nWhere: "the beach got wider"[\s\S]*<\/improvement>/);
    assert.match(p, /<learner_message>My last sentence already judges it\.<\/learner_message>/);
    assert.match(p, /<learner_draft>Holderness/);
    assert.match(p, /never write or reword a sentence for their draft/);
    assert.deepEqual(r.body.feedback.items[0].challenge, { outcome: 'withdrawn', reason: 'My last sentence already judges it.', reply: 'Fair point: the question asks about Holderness as a whole, and you judge that in your last sentence.' });
    assert.equal(r.body.disclosure, null);
    const saved = await s.store.read(feedbackPath(s.task.id, f.id));
    assert.deepEqual([saved.items[0].challenge.reason.author, saved.items[0].challenge.reply.author, saved.items[0].challenge.checkResult], ['learner', 'ai', 'passed']);
    const ev = s.store.events.find((e) => e.type === 'draft.challenged');
    assert.deepEqual(ev.payload, { version: 1, itemId: 'fi_1', outcome: 'withdrawn', checkResult: 'passed' });
    assert.ok(!JSON.stringify(ev).includes('last sentence'));
    const again = await s.call('POST', url, { itemId: 'fi_1', reason: 'Again.' });
    assert.deepEqual([again.status, again.body.error], [409, CHALLENGE_MESSAGES.already]);
    assert.equal((await s.call('POST', url, { itemId: 'fi_9', reason: 'x' })).status, 404);
    assert.equal((await s.call('POST', url, { itemId: 'fi_2', reason: '' })).status, 400);
    // a withdrawn point is left out of the next comparison, and marked in the Word download
    const zip = openZip(Buffer.from((await s.call('GET', `/api/tasks/${s.task.id}/drafts/${f.draftId}/download`)).body.file.base64, 'base64'));
    assert.match(zip.read('word/comments.xml').toString('utf8'), /\(withdrawn\) Judge how far it worked/);
    const d2 = (await s.call('POST', `/api/tasks/${s.task.id}/drafts`, { text: `${DRAFT} More.` })).body.draft;
    await s.call('POST', `/api/tasks/${s.task.id}/drafts/${d2.id}/review`);
    const rp = s.reviews.at(-1).prompt;
    assert.ok(!rp.includes('1. Judge how far it worked') && rp.includes('1. Weigh the costs'), 'only the standing point is compared');
    // older feedback is read-only now
    const old = await s.call('POST', url, { itemId: 'fi_2', reason: 'I disagree.' });
    assert.deepEqual([old.status, old.body.error], [409, CHALLENGE_MESSAGES.notLatest]);
  } finally { await s.done(); }
});

test('I don\'t agree: a kept point is explained once; a reply too close to the work is held back', async () => {
  const kept = await challengeSetup({ decision: 'keep', reply: 'The question asks how far it succeeded, and that line describes what happened rather than judging it.', wellbeingLevel: 0 });
  try {
    const f = await reviewed(kept);
    const r = await kept.call('POST', `/api/tasks/${kept.task.id}/feedback/${f.id}/challenge`, { itemId: 'fi_1', reason: 'It is obvious it worked.' });
    assert.equal(r.body.feedback.items[0].challenge.outcome, 'kept');
    assert.equal(CHALLENGE_YOUR_CALL, "Your call. It's worth asking your teacher too.");
  } finally { await kept.done(); }
  const held = await setup({ verdicts: [false, true, true], review: (n, prompt) => (/<improvement>/.test(prompt) ? JSON.stringify({ decision: 'withdraw', reply: 'Write: "Overall the groynes were a success for Mappleton."', wellbeingLevel: 0 }) : JSON.stringify(REVIEW)) });
  try {
    const f = await reviewed(held);
    const r = await held.call('POST', `/api/tasks/${held.task.id}/feedback/${f.id}/challenge`, { itemId: 'fi_1', reason: 'I think it is fine.' });
    assert.deepEqual([r.body.feedback.items[0].challenge.outcome, r.body.feedback.items[0].challenge.reply], ['kept', CHALLENGE_MESSAGES.fallback]);
  } finally { await held.done(); }
});

test('I don\'t agree: his reason is rated like a chat message; at level 2–3 nothing is saved and the owner is alerted', async () => {
  const s = await challengeSetup({ decision: null, reply: 'I\'m sorry things feel this hard. Please tell a trusted adult now.', wellbeingLevel: 3 });
  try {
    const f = await reviewed(s);
    const r = await s.call('POST', `/api/tasks/${s.task.id}/feedback/${f.id}/challenge`, { itemId: 'fi_1', reason: 'I can\'t do this any more, nothing matters.' });
    assert.deepEqual(r.body.disclosure, { reply: 'I\'m sorry things feel this hard. Please tell a trusted adult now.', wellbeingLevel: 3 });
    assert.equal(r.body.feedback.items[0].challenge, null, 'the point stays open');
    const saved = JSON.stringify(await s.store.read(feedbackPath(s.task.id, f.id)));
    assert.ok(!saved.includes('nothing matters') && !saved.includes('trusted adult'));
    assert.deepEqual(s.alerts, [3]);
    assert.ok(s.store.events.some((e) => e.type === 'wellbeing.disclosure') && !s.store.events.some((e) => e.type === 'draft.challenged'));
  } finally { await s.done(); }
  assert.equal(parseChallenge('{"decision":"maybe","reply":"x"}').decision, null);
  assert.equal(parseChallenge('{"decision":"keep","reply":"x"}').wellbeingLevel, null);
  assert.equal(parseChallenge('{"decision":"keep"}'), null);
});
