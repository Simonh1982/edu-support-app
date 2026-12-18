// WP-166 (A-040 §5, choice 5A): independence counts, worked out from what is already recorded, never
// stored and never shown to him yet (phase 6). Counts only, by UK week (Monday):
// - improvements from an earlier draft judged Addressed, Partly or Not yet on a revision (draft.reviewed);
// - "I don't agree" outcomes, kept or withdrawn (draft.challenged);
// - help steps per chat: replies in each chat that gave help (a help button, or a tutor reply whose kind
//   is a hint, breakdown, pointer or explanation: WP-126a), averaged over the chats started that week
//   that have at least one reply.
// No text is read or printed. Pure functions; scripts/independence.js reads the files.
const UK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The UK date (YYYY-MM-DD) of the Monday of the week holding this moment, or null. */
export function ukWeek(when) {
  const d = new Date(when);
  if (Number.isNaN(d.getTime())) return null;
  const parts = Object.fromEntries(UK.formatToParts(d).map((p) => [p.type, p.value]));
  const day = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

export const HELP_TYPES = Object.freeze(['hint', 'breakdown', 'pointer', 'explanation']);

const blank = (week) => ({ week, revisions: 0, addressed: 0, partly: 0, notYet: 0, challenged: 0, kept: 0, withdrawn: 0, chats: 0, helpSteps: 0 });
const count = (n) => (Number.isInteger(n) && n >= 0 ? n : 0);

/**
 * Weekly rows, oldest first: { week, revisions, addressed, partly, notYet, challenged, kept, withdrawn, chats,
 * helpSteps, helpPerChat }. events: event records; conversations: conversation records; replyTypes: Map of AI
 * turn id → its replyType (the kind of help). since: a UK date
 * (YYYY-MM-DD); anything from an earlier week is left out (to skip build and test data).
 */
export function independenceCounts({ events = [], conversations = [], replyTypes = new Map(), since = null } = {}) {
  const rows = new Map();
  const row = (when) => {
    const week = ukWeek(when);
    if (!week || (since && week < ukWeek(`${since}T12:00:00Z`))) return null;
    if (!rows.has(week)) rows.set(week, blank(week));
    return rows.get(week);
  };
  for (const e of events) {
    if (e?.type === 'draft.reviewed' && Number.isInteger(e.payload?.compared)) {
      const r = row(e.time ?? e.createdAt);
      if (!r) continue;
      r.revisions += 1;
      r.addressed += count(e.payload.addressed);
      r.partly += count(e.payload.partly);
      r.notYet += count(e.payload.notYet);
    } else if (e?.type === 'draft.challenged') {
      const r = row(e.time ?? e.createdAt);
      if (!r) continue;
      r.challenged += 1;
      if (e.payload?.outcome === 'withdrawn') r.withdrawn += 1;
      else if (e.payload?.outcome === 'kept') r.kept += 1;
    }
  }
  for (const c of conversations) {
    if (!c || c.deletedAt || !Array.isArray(c.turns) || !c.turns.length) continue;
    const r = row(c.createdAt);
    if (!r) continue;
    r.chats += 1;
    r.helpSteps += c.turns.filter((t) => t?.action === 'support' || HELP_TYPES.includes(replyTypes.get(t?.turnId))).length;
  }
  return [...rows.values()].sort((a, b) => a.week.localeCompare(b.week))
    .map((r) => ({ ...r, helpPerChat: r.chats ? Math.round((r.helpSteps / r.chats) * 10) / 10 : null }));
}

const COLUMNS = Object.freeze([
  ['week', 'Week from'], ['revisions', 'Revisions'], ['addressed', 'Addressed'], ['partly', 'Partly'], ['notYet', 'Not yet'],
  ['challenged', "Didn't agree"], ['kept', 'Kept'], ['withdrawn', 'Withdrawn'], ['chats', 'Chats'], ['helpSteps', 'Help steps'], ['helpPerChat', 'Help per chat'],
]);

/** The rows as a plain table for the terminal (counts only). */
export function independenceTable(rows) {
  if (!rows.length) return 'Nothing to count yet.';
  const cells = [COLUMNS.map(([, h]) => h), ...rows.map((r) => COLUMNS.map(([k]) => (r[k] === null ? '-' : String(r[k]))))];
  const widths = COLUMNS.map((_, i) => Math.max(...cells.map((line) => line[i].length)));
  return cells.map((line) => line.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ')).join('\n');
}
