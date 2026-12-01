// WP-123 (build spec §32.2 as changed by A-024; A-008, A-010; blueprint §4.6): the clean-ups, run each
// time the server starts, so no scheduler is needed. Owner's choices A1, B1, C1, D1 and A-024:
//   - a task's chats (with their AI turns and attempts), its other AI turns, its photos and files and
//     the copies attached to its sources go 60 days after the later of: the task last being marked
//     submitted or done (completedAt), and a chat on it last being used. Nothing goes while it's active;
//   - the same with no task: chats 60 days after they were last used, photos and files 60 days after
//     they were received;
//   - kept as his learning history: tasks, plans, drafts (and the files they were read from), feedback,
//     notes, sources and summaries, and his answers to Learn questions.
// Removal works like Delete (WP-122): links to a removed upload are cleared. A copy stays in the private
// repository's history. The event holds counts only. Any date that can't be read keeps the item.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { RETENTION_DAYS } from './config.js';
import { FINISHED_STAGES, readTask, taskPath } from './domain/tasks.js';
import { aiTurnPath, attemptPath, listTaskTurns } from './domain/work.js';
import { scan, removeChat, removeUpload } from './domain/deletion.js';
import { updateRecord } from './storage/records.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const when = (...values) => {
  for (const v of values) if (typeof v === 'string') return Date.parse(v);
  return NaN;
};

async function dirNames(dir) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

/** Every task: Map id → task. */
async function allTasks(store) {
  const out = new Map();
  for (const e of await dirNames(path.join(store.dir, 'tasks'))) {
    if (!e.isDirectory()) continue;
    const task = await readTask(store, e.name).catch(() => null);
    if (task?.id) out.set(task.id, task);
  }
  return out;
}

/** Upload IDs that drafts were read from (drafts are kept, so their files are too). */
async function draftUploads(store, tasks) {
  const out = new Set();
  for (const id of tasks.keys()) {
    for (const f of await dirNames(path.join(store.dir, 'tasks', id, 'drafts'))) {
      if (!f.isFile() || !f.name.endsWith('.json')) continue;
      const d = await store.read(`tasks/${id}/drafts/${f.name}`);
      for (const up of [d?.sourceUpload, ...(Array.isArray(d?.uploadIds) ? d.uploadIds : [])]) if (typeof up === 'string') out.add(up);
    }
  }
  return out;
}

/**
 * The task's clock (ms), or null while it is active: the later of completedAt (or, for a task finished
 * before A-024, its last update) and the last use of any chat on it.
 */
export function taskClock(task, convs) {
  if (!FINISHED_STAGES.includes(task?.stage)) return null;
  let t = when(task.completedAt, task.updatedAt);
  for (const c of convs) if (c.taskId === task.id) t = Math.max(t, when(c.updatedAt, c.createdAt));
  return t;
}

/** Runs the clean-ups. Returns { chats, turns, uploads, unlinked } (counts). */
export async function runRetention(store, { now = new Date(), days = RETENTION_DAYS, log = console } = {}) {
  const counts = { chats: 0, turns: 0, uploads: 0, unlinked: 0 };
  if (!store?.dir) return counts;
  const nowMs = now.getTime();
  const taskCutoff = nowMs - days.afterTaskDone * DAY_MS;
  const looseCutoff = nowMs - days.noTask * DAY_MS;
  const tasks = await allTasks(store);
  const convs = (await scan(store, 'conversations')).map((c) => c.record);
  const expired = new Set([...tasks.values()].filter((t) => {
    const clock = taskClock(t, convs);
    return clock !== null && clock < taskCutoff; // null (active) must never count as old
  }).map((t) => t.id));
  const attempt = async (what, fn) => {
    try { await fn(); } catch (err) { log.error?.(`[retention] could not remove ${what}: ${err.message}`); }
  };

  // chats: a task's by its clock; any other (no task, or its task deleted) by when it was last used
  for (const conv of convs) {
    const old = tasks.has(conv.taskId) ? expired.has(conv.taskId) : when(conv.updatedAt, conv.createdAt) < looseCutoff;
    if (old) await attempt('a chat', async () => { await removeChat(store, conv); counts.chats += 1; });
  }
  // the task's other AI turns (reviews, checks, gathering), and any attempt they made
  for (const id of expired) {
    for (const turn of await listTaskTurns(store, id)) {
      await attempt('an AI turn', async () => {
        if (turn.attemptId && attemptPath(turn.attemptId)) await store.remove(attemptPath(turn.attemptId));
        await store.remove(aiTurnPath(turn.id));
        counts.turns += 1;
      });
    }
  }
  // photos and files, and copies attached to sources
  const keep = await draftUploads(store, tasks);
  const sources = await scan(store, 'sources');
  for (const { record: up } of await scan(store, 'uploads')) {
    if (!up?.id || keep.has(up.id)) continue;
    const owners = sources.filter((s) => (s.record.uploadIds ?? []).includes(up.id));
    const taskId = (tasks.has(up.taskId) ? up.taskId : null)
      ?? [...tasks.values()].find((t) => (t.sourceUploads ?? []).includes(up.id))?.id
      ?? owners.map((s) => s.record.taskId).find((id) => tasks.has(id))
      ?? null;
    const old = taskId ? expired.has(taskId) : when(up.createdAt, up.receivedAt) < looseCutoff;
    if (!old) continue;
    await attempt('a photo or file', async () => {
      await removeUpload(store, up);
      counts.uploads += 1;
      for (const t of tasks.values()) {
        if (!(t.sourceUploads ?? []).includes(up.id)) continue;
        const next = updateRecord(t, { sourceUploads: t.sourceUploads.filter((x) => x !== up.id) }, { now });
        await store.put(taskPath(t.id), next);
        tasks.set(t.id, next);
        counts.unlinked += 1;
      }
      for (const s of owners) {
        s.record = updateRecord(s.record, { uploadIds: s.record.uploadIds.filter((x) => x !== up.id) }, { now });
        await store.put(s.rel, s.record);
        counts.unlinked += 1;
      }
    });
  }

  if (counts.chats + counts.turns + counts.uploads > 0) {
    await store.logEvent('retention.run', { createdBy: 'system', links: {}, payload: { ...counts } });
    log.log?.(`[retention] removed ${counts.chats} chats, ${counts.turns} other AI turns and ${counts.uploads} photos or files`);
  }
  return counts;
}
