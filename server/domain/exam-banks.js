// WP-152 (A-029 §2–§3): the exam-question banks and their mark schemes. Each unit's exam bank is a
// private file, curriculum/<qualificationId>/exam-bank/<unitId>.json, made outside the app and reviewed
// before it is added (docs/question-bank-kit in the storage repository). Each subject's mark tariffs
// (marks, assessment-objective split, command words, and either a points rule or level descriptors) are
// in curriculum/<qualificationId>/mark-schemes.json. Every question is checked against its tariff here: one
// that fails is left out (and named in the log), so a bad question never reaches the screen. The banks
// are read again at most once a minute, so a newly added bank is used without a restart.
// WP-156 (A-030): real past-paper questions, one file per paper, in curriculum/<qual>/exam-bank/past-papers/,
// are checked the same way and carry a pastPaper label (series, paper, question number); they join the
// same topic lists. Each tariff may carry examinerAdvice (from the examiners' reports) for the marker.
// Past-paper figures (A-030 images): a figure may name an image file (a photo, map or chart cropped from the
// paper) in curriculum/<qual>/exam-bank/img/. A missing file is named in the log and the figure keeps its text.
// WP-153i (A-035): a data-response figure may name a dataset from the checked data library (datasetId): the
// page draws that dataset's graph with its source, and the marker reads its figures as a table. A question
// whose dataset is missing is left out and named in the log. A figure marked illustrative: true has made-up
// figures, and the page labels it so.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { getDatasets } from './datasets.js';
import { DATASET_ID_PATTERN, tableModel } from '../../web/shared/graph.js';

export const EXAM_DIR = 'exam-bank';
export const PAST_DIR = 'past-papers';
export const IMG_DIR = 'img';
export const IMAGE_NAME = /^[a-z0-9][a-z0-9-]{0,78}\.(jpg|png)$/;
export const MARK_SCHEME_FILE = 'mark-schemes.json';
export const EXAM_LIMITS = Object.freeze({ id: 80, prompt: 1500, figureTitle: 300, figureText: 3000, point: 400, points: 10, note: 1500, model: 9000, notes: 8, tip: 600, marks: 40 });
const CACHE_MS = 60_000;
const AO_KEY = /^AO[1-4]$/;

const str = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const strList = (v, max, n) => (Array.isArray(v) && v.length && v.length <= n && v.every((x) => str(x, max)) ? v.map((x) => x.trim()) : null);
const sameAo = (a, b) => {
  const ka = Object.keys(a ?? {}).sort();
  const kb = Object.keys(b ?? {}).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
};

/** One tariff from a mark-scheme file, checked; or null. */
export function checkTariff(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = str(raw.id, 40);
  const marks = Number.isInteger(raw.marks) && raw.marks >= 1 && raw.marks <= EXAM_LIMITS.marks ? raw.marks : null;
  if (!id || !marks || !['points', 'levels'].includes(raw.marking)) return null;
  const ao = raw.ao && typeof raw.ao === 'object' && Object.entries(raw.ao).every(([k, v]) => AO_KEY.test(k) && Number.isInteger(v) && v >= 0) ? { ...raw.ao } : null;
  if (!ao || Object.values(ao).reduce((n, v) => n + v, 0) !== marks) return null;
  const commandWords = strList(raw.commandWords, 30, 10)?.map((w) => w.toLowerCase());
  if (!commandWords) return null;
  const t = { id, marks, marking: raw.marking, ao, commandWords, examinerAdvice: strList(raw.examinerAdvice, EXAM_LIMITS.point, 8) ?? [] };
  if (raw.marking === 'points') {
    const rule = str(raw.rule, EXAM_LIMITS.note);
    return rule ? { ...t, rule } : null;
  }
  const levels = Array.isArray(raw.levels) ? raw.levels.map((l) => ({
    level: l?.level,
    marks: Array.isArray(l?.marks) && l.marks.length === 2 && l.marks.every(Number.isInteger) ? [...l.marks] : null,
    descriptor: strList(l?.descriptor, EXAM_LIMITS.point, 8),
  })) : [];
  // levels 1, 2, 3… with bands that run on from each other and end at the tariff's marks
  let next = 1;
  for (const [i, l] of levels.entries()) {
    if (l.level !== i + 1 || !l.marks || !l.descriptor || l.marks[0] !== next || l.marks[1] < l.marks[0]) return null;
    next = l.marks[1] + 1;
  }
  if (!levels.length || next !== marks + 1) return null;
  return { ...t, levels, ao1OnlyCap: str(raw.ao1OnlyCap, EXAM_LIMITS.note) };
}

/** One exam question, checked against its tariff; or { problem } saying why it can't be used. */
export function checkExamQuestion(raw, topicId, tariffs) {
  if (!raw || typeof raw !== 'object') return { problem: 'not an object' };
  const id = str(raw.id, EXAM_LIMITS.id);
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return { problem: 'bad id' };
  if (raw.type !== 'exam') return { problem: `${id}: not an exam question` };
  const tariff = tariffs.get(raw.tariff);
  if (!tariff) return { problem: `${id}: unknown tariff` };
  if (raw.marks !== tariff.marks || !sameAo(raw.ao, tariff.ao)) return { problem: `${id}: marks or AO split don't match the tariff` };
  const commandWord = str(raw.commandWord, 30)?.toLowerCase();
  if (!commandWord || !tariff.commandWords.includes(commandWord)) return { problem: `${id}: command word doesn't match the tariff` };
  const prompt = str(raw.prompt, EXAM_LIMITS.prompt);
  const modelAnswer = str(raw.modelAnswer, EXAM_LIMITS.model);
  if (!prompt || !modelAnswer) return { problem: `${id}: no prompt or model answer` };
  let figure = null;
  if (raw.figure) {
    const title = str(raw.figure.title, EXAM_LIMITS.figureTitle);
    const text = str(raw.figure.text, EXAM_LIMITS.figureText);
    const datasetId = raw.figure.datasetId === undefined || raw.figure.datasetId === null ? null : String(raw.figure.datasetId);
    if (datasetId !== null && !DATASET_ID_PATTERN.test(datasetId)) return { problem: `${id}: bad figure dataset id` };
    if (datasetId && (raw.figure.image || raw.figure.illustrative === true)) return { problem: `${id}: a dataset figure has no image and isn't illustrative` };
    if (!datasetId && (!title || !text)) return { problem: `${id}: bad figure` };
    if (raw.figure.image !== undefined && raw.figure.image !== null && !IMAGE_NAME.test(String(raw.figure.image))) return { problem: `${id}: bad figure image name` };
    figure = {
      title, text,
      ...(raw.figure.image ? { image: raw.figure.image } : {}),
      ...(datasetId ? { datasetId } : {}),
      ...(raw.figure.illustrative === true ? { illustrative: true } : {}),
    };
  }
  const ic = raw.indicativeContent;
  const aos = ic && typeof ic === 'object' ? Object.keys(ic) : [];
  if (!aos.length || !aos.every((k) => AO_KEY.test(k) && tariff.ao[k]) || !aos.every((k) => strList(ic[k], EXAM_LIMITS.point, EXAM_LIMITS.points))) return { problem: `${id}: bad indicative content` };
  const indicativeContent = Object.fromEntries(aos.sort().map((k) => [k, ic[k].map((x) => x.trim())]));
  const markingNote = str(raw.markingNote, EXAM_LIMITS.note);
  const levelGuide = str(raw.levelGuide, EXAM_LIMITS.note);
  if (tariff.marking === 'points' && !markingNote) return { problem: `${id}: needs a marking note` };
  let pastPaper = null;
  if (raw.pastPaper) {
    const pp = raw.pastPaper;
    const series = str(pp.series, 40);
    const number = str(pp.question, 20);
    if (!series || !Number.isInteger(pp.paper) || pp.paper < 1 || pp.paper > 4 || !number) return { problem: `${id}: bad pastPaper` };
    pastPaper = { series, paper: pp.paper, question: number };
  }
  return {
    question: {
      id, topicId, type: 'exam', tariff: tariff.id, marks: tariff.marks, commandWord, ao: { ...tariff.ao }, prompt, figure,
      indicativeContent, markingNote: tariff.marking === 'points' ? markingNote : null, levelGuide: tariff.marking === 'levels' ? levelGuide : null,
      modelAnswer, modelNotes: strList(raw.modelNotes, EXAM_LIMITS.point, EXAM_LIMITS.notes) ?? [],
      examinerTip: str(raw.examinerTip, EXAM_LIMITS.tip),
      difficulty: [1, 2, 3].includes(raw.difficulty) ? raw.difficulty : 2,
      pastPaper,
    },
  };
}

/** A dataset's figures as text for the marker: its source line, then "a | b | c" rows. */
export function datasetText(d) {
  const t = tableModel(d.graph);
  const src = [d.source.publisher, d.source.title, d.source.period].filter(Boolean).join(', ');
  const rows = t ? [t.headers, ...t.rows].map((r) => r.join(' | ')) : [];
  return [`Source: ${src}`, ...rows].join('\n');
}

/** A figure with its dataset filled in, or null when the dataset isn't in the library. */
export function withDataset(figure, datasets) {
  const d = datasets?.get?.(figure.datasetId);
  if (!d) return null;
  return {
    ...figure,
    title: figure.title ?? d.title,
    graph: { ...d.graph, datasetId: d.id, origin: 'library', source: { ...d.source } },
    dataText: datasetText(d),
  };
}

async function readJson(read, file) {
  try { return JSON.parse(await read(file, 'utf8')); } catch { return undefined; }
}

/**
 * Every exam bank in the storage clone. Returns { byTopic: Map(topicId → [question]), byId: Map,
 * schemes: Map(qualId → { general, tariffs: Map }), problems }. curriculum: when given, a question's topic
 * must exist in it.
 */
export async function loadExamBanks({ storageDir, curriculum = null, datasets = null, read = readFile, list = readdir } = {}) {
  const out = { byTopic: new Map(), byId: new Map(), schemes: new Map(), problems: [] };
  if (!storageDir) return out;
  let quals = [];
  try { quals = await list(path.join(storageDir, 'curriculum'), { withFileTypes: true }); } catch { return out; }
  for (const q of quals) {
    if (!q.isDirectory()) continue;
    const jsonFiles = async (rel) => {
      try { return (await list(path.join(storageDir, 'curriculum', q.name, rel))).filter((f) => /^[A-Za-z0-9_-]+\.json$/.test(f)).sort().map((f) => `${rel}/${f}`); } catch { return []; }
    };
    const files = [...await jsonFiles(EXAM_DIR), ...await jsonFiles(`${EXAM_DIR}/${PAST_DIR}`)];
    if (!files.length) continue;
    const raw = await readJson(read, path.join(storageDir, 'curriculum', q.name, MARK_SCHEME_FILE));
    const tariffs = new Map();
    for (const t of Array.isArray(raw?.tariffs) ? raw.tariffs : []) {
      const tariff = checkTariff(t);
      if (tariff) tariffs.set(tariff.id, tariff);
      else out.problems.push(`${q.name}/${MARK_SCHEME_FILE}: tariff ${t?.id ?? '?'} is faulty`);
    }
    if (!tariffs.size) { out.problems.push(`${q.name}: no usable mark schemes, so its exam banks are left out`); continue; }
    out.schemes.set(q.name, { general: strList(raw.general, EXAM_LIMITS.point, 10) ?? [], tariffs });
    const imgDir = path.join(storageDir, 'curriculum', q.name, EXAM_DIR, IMG_DIR);
    let images = new Set();
    try { images = new Set(await list(imgDir)); } catch { /* no images yet */ }
    for (const name of files) {
      const bank = await readJson(read, path.join(storageDir, 'curriculum', q.name, name));
      if (bank === undefined) { out.problems.push(`${q.name}/${name}: not readable JSON`); continue; }
      for (const t of Array.isArray(bank?.topics) ? bank.topics : []) {
        const topicId = str(t?.topicId, 80);
        const topic = topicId ? curriculum?.topics?.get?.(topicId) : null;
        if (!topicId || (curriculum && !topic)) { out.problems.push(`${q.name}/${name}: unknown topic ${topicId ?? '?'}`); continue; }
        for (const rawQ of Array.isArray(t.questions) ? t.questions : []) {
          const { question, problem } = checkExamQuestion(rawQ, topicId, tariffs);
          if (problem) { out.problems.push(`${q.name}/${name}: ${problem}`); continue; }
          if (out.byId.has(question.id)) { out.problems.push(`${q.name}/${name}: ${question.id}: duplicate id`); continue; }
          const full = { ...question, qualId: topic?.qualId ?? q.name, unitId: topic?.unitId ?? null };
          if (full.figure?.datasetId) {
            const figure = withDataset(full.figure, datasets);
            if (!figure) { out.problems.push(`${q.name}/${name}: ${full.id}: dataset ${full.figure.datasetId} not found, so the question is left out`); continue; }
            full.figure = figure;
          }
          if (full.figure?.image) {
            if (images.has(full.figure.image)) full.figure = { ...full.figure, imagePath: path.join(imgDir, full.figure.image) };
            else {
              out.problems.push(`${q.name}/${name}: ${full.id}: image ${full.figure.image} not found, so the figure shows as text`);
              const { image, ...rest } = full.figure;
              full.figure = rest;
            }
          }
          out.byId.set(full.id, full);
          if (!out.byTopic.has(topicId)) out.byTopic.set(topicId, []);
          out.byTopic.get(topicId).push(full);
        }
      }
    }
  }
  for (const list of out.byTopic.values()) list.sort((a, b) => a.marks - b.marks || a.id.localeCompare(b.id));
  return out;
}

let cache = null;
/** loadExamBanks, kept for a minute. log: problems are named once per load (IDs and reasons only). */
export async function getExamBanks(store, curriculum, { log = console, now = Date.now(), load = loadExamBanks, data = getDatasets } = {}) {
  const key = `${store?.dir ?? ''}|${curriculum?.topics?.size ?? 0}`;
  if (cache && cache.key === key && now - cache.at < CACHE_MS) return cache.value;
  let datasets = null;
  try { datasets = (await data(store, curriculum, { log, now })).byId; } catch { /* data-response questions are left out */ }
  const value = await load({ storageDir: store?.dir, curriculum, datasets });
  if (value.problems.length) log.error?.(`[exam-banks] ${value.problems.length} problem(s): ${value.problems.slice(0, 10).join('; ')}`);
  cache = { key, at: now, value };
  return value;
}
export function clearExamBankCache() { cache = null; }
