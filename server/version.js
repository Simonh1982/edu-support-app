// WP-137: the code version the server is running, for its start-up log line, so a live check can
// confirm that a `git pull` was followed by a restart. Never throws: "unknown" if git can't say.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** "abc1234 (2026-11-29 18:05)": the latest commit and when it was made, or "unknown". */
export function codeVersion({ run = execFileSync, cwd = ROOT } = {}) {
  try {
    const out = String(run('git', ['log', '-1', '--format=%h %cd', '--date=format:%Y-%m-%d %H:%M'], { cwd, stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 })).trim();
    const m = /^([0-9a-f]{7,12}) (\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/.exec(out);
    return m ? `${m[1]} (${m[2]})` : 'unknown';
  } catch {
    return 'unknown';
  }
}
