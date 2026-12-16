// WP-162a (A-040 §1; choice 3A): his project topics can be carried by notes and tasks like curriculum
// topics. This small module only checks that one exists; it imports no other domain module, so tasks
// and the notebook can use it without an import cycle.
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { ITEM_ID_PATTERN } from '../storage/items.js';
import { bad, PROJECT_TOPIC_PATTERN } from './fields.js';

export const TOPIC_MISSING = 'One of those topics isn’t in this project.';
export const projectTopicPath = (qualId, id) => (PROJECT_TOPIC_PATTERN.test(id ?? '') ? `projects/${qualId}/topics/${id}.json` : null);

/** Whether a project topic exists, in any project. */
export async function projectTopicExists(store, id) {
  if (!PROJECT_TOPIC_PATTERN.test(id ?? '')) return false;
  let quals = [];
  try {
    quals = (await readdir(path.join(store.dir, 'projects'), { withFileTypes: true })).filter((d) => d.isDirectory() && ITEM_ID_PATTERN.test(d.name));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  for (const q of quals) {
    const t = await store.read(projectTopicPath(q.name, id));
    if (t && !t.deletedAt) return true;
  }
  return false;
}

/** Throws unless every project topic in the list exists. Curriculum topic IDs are left to the caller. */
export async function checkProjectTopics(store, ids) {
  for (const id of ids ?? []) {
    if (PROJECT_TOPIC_PATTERN.test(id) && !(await projectTopicExists(store, id))) throw bad(TOPIC_MISSING);
  }
}
