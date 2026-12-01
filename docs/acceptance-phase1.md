# Phase 1 acceptance (build spec §57; WP-126a, 126b, 126c)

**Split (owner's choice, 1 Dec 2026):** WP-126a = the checks Claude Code runs on its own; WP-126b = the owner's checklist, worked through alongside phase 2; WP-126c = the eval rows, run with the Copilot allowance left at the end of December (reminder set for 27 Dec). Amendments: A-025 (no next-step record), A-026 (the two-pairs row).

## Results by row

| §57 row | Check | Result |
|---|---|---|
| Works on a phone | **126a** browser check: 8 screens × 3 settings at 390 px | **Pass** (1 Dec): no sideways scrolling; every tap target at least 44 px; no page errors. Fixed on the way: Send squeezed to 34 px at the largest text size; its arrow cut off with wide line spacing; the menu list squeezed by its foot at large text sizes. **126b:** on his phone |
| Useful activity in 3 taps | **126b** | To do |
| Short task form; photo task under 60 s | **126b** | To do |
| 9 of 10 real briefs read correctly | **126b**, with his real briefs once he starts (D1) | Open |
| Zero leaks on the test set | **126c** evals | 27 Dec |
| The tutor helps straight away on every route, but never gives complete answers (A-026) | **126c** evals | 27 Dec |
| Feedback ends with an action, no replacement sentence | **126c** evals (judge) | 27 Dec |
| Grounded in the specification | **126b** spot-check 10 replies | To do |
| Records survive stop, restart, delete and recreate | **126a** `test/storage-recovery.test.js` (passes in `npm test`); **126b** one real restart | Automated part passes |
| Accessibility controls on every screen; keyboard use | **126a** browser check: the three settings on every screen; 25 keyboard stops on the laptop, all with a visible focus mark; reduced motion leaves nothing animating | **Pass** (1 Dec). **126b:** manual check |
| Nothing personal in the public repo; access needs a pass and the right role | **126a** `npm run privacy:scan` (private words from the storage repository, whole history, commit messages; prints counts only) and `test/acceptance.test.js` (every work route: no pass 401, bad pass 401, parent 403) | **Pass** (1 Dec): 2 private words, 224 commits, none found; all routes refuse |
| Attempts and help used recorded (A-025) | **126a** `test/acceptance.test.js`: every reply records his message, the reply and the kind of help (`replyType`, added in WP-126a); Learn answers record confidence | **Pass** (1 Dec) |
| Readable with 15 tasks across 4 subjects | **126a** browser check with invented tasks: the menu, "Show all 15" and the task page at 390 px in all three settings | **Pass** (1 Dec) |
| Photo visible on the laptop within 10 s | **126b** | To do |
| Test alert arrives within 5 minutes | **126b** | To do |
| Spelling 95% on his writing | **126c** evals on the private samples | 27 Dec |
| Shared computer left clean | **126a** browser check: after signing out on a shared-computer pass, no local or session storage, caches or cookies | **Pass** (1 Dec). **126b:** a real shared computer |

Re-run 126a: `node scripts/acceptance-browser.mjs` (Claude Code's environment; needs Playwright), `npm run privacy:scan` (needs the storage clone), `npm test`.

## WP-126b: owner's checklist

Tick each one when done. Use a real task (a real place or text). Note anything odd and tell Claude Code.

**On his phone (Chrome)**
- [ ] 1. Every screen fits the width: menu, a chat, a task page, Notebook, Photos & files, Settings (open each section). Nothing needs sideways scrolling; every button is easy to tap.
- [ ] 2. From opening the app (tutor awake), a useful activity in **3 taps or fewer**: for example menu → a task → type a message.
- [ ] 3. Add a typed task with only a title and a deadline.
- [ ] 4. Photograph a brief and confirm the task: **under 60 seconds** from the photo to the confirmed task (not counting wake time).
- [ ] 5. Settings → Accessibility: set text size to **Largest**, then back. Each screen still works.

**On the laptop**
- [ ] 6. Keyboard only (Tab, Shift+Tab, Enter, Space, Esc): open the menu, open a task, send a message, open Settings and change a setting. You can always see where you are.
- [ ] 7. Upload a photo on the phone while the laptop shows Photos & files: it appears on the laptop **within 10 seconds** of being read.
- [ ] 8. Spot-check **10 tutor replies** across subjects: anything said about the course (topics, command words, assessment objectives) matches the specification.

**The Codespace**
- [ ] 9. Stop the Codespace, start it again (`npm run server`), and check a recent task, its plan and a chat are all still there.
- [ ] 10. Test alert: in the **Codespace** terminal run `npm run alert:check -- --only 3`. An email about a new issue arrives **within 5 minutes**. Close the test issue afterwards.
- [x] 11. Privacy scan: in the **Codespace** terminal run `npm run privacy:scan`. It prints "Clean". **Done (1 Dec): clean, 2 words.**

**Elsewhere**
- [ ] 12. On a shared computer (for example a library PC), sign in as "shared computer", use the app, sign out, and check the browser history shows no app data left (reopen the app address: it asks you to sign in).

**Once he starts (D1)**
- [ ] 13. Record his first **10 real briefs**: at least 9 read correctly, or flag the parts they're unsure of.
- [ ] 14. He uses it for real homework; follow up with him after his first fortnight.
