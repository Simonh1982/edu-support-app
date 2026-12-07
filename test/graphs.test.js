// WP-153 (A-033): graphs drawn by the page, the checked data library and read_data.
// Mock AI and made-up or public figures only (no learner data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  checkGraph, checkSource, plotModel, tableModel, niceScale, wavePoints, envelopePoints, graphSummary, GRAPH_TEXT, GRAPH_TYPES,
} from '../web/shared/graph.js';
import { resolveGraphs, storedGraph, storedGraphs, graphLines } from '../server/ai/graphs.js';
import { checkDataset, loadDatasets, findData, clearDatasetCache, libraryMatch, asksForGraph, libraryBrief, libraryUse, DATA_FACT_ROUTES } from '../server/domain/datasets.js';
import { readDataTool, createReadTools, READ_DATA, READ_DATA_LIMIT, READ_DATA_STOP } from '../server/ai/read-tools.js';
import { liveCheck, CHECK_SYSTEM, PLAN_CHECK_SYSTEM, GRAPH_CHECK_LINE } from '../server/ai/check.js';
import { REPLY_CONTRACT } from '../server/ai/prompt.js';
import { renderGraph, renderGraphs, tickText, sideways } from '../web/graph.js';
import { turnFromReply, turnsFromServer } from '../web/shared/conversation.js';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { aiTurnPath } from '../server/domain/work.js';

const CLIMATE = {
  type: 'climate', title: 'Made-up climate', description: 'Hot all year with a wet season.',
  temperature: [27, 27, 27, 27, 27, 28, 28, 29, 29, 29, 28, 27], rainfall: [260, 290, 300, 290, 200, 100, 60, 40, 60, 110, 170, 220],
};
const PYRAMID = {
  type: 'pyramid', title: 'Made-up pyramid', description: 'A wide base.', unit: '%',
  ageGroups: ['0-14', '15-29', '30-44', '45-59', '60+'], male: [20, 14, 9, 5, 2], female: [19, 14, 9, 6, 2],
};
const ENVELOPE = { type: 'envelope', title: 'A pluck', description: 'Fast attack, no sustain.', attack: 5, decay: 300, sustain: 0, release: 100 };
const WAVES = { type: 'waveform', title: 'Two shapes', description: 'Sine against square.', waves: [{ shape: 'sine', cycles: 2 }, { shape: 'square', cycles: 2, amplitude: 0.5 }] };

// ---------- checking a graph ----------

test('checkGraph: each type is checked and tidied; unknown fields are dropped', () => {
  assert.equal(GRAPH_TYPES.length, 8);
  const c = checkGraph({ ...CLIMATE, origin: 'library', extra: 'x', source: { title: 'x', url: 'https://example.org' } }).graph;
  assert.deepEqual(Object.keys(c).sort(), ['description', 'rainfall', 'temperature', 'title', 'type']);
  assert.ok(checkGraph(PYRAMID).graph);
  assert.ok(checkGraph(ENVELOPE).graph);
  assert.deepEqual(checkGraph(WAVES).graph.waves[0], { shape: 'sine', cycles: 2, amplitude: 1, name: '' });
  assert.ok(checkGraph({ type: 'bar', title: 'T', description: 'D', categories: ['A', 'B'], series: [{ name: 'S', values: [1, null] }] }).graph);
  assert.ok(checkGraph({ type: 'scatter', title: 'T', description: 'D', series: [{ points: [[1, 2], [3, 4]] }] }).graph);
  const h = checkGraph({ type: 'hydrograph', title: 'T', description: 'D', hours: [0, 6, 12], discharge: [5, 30, 12], rainfall: [4, null, 0] }).graph;
  assert.deepEqual(h.rainfall, [4, null, 0]);
});

test('checkGraph: unusable graphs give a problem, never a graph', () => {
  const bad = [
    null, 'text', { ...CLIMATE, type: 'pie' }, { ...CLIMATE, title: '' }, { ...CLIMATE, description: undefined },
    { ...CLIMATE, temperature: CLIMATE.temperature.slice(1) }, { ...CLIMATE, rainfall: [...CLIMATE.rainfall.slice(1), -5] },
    { ...CLIMATE, temperature: [...CLIMATE.temperature.slice(1), 'hot'] },
    { type: 'hydrograph', title: 'T', description: 'D', hours: [0, 6, 6], discharge: [1, 2, 3] },
    { type: 'line', title: 'T', description: 'D', categories: ['A', 'B'], series: [{ values: [1] }] },
    { type: 'line', title: 'T', description: 'D', categories: ['A', 'B'], series: [{ values: [null, null] }] },
    { ...PYRAMID, male: [1, 2] },
    { ...WAVES, waves: [{ shape: 'noise' }] }, { ...WAVES, waves: [{ shape: 'sine', cycles: 50 }] },
    { ...ENVELOPE, sustain: 150 }, { ...ENVELOPE, attack: -1 },
    { type: 'scatter', title: 'T', description: 'D', series: [{ points: [[1, 2], [3]] }] },
  ];
  for (const raw of bad) assert.ok(checkGraph(raw).problem, JSON.stringify(raw));
});

test('checkSource: a title and an https address only', () => {
  assert.deepEqual(checkSource({ title: 'Met Office', url: 'https://www.metoffice.gov.uk/x' }), { title: 'Met Office', url: 'https://www.metoffice.gov.uk/x' });
  for (const s of [null, { title: 'x', url: 'http://example.org' }, { title: 'x', url: 'javascript:alert(1)' }, { url: 'https://example.org' }, { title: 'x', url: 'https://u:p@example.org' }]) {
    assert.equal(checkSource(s), null, JSON.stringify(s));
  }
});

test('plot and table models: scales cover the data; tables list every figure', () => {
  assert.deepEqual(niceScale(0, 300, { zero: true }), { min: 0, max: 300, ticks: [0, 100, 200, 300] });
  assert.deepEqual(niceScale(0, 29).ticks, [0, 10, 20, 30]);
  const s = niceScale(-3.2, 17.8);
  assert.ok(s.min <= -3.2 && s.max >= 17.8 && s.ticks.length <= 12);
  const m = plotModel(checkGraph(CLIMATE).graph);
  assert.equal(m.kind, 'category');
  assert.deepEqual(m.series.map((x) => [x.mark, x.axis]), [['bar', 'y'], ['line', 'y2']]);
  assert.equal(m.categories.length, 12);
  assert.equal(plotModel(checkGraph(PYRAMID).graph).kind, 'pyramid');
  assert.equal(plotModel(checkGraph(WAVES).graph).curves.length, 2);
  const t = tableModel(checkGraph(CLIMATE).graph);
  assert.deepEqual(t.rows[0], ['Jan', '27', '260']);
  assert.equal(tableModel(checkGraph(WAVES).graph), null);
  assert.deepEqual(tableModel(checkGraph(ENVELOPE).graph).rows, [['5 ms', '300 ms', '0%', '100 ms']]);
  assert.deepEqual(envelopePoints(ENVELOPE).map((p) => p[1]), [0, 100, 0, 0, 0]);
  const sq = wavePoints({ shape: 'square', cycles: 1, amplitude: 1 }, 4);
  assert.deepEqual(sq.map((p) => p[1]), [1, 1, -1, -1, 1]);
  assert.match(graphSummary(checkGraph(CLIMATE).graph), /Made-up climate \(climate\)\. Hot all year.*Figures: Jan 27 260/);
});

// ---------- where the figures come from (A-033 §3) ----------

const DATASET = {
  id: 'climate-made-up-town', title: 'Climate of a made-up town', keywords: ['made-up', 'tropical'], topicIds: ['demo-geo-1a'],
  source: { title: 'An invented source', url: 'https://example.org/climate', publisher: 'Example', period: '1991–2020' },
  checkedAt: '2026-12-06', graph: CLIMATE,
};

test('resolveGraphs: the server, not the tutor, decides the origin', () => {
  const datasets = new Map([[DATASET.id, checkDataset(DATASET).dataset]]);
  const src = { title: 'Some page', url: 'https://example.org/page' };
  const { graphs, dropped } = resolveGraphs([
    { datasetId: DATASET.id, temperature: 'ignored' },
    { ...PYRAMID, source: src },
    { ...ENVELOPE },
  ], { datasets, webUsed: false });
  assert.equal(dropped, 1, 'only two graphs a reply');
  assert.equal(graphs[0].origin, 'library');
  assert.deepEqual(graphs[0].rainfall, CLIMATE.rainfall);
  assert.equal(graphs[0].source.url, 'https://example.org/climate');
  assert.equal(graphs[1].origin, 'illustrative', 'a claimed source without a web search is dropped');
  assert.equal(graphs[1].source, null);
  assert.equal(resolveGraphs([{ ...PYRAMID, source: src }], { webUsed: true }).graphs[0].origin, 'web');
  assert.equal(resolveGraphs([{ ...PYRAMID }], { webUsed: true }).graphs[0].origin, 'illustrative');
  assert.equal(resolveGraphs([ENVELOPE], { webUsed: true }).graphs[0].origin, 'shape');
  assert.equal(resolveGraphs([{ datasetId: 'no-such-data' }]).dropped, 1);
  assert.equal(resolveGraphs([{ datasetId: 'no-such-data', ...CLIMATE }]).graphs[0].origin, 'illustrative');
  assert.deepEqual(resolveGraphs('not a list'), { graphs: [], dropped: 0 });
});

test('storedGraph: records are checked again; a library or web label needs its source', () => {
  assert.equal(storedGraph({ ...CLIMATE, origin: 'library' }).origin, 'illustrative');
  assert.equal(storedGraph({ ...CLIMATE, origin: 'made-up' }).origin, 'illustrative');
  assert.equal(storedGraph({ ...CLIMATE, origin: 'web', source: { title: 'x', url: 'https://example.org' } }).origin, 'web');
  assert.equal(storedGraph({ ...CLIMATE, origin: 'illustrative', source: { title: 'x', url: 'https://example.org' } }).source, null);
  assert.equal(storedGraph({ type: 'pie' }), null);
  assert.equal(storedGraphs([CLIMATE, CLIMATE, CLIMATE]).length, 2);
});

test('the live check reads the graphs: the rule is in both checkers, and graphLines lists each one', () => {
  assert.ok(CHECK_SYSTEM.includes(GRAPH_CHECK_LINE));
  assert.ok(PLAN_CHECK_SYSTEM.includes(GRAPH_CHECK_LINE));
  assert.match(GRAPH_CHECK_LINE, /own data or results for this task/);
  assert.match(REPLY_CONTRACT, /"graphs": \[\]/);
  assert.equal(graphLines([]), '');
  const lines = graphLines(resolveGraphs([CLIMATE]).graphs);
  assert.match(lines, /Graphs drawn with this reply:\n- Made-up climate \(climate\)\..*\[illustrative figures\]/);
});

test('liveCheck passes the whole answer to the check; the fixed fallback has no graphs', async () => {
  const seen = [];
  const answer = { reply: 'one', graphs: [{ title: 'g' }], ms: 1 };
  const second = { reply: 'two', graphs: [{ title: 'h' }], ms: 1 };
  const out = await liveCheck({
    answer, route: 'research', clock: () => 0, log: { log() {}, error() {} },
    check: async (reply, a) => { seen.push([reply, a.graphs[0].title]); return { leak: true }; },
    regenerate: async () => second,
  });
  assert.deepEqual(seen, [['one', 'g'], ['two', 'h']]);
  assert.equal(out.checkResult, 'fallback');
  assert.deepEqual(out.answer.graphs, []);
  const ok = await liveCheck({ answer, route: 'research', check: async () => ({ leak: false }), regenerate: async () => null });
  assert.deepEqual(ok.answer.graphs, [{ title: 'g' }]);
});

// ---------- the data library ----------

async function libraryDir(files) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp153-'));
  await mkdir(path.join(dir, 'curriculum', 'demo-geo', 'datasets'), { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    await writeFile(path.join(dir, 'curriculum', 'demo-geo', 'datasets', name), typeof body === 'string' ? body : JSON.stringify(body));
  }
  return dir;
}
const curriculum = {
  qualifications: new Map([['demo-geo', { id: 'demo-geo', title: 'Invented Geography', awardingBody: null, specificationCode: null, units: [], aos: [], commandWords: [] }]]),
  topics: new Map([['demo-geo-1a', { id: 'demo-geo-1a', qualId: 'demo-geo', unitId: null, title: 'Invented coasts topic', record: { id: 'demo-geo-1a', title: 'Invented coasts topic' } }]]),
};

test('loadDatasets: checked files only; each problem is named', async () => {
  const dir = await libraryDir({
    [`${DATASET.id}.json`]: DATASET,
    'broken.json': '{ not json',
    'wrong-name.json': { ...DATASET },
    'no-source.json': { ...DATASET, id: 'no-source', source: { title: 'x', url: 'http://example.org' } },
    'odd-topic.json': { ...DATASET, id: 'odd-topic', topicIds: ['no-such-topic'] },
    'bad-graph.json': { ...DATASET, id: 'bad-graph', graph: { ...CLIMATE, rainfall: [1] } },
    'not-checked.json': { ...DATASET, id: 'not-checked', checkedAt: 'soon' },
  });
  const { byId, problems } = await loadDatasets({ storageDir: dir, curriculum });
  assert.deepEqual([...byId.keys()], [DATASET.id]);
  assert.equal(problems.length, 6);
  assert.ok(problems.some((p) => /broken\.json: not readable JSON/.test(p)));
  assert.ok(problems.some((p) => /wrong-name\.json: id doesn't match/.test(p)));
  assert.ok(problems.some((p) => /unknown topic no-such-topic/.test(p)));
  assert.deepEqual((await loadDatasets({ storageDir: path.join(dir, 'nowhere') })).byId.size, 0);
  await rm(dir, { recursive: true, force: true });
});

test('findData and read_data: search by words, list by topic, show one by id', async () => {
  const byId = new Map([[DATASET.id, checkDataset(DATASET).dataset]]);
  assert.equal(findData(byId, { query: 'made-up climate' }).datasets[0].id, DATASET.id);
  assert.equal(findData(byId, { query: 'arctic' }).datasets.length, 0);
  assert.match(findData(byId, { query: 'arctic' }).note, /No checked data/);
  assert.equal(findData(byId, {}, { topicIds: ['demo-geo-1a'] }).datasets.length, 1);
  assert.equal(findData(byId, {}, { topicIds: ['other'] }).datasets.length, 0);
  const one = findData(byId, { id: DATASET.id });
  assert.deepEqual(one.graph.temperature, CLIMATE.temperature);
  assert.match(one.use, /"datasetId"/);
  assert.match(findData(byId, { id: 'nope' }).error, /No dataset/);
  const tool = readDataTool({ getDatasets: async () => byId, scope: { topicIds: ['demo-geo-1a'] } });
  assert.equal(tool.name, READ_DATA);
  assert.equal((await tool.handler({})).datasets.length, 1);
  assert.match((await readDataTool({ getDatasets: async () => null }).handler({})).error, /isn't available/);
  assert.deepEqual(createReadTools({ getCurriculum: () => null, getStorageDir: () => null }).map((t) => t.name), ['read_curriculum', 'read_notebook']);
  assert.deepEqual(createReadTools({ getCurriculum: () => null, getStorageDir: () => null, getDatasets: async () => byId }).map((t) => t.name), ['read_curriculum', 'read_notebook', 'read_data']);
});

// ---------- in a conversation ----------

const silent = { log() {}, error() {}, warn() {} };
const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });

async function setup({ graphs, verdicts = [false], level = 0 }) {
  const dir = await libraryDir({ [`${DATASET.id}.json`]: DATASET });
  clearDatasetCache();
  const store = {
    dir, events: [],
    status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); this.events.push(e); return e; },
  };
  const tutorCalls = [];
  const checkPrompts = [];
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: ({ prompt, toolResults }) => {
        tutorCalls.push({ prompt, toolResults });
        return JSON.stringify({ reply: 'Invented reply with a question?', replyType: 'other', taskSpecific: false, wellbeingLevel: level, sources: [], graphs });
      },
      [MODELS.checker]: ({ prompt }) => {
        const v = verdicts[Math.min(checkPrompts.length, verdicts.length - 1)];
        checkPrompts.push(prompt);
        return JSON.stringify({ leak: v, reason: 'invented' });
      },
    },
    toolCalls: { [MODELS.conversation]: [{ name: 'read_data', args: { query: 'made-up' } }] },
  });
  const call = async (method, url, body) => handleApi({
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => curriculum,
    getAi: () => ({ ai, models: MODELS }), aiCeiling: null, settings: {}, log: silent,
  });
  return { store, call, tutorCalls, checkPrompts };
}

test('a learn chat: graphs are drawn from the library or labelled illustrative, saved with the turn and shown again', async () => {
  const { store, call, tutorCalls } = await setup({ graphs: [{ datasetId: DATASET.id }, { ...PYRAMID, source: { title: 'Claimed', url: 'https://example.org' } }] });
  const c = (await call('POST', '/api/conversations', { route: 'learn', topicId: 'demo-geo-1a' })).body.conversation;
  const r = await call('POST', `/api/conversations/${c.id}/messages`, { text: 'Show me a tropical climate' });
  assert.equal(r.status, 201);
  // read_data ran and found the library's dataset
  assert.match(tutorCalls[0].toolResults[0].text, /climate-made-up-town/);
  assert.deepEqual(r.body.turn.graphs.map((g) => [g.type, g.origin]), [['climate', 'library'], ['pyramid', 'illustrative']]);
  assert.equal(r.body.turn.graphs[1].source, null);
  const saved = await store.read(aiTurnPath(r.body.turn.id));
  assert.equal(saved.graphs.length, 2);
  // the page keeps the graphs when it takes the turn from the server (the live check found them dropped)
  assert.deepEqual(turnFromReply(r.body.turn).graphs.map((g) => g.origin), ['library', 'illustrative']);
  const opened = (await call("GET", `/api/conversations/${c.id}`)).body.conversation;
  assert.deepEqual(turnsFromServer(opened)[0].graphs.map((g) => g.type), ['climate', 'pyramid']);
  assert.deepEqual(opened.turns[0].graphs.map((g) => g.origin), ['library', 'illustrative']);
  // the next request tells the tutor which graphs it drew
  await call('POST', `/api/conversations/${c.id}/messages`, { text: 'And the next one?' });
  assert.match(tutorCalls[1].prompt, /\[Graphs drawn: Made-up climate; Made-up pyramid\]/);
  await rm(store.dir, { recursive: true, force: true });
});

test('on a task the checker reads the graphs; a reply that fails twice shows no graphs', async () => {
  const { store, call, checkPrompts } = await setup({ graphs: [CLIMATE], verdicts: [true] });
  const task = (await call('POST', '/api/tasks', { title: 'Invented task', questionText: 'Invented question?', topicIds: ['demo-geo-1a'] })).body.task;
  const c = (await call('POST', '/api/conversations', { route: 'research', taskId: task.id })).body.conversation;
  const r = await call('POST', `/api/conversations/${c.id}/messages`, { text: 'invented go' });
  assert.equal(r.status, 201);
  assert.match(checkPrompts[0], /Graphs drawn with this reply:\n- Made-up climate/);
  assert.deepEqual(r.body.turn.graphs, []);
  assert.equal((await store.read(aiTurnPath(r.body.turn.id))).graphs, undefined);
  await rm(store.dir, { recursive: true, force: true });
});

test('a level 2 message: no graphs are kept or shown', async () => {
  const { store, call } = await setup({ graphs: [CLIMATE], level: 2 });
  const c = (await call('POST', '/api/conversations', { route: 'learn', topicId: 'demo-geo-1a' })).body.conversation;
  const r = await call('POST', `/api/conversations/${c.id}/messages`, { text: 'invented upset message' });
  assert.deepEqual(r.body.turn.graphs, []);
  assert.equal((await store.read(aiTurnPath(r.body.turn.id))).graphs, undefined);
  await rm(store.dir, { recursive: true, force: true });
});

// ---------- drawing on the page ----------

class Node {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.text = ''; this.className = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  append(...nodes) { this.children.push(...nodes); }
  get childNodes() { return this.children; }
  set textContent(v) { this.text = String(v); }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  all(tag) { return [...(this.tag === tag ? [this] : []), ...this.children.flatMap((c) => (c.all ? c.all(tag) : []))]; }
}
const doc = {
  createElement: (t) => new Node(t),
  createElementNS: (ns, t) => { assert.equal(ns, 'http://www.w3.org/2000/svg'); return new Node(t); },
  createTextNode: (t) => { const n = new Node('#text'); n.text = t; return n; },
};

test('renderGraph: an SVG with a title and description, the origin label, and the figures as a table', () => {
  const [lib] = resolveGraphs([{ datasetId: DATASET.id }], { datasets: new Map([[DATASET.id, checkDataset(DATASET).dataset]]) }).graphs;
  const fig = renderGraph(doc, lib);
  assert.equal(fig.tag, 'figure');
  const svg = fig.all('svg')[0];
  assert.equal(svg.attrs.role, 'img');
  assert.equal(svg.attrs['aria-labelledby'], fig.all('figcaption')[0].attrs.id);
  assert.equal(fig.all('rect').length, 12);
  assert.equal(fig.all('polyline').length, 1);
  const origin = fig.all('p').find((p) => p.className.includes('graph-origin'));
  assert.match(origin.textContent, new RegExp(`^${GRAPH_TEXT.library}\\. Source: An invented source$`));
  assert.equal(origin.all('a')[0].attrs.href, 'https://example.org/climate');
  assert.equal(fig.all('tbody')[0].children.length, 12);
  const ill = renderGraph(doc, resolveGraphs([PYRAMID]).graphs[0]);
  assert.equal(ill.all('a').length, 0);
  assert.match(ill.textContent, /Illustrative: figures are approximate/);
  assert.equal(ill.all('rect').length, 10);
  const wave = renderGraph(doc, resolveGraphs([WAVES]).graphs[0]);
  assert.equal(wave.all('polyline').length, 2);
  assert.equal(wave.all('table').length, 0);
  assert.match(wave.textContent, /A typical shape/);
  assert.equal(renderGraph(doc, resolveGraphs([ENVELOPE]).graphs[0]).all('polyline').length, 1);
  assert.equal(renderGraphs(doc, []), null);
  assert.equal(renderGraphs(doc, [{ type: 'pie' }, resolveGraphs([CLIMATE]).graphs[0]]).children.length, 1);
  assert.equal(tickText(1200), '1,200');
  assert.equal(tickText(0.25), '0.25');
});

test('long bar labels are drawn sideways (one row each); short ones stay upright', () => {
  const long = checkGraph({ type: 'bar', title: 'T', description: 'D', categories: ['Indian Ocean 2004 (M9.1)', 'Haiti 2010 (M7.0)', 'Chile 2010 (M8.8)'], series: [{ name: 'Deaths', values: [227899, 316000, 558] }] }).graph;
  assert.equal(sideways(plotModel(long)), true);
  assert.equal(sideways(plotModel(checkGraph(CLIMATE).graph)), false);
  assert.equal(sideways(plotModel(checkGraph({ type: 'bar', title: 'T', description: 'D', categories: ['1960s', '1970s'], series: [{ values: [1, 2] }] }).graph)), false);
  const fig = renderGraph(doc, resolveGraphs([long]).graphs[0]);
  const svg = fig.all('svg')[0];
  assert.match(svg.attrs.viewBox, /^0 0 360 \d+$/);
  assert.equal(fig.all('rect').length, 3);
  assert.deepEqual(fig.all('text').filter((t) => (t.attrs.class ?? '').includes('g-cat')).map((t) => t.text), ['Indian Ocean 2004 (M9.1)', 'Haiti 2010 (M7.0)', 'Chile 2010 (M8.8)']);
});

test('read_data search: any of the words, best first, word endings may differ; no match falls back to the topic', () => {
  const sea = { ...DATASET, id: 'sea-level-made-up', title: 'Made-up sea level', keywords: ['sea level', 'coastal'], topicIds: [], graph: { type: 'line', title: 'T', description: 'D', categories: ['1900', '2000'], series: [{ values: [0, 100] }] } };
  const byId = new Map([[DATASET.id, checkDataset(DATASET).dataset], [sea.id, checkDataset(sea).dataset]]);
  assert.deepEqual(findData(byId, { query: 'coast sea level data' }).datasets.map((d) => d.id), ['sea-level-made-up']);
  assert.deepEqual(findData(byId, { query: 'made-up town tropical climate graph' }).datasets.map((d) => d.id)[0], DATASET.id);
  assert.deepEqual(findData(byId, { query: 'glacier' }, { topicIds: ['demo-geo-1a'] }).datasets.map((d) => d.id), [DATASET.id]);
  assert.equal(findData(byId, { query: 'the data' }, {}).datasets.length, 2, 'only filler words: as no query, the whole library');
});

test('a graph the library has needs no web search; Learn searches are cut at 60 s, Research keeps 110 s', async () => {
  const byId = new Map([[DATASET.id, checkDataset(DATASET).dataset]]);
  assert.equal(libraryMatch(byId, 'Show me the climate of the made-up town')?.id, DATASET.id);
  assert.equal(libraryMatch(byId, 'Show me a tropical rainforest'), null, 'one word is not enough');
  assert.equal(asksForGraph('Can you draw a graph?'), true);
  assert.equal(asksForGraph('What is a spit?'), false);
  assert.equal(asksForGraph('Show me a hydrograph of the Storm Desmond flood on the River Eden'), true);
  assert.equal(asksForGraph('Draw a population pyramid for Japan'), true);
  assert.equal(asksForGraph('Show me a photograph of the paragraph'), false);

  const run = async (route, text) => {
    const dir = await libraryDir({ [`${DATASET.id}.json`]: DATASET });
    clearDatasetCache();
    const store = {
      dir, events: [], status: () => ({ ready: true }),
      async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
      async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
      async logEvent(type, options = {}) { const e = makeEvent(type, options); this.events.push(e); return e; },
    };
    const mock = createMockAi({ replies: {
      [MODELS.conversation]: () => JSON.stringify({ reply: 'A reply?', replyType: 'other', taskSpecific: false, wellbeingLevel: 0, sources: [], graphs: [] }),
      [MODELS.checker]: () => JSON.stringify({ leak: false, reason: '' }),
    } });
    const seen = [];
    const ai = { ...mock, ask: (o) => { if (o.model === MODELS.conversation) seen.push(o); return mock.ask(o); } };
    const call = async (method, url, body) => handleApi({
      match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => curriculum,
      getAi: () => ({ ai, models: MODELS }), aiCeiling: null, settings: {}, log: silent,
    });
    const c = (await call('POST', '/api/conversations', { route, topicId: 'demo-geo-1a' })).body.conversation;
    assert.equal((await call('POST', `/api/conversations/${c.id}/messages`, { text })).status, 201);
    await rm(dir, { recursive: true, force: true });
    return seen[0];
  };
  const asked = await run('learn', 'Show me a graph of the climate of the made-up town');
  assert.equal(asked.tools, undefined, 'no searching try when the library has it');
  const learn = await run('learn', 'Show me a graph of rainfall in Mumbai');
  assert.ok(learn.tools?.length, 'a searching try');
  assert.equal(learn.timeoutMs, 60_000);
  // WP-153h (A-034): research too skips the web for a graph the library has, and gets the figures up front
  const research = await run('research', 'Show me a graph of the climate of the made-up town');
  assert.equal(research.tools, undefined);
  assert.match(research.system + research.prompt, /climate-made-up-town/);
  const researchWeb = await run('research', 'Show me a graph of rainfall in Mumbai');
  assert.ok(researchWeb.tools?.length);
  assert.equal(researchWeb.timeoutMs, 110_000);
  // a fact question naming a dataset: research gets the figures for its reply and may still search
  const fact = await run('research', 'What is the climate of the made-up town like?');
  assert.match(fact.system + fact.prompt, /climate-made-up-town/);
  assert.match(fact.system + fact.prompt, /for any numbers you give/);
  assert.ok(fact.tools?.length, 'facts do not stop a search');
  // plan gets figures up front only for a graph
  const plan = await run('plan', 'What is the climate of the made-up town like?');
  assert.doesNotMatch(plan.system + plan.prompt, /climate-made-up-town/);
});

test('read_data with no query in a chat with no topic lists the library', () => {
  const byId = new Map([[DATASET.id, checkDataset(DATASET).dataset]]);
  assert.deepEqual(findData(byId, {}, { topicIds: [] }).datasets.map((d) => d.id), [DATASET.id]);
  assert.deepEqual(findData(byId, {}, { topicIds: ['another-topic'] }).datasets, []);
});

test('a looping tutor: read_data stops after its limit; the log names each look-up; a clear match is given up front', async () => {
  const byId = new Map([[DATASET.id, checkDataset(DATASET).dataset]]);
  const { wrapToolHandler } = await import('../server/ai/tools.js');
  const seen = [];
  const run = wrapToolHandler(readDataTool({ getDatasets: async () => byId }), { onCall: (c) => seen.push(c.detail) });
  for (let i = 0; i < READ_DATA_LIMIT; i += 1) assert.doesNotMatch(await run({ id: DATASET.id }), /already looked/);
  assert.match(await run({ query: 'his own words here' }), /already looked/);
  assert.ok(READ_DATA_STOP.includes('read_data'));
  assert.deepEqual(seen, [`id ${DATASET.id}: figures`, `id ${DATASET.id}: figures`, `id ${DATASET.id}: figures`, `id ${DATASET.id}: figures`, 'query 4 words: stopped']);
  // the brief: the matching dataset's id and figures, ready for the instructions; nothing when none fits
  const brief = libraryBrief(byId, 'Show me a graph of the climate of the made-up town');
  assert.match(brief, /climate-made-up-town/);
  assert.match(brief, /"rainfall":\[260/);
  assert.equal(libraryBrief(byId, 'Show me a graph of rainfall in Mumbai'), '');
});

test('libraryUse (WP-153h, A-034): checked figures for facts in research, learn and revise; graphs everywhere', () => {
  const byId = new Map([[DATASET.id, checkDataset(DATASET).dataset]]);
  assert.deepEqual(DATA_FACT_ROUTES, ['research', 'learn', 'revise']);
  for (const route of DATA_FACT_ROUTES) {
    const use = libraryUse(byId, 'How wet is the made-up town in the tropical summer?', route);
    assert.deepEqual(use.ids, [DATASET.id], route);
    assert.equal(use.skipWeb, false, 'a fact question may still search');
    assert.match(use.brief, /for any numbers you give/);
    assert.match(use.brief, /"publisher":"Example"/);
  }
  for (const route of ['plan', 'review']) {
    assert.deepEqual(libraryUse(byId, 'How wet is the made-up town in the tropical summer?', route), { brief: '', ids: [], skipWeb: false });
    const graph = libraryUse(byId, 'Draw a graph of the made-up town climate', route);
    assert.equal(graph.skipWeb, true);
    assert.match(graph.brief, /To draw one/);
  }
  assert.equal(libraryUse(byId, 'What is a spit?', 'learn').brief, '', 'nothing when no dataset is named');
  assert.equal(libraryUse(byId, 'Tell me about the tropical rainforest', 'learn').brief, '', 'one matching word is not enough');
  // a fact question needs one of its words in the title: keywords alone (general words) bring no figures
  const general = new Map([[DATASET.id, checkDataset({ ...DATASET, keywords: ['water cycle', 'tropical'] }).dataset]]);
  assert.equal(libraryUse(general, 'Explain the tropical water cycle', 'learn').brief, '');
  assert.ok(libraryUse(general, 'Explain the tropical water cycle with a graph', 'learn').brief, 'a graph request may match on keywords');
});

test('scatter points may be named: the names are checked, drawn beside a few points and listed in the table', () => {
  const raw = { type: 'scatter', title: 'GII and GDP', description: 'Richer countries tend to be more equal.', xLabel: 'GDP', yLabel: 'GII',
    series: [{ name: 'Countries', points: [[1000, 0.6], [50000, 0.05], [20000, 0.13]], labels: ['Afghanistan', 'Belgium', 'China'] }] };
  const { graph } = checkGraph(raw);
  assert.deepEqual(graph.series[0].labels, ['Afghanistan', 'Belgium', 'China']);
  assert.equal(checkGraph({ ...raw, series: [{ ...raw.series[0], labels: ['Only one'] }] }).graph.series[0].labels, undefined, 'labels must match the points');
  assert.deepEqual(tableModel(graph).rows[1], ['Belgium', '50000', '0.05']);
  const fig = renderGraph(doc, { ...graph, origin: 'illustrative', source: null });
  assert.deepEqual(fig.all('title').map((t) => t.textContent), ['Afghanistan', 'Belgium', 'China']);
  assert.deepEqual(fig.all('text').filter((t) => String(t.attrs.class).includes('g-point')).map((t) => t.textContent), ['Afghanistan', 'Belgium', 'China']);
});

test('a hydrograph may use days: the axis and table say so', () => {
  const { graph } = checkGraph({ type: 'hydrograph', title: 'Daily flow', description: 'A flood.', timeUnit: 'days', xLabel: 'Day in December',
    hours: [1, 2, 3], discharge: [150, 1150, 320], rainfall: [5, 77, 1] });
  assert.equal(graph.timeUnit, 'days');
  assert.equal(plotModel(graph).xLabel, 'Day in December');
  assert.equal(tableModel(graph).headers[0], 'Day in December');
  const plain = checkGraph({ type: 'hydrograph', title: 'T', description: 'D', timeUnit: 'days', hours: [1, 2, 3], discharge: [1, 2, 1] }).graph;
  assert.equal(plotModel(plain).xLabel, GRAPH_TEXT.days);
  assert.equal(checkGraph({ type: 'hydrograph', title: 'T', description: 'D', hours: [0, 1, 2], discharge: [1, 2, 1] }).graph.timeUnit, undefined);
});
