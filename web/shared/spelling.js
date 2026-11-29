// WP-118 (§9.3, A-001): wording for Check my spelling and the Spelling and punctuation panel. No DOM.
// SPELL_MAX copies server/domain/spelling.js SPELLING_LIMITS.text (checked by test/spelling.test.js).
export const SPELL_MAX = 60_000;

export const SPELL_TEXT = Object.freeze({
  button: "Check my spelling",
  again: "Check again",
  panel: "Spelling and punctuation",
  panelCount: (n) => `Spelling and punctuation (${n})`,
  checking: "Checking your spelling…",
  none: "Nothing to fix that the check could find.",
  intro: "Suggestions only. Make any changes yourself, in your own work.",
  part: "Only part of it could be checked just now. Check again to try the rest.",
  copy: "Copy",
  copied: "Copied",
  copyLabel: (s) => `Copy “${s}”`,
  needText: "Write something first, then check the spelling.",
  types: Object.freeze({ spelling: "Spelling", punctuation: "Punctuation", grammar: "Grammar" }),
});

/** "‘their’ instead of ‘there’ (4 times)" for one grouped suggestion. */
export function suggestionLine(s) {
  const times = Number.isInteger(s?.count) && s.count > 1 ? ` (${s.count} times)` : "";
  return `‘${s?.suggestion ?? ""}’ instead of ‘${s?.original ?? ""}’${times}`;
}
