// WP-139 (A-015 §6): whether a chat has stepped back after the build-up check found that recent
// replies, read together, gave too much. Worked out from the chat's saved replies each time, never
// stored (statuses are calculated). Pure.

export const RELAX_AFTER = 3;
export const BUILDUP_ROUTES = Object.freeze(['research', 'review']);

/**
 * True while the chat has stepped back: since the last reply whose build-up check found too much,
 * fewer than three replies have passed the safety check without a problem. turns: the chat's AI turn
 * records, oldest first.
 */
export function stepBackActive(turns) {
  let active = false;
  let passes = 0;
  for (const t of Array.isArray(turns) ? turns : []) {
    if (!t) continue;
    if (t.buildUp === true) {
      active = true;
      passes = 0;
    } else if (active && t.checkResult === 'passed') {
      passes += 1;
      if (passes >= RELAX_AFTER) active = false;
    }
  }
  return active;
}

/** The tutor's recent reply texts on a task in research and review, newest first (for the build-up check). */
export function recentReplies(turns, { limit = 8 } = {}) {
  return (Array.isArray(turns) ? turns : [])
    .filter((t) => t?.role === 'conversation' && BUILDUP_ROUTES.includes(t.feature) && t.textRemoved !== true && typeof t.text?.value === 'string' && t.text.value.trim())
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit)
    .map((t) => t.text.value);
}
