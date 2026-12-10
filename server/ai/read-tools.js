// The app's own read-only tools for the model (blueprint §7.5; build spec §25, §29, §32.3):
// read_curriculum(topicId) and read_notebook(taskId?, topicId?). Each is a plain definition for
// ai.ask({ customTools }), which checks it with checkCustomTools and wraps the handler.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { topicExtract, TOPIC_ID_PATTERN, stringList } from '../curriculum.js';
import { findData } from '../domain/datasets.js';
import { findPictures, PICTURE_ID_PATTERN } from '../domain/pictures.js';

export const READ_CURRICULUM = 'read_curriculum';
export const READ_NOTEBOOK = 'read_notebook';
export const READ_DATA = 'read_data';
export const FIND_PICTURES = 'find_pictures';
export const NOTEBOOK_DIR = 'notebook';
export const MAX_NOTEBOOK_ENTRIES = 20;
export const MAX_NOTEBOOK_FILES = 500;
export const MAX_ENTRY_TEXT = 2000;
export const TEXT_AUTHORS = Object.freeze(['learner', 'ai', 'source']);
// same shape as item IDs (server/storage/items.js ITEM_ID_PATTERN)
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function readCurriculumTool({ getCurriculum }) {
  return {
    name: READ_CURRICULUM,
    description: 'Look up one curriculum topic by its topic ID: the specification outline, its unit, the related assessment objectives and command words. Read-only.',
    parameters: {
      type: 'object',
      properties: { topicId: { type: 'string', description: 'The topic ID, for example from the task details.' } },
      required: ['topicId'],
      additionalProperties: false,
    },
    handler: async (args) => {
      const topicId = typeof args?.topicId === 'string' ? args.topicId.trim() : '';
      if (!TOPIC_ID_PATTERN.test(topicId)) return { error: 'Not a valid topic ID.' };
      const curriculum = getCurriculum();
      if (!curriculum) return { error: "The curriculum isn't loaded yet." };
      return topicExtract(curriculum, topicId) ?? { error: 'No topic with that ID.' };
    },
  };
}

/**
 * One notebook record as the model sees it. Expected record shape (WP-115 follows it):
 * { id, type, title, text: { value, author } | text + author, taskId?, topicIds?, source?, updatedAt }.
 * Returns null for records that can't be used or are deleted.
 */
export function notebookEntryForModel(raw) {
  if (!isObject(raw) || !ID_PATTERN.test(String(raw.id ?? '')) || raw.deletedAt) return null;
  const textField = isObject(raw.text) ? raw.text : { value: raw.text, author: raw.author };
  let value = typeof textField.value === 'string' ? textField.value : (typeof textField.text === 'string' ? textField.text : '');
  if (value.length > MAX_ENTRY_TEXT) value = `${value.slice(0, MAX_ENTRY_TEXT - 1)}…`;
  const source = isObject(raw.source)
    ? { title: str(raw.source.title), author: str(raw.source.author ?? raw.source.publisher), url: str(raw.source.url) }
    : null;
  return {
    id: raw.id,
    type: str(raw.type) ?? 'note',
    title: str(raw.title),
    text: { value, author: TEXT_AUTHORS.includes(textField.author) ? textField.author : 'unknown' },
    source,
    taskId: str(raw.taskId),
    topicIds: [...new Set([...stringList(raw.topicIds), ...stringList(raw.topicId)])],
    updatedAt: str(raw.updatedAt) ?? str(raw.createdAt),
  };
}

/** Read and convert every notebook record in the storage clone (newest file names first). */
export async function readNotebookEntries(storageDir) {
  const dir = path.join(storageDir, NOTEBOOK_DIR);
  let names;
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  const entries = [];
  for (const name of names.sort().reverse().slice(0, MAX_NOTEBOOK_FILES)) {
    try {
      const entry = notebookEntryForModel(JSON.parse(await readFile(path.join(dir, name), 'utf8')));
      if (entry) entries.push(entry);
    } catch {
      // an unreadable record is skipped; its text is never logged
    }
  }
  return entries;
}

/**
 * Pick the entries a request may see. The scope is set by the server for this request, never by
 * the model: { taskId?, topicIds? }. Entries linked to another task are never returned (§32.3).
 * Entries with no task are returned when they share a topic in scope (earlier research, §29).
 * The model's taskId / topicId can only narrow the scope.
 */
export function selectNotebookEntries(entries, scope = {}, args = {}) {
  const scopeTask = str(scope.taskId);
  const scopeTopics = new Set(stringList(scope.topicIds));
  const wantTask = str(args.taskId);
  const wantTopic = str(args.topicId);
  if (wantTask && wantTask !== scopeTask) return { entries: [], note: 'Only notes for the current task can be read.' };
  if (wantTopic && !scopeTopics.has(wantTopic)) return { entries: [], note: 'Only notes on the current topics can be read.' };
  const topics = wantTopic ? new Set([wantTopic]) : scopeTopics;
  const picked = entries.filter((e) => {
    if (e.taskId && e.taskId !== scopeTask) return false;
    if (wantTask) return e.taskId === scopeTask && (!wantTopic || e.topicIds.includes(wantTopic));
    if (scopeTask && e.taskId === scopeTask && !wantTopic) return true;
    return e.topicIds.some((t) => topics.has(t));
  });
  picked.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
  return { entries: picked.slice(0, MAX_NOTEBOOK_ENTRIES), more: Math.max(0, picked.length - MAX_NOTEBOOK_ENTRIES) };
}

export function readNotebookTool({ getStorageDir, scope = {}, readEntries = readNotebookEntries }) {
  return {
    name: READ_NOTEBOOK,
    description: "Read the learner's saved notebook entries for the current task or its topics. Each entry says who wrote it (learner, ai or source). Read-only.",
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Optional: only entries for the current task.' },
        topicId: { type: 'string', description: 'Optional: only entries on this topic.' },
      },
      additionalProperties: false,
    },
    handler: async (args) => {
      const dir = getStorageDir();
      if (!dir) return { error: "The notebook isn't available yet." };
      return selectNotebookEntries(await readEntries(dir), scope, args || {});
    },
  };
}

/**
 * WP-153 (A-033 §3): read_data finds real, checked figures in the data library for a graph.
 * getDatasets() → Map(id → dataset), or null while it isn't loaded.
 */
export const READ_DATA_LIMIT = 4;
export const READ_DATA_STOP = 'You have already looked in the data library enough for this reply. Don\'t call read_data again: '
  + 'write your reply now, with a graph using a datasetId you have already seen (or none).';

export function readDataTool({ getDatasets, scope = {} }) {
  // per request (the tools are made for each request): a tutor that keeps looking is told to stop (live check, 7 Dec 2026)
  let calls = 0;
  return {
    name: READ_DATA,
    description: 'Find real, checked figures for a graph in the app\'s data library (for example a place\'s climate, a '
      + 'country\'s population pyramid or a river\'s flow). Give a query (place or subject words) to search, an id to see '
      + 'one dataset, or nothing for the datasets on the current topics. Read-only.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional: words to search for, for example "Manaus climate".' },
        id: { type: 'string', description: 'Optional: one dataset\'s id, to see its figures.' },
      },
      additionalProperties: false,
    },
    handler: async (args) => {
      calls += 1;
      if (calls > READ_DATA_LIMIT) return { error: READ_DATA_STOP };
      const byId = await getDatasets();
      if (!byId) return { error: "The data library isn't available yet." };
      return findData(byId, args || {}, scope);
    },
    // for the log: which kind of look-up and how many results; an id only when it is a dataset id
    describe: (args, value) => {
      const id = typeof args?.id === 'string' && /^[a-z0-9][a-z0-9-]{2,79}$/.test(args.id.trim()) ? args.id.trim() : null;
      const ask = id ? `id ${id}` : typeof args?.query === 'string' && args.query.trim() ? `query ${args.query.trim().split(/\s+/).length} words` : 'list';
      const got = value?.error ? (value.error === READ_DATA_STOP ? 'stopped' : 'error') : Array.isArray(value?.datasets) ? `${value.datasets.length} found` : 'figures';
      return `${ask}: ${got}`;
    },
  };
}

/**
 * WP-153j (A-038): find_pictures finds owner-approved photos in the picture library (getPictures() → Map, or null).
 */
export const FIND_PICTURES_LIMIT = 3;
export const FIND_PICTURES_STOP = 'You have already looked in the picture library enough for this reply. Don\'t call find_pictures '
  + 'again: write your reply now, with a picture id you have already seen (or none).';

export function findPicturesTool({ getPictures, scope = {} }) {
  let calls = 0;
  return {
    name: FIND_PICTURES,
    description: 'Find checked photos in the app\'s picture library (for example a landform or a case-study place), to show '
      + 'with your reply. Give a query (place or feature words) to search, an id to see one picture, or nothing for the '
      + 'pictures on the current topics. Read-only.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional: words to search for, for example "Durdle Door arch".' },
        id: { type: 'string', description: 'Optional: one picture\'s id.' },
      },
      additionalProperties: false,
    },
    handler: async (args) => {
      calls += 1;
      if (calls > FIND_PICTURES_LIMIT) return { error: FIND_PICTURES_STOP };
      const byId = await getPictures();
      if (!byId) return { error: "The picture library isn't available yet." };
      return findPictures(byId, args || {}, scope);
    },
    describe: (args, value) => {
      const id = typeof args?.id === 'string' && PICTURE_ID_PATTERN.test(args.id.trim()) ? args.id.trim() : null;
      const ask = id ? `id ${id}` : typeof args?.query === 'string' && args.query.trim() ? `query ${args.query.trim().split(/\s+/).length} words` : 'list';
      const got = value?.error ? (value.error === FIND_PICTURES_STOP ? 'stopped' : 'error') : Array.isArray(value?.pictures) ? `${value.pictures.length} found` : 'picture';
      return `${ask}: ${got}`;
    },
  };
}

/** The read tools for one request. scope: { taskId?, topicIds? }, set by the route. */
export function createReadTools({ getCurriculum, getStorageDir, getDatasets = null, getPictures = null, scope = {} }) {
  return [
    readCurriculumTool({ getCurriculum }),
    readNotebookTool({ getStorageDir, scope }),
    ...(getDatasets ? [readDataTool({ getDatasets, scope })] : []),
    ...(getPictures ? [findPicturesTool({ getPictures, scope })] : []),
  ];
}
