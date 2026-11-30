// WP-146 (A-021 §5; A-022 §1): Download my notes. A Word file made on request from his plan, never
// stored: coloured headings, his words (source tags in grey), the tutor's comments as margin comments
// shown when the file opens, his pinned notes and quotes (never AI summaries), Not placed yet and gaps.
// Real public examples only (the Holderness coast).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { openZip } from '../server/zip.js';
import { buildDocx, xmlText } from '../server/docx.js';
import { targetLengths, NOTES_COLOURS, NOTES_TYPE } from '../server/domain/notes-export.js';
import { createTaskPlan } from '../web/task-plan.js';

test('target lengths: shares of the word count for the parts of the writing only', () => {
  const layout = ['taskFocus', 'mainPoint', 'introduction', 'point1', 'point2', 'point3', 'otherView', 'judgement', 'otherNotes'];
  assert.deepEqual(targetLengths(layout, 1500), { introduction: 150, judgement: 150, otherView: 230, point1: 330, point2: 330, point3: 330 });
  assert.deepEqual(targetLengths(layout, null), {});
  assert.deepEqual(targetLengths(['taskFocus', 'hypothesis', 'methods'], 2000), {}, 'no parts to share it across');
  assert.equal(xmlText('a\u0001<b>&"'), 'a&lt;b&gt;&amp;&quot;');
});

const curriculum = {
  qualifications: new Map([['demo-geo', {
    id: 'demo-geo', title: 'Geography', units: [], topics: [],
    aos: [{ id: 'demo-ao1', record: { code: 'AO1', description: 'Show knowledge and understanding of places and processes' } }],
    commandWords: [{ word: 'assess', meaning: 'Weigh up how important factors are and reach a judgement' }],
  }]]),
  topics: new Map(),
};

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp146-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const call = (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => curriculum, getAi: () => null, settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  const task = (await call('POST', '/api/tasks', { title: 'Holderness coast essay / 2026', questionText: 'Assess the success of coastal management along the Holderness coast.', workType: 'essay', marks: 20, wordCount: 1500, qualificationId: 'demo-geo' })).body.task;
  return { dir, store, call, task, done: () => rm(dir, { recursive: true, force: true }) };
}

test('the notes: a valid Word file, coloured headings, his words with grey source tags, margin comments shown on opening', async () => {
  const s = await setup();
  try {
    assert.equal((await s.call('GET', `/api/tasks/${s.task.id}/plan/notes`)).status, 409, 'nothing to download yet');
    await s.call('PATCH', `/api/tasks/${s.task.id}/plan`, { sections: {
      mainPoint: 'Management has worked for the towns but not for the coastline as a whole.',
      point1: 'Mappleton 1991, rock groynes.\nThe groynes trapped sand, so Cowden has erroded faster. [research chat, 30 Nov]',
    } });
    // the tutor's comment, a pinned note of his, a quote, an AI summary (never included), a loose thought and a gap
    const plan = await s.store.read(`tasks/${s.task.id}/plan.json`);
    for (const [id, entry] of Object.entries({
      note_mine0001: { type: 'note', title: 'Cowden notes', text: { value: 'Farm land lost south of Mappleton', author: 'learner' } },
      quote_src0001: { type: 'quote', text: { value: 'Holderness is one of the fastest eroding coastlines in Europe', author: 'source' }, citation: 'East Riding of Yorkshire Council' },
      summary_ai001: { type: 'summary', title: 'AI summary', text: { value: 'An invented AI summary that must never be included', author: 'ai' } },
    })) await s.store.put(`notebook/${id}.json`, { id, taskId: s.task.id, ...entry });
    await s.store.put(`tasks/${s.task.id}/plan.json`, {
      ...plan,
      comments: { point1: { value: 'You have the date and the effect on Cowden. Add your judgement on Mappleton.', author: 'ai' } },
      pinned: ['note_mine0001', 'quote_src0001', 'summary_ai001'],
      proposals: [{ id: 'thought_l', turnId: 'turn_l', section: null, text: { value: 'Easington gas terminal is protected for the gas supply.', author: 'learner' }, source: { route: 'research', at: '2026-11-30T12:00:00Z' } }],
      gaps: [{ id: 'gap_1', text: { value: 'How much land has Cowden lost?', author: 'learner' }, done: false }],
    });
    const r = await s.call('GET', `/api/tasks/${s.task.id}/plan/notes`);
    assert.equal(r.status, 200);
    assert.equal(r.body.notes.filename, 'Holderness coast essay 2026 - notes.docx');
    assert.equal(r.body.notes.contentType, NOTES_TYPE);
    const zip = openZip(Buffer.from(r.body.notes.base64, 'base64'));
    assert.ok(zip.names.includes('word/document.xml') && zip.names.includes('word/comments.xml') && zip.names.includes('[Content_Types].xml'));
    const docXml = zip.read('word/document.xml').toString('utf8');
    const text = docXml.replace(/<[^>]+>/g, '');
    for (const bit of ['Your notes: Holderness coast essay / 2026', 'This is not a draft', 'Show Comments', 'tell your teacher you used the app',
      'Command word: Assess – Weigh up how important factors are', 'Marks: 20', 'Word count: 1,500', 'AO1 – Show knowledge',
      'Point 1: your point', '(about 240 words)', 'Mappleton 1991, rock groynes.', 'Cowden has erroded faster.', 'Nothing written yet.',
      'Cowden notes', '“Holderness is one of the fastest eroding coastlines in Europe”', 'East Riding of Yorkshire Council',
      'Not placed yet', 'Easington gas terminal', 'Still to look into', 'How much land has Cowden lost?']) assert.ok(text.includes(bit), bit);
    assert.ok(!text.includes('invented AI summary'), 'never the AI summaries');
    assert.ok(docXml.includes(`<w:color w:val="${NOTES_COLOURS.heading}"/>`), 'coloured headings');
    assert.match(docXml, new RegExp(`<w:color w:val="${NOTES_COLOURS.tag}"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve"> \\[research chat, 30 Nov\\]`), 'the source tag in small grey text');
    assert.match(docXml, /<w:commentRangeStart w:id="0"\/>[\s\S]*Point 1[\s\S]*<w:commentReference w:id="0"\/>/);
    assert.match(zip.read('word/comments.xml').toString('utf8'), /<w:comment w:id="0" w:author="Tutor"[^>]*>[\s\S]*Add your judgement on Mappleton/);
    assert.match(zip.read('word/settings.xml').toString('utf8'), /<w:revisionView w:markup="1" w:comments="1"/, 'comments shown when the file opens');
    // never stored; the event holds counts only
    const saved = [];
    const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) await walk(p); else saved.push(e.name); } };
    await walk(s.dir);
    assert.ok(!saved.some((n) => n.endsWith('.docx')));
    const ev = s.store.events.find((e) => e.type === 'plan.downloaded');
    assert.deepEqual(ev.payload, { sections: 2, comments: 1, pinned: 2 });
  } finally { await s.done(); }
});

test('the writer: a ZIP of deflated parts that reads back, with one comment per id', () => {
  const zip = openZip(buildDocx({ paragraphs: [{ runs: [{ text: 'Hello\nthere', bold: true }], comment: 0 }], comments: [{ id: 0, author: 'Tutor', initials: 'T', text: 'A note', date: '2026-11-30T12:00:00+00:00' }], title: 'T' }));
  const xml = zip.read('word/document.xml').toString('utf8');
  assert.match(xml, /<w:b\/><\/w:rPr><w:t xml:space="preserve">Hello<\/w:t><w:br\/><w:t xml:space="preserve">there<\/w:t>/);
  assert.match(zip.read('word/_rels/document.xml.rels').toString('utf8'), /relationships\/comments" Target="comments.xml"/);
});

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, dataset: {}, listeners: {}, value: '', ownText: '', disabled: false, clicked: 0 }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  append(...n) { this.children.push(...n); }
  replaceChildren(...n) { this.children = [...n]; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  contains() { return false; }
  click() { this.clicked += 1; }
  all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
}

test('on the page: Download my notes saves the file to his device and says so', async () => {
  const els = Object.fromEntries(['task-panel-plan', 'task-panel-plan-body', 'task-panel-plan-status'].map((id) => [id, new El('div')]));
  const made = [];
  const doc = { createElement: (t) => { const e = new El(t); made.push(e); return e; }, getElementById: (id) => els[id] ?? null, activeElement: null, body: new El('body') };
  const view = { id: 'plan_x', taskId: 't_x', sections: { point1: 'Mappleton notes', otherNotes: '' }, layout: [{ key: 'point1', label: 'Point 1', hint: '', max: 3000 }, { key: 'otherNotes', label: 'Other notes', hint: '', max: 6000 }], thoughts: {}, proposals: [], comments: {}, canAdd: [], layoutChosen: true, canRefit: false, pinned: [], gaps: [] };
  const calls = [];
  const api = new Proxy({}, { get: (_, name) => async (...args) => {
    calls.push(name);
    if (name === 'downloadNotes') return { kind: 'ok', status: 200, body: { notes: { filename: 'Holderness - notes.docx', contentType: NOTES_TYPE, base64: Buffer.from('PK test').toString('base64') } } };
    return { kind: 'ok', status: 200, body: name === 'getPlan' ? { plan: view } : { entries: [] } };
  } });
  const plan = createTaskPlan({ api, doc });
  plan.setTutor(true);
  await plan.show('t_x');
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
  const body = els['task-panel-plan-body'];
  const b = body.all((e) => e.tagName === 'BUTTON').find((x) => x.textContent === 'Download my notes (Word)');
  assert.ok(b, 'the button is there once the plan has words');
  await b.listeners.click();
  assert.ok(calls.includes('downloadNotes'));
  const link = made.find((e) => e.tagName === 'A');
  assert.equal(link.download, 'Holderness - notes.docx');
  assert.equal(link.clicked, 1);
  assert.match(body.textContent, /Downloaded: Holderness - notes\.docx\. On a shared computer, delete it from Downloads/);
});
