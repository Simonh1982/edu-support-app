// WP-153 (A-033 §3): the checked data library. Each dataset is a private file,
// curriculum/<qualificationId>/datasets/<id>.json, holding real figures gathered from a named source and
// checked before it is added. The tutor finds them with read_data and names one by its id; the server
// then draws the library's own figures, so they can't be miscopied. A file that fails the checks is left
// out and named in the log. Read again at most once a minute, so a new dataset is used without a restart.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { checkGraph, DATASET_ID_PATTERN } from '../../web/shared/graph.js';

export const DATASET_DIR = 'datasets';
export const DATASET_LIMITS = Object.freeze({ title: 160, keyword: 60, keywords: 20, topics: 40, publisher: 120, period: 60, note: 600 });
const CACHE_MS = 60_000;

const str = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** One dataset file, checked: { dataset } or { problem }. curriculum: when given, topicIds must exist. */
export function checkDataset(raw, { curriculum = null } = {}) {
  if (!isObject(raw)) return { problem: 'not an object' };
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!DATASET_ID_PATTERN.test(id)) return { problem: 'bad id' };
  const title = str(raw.title, DATASET_LIMITS.title);
  if (!title) return { problem: `${id}: no title` };
  const s = isObject(raw.source) ? raw.source : {};
  const sourceTitle = str(s.title, 200);
  let url = null;
  try { url = typeof s.url === 'string' && new URL(s.url).protocol === 'https:' ? new URL(s.url).href : null; } catch { url = null; }
  if (!sourceTitle || !url) return { problem: `${id}: needs a source title and an https address` };
  if (typeof raw.checkedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.checkedAt)) return { problem: `${id}: needs checkedAt (YYYY-MM-DD)` };
  const { graph, problem } = checkGraph(raw.graph);
  if (!graph) return { problem: `${id}: graph: ${problem}` };
  const keywords = Array.isArray(raw.keywords) ? raw.keywords.map((k) => str(k, DATASET_LIMITS.keyword)).filter(Boolean).slice(0, DATASET_LIMITS.keywords) : [];
  const topicIds = Array.isArray(raw.topicIds) ? raw.topicIds.filter((t) => typeof t === 'string').slice(0, DATASET_LIMITS.topics) : [];
  if (curriculum) {
    const unknown = topicIds.find((t) => !curriculum.topics?.get?.(t));
    if (unknown) return { problem: `${id}: unknown topic ${unknown}` };
  }
  return {
    dataset: {
      id, title, keywords, topicIds, checkedAt: raw.checkedAt, graph,
      source: { title: sourceTitle, url, publisher: str(s.publisher, DATASET_LIMITS.publisher), period: str(s.period, DATASET_LIMITS.period) },
      note: str(raw.note, DATASET_LIMITS.note),
    },
  };
}

/** Every dataset in the storage clone: { byId: Map, problems }. */
export async function loadDatasets({ storageDir, curriculum = null, read = readFile, list = readdir } = {}) {
  const out = { byId: new Map(), problems: [] };
  if (!storageDir) return out;
  let quals = [];
  try { quals = await list(path.join(storageDir, 'curriculum'), { withFileTypes: true }); } catch { return out; }
  for (const q of quals) {
    if (!q.isDirectory()) continue;
    let files = [];
    try { files = await list(path.join(storageDir, 'curriculum', q.name, DATASET_DIR)); } catch { continue; }
    for (const name of files.filter((f) => /^[a-z0-9-]+\.json$/.test(f)).sort()) {
      let raw;
      try { raw = JSON.parse(await read(path.join(storageDir, 'curriculum', q.name, DATASET_DIR, name), 'utf8')); } catch {
        out.problems.push(`${q.name}/${name}: not readable JSON`);
        continue;
      }
      const { dataset, problem } = checkDataset(raw, { curriculum });
      if (problem) { out.problems.push(`${q.name}/${name}: ${problem}`); continue; }
      if (`${dataset.id}.json` !== name) { out.problems.push(`${q.name}/${name}: id doesn't match the file name`); continue; }
      if (out.byId.has(dataset.id)) { out.problems.push(`${q.name}/${name}: duplicate id`); continue; }
      out.byId.set(dataset.id, { ...dataset, qualId: q.name });
    }
  }
  return out;
}

let cache = null;
/** loadDatasets, kept for a minute; problems are named in the log once per load. */
export async function getDatasets(store, curriculum, { log = console, now = Date.now(), load = loadDatasets } = {}) {
  const key = `${store?.dir ?? ''}|${curriculum?.topics?.size ?? 0}`;
  if (cache && cache.key === key && now - cache.at < CACHE_MS) return cache.value;
  const value = await load({ storageDir: store?.dir, curriculum });
  if (value.problems.length) log.error?.(`[datasets] ${value.problems.length} left out: ${value.problems.slice(0, 10).join('; ')}`);
  cache = { key, at: now, value };
  return value;
}
export function clearDatasetCache() { cache = null; }

// Words that say nothing about which dataset is wanted
const STOP = new Set(['a', 'an', 'and', 'the', 'of', 'in', 'on', 'for', 'to', 'at', 'by', 'from', 'with', 'since', 'how', 'what',
  'data', 'graph', 'chart', 'figures', 'figure', 'show', 'real', 'checked', 'about', 'over', 'time', 'uk', 'world', 'global']);
/** Crude stems, so coast, coasts and coastal match: lower case, letters and digits, first 5 characters. */
export function stemsOf(text) {
  return String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1 && !STOP.has(w)).map((w) => w.slice(0, 5));
}
const queryStems = (q) => [...new Set(stemsOf(typeof q === 'string' ? q : ''))].slice(0, 10);

/**
 * What read_data returns. args: { id? , query? }. scope: { topicIds } of this request.
 * With an id: that dataset (figures and source). Otherwise: up to 10 matches, best first, for the query's
 * words (any of them; word endings may differ), or, with no query or no match, those linked to this request's topics.
 */
export function findData(byId, args = {}, scope = {}) {
  const use = 'To draw one, add a graph with only "datasetId": "<id>"; the app fills in the checked figures, title and source.';
  const id = typeof args.id === 'string' ? args.id.trim() : '';
  if (id) {
    const d = byId.get(id);
    if (!d) return { error: 'No dataset with that id.' };
    return { id: d.id, title: d.title, source: d.source, note: d.note, graph: d.graph, use };
  }
  const topics = new Set(Array.isArray(scope.topicIds) ? scope.topicIds : []);
  const all = [...byId.values()];
  const onTopic = all.filter((d) => d.topicIds.some((t) => topics.has(t)));
  const words = queryStems(args.query);
  // ranked by how many of the query's words match (word endings may differ); no match → this chat's topics
  // a chat with no topic and no query: every dataset (the list is short), not nothing
  let picked = topics.size ? onTopic : words.length ? [] : all;
  if (words.length) {
    const scored = all.map((d) => {
      const hay = new Set(stemsOf(`${d.title} ${d.keywords.join(' ')} ${d.graph.type}`));
      return { d, score: words.filter((w) => hay.has(w)).length + (topics.size && d.topicIds.some((t) => topics.has(t)) ? 0.5 : 0) };
    }).filter((x) => x.score >= 1).sort((a, b) => b.score - a.score);
    if (scored.length) picked = scored.map((x) => x.d);
  }
  return {
    datasets: picked.slice(0, 10).map((d) => ({ id: d.id, title: d.title, type: d.graph.type, source: d.source.title })),
    more: Math.max(0, picked.length - 10),
    ...(picked.length ? { use } : { note: 'No checked data matches. Draw illustrative figures only if a graph still helps; say they are approximate.' }),
  };
}

/** His message asks for a graph, chart or figures (so a library match makes a web search needless). */
export function asksForGraph(text) {
  // WP-153e live check: "hydrograph" alone must count too, or the tutor also searches the web and runs out of time
  return /\b(graphs?|hydrographs?|climographs?|histograms?|pyramids?|scatter|charts?|plot|diagram|figures|data|statistics|stats)\b/i.test(String(text ?? ''));
}

/**
 * The dataset his message plainly names: at least two of its words match the dataset's title or keywords
 * (word endings may differ). Best first; null when none does.
 */
export function libraryMatch(byId, text) {
  return libraryMatches(byId, text)[0] ?? null;
}

/** Every dataset his message plainly names (two or more words), best first. */
export function libraryMatches(byId, text) {
  return scoredMatches(byId, text).map((x) => x.d);
}

// { d, score, inTitle } for each dataset two or more of his words name, best first; inTitle: one of them is in its title
function scoredMatches(byId, text) {
  const words = [...new Set(stemsOf(String(text ?? '').slice(0, 2000)))];
  if (!words.length || !byId?.size) return [];
  const scored = [];
  for (const d of byId.values()) {
    const title = new Set(stemsOf(d.title));
    const hay = new Set([...title, ...stemsOf(d.keywords.join(' '))]);
    const hits = words.filter((w) => hay.has(w));
    if (hits.length >= 2) scored.push({ d, score: hits.length, inTitle: hits.some((w) => title.has(w)) });
  }
  return scored.sort((a, b) => b.score - a.score);
}

/**
 * The datasets a question (not a graph request) is really about (WP-153h): one of his words is in the title,
 * and the match is nearly as strong as the best, so general words such as "water cycle" bring no figures.
 */
export function factMatches(byId, text, limit = 2) {
  const found = scoredMatches(byId, text).filter((x) => x.inTitle);
  if (!found.length) return [];
  return found.filter((x) => x.score >= found[0].score - 1).slice(0, limit).map((x) => x.d);
}

/**
 * The checked data a message plainly names, written into the tutor's instructions, so it can draw and
 * discuss it without calling read_data (live check, 7 Dec 2026: the tutor called read_data again and again
 * until the call timed out). Up to `limit` datasets, with their figures and sources; '' when none match.
 * graph: he asked for a graph (WP-153h: otherwise the figures are for facts in the reply).
 */
export function libraryBrief(byId, text, limit = 3, { graph = true } = {}) {
  const found = graph ? libraryMatches(byId, text).slice(0, limit) : factMatches(byId, text, limit);
  if (!found.length) return '';
  const lines = found.map((d) => JSON.stringify({ id: d.id, title: d.title, source: d.source.title, publisher: d.source.publisher, period: d.source.period, note: d.note, graph: d.graph }));
  const use = graph
    ? 'To draw one, add a graph with only "datasetId": "<id>"; the app draws the figures, title and source. Use these figures in your explanation.'
    : 'Use these checked figures for any numbers you give about them, with the year and a short source name (for example "World Bank, 2025"), and only the figures that help the point. Add a graph (only "datasetId": "<id>") only if seeing the shape would help.';
  return ['Checked data from the app\'s library that fits this message (you do not need read_data for these):', ...lines, use].join('\n');
}

/** WP-153h (A-034): chats that get checked figures whenever a message names a dataset, not only for a graph. */
export const DATA_FACT_ROUTES = Object.freeze(['research', 'learn', 'revise']);

/**
 * What the library gives one message (WP-153h, A-034): `brief` (figures for the instructions, or ''),
 * `ids` (the datasets in it) and `skipWeb` (he asked for a graph the library has, so no web search, on every route).
 * In the other chats the figures come up front only for a graph request.
 */
export function libraryUse(byId, text, route) {
  const graph = asksForGraph(text);
  if (!graph && !DATA_FACT_ROUTES.includes(route)) return { brief: '', ids: [], skipWeb: false };
  const found = graph ? libraryMatches(byId, text).slice(0, 3) : factMatches(byId, text, 2);
  if (!found.length) return { brief: '', ids: [], skipWeb: false };
  return { brief: libraryBrief(byId, text, found.length, { graph }), ids: found.map((d) => d.id), skipWeb: graph };
}
