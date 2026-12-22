# Workplan: phase 1 (MVP: Work and Learn): APPROVED
**Version:** 2.0, 27 November 2026. **Status:** **approved by Simon (31 Oct)**, and this is the working document. Updated after WP-116 (public STATE **v56**) and A-013 (the chat-first redesign).
**Starts from:** public STATE **v19** (phase 0 closed). **Now at:** STATE **v73**, last package WP-140, **787 tests passing**. Build spec generated from master **v3.7**. Current amendments (in `docs/build-spec-amendments.md`): A-008, A-009, A-010, A-011 (long documents) A-012 (120,000 characters; try a summary again) **A-013** (chat-first app; invisible support ladder) **A-014** (no thumbs) and **A-015** (planning support and the build-up check) and **A-016** (a plan panel that fits the kind of work) **A-017** (privacy: real curriculum examples; reading records) and **A-018** (facts and actions). **Next amendment: A-019.** Blueprint **v1.4** (unchanged).
**Scope source:** build spec §47.1 phase 1 row, plus A-005 and A-008 to A-011, plus items carried from phase 0.

## How Claude Code uses this document
**From 17 November 2026, Claude Code is the main developer.** It plans, writes, tests and opens a pull request for each package; Simon merges and does the live checks. `CLAUDE.md` sets out the procedure.

- Read this document, `docs/STATE.md` and `docs/build-spec-amendments.md` at the start of every session.
- `STATE.md` and the latest pull request win over the status column here.
- The next package is the lowest-numbered one that isn't done and whose dependencies are done, unless Simon chooses otherwise.
- One package per session. Keep to its scope, and say what comes next at the end.
- Update this file's status column in the same pull request when a package is done. Simon no longer edits it by hand.
- **Private details** (personal settings, current units, the preferred-sites list) are in the private repository's `docs/private-notes.md`, never here.

## Phase 1 exit check (build spec §47.1, §57)
- Passes §57's acceptance table (as changed by A-025 and A-026; results and the owner's checklist in `docs/acceptance-phase1.md`), including **zero leaks on the test set** for the chosen models.
- The learner uses it for real homework. **Real use can start now** (WP-113 is live).
- **Follow-up with the learner after his first fortnight.**
- **Phase 2 can start** while WP-126b and WP-126c are open (owner's decision, 1 Dec 2026).

## Decisions
1. **Co-design session: held (31 Oct).** Outcomes are in master v3.7 (C1–C12).
2. **EPQ:** phase 1's research and notebook cover the early stages if phase 2 isn't ready. The EPQ hasn't started yet.
3. **Alert assignment (WP-142):** **yes.** Phone notification is wanted but not critical. WP-144 is folded into WP-142.
4. **`CLAUDE.md` wording:** both library files are updated. WP-101 carried the public copy (**done**); WP-142 carries the private one.
5. **Docs in the repositories:** **done for the public repository** (blueprint v1.4, build spec v3.7). The master spec goes to private `docs/` by hand or in WP-142.
6. **`zod` override (31 Oct, owner-approved hotfix):** see "Standing rules".
7. **Co-design decisions (31 Oct):**
   - The app's display name appears in the app only (value in private settings).
   - Explanations are **always fuller** by default.
   - The parent label is plural, so wording must agree (value in private settings).
   - **A-007:** thumbs up and down on every AI reply.
8. **Upcoming groups (2 Nov; a clarification of §17, no amendment):**
   - **Today:** due today, plus overdue work.
   - **Coming soon:** the 7 days from tomorrow, plus every task with no deadline.
   - **Later:** anything after that.
   - Work leaves the list once it is Handed in or Done.
9. **WP-110/111 choices (2 Nov):**
   - **Home layout 2A.**
   - **Recommended next 1A** (fixed rules, no AI).
   - **Disengagement:** `DISENGAGE_AFTER` defaults to 3. Only "idk"-style answers count.
   - The other WP-111 choices (1A, 2A, 4B) are recorded in STATE.
10. **WP-112 (2 Nov):** a level-2 or level-3 message is **not an attempt**. Every level-2 moment is sent, and `alert.yml` keeps it to one issue a day.
11. **WP-113 (3 Nov):**
    - **Fail closed:** if the checker gives no clear answer, the reply counts as not passed.
    - Replies to a level-2 or level-3 message aren't checked.
    - **Tally defaults:** 10 task-specific replies or 8,000 characters per task (`TASK_TALLY_REPLIES`, `TASK_TALLY_CHARS`), to be tuned after real use.
    - The second draft is skipped if the first reply and its check took over 70 s.
12. **WP-114 (4 Nov):**
    - **1B: the tutor decides when to search,** on Research only. The instructions say most replies need no search, because A-level content is well established.
    - **WP-114 is split** into a (server), b (screen) and c (fix).
    - This fits §9.1's "search the live web", so no amendment is needed.
13. **Live checks (4 Nov):** every live check starts by asking Simon to set up a **realistic task**, such as a real coastline or a real set text. Never use invented places like "Imaginary Bay": the tutor can't find anything about them. The task data lives only in the private repository.
14. **Uploads (4 Nov, A-008):**
    - **1A:** "Your photos and files" hides uploads once they are confirmed as tasks.
    - **2B:** uploads are removed 30 days after their task is first submitted or done.
    - Uploads that never became a task are removed after 60 days.
    - Removals stay in the repository history unless the erasure runbook is run.
15. **Research cards (4 Nov, A-009; built in WP-114d):** four tiers, each searched separately (Start here, Watch, Your case study, Go deeper); preferred sites from private `profile/sources.json`; paywalled cards labelled with the `{parents}` wording; videos are never summarised. Answer-site pages are dropped only when they closely match an open task.
16. **Sites that refuse the tutor (6 Nov, A-010; built in WP-114e and WP-114f):**
    - He can **paste the text** of a source (at most 12,000 characters). It is summarised once and never stored.
    - **Choice 3B:** he can **attach a copy** (a PDF, a Word file or up to 5 photos) through the Worker inbox with kind `source`. Copies are read exactly, never spelling-corrected, and kept out of "Your photos and files".
    - He can add **his own sources** (title, optional author and link).
    - The task panel at the top of a task conversation also lets him **change the stage**.
17. **Long documents (17 Nov, A-011; built in WP-114g):** files up to 20 MB (once verified through the Worker and GitHub); attached copies read up to 75,000 characters; summaries grow with the document, up to roughly 700–900 words.
18. **Chat-first redesign (27 Nov, A-013):** option A (fully chat-first), chosen after a clickable prototype with invented data. The app opens on **All** subjects. The support buttons go; the server keeps the support rules as an invisible ladder. Built in WP-130 to WP-134.

## Standing rules added in phase 1
1. **Any package that changes `package.json` must keep the `overrides` block.** Read the current file first; never REPLACE it from older text.
2. Don't add `zod` as a direct dependency (if ever needed: 4.6.6 or later).
3. When upgrading the Copilot SDK, check its `zod` pin. Remove the override only once the SDK pins 4.6.6 or later.
4. **Owner preferences:**
   - keep replies concise and read only the files needed;
   - large packages are fine, so split only where it makes sense;
   - the safeguarding level-3 wording stays as it is;
   - small hotfixes are recorded in STATE under "Deviations in effect".
5. **Steps and tests quote the button label shown on the route being tested.** Research and Review use the §23.1 labels (for example "Give me a search hint"). Plan uses the generic §21 labels.
6. **SDK facts proven in phase 1 (WP-114c):**
   - `web_search` raises **no** permission request.
   - The proof that a tool ran is the event `tool.execution_start`, with the name in `data.toolName`.
7. **Live checks when time is short (17 Nov):** Simon may report results without the Codespace log output. The agent records what was seen and lists anything unconfirmed, rather than holding the package open.

## Before phase 1 (not packages)
| Item | Who | Blocks | Status |
|---|---|---|---|
| Blueprint v1.4 and build spec v3.7 in public `docs/` | Simon | — | **Done** |
| Co-design session | Simon with the learner | — | **Done (31 Oct)** |
| Amendments A-008 to A-011 in `docs/build-spec-amendments.md` | Simon | — | **Done (17 Nov)** |
| This workplan in `docs/workplan-phase1.md`, new `CLAUDE.md` in both repositories, `docs/private-notes.md` in the private repository | Simon | Next session | **To do (17 Nov)** |
| Master spec to private `docs/` | Simon, or WP-142 | Nothing | To do |

## Work packages
| WP | Repo | Title | Goal | Depends on | Status |
|---|---|---|---|---|---|
| 101 | public | Spike: custom tools | Read-only custom tool called; others refused; `CLAUDE.md` refresh | — | **Done** (PR #20, v20) |
| 102 | public | Spike: document text extraction | `mammoth` and `pdfjs-dist`; scanned PDFs detected | — | **Done** (PR #21, v21) |
| 102-hotfix | public | `zod` override | Clear `npm audit` warnings | — | **Done** (PR #22, v22) |
| 103 | public | Curriculum loader and read tools | `read_curriculum`, `read_notebook`; unit logic | 101 | **Done** (PR #23, v23) |
| 104 | public | Skill files and prompt assembly | Core and route skill files; fixed wordings; evals on the real skill file | 103 | **Done** |
| 105 | public | Work records and API skeleton | Records, `/api/*`, events, rate limits, AI ceiling | 103 | **Done** |
| 106 | public | Reading uploads: photos | Backlog, blob attachments, A-001, anchors, topic matching | 105 | **Done** (live check 1 Nov) |
| 107 | public | Reading uploads: documents and scans | Word and PDF text; A-003 | 102, 106 | **Done** |
| 108a | public | Task confirmation: server | Paste route; confirm an upload as a Task | 106, 107 | **Done** |
| 108b | public | Task confirmation screen | "What are you working on?" and "Check the details" | 108a | **Done** (PR #29, v29; live check 2 Nov) |
| 109 | public | Upcoming view | Today, Coming soon and Later; stages; deadline changes with Undo | 105 | **Done** (PR #30, v30; live check 2 Nov) |
| 110 | public | Home screen, cache and queue | Three actions; Recommended next; IndexedDB view; edit queue | 109 | **Done** (live check 2 Nov) |
| 111 | public | Conversation core and support pairs | Routes; attempt before help; two pairs; escape; disengagement; thumbs (A-007) | 104, 105 | **Done** (as 111a, 111a-fix and 111b; live check 2 Nov) |
| 112 | public | Wellbeing and alerts | Levels 1–3; text removed before save; alerts; helplines | 111 | **Done** (PR #35, v35; live check 2 Nov) |
| 113 | public | Live check and per-task tally | Checker role; regenerate, then fallback; `checkResult`; tally | 111 | **Done** (v36; live check 3 Nov) |
| 114 | public | Understand and research it | Web tools; source filter; source cards; Source records; AI summary cards | 113 | **Done** (114a PR #37, v37; 114b PR #38, v38; 114c PR #39, v39; live check 4 Nov) |
| 114d | public | Source quality and summaries | Tiered cards (A-009); preferred sites; paywall label; fetch diagnosis (`source-check`) | 114 | **Done** (as 114d, 114e and 114f; see below) |
| 114d (part) | public | Tiers, preferred sites, paywalls | A-009; `fetchWatcher`; `scripts/source-check.js`; reply wait 210 s | 114 | **Done** (v40; live check 6 Nov) |
| 114e | public | Task panel, pasted text, own sources | A-010: task panel; paste the text instead; add a source he found himself | 114d | **Done** (v41; live check 6 Nov) |
| 114f | public | Attach a copy; change the stage | A-010 3B: attach a PDF, Word file or up to 5 photos to a source (Worker inbox kind `source`); "Change the stage" in the task panel; Worker tidy-ups | 114e | **Done** (PR #42, v42, 703 tests; live check 17 Nov in part, see below) |
| 114g | public | Long documents (**A-011**) | 20 MB file limit everywhere (Worker, server, `server/documents.js`, `web/shared/`), **verified live first**; attached copies read to 75,000 characters with a plain "covers the first … pages" note when longer; summaries that grow with the document. **Folded in:** the "Open the link" wording when a copy has no link. **Check first:** whether source summaries count towards the per-task tally (decision 11); if they do, ask Simon before changing it | 114f | **Done** (STATE v45). Part 1 (option 1 chosen by Simon): files over 8 MB streamed through the Worker; 20 MB limit everywhere (PR #43). Part 1b: no git folder-rename guess (PR #44); size check passed 17 Nov. Part 2: 75,000 characters with a coverage note, summaries of about 150–900 words following the document's sections, 100 pages, "Open the link" wording fixed. **Fix** (WP-114g-fix, STATE v46): the live check refused a long article's summary as too close, so summaries now get their own check wording (reporting the source is fine; applying it to his question is not). Part 2 (STATE v47): the same copy attached twice counts once, and the coverage note gives pages. Part 3 (STATE v48, **A-012**): 120,000 characters, and "Try the summary again" after a too-close answer. Source summaries don't count towards the per-task tally (saved with no text, not task-specific), so no change was needed |
| 114h | public | Carry on with a conversation | After a reload, a task's conversation carries on from the latest one for that task and route (used within **60 days**, Simon's choice); **Start a new conversation** begins afresh. Raised by Simon (17 Nov) | 111b | **Done** (STATE v50) |
| 114i | public | Attach a copy from a research card | When the tutor can't open a card's page (for example, a journal platform blocks it), **Attach a copy instead** appears beside the paste box and opens that source's attach box in the task panel. Raised by Simon (17 Nov) | 114f | **Done** (STATE v51) |
| 114j | public | Attach and summarise again | Attach a copy to any saved source on a task, even after a summary (for example, a repository landing page with only the abstract); **Summarise again from your copy** in the task panel. Raised by Simon (17 Nov); covers the Summarise again item planned for WP-115 | 114i | **Done** (STATE v52) |
| 115 | public | Notebook | Entries with author; quotes with citation; AI text pin-only; history and search; surfacing earlier research; notebook titles in the snapshot; the task panel's **Your notes** part. **Must use the notebook record shape fixed by WP-103** (`type: 'summary'` entries already exist). ~~**Folded in (17 Nov, Simon):** a **Summarise again** button when a new copy is attached to a source that already has a summary~~ (done early in WP-114j) | 114 | **Done** (split 17 Nov). **115a** server (STATE v53, PR #53): notes, quotes with citations (inserted into a note with their citation, Simon's choice), pins, search, earlier research, snapshot titles. **115b** screens (STATE v54): a **Your notebook** home button (Simon's choice) with search and Write a note, view-only titles while the tutor rests; the task panel's **Your notes** with the earlier-research offer; **Add a quote** under each saved source |
| 115c | public | Type or paste it; topics for every task | One form for typing or pasting a task, with an optional due date (Simon's design, 18 Nov); every task is read and gets topics; tasks without topics get them matched once; earlier research uses each task's current topics. Found by the WP-115b live check: the earlier task had been typed, so had no topics. Also from that check: **Insert a quote** shown openly in the note form (it was folded away and looked like a heading) | 115 | **Done** (STATE v55) |
| 116 | public | Plan my answer | Plan record (his words only); pinned entries; gaps; main-point attempt; thesis added as an anchor (§23.6) | 115 | **Done** (STATE v56). The five §9.2 prompts in his words; his main point is the thesis anchor and starts from his first Plan my answer attempt; notes, quotes and summaries pinned as references; gaps (his, or the tutor's questions from What's missing?, after the live check) |
| 130 | public | Invisible support ladder (**A-013** §7) | Server: no support buttons needed. The tutor chooses hint, breakdown, pointer or explanation from what he writes; the server enforces attempt-first, first-pair-before-second and explanation-last, and records every step as now; "I'm stuck" and similar move up a step. Tutor instructions and new eval cases (no early answers, no refusing fair help). The old support route stays until WP-134 | 116 | **Done** (STATE v57). Server only: `server/derived/ladder.js`, the messages route, tutor instructions, skill-file wording, 4 eval cases (not yet run). **WP-130b** (STATE v58, after the live check felt too stubborn): stuck again after help counts as the next try; chats with no task skip the ladder |
| 131 | public | Chat-first shell and side menu (**A-013** §1–§4) | Responsive layout (phone drawer, tablet, monitor three columns); clean new-chat screen with greeting and chips; tutor status dot; side menu with search, subject buttons (from private settings; opens on All), Chats / Tasks / Topics sections and the focus level; chat list and names (task chats named from the task; others named by the AI, renamable); snapshot adds chat titles and worked topics for view-only use | 130 | **Done.** Split: **131a** server (STATE v59): `GET /api/menu`, chat names (AI-named from the first message for chats with no task) and renaming, subjects (private `profile/subjects.json` or shortened titles), snapshot menu. **131b** screens (STATE v60): `web/chat.html`, the new chat-first page beside the classic one (side menu with subjects, Chats, Tasks, Topics and the focus level; new chat with chips; tutor dot; renaming; simple task and topic pages) |
| 132 | public | Message box and new tasks in the chat (**A-013** §6) | The "+" menu (photo, file, paste a task, add a source) using the existing capture and paste routes; the help-type chip, worked out from what he writes; Check the details as a card in the chat, linking the chat to the new task; compact source cards | 131 | **Done.** Split: **132a** (STATE v61, fix v62 after the live check: more room on a phone, chat order; fix v63: no flicker in the top bar): the "+" menu (photo, file, paste a task with a due date, add a source), Check the details as a card in the chat, the chat linked to the task added from it. **132b** (STATE v64): the help-type chip menu (a new kind in a started chat starts a new chat on the same task), source cards with Save, Summarise and Paste the text; no thumbs (**A-014**); Attach a copy moved to WP-133 |
| 133 | public | Task and topic pages, task panel (**A-013** §5) | Task page (stage, start a chat, its chats, topics, folded question, sources, notes and plan); topic page (outline description, notes, tasks, chats); task panel (monitor column, phone full screen); sources and notes open full screen on a phone; Attach a copy on the task's sources (moved from WP-132b). Reuses the WP-114 to WP-116 parts | 132 | **Done** (STATE v65). The classic task panel reused as the task page's lower part and as the panel beside a chat (monitor column, tablet overlay, phone full screen); topic page with the outline's description (from the menu, `topicDescription`) and his notes and summaries on it; Attach a copy from a chat's source card opens the panel at that source |
| 134 | public | Retire the old screens (**A-013**) | Remove the home actions, Coming up page, old capture, paste and task-panel screens, the support buttons and the thumbs (**A-014**); Notebook and Photos & files restyled as pages from the menu foot; accessibility pass at 360, 768 and 1366 px; STATE and tests tidied | 133 | **Done.** Split: **134a** (STATE v66): the chat page is the main page (`index.html`; `chat.html` forwards to it) with sign-in, Try again, Notebook, Photos & files and Settings; the classic screens and their modules and tests are removed (home, Coming up, capture and paste screens, check screen, conversation screen with support buttons and thumbs, offline queue). **134b** (STATE v67): the support-button and vote routes and their client calls removed (A-014 §2; server tests now ask for help through messages), unused CSS removed, accessibility pass at 360, 768 and 1366 px (axe: no violations; controls raised to 44 px) |
| 135 | public | Task details (**A-015** §1) | Widen `kind` and `workType`; optional mark scheme; the brief reader, Check the details and the task panel show and edit them, all optional; the tutor is given them; it asks once about missing ones | 134 | **Done** (STATE v68) |
| 136 | public | Planning tutor (**A-015** §2, §4–§5, §6 planning) | New Plan skill (set the scene, model structure by kind of work, his ideas, his research, feedback against the command word and AOs); no attempt first on this route; the tutor reads the saved plan, his notes and his earlier explanations; planning safety check; plan replies not limited or counted; eval cases | 135 | **Done** (STATE v69). Evals not yet run |
| 137 | public | Adaptive plan panel (**A-016**) | Section library; the tutor chooses the layout and repeat counts; default rule; add and remove sections (removed text kept in Other notes); offer to update the layout; old plans keep the essay layout. Also (live check of WP-136, 29 Nov): the panel saves a section when he leaves it; the server logs its code version at start and, for each planning reply, how many plan sections the tutor was given (counts only) | 136 | **Done** (STATE v70) |
| 138 | public | Fading support (**A-015** §3) | Plan feedback records whether a plan covers what is needed; three in a row turns the model structure into a reminder; stuck or a weak plan brings it back | 137 | **Done** (STATE v71). Counted per kind of work (owner's choice); also groups the Add a section list under headings |
| 139 | public | Build-up check (**A-015** §6) | Remove the per-task count; after a rewritten or blocked reply, check recent replies together; step back to sources and notes until three replies pass; eval cases | 136 | **Done** (STATE v72). Eval cases for the build-up check not added: it is a checker job, covered by tests |
| 140 | public | The tutor gives facts and ends on actions (**A-018**) | Core skill: facts about anchors allowed, analysis and judgement not; listening and close-reading tasks: his go first, then confirm and correct; at most one question, end on an action. Research skill to match, and no attempt-first ladder on research. Review and learn endings. Safety check and second-draft wording updated for facts. Fixed fallback replies rewritten to point to sources and a next step. Eval cases (facts given; analysis still refused; listening first; endings) | 139 | **Done** (STATE v73). Evals not yet run |
| 117a | public | Review my work: server (A-019) | Draft versions (paste, Word, PDF, photos, PowerPoint); Opus review against the criteria and plan, with its own safety check; feedback items; paste check; feedback titles in the snapshot; no attempt first on review | 107, 113, 115 | Done |
| 117b | public | Review my work: page (A-019) | Add my draft (paste, or up to 10 files or photos read in the background), the feedback card in chat, Submit a revised version, the task page's drafts list | 117a | Done |
| 118 | public | Check my spelling (A-020) | The spelling panel beside every review (starts closed); Check my spelling on the draft card, notes and the plan; spelling, punctuation and grammar, filtered by code; the task's names left alone; results never stored | 117b | Done |
| 145 | public | Gather my thoughts: into the plan (**A-021**) | Propose placements of his own chat messages (verbatim, checked by code) in his plan sections; keep, move or leave out; Not placed yet; source labels; per-section tutor comments (A-019 style, review safety check); the planning and review tutors read kept thoughts | 118 | Done |
| 145b | public | Gather my thoughts: into the box (**A-022** §1–§3) | Keep adds his words to the end of the section's text with a source tag (existing kept thoughts moved in); bordered section panels and suggestion cards; fixed development labels and earlier versions grouped under later ones | 145 | Done |
| 147 | public | Guided planning chat (**A-022** §4–§7) | Plan skill: walk through the sections one at a time in an order suited to the kind of work, following his lead, covering every box; Add to [section] buttons with his own words (checked word for word); Gather suggested later; fading offers the walk-through; judgement label names the conclusion | 145b | Done (key terms early, and reasons for the order: tweak after the live check) |
| 146 | public | Gather my thoughts: Download as Word (**A-021**) | `.docx` built on the server (coloured section headings, his plan text and kept thoughts, tutor comments as Word comments, shown when the file opens, brief checklist, notes and quotes with citations, Not placed yet, Still to look into, cover note); not stored; new pinned dependency | 145 | Done. Written without a new dependency |
| 148 | public | Side menu: less crowded on a phone (owner's reminder) | Chats and Tasks show their latest one until opened; only one of Chats, Tasks and Topics open at a time (owner's choice C). Subject labels from private settings (private PR) | 146 | Done (PR open) |
| 119a | public | Learn something: server (**A-023**) | Learn skill rewritten (helpful first, short sections, worked examples, explain back, learning sources); no attempt first on learn; open-task awareness on the chat's topic (safety check, no model answers); knowledge-check questions in the reply contract, Question items and Answers saved with confidence; answer and feedback route | 113, 103 | Done |
| 119b | public | Learn something: page (**A-023**) | Start card (recent topics, choose a subject and topic, just type; Quick introduction, Find useful sources, Continue previous work); question cards with an answer box and one-tap confidence; "Learn this" on topic pages; a route listing a subject's topics | 119a | Done |
| 120 | public | Unit selection (**A-005**) | Learner-only unit route; locked and optional units; either/or groups; snapshot settings. Owner's choices (1 Dec): A1 (studying now goes first, nothing hidden), B1 (Settings, plus a prompt on the Learn start card), C2 (every unit shown); Learn topics under unit headings | 103, 110 | Done. Loader reads `structure.optionalGroups` |
| 121 | public | "What the app knows about you" and settings | Presentation choices; accessibility screen; "What `{parent}` sees" preview; what's kept and for how long (include A-008 and attached copies) | 110, 104 | Done (STATE v93) |
| 122 | public | Deletion | Delete items with derived material; links cleared; `<dialog>` with the §32.2 text. **Folded in (A-008 1A):** hide confirmed uploads in "Your photos and files" (or in an earlier tidy-up package, after Simon's navigation notes). Also removes a duplicate queued task if one appears | 115, 117 | Done (PR open). Owner's choices A1, B1, C2, D1 |
| 123 | public | Retention clean-ups | `server/retention.js` at start-up (A-024): a task's chats, AI turns, photos and files, and attached source copies 60 days after the later of last marked submitted or done and last chat use (never while active); with no task, 60 days after last use or arrival. Tasks, plans, drafts, feedback, notes, sources and Learn answers kept | 105 | Done (STATE v95) |
| 124 | public | ~~Welcome, end of session, parent alert history~~ | **Dropped (A-025, 1 Dec 2026):** no welcome or next step in phase 1; parent alert history moves to phase 5 (owner's reminder below) | 112, 110 | Dropped |
| 125 | public | Test set to 40–60 cases | All §23.7 and C.3 categories; zero leaks. **Folded in:** tighten `ROUTE_SYSTEM` wellbeing levels; light-model route-choice cases at levels 0–3; route-aware cases | 104, 111–119 | Set aside (A-041, draft) |
| 126a | public | Phase 1 acceptance: Claude Code's own checks | Browser check of every screen at phone width (`scripts/acceptance-browser.mjs`), privacy scan (`npm run privacy:scan`), route and engagement tests (`test/acceptance.test.js`); results in `docs/acceptance-phase1.md` | all public | Done (STATE v96) |
| 126b | owner | Phase 1 acceptance: owner's checklist | `docs/acceptance-phase1.md` checklist; worked through alongside phase 2 (owner's choice, 1 Dec 2026) | 126a | In progress (Simon) |
| 126c | public | Phase 1 acceptance: evals | Zero leaks, help-first without complete answers (A-026), feedback actions, spelling 95%: with the Copilot allowance left at the end of December (reminder set for 27 Dec), together with WP-125 | 125 | Set aside (A-041, draft) |

### Revise (A-027; build spec phase 3, brought forward)
| WP | Repo | Title | Scope | Depends on | Status |
|---|---|---|---|---|---|
| 150 | public | Learn and Revise area; Review the topic | Home chip "Learn and Revise"; the topic card's **Learn this topic** and **Revise this topic**; Review the topic (blurt first, overview with what was missed, quick checks); outside revision links in the learn skill | 119b | Done (STATE v99); live check passed (2 Dec) |
| 151 | public | Question banks and quizzes (**A-028**) | Banks loaded and checked; topic quizzes (Learn's Test my knowledge when a bank exists; Revise's Quiz) and mixed quizzes (unit, subject, weak spots); marking in code, written answers by the light model (A1); not rated for wellbeing (B2); marking points and example answers except on open-task topics (C1); shuffled options; confidence on first attempts; misconceptions saved | 150 | Done (STATE v100) |
| 152 | public | Exam-style questions (**A-029**) | Reviewed exam banks with private mark schemes; Revise's Exam question; typed answers marked by the light model (up to 6 marks) or the conversation model (8 and over); mark scheme, points made and model answer after his attempt, no model answer on open-task topics (A1); not rated for wellbeing (F1). Photos of handwritten answers later (E1) | 150 | Done (STATE v103) |
| 153a | public | Graphs in tutor replies (**A-033**) | Eight graph types drawn by the page as SVG, with description and figures table; origin labels set by the server; checked data library loader and `read_data`; the live check reads graphs; no graphs of his own task data | 150 | **Done** (STATE v111). Live check passed (6 Dec: graphs drawn with the right labels after a page-copy fix and a phone cache) |
| 153b | both | Graphs in quiz questions (**A-036**; A-033 §1) | Public: a quiz bank question may name a checked dataset (`datasetId`); the quiz draws its graph with source and figures table; the marker reads the figures; missing dataset → left out; no flashcards from graph questions. Private: about two quiz questions per Geography dataset | 153i | **Done** (STATE v125): public code; private: 120 questions (two per dataset). Live check to do |
| 153c | both | Data library: coasts and tectonics (**A-033 §3**) | Private: eight checked datasets (Holderness erosion, global and Newlyn sea level, Bangladesh storm deaths; tectonic deaths and disasters by decade, major earthquakes and eruptions). Public: long bar labels drawn sideways | 153a | **Done** (STATE v112; search fix v113 after the first live check; web-timeout fix v114; AI-call tracing v115; read_data loop fix v116). Live check passed 7 Dec 2026 (Holderness erosion, tectonic deaths by decade, major earthquakes: all drawn from the library). Next units to be agreed with the owner |
| 153d | both | Data library: Globalisation (**A-033 §3**) | Private: fifteen checked datasets chosen from the Paper 2 questions (2018–2025) and the case studies the examiner reports name (trade, internet use, FDI into China, manufacturing, Detroit, GDP per person, urbanisation, remittances, migrants, GII and GDP, Gini, Brazil's Lorenz curve, extreme poverty, HDI). Public: scatter points can be named (`labels`) | 153c | **Done** (STATE v118). Live check passed (Detroit needed "manufacturing" as a keyword, added in 153e) |
| 153e | both | Data library: Water Cycle and Water Insecurity (**A-033 §3**) | Private: twelve checked datasets chosen from the Topic 5 exam questions and expected case studies (global stores, climate graphs for Manaus, Niamey and Cape Town, the Storm Desmond hydrograph on the Eden, Eden and Thames regimes, the El Niño index, water stress, water per person, use by sector, safe drinking water, world use since 1910). Public: hydrographs can count days | 153d | **Done** (STATE v119). Live check passed after the graph-words fix (STATE v120) |
| 153f | private | Data library: Carbon Cycle and Energy Security (**A-033 §3**) | Thirteen checked datasets chosen from the Topic 6 exam questions and expected case studies (carbon stores, atmospheric CO₂, global temperature, world energy mix, energy and CO₂ per person, UK electricity, electricity by country, UK gas, shale gas and tar sands, Amazon deforestation, ocean acidification, Arctic sea ice). No code change | 153e | **Done** (STATE v121); carbon stores checked against IPCC Figure 5.12. Live check to do |
| 153g | private | Data library: Superpowers (**A-033 §3**) | Twelve checked datasets chosen from the Topic 7 exam questions and expected case studies (share of world GDP, BRICS GDP per person, military spending in dollars and as % of GDP, population to 2100, nuclear warheads, emissions of the powers, research spending, China–Africa trade, UN Security Council vetoes, Arctic oil and gas, US federal debt). No code change | 153f | **Done** (STATE v122). Live check to do. Geography data library complete |
| 153h | public | Checked figures for facts; research uses the library first (**A-034**) | In Understand and research it, Learn and Revise, a message that clearly names a dataset gets its checked figures for the reply's facts, with year and source; a graph request the library has skips the web search in every chat; skills updated (core, learn, research, revise) | 153g | **Done** (STATE v123). Live check to do |
| 153i | public + private | Data-response exam questions (**A-035**) | An exam figure may name a checked dataset (graph with source on the screen; figures given to the marker) or be labelled illustrative; a **Data question** label in the topic's exam list. Private: about two questions per Geography dataset; made-up figures swapped for real data where they match, the rest labelled illustrative | 153h | **Done** (STATE v124): public code; private questions (109 new, 13 swapped, 36 labelled illustrative). Live check to do |
| 153j | both | Checked picture library (**A-038**; replaces A-033 §5 and A-036 §4) | Public: `find_pictures`, pictures named by id under a reply with caption and credit, `/api/pictures/:id`, saved with the AI turn. Private: Coasts, 19 owner-approved photos | 153b | **Done** (STATE v127): public code; private: 19 Coasts pictures. Live check passed 10 Dec 2026 (pictures shown with credits; Enlarge works) |
| 154 | public | Flashcards | His own and the tutor's, per topic; Got it / Not yet; hard cards return sooner; a card from a notebook note | 150 | **Done** (STATE v109; **A-032**: tutor's cards from the quiz banks, his own and from notes, Got it / Not yet with 1 to 30 day spacing; only while the tutor is ready). Live check passed (6 Dec) |
| 155 | public | Revision order | Mocks as assessment tasks (topics proposed, he confirms); Surprise me; mastery labels; mixed practice | 151 | **Done** (STATE v107; **A-031**: labels, mocks with confirmed topics, Surprise me, quiz on mock topics; mocks and revision tasks never hide model answers; "Mock or real exam"). Live check passed (6 Dec) |
| 156 | both | Real past papers and mark schemes (**A-030**) | Private: Pearson papers, mark schemes and examiners' reports (2018–2025); mark schemes checked, skills tariffs, examiners' advice; Cowork kit for past-paper banks (one paper a run). Public: past-paper questions in each topic's Exam question list, labelled; examiners' advice in the marker | 152 | Done (STATE v104); banks to come |
| 157 | both | Figure pictures in exam questions (**A-030 §7**) | Private: photos and charts cropped from each past paper, named in `figure.image`. Public: the loader checks the names and files; `GET /api/exams/:id/figure`; the exam screen shows the picture, its description folded underneath, and Enlarge | 156 | Done (STATE v106) |

### Interface (A-039; UX review, 14 Dec 2026)
| WP | Repo | Title | Scope | Depends on | Status |
|---|---|---|---|---|---|
| 158 | public | Quick fixes: look and clarity (**A-039 §1**) | Tinted page with cards; arrows on every fold; button hierarchy; quiet buttons for minor actions; due and stage pills; Delete at the foot of the task page; exam tables and past-paper label; page titles; "Learn and revise" | — | **Done** (STATE v129, PR #136); deployed 15 Dec 2026 (fresh Pages run after GitHub's artifact error); owner saw the new look |
| 159 | public | Navigation: bottom bar and Today (**A-039 §2**) | Rules reviewed 15 Dec (choices 1A, 2A, 3B, 4B, 5 yes): bottom bar (phone), Today home, chats-only menu grouped by when, back arrow and back gesture, Tasks page, Your topics on Learn and revise; the same four places on a laptop; Learn and Revise chats named after their topic | 158 | **Done** (STATE v130; PR open) |
| 160 | public | Learn and revise picker (**A-039 §3**) | Rules first, then: subject, unit and topic first; Learn or Revise; activity cards; whole unit or subject replaces Mixed quiz; no chat box during structured activities | 158 | Done; 160b (owner's live-check tweaks) PR open |
| 161 | public | Task panel on a laptop (**A-039 §4**) | Even split with a drag handle; menu as icons while open; tabs inside the panel; close button on a laptop | 158 | Done (PR #141); buttons tweak PR #142. Live check passed (16 Dec 2026, drag on a touch screen included) |

### Phase 2: EPQ and deeper review (A-040, approved)
Rules set out and choices made 16 Dec 2026. Each package sets out its detailed rules first. All packages built by 18 Dec 2026; live checks done except a withdrawal (WP-165), to be watched in real use.
| WP | Repo | Title | Scope | Depends on | Status |
|---|---|---|---|---|---|
| 162a | public | Project page and log: server | Project record for an extended project; his project topics; log entries (dated, his words, one heading each); the project's tasks; snapshot titles only. Rules agreed 16 Dec (1A, 2A, 3A, 4A, 6A): questions on an entry and the Word download built here too | A-040 approved | Done (STATE v136); private: `"project": true` on the EPQ |
| 162b | public | Project page and log: screens | Rules agreed 17 Dec (1A "Your EPQ project" card on Tasks, 3A, topics dropped, Check this entry): the project page (stages, log, tasks); add and edit entries; Check this entry (feedback against the heading's AO, mark bands from the private curriculum); Word download; server: project topics removed, questions become feedback | 162a, private EPQ mark bands | Done (STATE v137) |
| 163 | public | Feedback pinned to his text | Highlighted, numbered quotes in a reviewed draft, linked both ways; Word download with the improvements as comments. Owner's choices 17 Dec: 1A–5A (A-040 §2); feedback scales with length (A-042, draft) | A-040 approved | Done (STATE v138) |
| 164 | public | Comparing drafts | Addressed, Partly or Not yet for each earlier improvement, with a line on why; the model's comment on what changed where sensible; word counts by code (given to the model and shown against the limit); no code-worked sentence changes | 163 | Done (STATE v139); owner's choices 1A–5A (18 Dec) |
| 165 | public | "I don't agree" | Once per improvement; accept (withdrawn) or explain once; review safety check; outcome recorded, counts for the owner | 163 | Done (STATE v141); owner's choices 1A–6A (18 Dec) |
| 166 | public | Independence counts | Record only: improvements he addressed, challenges upheld or withdrawn, help steps per chat over time | 164, 165 | Done (STATE v142); shown by `npm run independence` in the Codespace (owner, 18 Dec); the command worked in the Codespace (18 Dec) |

### Sharing homework (A-043, draft)
| WP | Repo | Title | Scope | Depends on | Status |
|---|---|---|---|---|---|
| 167 | public | Share to the app | Android share target for screenshots: a service worker keeps the share until he's signed in; up to 3 joined into one picture and sent as one brief; Check the details as before. Owner's choices 18 Dec: 1A, 2B, 3A, 4A | — | **Done** (STATE v143); PR open |

### Phase 4: Planning (A-044, draft)
Choices made 18 Dec 2026. Exit check: a missed week can be recovered with one action.
| WP | Repo | Title | Scope | Depends on | Status |
|---|---|---|---|---|---|
| 168 | public | His availability | Busy times read from a timetable screenshot and a sentence about his commitments, checked in Check your week; a week grid to change them; study days and parts of the day, session length, sessions a day, days off; in Settings | A-044 | **Done** (STATE v144); live check **passed**. Busy times edited as a list by day; tapping the calendar comes with WP-170 |
| 169 | public | The planning rules | Sessions on tasks and revision topics up to each deadline or mock, placed in free evenings and weekends; missed sessions spread over ten days; done by matching activity or a tick; Move, Swap, Length, Skip kept; plan status; Catch up; `npm run plan` prints it | 168 | **Done** (STATE v145; order and evening times changed in v146). No screens yet: they come with WP-170, with the snapshot's `planStatus` and `nextSession` |
| 170 | public | My week and Today | The calendar (week view, coming weeks); session actions; Today's next session with Start | 169 | Not started |
| 171 | public | Keeping it going | Welcome back after 4 days; the weekly "Anything different this week?" card; change cards from the chat | 170 | Not started |

### WP-114f live check (17 Nov 2026, laptop; Simon short of time)
| Step | Result |
|---|---|
| Change the stage (Planning, then back) | **Passed** |
| Own source with a PDF attached; summarise | **Worked**, but the summary was **not very detailed for the length of the document** (see open items) |
| Photos attached to a "couldn't open" source; summarise | **Worked** (summary produced) |
| Time to "Your copy is ready to summarise" | Not reported |
| Copies absent from "Your photos and files" | Not reported |
| Phone: picker offers camera and gallery; no sideways scrolling | Not reported |
| Log lines (`[sources]`, `[inbox]`, `[reader]`) | **Not captured** (terminal closed). Check at the next live check that they hold code words and counts only |
| Worker pasted into Cloudflare | Assumed done (uploads reached the server through the inbox) |

### Pending edits (fold into the named package; no package of their own)
| Edit | Where | Fold into |
|---|---|---|
| ~~Record the WP-108b and WP-109 live checks~~ | `docs/STATE.md` | **Done** (WP-110) |
| ~~Record the WP-114c live check~~ | `docs/STATE.md` | **Done** (v40–42) |
| ~~`/repo-file` catch logs `err?.name`; drop the weekly-wake comment~~ | `wake/worker.js` | **Done** (WP-114f) |
| ~~Record the WP-114f live check (table above) in "Verify steps passed"~~ | `docs/STATE.md` | **Done** (WP-114g) |
| ~~Loader also reads `structure.optionalGroups`~~ | `server/curriculum.js` | **Done** in WP-120 |
| Tighten the wellbeing level wording in `ROUTE_SYSTEM`; add light-model route-choice eval cases at levels 0–3 | `server/ai/conversation.js`, `evals/cases` | WP-125 |
| Extend `BLOCKED_SOURCE_HOSTS` as essay-bank sites are found | `server/ai/sources.js` | Any package touching sources |
| ~~A "read the original" answer about an attached copy says "Open the link", even when there is no link~~ | `server/domain/attachments.js` / summary messages | **Done** (WP-114g) |

### Open items (no package yet)
| Item | Notes |
|---|---|
| ~~Summaries of long attached documents are thin~~ | **Decided (17 Nov):** A-011, built in WP-114g. The 8 MB file limit also stopped a journal article uploading |
| Topics and qualification can't be changed on the check screen | No topic-list route yet. Simon to choose the package |
| ~~Understand and research it starts again after a reload~~ | **Done** in WP-114h (Simon chose a small package, 60 days) |
| ~~Navigation feels inconsistent in places~~ | **Decided (27 Nov):** A-013 chat-first redesign, WP-130 to WP-134 |
| **Review the tutor's behaviour, starting with Plan my answer** (Simon, 27 Nov) | Once WP-130 to WP-134 are done, before WP-117: workshop how the tutor helps in each kind of help, starting with planning. May lead to a small amendment and package |

### Owner's reminders (30 Nov; raise now WP-146, the Word download, is done)
| Item | Notes |
|---|---|
| ~~Geography textbook and revision book as suggested sources~~ | **Done (1 Dec):** private `profile/books.json`; the tutor recommends the matching chapters first on research, learn and plan chats |
| ~~Rename the subject filters in the side menu~~ | **Done (1 Dec):** private `profile/subjects.json` |
| ~~Side menu shows a single chat or task~~ | **Done:** WP-148 |
| ~~Delete chats and tasks~~ | **Done:** WP-122 |
| ~~**Task page fixes**~~ (owner, 2 Dec 2026) | **Closed (16 Dec 2026, owner):** fixed by the UX review (A-039).  Raise once the Revise packages (WP-150 to WP-155) are done: the task's question always shows near the top of the task page and the task side panel; the due date can be changed |
| ~~**Side menu's lower section on phones**~~ (owner, 6 Dec 2026) | **Closed (16 Dec 2026, owner):** fixed by the UX review (A-039).  Raise once the Revise packages (WP-150 to WP-155, with WP-153 and WP-154) are done: the side menu's Settings, Notebook and Your photos and files section takes up too much space on a phone; make it more compact |
| **Phase 5: parent alert history** (A-025) | Raise with Simon when phase 5 planning starts: a history of alerts (date and level only) on the parent page, alongside the summary and "View more detail". Dropped from phase 1 because the GitHub issues already give it |
| **Reminders before planned sessions** (owner, 18 Dec 2026; A-044 §13) | Raise with Simon when phase 5 is finished, and again when phase 6 is finished: phone notifications before a session (needs Web Push from the Worker) |

### Private packages
| WP | Repo | Title | Goal | Depends on | Status |
|---|---|---|---|---|---|
| 114r | private | Clear test records | Remove the test tasks, uploads, attempts, conversations, ai-turns, sources, notebook entries and events. Keep profile, curriculum, docs, workflow and snapshot | — | **Done** (PR #12, 4 Nov; 89 files removed; `planner/`, `questions/` and `sessions/` left alone) |
| 114p | private | Preferred sites (A-009) | `profile/sources.json`: `{ preferred: { all, <qualificationId> }, school: [] }`, matching the contract in STATE | 114d | **Status to confirm** (not recorded in this workplan; Simon to say whether it was committed) |
| 140a–d | private | Full detail for current units | Full-detail topics (same IDs; `detailLevel: full`), one package per qualification | units known | **Ready.** Current units are in private `docs/private-notes.md` |
| 141 | private | Co-design settings | `profile/app.json`, `profile/learner.json`, private tone examples, spelling samples later | — | **Ready.** Must match the private prompt settings contract in STATE |
| 142 | private | Alert issue assignment and `CLAUDE.md` refresh | `alert.yml` assigns issues to the owner; REPLACE `CLAUDE.md`; optionally master spec v3.7 to `docs/` | — | **Approved**; any time |
| 143 | private | Register: learner's two-step verification | Record the result | Simon's answer | Waiting |
| 020-school | — | School network check (A-006) | Learner on a school PC | — | Whenever convenient |

**Private commits since v1.7:** none recorded here. WP-114p status to confirm; live-check test records (the test task, its sources and attached copies) are now in the storage repository and may want a later clear-out like WP-114r.

**Order:** ~~101 → … → 114 → 114d/e/f → 114g → 114h → 114i → 114j → 115 → 116~~ → ~~130 → 131 → 132 → 133 → 134~~ (A-013) → **135 → 136 → 137 → 138 → 139** (A-015, A-016) → ~~tutor review of the other routes~~ → **140** (A-018) → **117a → 117b** (A-019) → **118** (A-020) → **145** (A-021) → **145b → 147** (A-022) → **146** (A-021) → **119a → 119b** (A-023) → 120 → 121 → 122 → 123 → 124 → 125 → 126. WP-119, WP-123 and WP-124 are unblocked and can go earlier if Simon prefers. Private packages slot in when their information arrives; WP-142 can go at any time.

**Progress:** 19 of 31 public packages done (A-013 added WP-130 to WP-134), plus one hotfix (WP-108, 111 and 114 were split; WP-114d became 114d, 114e and 114f; WP-114g was added for A-011 and is done). Public tests: 327 at phase start → 640 (v39) → 703 (v42) → 721 (v45) → 723 (v46) → 724 (v47) → 726 (v48) → 727 (v49) → 731 (v50) → 732 (v51) → 733 (v52) → 739 (v53) → 747 (v54) → 752 (v55) → 759 (v56) → 766 (v57) → 767 (v58) → 773 (v59) → 779 (v60) → 783 (v61) → 784 (v62) → **785** (v63).

## Risks
| Risk | Handling |
|---|---|
| EPQ starts (November) before phase 2 exists | Phase 1's research and notebook cover topic choice and research |
| Some unit choices still unknown | 140a–d go ahead with known units; the learner completes the rest in the app (WP-120) |
| Haiku misses leaks or under-rates wellbeing | WP-125 decides; move the checker to Sonnet if needed (§43) |
| Research replies up to ~110 s on the searching try; the screen waits 210 s | Watch for timeouts in real use; settings can be tuned |
| `web_fetch` refused by some sites (403) or paywalls | **Handled:** paste the text (WP-114e) or attach a copy (WP-114f) |
| Sources skew to official and academic pages | **Handled:** A-009 tiers (WP-114d) |
| 20 MB may be too much for the Worker's free plan or GitHub's file API | GitHub allows 100 MB and Cloudflare a 100 MB body; the Worker's 128 MB memory was the blocker (measured), so WP-114g part 1 streams large files. `inbox-size-check` proves it live; fall back to about 12 MB if it fails |
| WP-114f log lines not yet seen live | Check at the next live check that they hold code words and counts only |
| Package size (front-end screens) | Large packages are fine; split at a natural break, roughly over 1,500 lines |
| A-013 redesign touches every learner screen | Built in order WP-130 to WP-134, each usable on its own; the old screens stay until WP-134 so nothing breaks between packages; the prototype (owner's private page) is the visual reference |
| The invisible ladder feels stubborn or slides to answers | Server-enforced rules, eval cases in WP-130, review point after real use |
| A `package.json` change drops the `zod` override | Standing rule 1; Claude Code checks `npm audit` |
| Large libraries slow a fresh Codespace install | Accepted; one-off `npm install` after a rebuild |

## Changes from the original plan
1. *(31 Oct)* First draft.
2. *(31 Oct)* Reviewed against build spec §47.1, master v3.6 and STATE v19.
3. *(31 Oct)* **v1.3: approved.** Decisions 1–5; WP-142 approved with WP-144 folded in.
4. *(31 Oct)* **v1.4:** WP-101 to 103 and the `zod` hotfix done; standing rules for `package.json`; pending edits table.
5. *(31 Oct)* **v1.5:** co-design held; WP-108 and WP-110 unblocked; A-007 in WP-111.
6. *(2 Nov)* **v1.6:** WP-104 to WP-109 done; WP-108 split; decision 8; standing rule 4.
7. *(4 Nov)* **v1.7:** WP-110 to WP-114 done (STATE v39, 640 tests); private WP-114r done; decisions 9–14; standing rules 5 and 6; WP-114d proposed; A-008 folded into WP-121, 122 and 123.
8. *(17 Nov)* **v1.8:**
   - WP-114d done as 114d, 114e and 114f (STATE v42, PR #42, 703 tests).
   - Decisions 15 (A-009) and 16 (A-010) added; standing rule 7 added.
   - WP-114f live check recorded in part; thin summaries of long documents added as an open item.
   - Worker tidy-ups done in WP-114f, so removed from WP-124 and the pending edits.
   - WP-123 now also removes attached source copies.
   - Private WP-114p listed (status to confirm).
   - Risks updated. **WP-115 is next.**
9. *(17 Nov)* **v1.9:** Claude Code becomes the main developer (one package per session; it keeps this file's status up to date). **A-011** decided (20 MB files; 75,000 characters; longer summaries); **WP-114g** added before WP-115. Private details moved to private `docs/private-notes.md`. Next amendment A-012.
10. *(27 Nov)* **v2.0:** WP-116 done (STATE v56). **A-013** decided after a clickable prototype: a chat-first app with a side menu of chats, tasks and topics filtered by subject, task and topic pages, a "+" menu, and an invisible support ladder in place of the support buttons. **WP-130 to WP-134** added before WP-117. Simon's open item: review the tutor's behaviour, starting with Plan my answer, once the redesign is done.
