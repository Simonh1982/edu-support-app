// WP-122 (build spec §32.2; A-008; owner's choices A1, B1, D1): Delete. Deleting removes the item from
// the app straight away, with the material derived from it; links to it are cleared, not followed.
// A copy stays in the private repository's history; full erasure is only on request, by the owner
// (the runbook). No undo: the page always asks first. The event holds the type, ID and counts only.
//   chat:   the conversation and its AI turns (his words and the replies) and their attempts. His
//           knowledge-check questions and answers stay, for revision (B1).
//   task:   the task, its plan, drafts and feedback, every chat and AI turn on it, its attempts and the
//           uploads it was read from. His notes and saved sources stay, no longer linked to it (A1).
//   note:   a notebook entry (his note, a quote or an AI summary).
//   source: a saved source, its AI summaries and the copies attached to it. Quotes he took stay.
//   draft:  a draft version, its feedback and the files it was read from.
//   upload: a photo or file and its record (extracted text, corrections); links to it are cleared.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { DomainError, bad, notFound, plainObject, onlyKeys, recordId } from './fields.js';
import { readTask, taskPath } from './tasks.js';
import { readConversation, conversationPath } from './conversations.js';
import { aiTurnPath, attemptPath, listTaskTurns } from './work.js';
import { sourcePath, notebookPath } from './sources.js';
import { draftPath, feedbackPath } from './drafts.js';
import { openUpload } from './uploads.js';
import { loadProfileSettings, normaliseLabels } from '../ai/prompt.js';
import { ITEM_ID_PATTERN } from '../storage/items.js';
import { updateRecord } from '../storage/records.js';

// WP-154: a flashcard (his own goes; a tutor's card is hidden)
export const DELETE_TYPES = Object.freeze(['chat', 'task', 'note', 'source', 'draft', 'upload', 'flashcard']);
// §32.2, word for word; {parent} from the private labels
export const DELETED_MESSAGE = 'Removed from the app. A backup copy remains in the app’s history. Ask {parent} if you want it erased completely.';

async function names(store, rel) {
  try {
    return (await readdir(path.join(store.dir, rel), { withFileTypes: true }));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

/** Every JSON record in a folder and its month folders: [{ rel, record }]. */
export async function scan(store, folder) {
  const out = [];
  for (const e of await names(store, folder)) {
    if (e.isDirectory() && /^\d{4}-\d{2}$/.test(e.name)) {
      for (const f of await names(store, `${folder}/${e.name}`)) {
        if (f.isFile() && f.name.endsWith('.json')) {
          const rel = `${folder}/${e.name}/${f.name}`;
          const record = await store.read(rel);
          if (record) out.push({ rel, record });
        }
      }
    } else if (e.isFile() && e.name.endsWith('.json')) {
      const rel = `${folder}/${e.name}`;
      const record = await store.read(rel);
      if (record) out.push({ rel, record });
    }
  }
  return out;
}

/** Removes an upload's record and its file. Returns the number of files removed. */
export async function removeUpload(store, upload) {
  if (!upload) return 0;
  let n = 0;
  if (typeof upload.file === 'string' && /^uploads\/[A-Za-z0-9._-]+$/.test(upload.file)) { await store.remove(upload.file); n += 1; }
  await store.remove(`uploads/${upload.id}.json`);
  return n + 1;
}

/** Removes a conversation, its AI turns and the attempts they made. Returns the number of files. */
export async function removeChat(store, conv) {
  let n = 0;
  for (const t of conv.turns ?? []) {
    const p = aiTurnPath(t.turnId);
    const turn = p ? await store.read(p) : null;
    if (turn?.attemptId && attemptPath(turn.attemptId)) { await store.remove(attemptPath(turn.attemptId)); n += 1; }
    if (p) { await store.remove(p); n += 1; }
  }
  if (conv.lastAttemptId && attemptPath(conv.lastAttemptId)) await store.remove(attemptPath(conv.lastAttemptId));
  await store.remove(conversationPath(conv.id));
  return n + 1;
}

async function deleteChat(store, id) {
  const conv = await readConversation(store, id);
  if (!conv) throw notFound('Chat');
  return { files: await removeChat(store, conv) };
}

async function deleteTask(store, id, { now }) {
  const task = await readTask(store, id);
  if (!task) throw notFound('Task');
  let files = 0;
  // every chat on the task, with its replies
  for (const { record } of await scan(store, 'conversations')) {
    if (record.taskId === task.id) files += await removeChat(store, record);
  }
  // any other AI turns on the task (reviews, spelling, gathering, checks) and its attempts
  for (const turn of await listTaskTurns(store, task.id)) { await store.remove(aiTurnPath(turn.id)); files += 1; }
  for (const { rel, record } of await scan(store, 'attempts')) if (record.taskId === task.id) { await store.remove(rel); files += 1; }
  // drafts, feedback and the files they were read from; the plan; the task itself
  for (const folder of ['drafts', 'feedback']) {
    for (const f of await names(store, `tasks/${task.id}/${folder}`)) {
      if (!f.isFile()) continue;
      const rel = `tasks/${task.id}/${folder}/${f.name}`;
      const record = await store.read(rel);
      for (const up of [record?.sourceUpload, ...(record?.uploadIds ?? [])].filter(Boolean)) files += await removeUpload(store, await openUpload(store, up));
      await store.remove(rel);
      files += 1;
    }
  }
  // the uploads it was read from
  for (const { record } of await scan(store, 'uploads')) {
    if (record.taskId === task.id || (task.sourceUploads ?? []).includes(record.id)) files += await removeUpload(store, record);
  }
  await store.remove(`tasks/${task.id}/plan.json`);
  await store.remove(taskPath(task.id));
  files += 2;
  // A1: his notes and saved sources stay, no longer linked to the task
  let unlinked = 0;
  for (const folder of ['notebook', 'sources']) {
    for (const { rel, record } of await scan(store, folder)) {
      if (record.taskId !== task.id) continue;
      await store.put(rel, updateRecord(record, { taskId: null }, { now }));
      unlinked += 1;
    }
  }
  return { files, unlinked };
}

async function deleteNote(store, id) {
  const p = notebookPath(id);
  if (!p || !(await store.read(p))) throw notFound('Note');
  await store.remove(p);
  return { files: 1 };
}

async function deleteSource(store, id) {
  const p = sourcePath(id);
  const source = p ? await store.read(p) : null;
  if (!source) throw notFound('Source');
  let files = 0;
  for (const up of source.uploadIds ?? []) files += await removeUpload(store, await openUpload(store, up));
  // its AI summaries are derived from it; quotes he took are his, and stay
  for (const { rel, record } of await scan(store, 'notebook')) {
    if (record.sourceId === source.id && record.type === 'summary') { await store.remove(rel); files += 1; }
  }
  await store.remove(p);
  return { files: files + 1 };
}

async function deleteDraft(store, id, taskId) {
  const tid = recordId(taskId, 'taskId', { required: true });
  const draft = await store.read(draftPath(tid, id));
  if (!draft) throw notFound('Draft');
  let files = 0;
  for (const f of await names(store, `tasks/${tid}/feedback`)) {
    const rel = `tasks/${tid}/feedback/${f.name}`;
    if ((await store.read(rel))?.draftId === draft.id) { await store.remove(rel); files += 1; }
  }
  for (const up of [draft.sourceUpload, ...(draft.uploadIds ?? [])].filter(Boolean)) files += await removeUpload(store, await openUpload(store, up));
  await store.remove(draftPath(tid, draft.id));
  return { files: files + 1 };
}

async function deleteUpload(store, id, { now }) {
  const upload = await openUpload(store, id);
  if (!upload) throw notFound('Photo or file');
  const files = await removeUpload(store, upload);
  // links to it are cleared: the task it became, and a source it was a copy of
  let unlinked = 0;
  if (upload.taskId) {
    const task = await readTask(store, upload.taskId);
    if (task && (task.sourceUploads ?? []).includes(upload.id)) {
      await store.put(taskPath(task.id), updateRecord(task, { sourceUploads: task.sourceUploads.filter((x) => x !== upload.id) }, { now }));
      unlinked += 1;
    }
  }
  for (const { rel, record } of await scan(store, 'sources')) {
    if ((record.uploadIds ?? []).includes(upload.id)) {
      await store.put(rel, updateRecord(record, { uploadIds: record.uploadIds.filter((x) => x !== upload.id) }, { now }));
      unlinked += 1;
    }
  }
  return { files, unlinked };
}

/**
 * Deletes one item. body: { type, id, taskId? } (taskId for a draft). Returns { deleted: { type, id },
 * message } with the §32.2 wording.
 */
export async function deleteItem(store, body, { now = new Date(), ctx = {} } = {}) {
  plainObject(body, 'delete');
  onlyKeys(body, ['type', 'id', 'taskId'], 'delete');
  if (!DELETE_TYPES.includes(body.type)) throw bad(`type must be one of: ${DELETE_TYPES.join(', ')}`);
  if (typeof body.id !== 'string' || !ITEM_ID_PATTERN.test(body.id)) throw bad('id is not valid');
  const id = body.id;
  let result;
  if (body.type === 'chat') result = await deleteChat(store, id);
  else if (body.type === 'task') result = await deleteTask(store, id, { now });
  else if (body.type === 'note') result = await deleteNote(store, id);
  else if (body.type === 'source') result = await deleteSource(store, id);
  else if (body.type === 'draft') result = await deleteDraft(store, id, body.taskId);
  else if (body.type === 'flashcard') result = await (await import('./flashcards.js')).deleteFlashcard(store, id, { ...ctx, now });
  else result = await deleteUpload(store, id, { now });
  if (!result) throw new DomainError(500, 'Nothing was deleted.');
  await store.logEvent('item.deleted', { createdBy: 'learner', links: {}, payload: { type: body.type, id, files: result.files, unlinked: result.unlinked ?? 0 } });
  const labels = normaliseLabels((await loadProfileSettings({ storageDir: store.dir })).labels);
  return { deleted: { type: body.type, id }, message: DELETED_MESSAGE.replaceAll('{parent}', labels.parent) };
}
