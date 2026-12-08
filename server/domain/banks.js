// WP-151 (A-027 §4): the question banks. Each unit's bank is a private file,
// curriculum/<qualificationId>/question-bank/<unitId>.json, made outside the app and reviewed before it
// is added (docs/question-bank-kit in the storage repository). Every question is checked here: one that
// fails the checks is left out (and named in the log), so a bad question never reaches the screen and
// never stops a quiz. The banks are read again at most once a minute, so a newly added bank is used
// without a restart.
// WP-153b (A-036): a question may name a dataset from the checked data library (datasetId). The quiz draws
// that dataset's graph with its source, and the marker reads its figures. A question whose dataset is
// missing is left out and named in the log. Such questions don't become flashcards.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { getDatasets } from './datasets.js';
import { withDataset } from './exam-banks.js';
import { DATASET_ID_PATTERN } from '../../web/shared/graph.js';

export const BANK_DIR = 'question-bank';
export const BANK_TYPES = Object.freeze(['mcq', 'true-false', 'short', 'calculation', 'recall', 'apply']);
export const BANK_LIMITS = Object.freeze({ id: 80, prompt: 1500, option: 300, text: 2000, points: 8, marks: 10, accepted: 30 });
const CACHE_MS = 60_000;

const str = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const strList = (v, max, n) => (Array.isArray(v) && v.length && v.length <= n && v.every((x) => str(x, max)) ? v.map((x) => x.trim()) : null);

/** One question from a bank file, checked and tidied; or { problem } saying why it can't be used. */
export function checkQuestion(raw, topicId) {
  if (!raw || typeof raw !== 'object') return { problem: 'not an object' };
  const id = str(raw.id, BANK_LIMITS.id);
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return { problem: 'bad id' };
  const type = raw.type;
  if (!BANK_TYPES.includes(type)) return { problem: `${id}: unknown type` };
  const prompt = str(raw.prompt, BANK_LIMITS.prompt);
  const explanation = str(raw.explanation, BANK_LIMITS.text);
  if (!prompt || !explanation) return { problem: `${id}: no prompt or explanation` };
  const marks = Number.isInteger(raw.marks) && raw.marks >= 1 && raw.marks <= BANK_LIMITS.marks ? raw.marks : null;
  if (!marks) return { problem: `${id}: bad marks` };
  const q = {
    id, topicId, type, prompt, explanation, marks,
    difficulty: [1, 2, 3].includes(raw.difficulty) ? raw.difficulty : 2,
    misconception: str(raw.misconception, 200),
    variantGroup: str(raw.variantGroup, 80),
  };
  if (raw.datasetId !== undefined && raw.datasetId !== null) {
    if (typeof raw.datasetId !== 'string' || !DATASET_ID_PATTERN.test(raw.datasetId)) return { problem: `${id}: bad dataset id` };
    q.datasetId = raw.datasetId;
  }
  if (type === 'mcq') {
    const options = strList(raw.options, BANK_LIMITS.option, 4);
    if (!options || options.length !== 4 || new Set(options.map((o) => o.toLowerCase())).size !== 4) return { problem: `${id}: needs four different options` };
    if (!Number.isInteger(raw.answer) || raw.answer < 0 || raw.answer > 3) return { problem: `${id}: bad answer` };
    return { question: { ...q, options, answer: raw.answer } };
  }
  if (type === 'true-false') {
    if (typeof raw.answer !== 'boolean') return { problem: `${id}: answer must be true or false` };
    return { question: { ...q, answer: raw.answer } };
  }
  if (type === 'short') {
    const accepted = strList(raw.answer, 120, BANK_LIMITS.accepted);
    if (!accepted) return { problem: `${id}: needs accepted answers` };
    return { question: { ...q, answer: accepted } };
  }
  if (type === 'calculation') {
    const a = raw.answer;
    if (!a || typeof a !== 'object' || !Number.isFinite(a.value) || !(Number.isFinite(a.tolerance) && a.tolerance >= 0)) return { problem: `${id}: bad calculation answer` };
    return { question: { ...q, answer: { value: a.value, tolerance: a.tolerance, unit: str(a.unit, 40) }, working: str(raw.working, BANK_LIMITS.text) } };
  }
  // recall and apply: marked against the marking points
  const markingPoints = strList(raw.markingPoints, BANK_LIMITS.option * 2, BANK_LIMITS.points);
  if (!markingPoints) return { problem: `${id}: needs marking points` };
  const markingNote = str(raw.markingNote, 200);
  if (!markingNote && markingPoints.length !== marks) return { problem: `${id}: marks don't match the marking points` };
  return { question: { ...q, markingPoints, markingNote, exampleAnswer: str(raw.exampleAnswer, BANK_LIMITS.text) } };
}

/**
 * Every bank in the storage clone. Returns { byTopic: Map(topicId → [question]), byId: Map, problems }.
 * curriculum: when given, a question's topic must exist in it (its qualId and unitId come from there).
 * datasets: the data library's Map(id → dataset), for questions that name one.
 */
export async function loadBanks({ storageDir, curriculum = null, datasets = null, read = readFile, list = readdir } = {}) {
  const out = { byTopic: new Map(), byId: new Map(), problems: [] };
  if (!storageDir) return out;
  let quals = [];
  try { quals = await list(path.join(storageDir, 'curriculum'), { withFileTypes: true }); } catch { return out; }
  for (const q of quals) {
    if (!q.isDirectory()) continue;
    let files = [];
    try { files = await list(path.join(storageDir, 'curriculum', q.name, BANK_DIR)); } catch { continue; }
    for (const name of files.filter((f) => /^[A-Za-z0-9_-]+\.json$/.test(f)).sort()) {
      let bank;
      try { bank = JSON.parse(await read(path.join(storageDir, 'curriculum', q.name, BANK_DIR, name), 'utf8')); } catch {
        out.problems.push(`${q.name}/${name}: not readable JSON`);
        continue;
      }
      for (const t of Array.isArray(bank?.topics) ? bank.topics : []) {
        const topicId = str(t?.topicId, 80);
        const topic = topicId ? curriculum?.topics?.get?.(topicId) : null;
        if (!topicId || (curriculum && !topic)) { out.problems.push(`${q.name}/${name}: unknown topic ${topicId ?? '?'}`); continue; }
        for (const raw of Array.isArray(t.questions) ? t.questions : []) {
          const { question, problem } = checkQuestion(raw, topicId);
          if (problem) { out.problems.push(`${q.name}/${name}: ${problem}`); continue; }
          if (out.byId.has(question.id)) { out.problems.push(`${q.name}/${name}: ${question.id}: duplicate id`); continue; }
          const full = { ...question, qualId: topic?.qualId ?? q.name, unitId: topic?.unitId ?? null };
          if (full.datasetId) {
            const fig = withDataset({ datasetId: full.datasetId }, datasets);
            if (!fig) { out.problems.push(`${q.name}/${name}: ${full.id}: dataset ${full.datasetId} not found, so the question is left out`); continue; }
            full.graph = fig.graph;
            full.dataText = fig.dataText;
          }
          out.byId.set(full.id, full);
          if (!out.byTopic.has(topicId)) out.byTopic.set(topicId, []);
          out.byTopic.get(topicId).push(full);
        }
      }
    }
  }
  return out;
}

let cache = null;
/** loadBanks, kept for a minute. log: problems are named once per load (IDs and reasons only). */
export async function getBanks(store, curriculum, { log = console, now = Date.now(), load = loadBanks, data = getDatasets } = {}) {
  const key = `${store?.dir ?? ''}|${curriculum?.topics?.size ?? 0}`;
  if (cache && cache.key === key && now - cache.at < CACHE_MS) return cache.value;
  let datasets = null;
  try { datasets = (await data(store, curriculum, { log, now })).byId; } catch { /* data questions are left out */ }
  const value = await load({ storageDir: store?.dir, curriculum, datasets });
  if (value.problems.length) log.error?.(`[banks] ${value.problems.length} question(s) left out: ${value.problems.slice(0, 10).join('; ')}`);
  cache = { key, at: now, value };
  return value;
}
export function clearBankCache() { cache = null; }
