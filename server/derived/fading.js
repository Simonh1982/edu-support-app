// WP-138 (A-015 §3): fading support in planning, counted per kind of work (owner's choice). The run
// is worked out from the saved planning replies each time and never stored (statuses are calculated):
// a plan the tutor's feedback finds covers what is needed adds one; a weak plan, or "I'm stuck",
// starts the run again. Three in a row and the model structure becomes a short reminder. Pure.

export const FADE_AFTER = 3;

/**
 * { run, faded } for one group. turns: saved AI turns (any order); groupOf(taskId) gives the kind of
 * work group of a turn's task. Only Plan my answer replies with a verdict or a "stuck" mark count.
 */
export function planRun(turns, group, groupOf) {
  const mine = (Array.isArray(turns) ? turns : [])
    .filter((t) => t?.feature === 'plan' && t.role === 'conversation' && t.taskId && groupOf(t.taskId) === group)
    .filter((t) => t.stuck === true || typeof t.planCovers === 'boolean')
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  let run = 0;
  for (const t of mine) {
    if (t.stuck === true || t.planCovers === false) run = 0;
    else run += 1;
  }
  return { run, faded: run >= FADE_AFTER };
}
