// WP-166 (A-040 §5): prints the weekly independence counts (counts only, never his words).
// Run in the Codespace:  npm run independence            (everything)
//                        npm run independence -- 2027-01-04   (from the week of that UK date)
// Reads the storage clone (STORAGE_DIR, else the server's default); changes nothing.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_STORAGE_DIR } from '../server/storage/index.js';
import { independenceCounts, independenceTable } from '../server/derived/independence.js';

async function list(dir) {
  try { return await readdir(dir, { withFileTypes: true }); } catch { return []; }
}

async function main() {
  const since = process.argv[2] ?? null;
  if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) {
    console.error('Give the start date as YYYY-MM-DD, for example 2027-01-04.');
    process.exit(2);
  }
  const dir = path.resolve(process.env.STORAGE_DIR || DEFAULT_STORAGE_DIR);
  const events = [];
  for (const f of await list(path.join(dir, 'events'))) {
    if (!f.isFile() || !f.name.endsWith('.jsonl')) continue;
    for (const line of (await readFile(path.join(dir, 'events', f.name), 'utf8')).split('\n')) {
      if (!line.trim()) continue;
      try { events.push(JSON.parse(line)); } catch { /* a damaged line is skipped */ }
    }
  }
  const conversations = [];
  for (const month of await list(path.join(dir, 'conversations'))) {
    if (!month.isDirectory()) continue;
    for (const f of await list(path.join(dir, 'conversations', month.name))) {
      if (!f.isFile() || !f.name.endsWith('.json')) continue;
      try { conversations.push(JSON.parse(await readFile(path.join(dir, 'conversations', month.name, f.name), 'utf8'))); } catch { /* skipped */ }
    }
  }
  // the kind of help in each tutor reply (only that field is used)
  const replyTypes = new Map();
  for (const month of await list(path.join(dir, 'ai-turns'))) {
    if (!month.isDirectory()) continue;
    for (const f of await list(path.join(dir, 'ai-turns', month.name))) {
      if (!f.isFile() || !f.name.endsWith('.json')) continue;
      try {
        const turn = JSON.parse(await readFile(path.join(dir, 'ai-turns', month.name, f.name), 'utf8'));
        if (typeof turn.replyType === 'string') replyTypes.set(turn.id, turn.replyType);
      } catch { /* skipped */ }
    }
  }
  console.log(independenceTable(independenceCounts({ events, conversations, replyTypes, since })));
  console.log('\nAddressed, Partly and Not yet: earlier improvements judged on a revision. Kept or Withdrawn: after "I don\'t agree".');
  console.log('Help steps: replies that gave a hint, breakdown, pointer or explanation. Help per chat: averaged over chats started that week.');
}

main().catch((err) => { console.error(`Couldn't work out the counts: ${err?.message ?? err}`); process.exit(1); });
