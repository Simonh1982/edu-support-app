// WP-126a (build spec §57: "Nothing about the learner in the public repo"; A-017): searches this
// repository's files, its whole history and every commit message for private words. The words are read
// at run time from the storage clone, never stored here and never printed: the report says only
// "word 1: 0", and so on.
//   - profile/privacy-terms.json in the storage repository: { "terms": ["…", …] } (his name, school,
//     teachers and anything else that must never appear here; kept by the owner);
//   - profile/app.json's display name and profile/learner.json's parent labels, when set.
// Whole words, any case. Exits 1 if any word is found, so it can guard a release.
//   STORAGE_DIR=/path/to/clone node scripts/privacy-scan.js
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_STORAGE_DIR } from '../server/storage/index.js';

const run = promisify(execFile);
const REPO = fileURLToPath(new URL('..', import.meta.url));
// generic words that are fine to appear (a parent label such as "Mum" is not identifying)
const GENERIC = new Set(['mum', 'dad', 'mum and dad', 'a parent', 'your parents', 'parent', 'parents', 'study']);

const readJson = async (file) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } };

/** The private words to look for, from the storage clone. */
export async function privateTerms(storageDir) {
  const terms = [];
  const list = await readJson(path.join(storageDir, 'profile', 'privacy-terms.json'));
  if (Array.isArray(list?.terms)) terms.push(...list.terms);
  const app = await readJson(path.join(storageDir, 'profile', 'app.json'));
  terms.push(app?.displayName, app?.name);
  const learner = await readJson(path.join(storageDir, 'profile', 'learner.json'));
  terms.push(learner?.labels?.parent, learner?.labels?.parents);
  return [...new Set(terms.filter((t) => typeof t === 'string').map((t) => t.trim()).filter((t) => t.length >= 3 && !GENERIC.has(t.toLowerCase())))];
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Counts of each word: in the files now, in every version of every file, and in commit messages. */
export async function scan(terms, { repo = REPO } = {}) {
  const git = async (args) => (await run('git', args, { cwd: repo, maxBuffer: 1024 * 1024 * 512 })).stdout;
  const [files, history, messages] = await Promise.all([
    git(['grep', '-I', '--no-color', '-h', '-e', '.', 'HEAD']).catch(() => ''),
    git(['log', '--all', '-p', '--no-color', '--format=']),
    git(['log', '--all', '--format=%B']),
  ]);
  return terms.map((t) => {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escape(t)}(?![\\p{L}\\p{N}])`, 'giu');
    const count = (text) => (text.match(re) ?? []).length;
    return { now: count(files), history: count(history), messages: count(messages) };
  });
}

async function main() {
  const storageDir = path.resolve(process.env.STORAGE_DIR || DEFAULT_STORAGE_DIR);
  const terms = await privateTerms(storageDir);
  if (!terms.length) {
    console.log('No private words found to check. Add profile/privacy-terms.json to the storage repository.');
    process.exit(2);
  }
  const results = await scan(terms);
  let found = 0;
  results.forEach((r, i) => {
    found += r.now + r.history + r.messages;
    console.log(`word ${i + 1}: files now ${r.now}, history ${r.history}, commit messages ${r.messages}`);
  });
  console.log(found ? `FOUND ${found} match(es). Don't push; tell Claude Code which word number.` : `Clean: ${terms.length} private words checked; none found.`);
  process.exit(found ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
