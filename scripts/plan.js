// WP-169 (A-044): prints his study plan. Run in the Codespace:  npm run plan  (or  npm run plan -- 6  for six weeks)
// Reads the storage clone (STORAGE_DIR, else the server's default); saves nothing.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_STORAGE_DIR } from '../server/storage/index.js';
import { loadCurriculum } from '../server/curriculum.js';
import { previewPlan, planLines } from '../server/domain/planner.js';

async function main() {
  const weeks = Number(process.argv[2] ?? 3);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 26) {
    console.error('Give the number of weeks, 1 to 26, for example: npm run plan -- 6');
    process.exit(2);
  }
  const dir = path.resolve(process.env.STORAGE_DIR || DEFAULT_STORAGE_DIR);
  const store = {
    dir,
    async read(rel) {
      try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
    },
  };
  const quiet = { log() {}, warn() {}, error() {} };
  const plan = await previewPlan(store, { curriculum: await loadCurriculum({ dir }), log: quiet });
  console.log(planLines(plan, { weeks }).join('\n'));
}

main().catch((err) => { console.error(`Couldn't work out the plan: ${err?.message ?? err}`); process.exit(1); });
