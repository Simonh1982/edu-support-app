// WP-155 (A-031): words shared by the server and the page for how well he knows a topic. The server
// works the labels out (server/domain/revision.js); the page only shows the words.

export const MASTERY = Object.freeze(["not-started", "learning", "keep-practising", "secure", "revisit"]);
export const MASTERY_LABELS = Object.freeze({
  "not-started": "Not started",
  learning: "Learning",
  "keep-practising": "Keep practising",
  secure: "Looking secure",
  revisit: "Revisit soon",
});
export const SURPRISE_ACTIVITIES = Object.freeze(["quiz", "exam", "review"]);

/** "Looking secure", or "" for an unknown key. */
export function masteryLabel(key) {
  return Object.hasOwn(MASTERY_LABELS, key) ? MASTERY_LABELS[key] : "";
}
