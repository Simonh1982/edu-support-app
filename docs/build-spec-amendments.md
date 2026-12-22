# Build spec amendments: `edu-support-app`

**What this is:** owner decisions made since `docs/build-spec.md` was generated from the master specification. Each one changes or clarifies a numbered build spec section.
**Status:** **where an amendment differs from `build-spec.md`, the amendment wins** until the master specification is updated and the build spec regenerated. Never edit `build-spec.md` directly.
**Privacy:** this file contains nothing about the learner, and lives in the public repository.
**Last updated:** 29 November 2026.

---

## Current amendments

Build spec generated from master specification **v3.7** (31 October 2026). Current amendments: A-008 to A-013.

### A-008: Photos and files are removed automatically, and hidden from the list once they are tasks
**Decided:** 4 November 2026 (owner, options 1A and 2B). **Changes:** build spec §32.2 ("How long conversations are kept"), Appendix A.3 (Upload) and A.6 (retention note); blueprint §4.6 (retention table). **Workplan:** WP-123 (retention), and WP-122 or an earlier tidy-up package (the list).

**1. Retention (2B).**
- An upload linked to a task (the task's `sourceUploads`, or the upload's `taskId`) is removed **30 days after the task is first marked submitted or done**. That uses the same clock (`completedAt`) as task-linked AI conversations.
- An upload linked to no task (never confirmed, or failed) is removed **60 days after it was received**, the same period as conversations not linked to a task.
- **What goes:** the file and its Upload record, including the extracted text and spelling corrections.
- **What stays:** the task, with its corrected question text and anchors, plus drafts, plans and feedback (learning history). Links to the removed upload are cleared.
- Both periods are settings in `server/config.js`. Clean-ups run when the server starts, so no scheduler is needed.
- A removed upload stays in the private repository's history. Full erasure is only on request, using the owner-run runbook (§32.2).

**2. Display (1A).**
- "Your photos and files" shows only uploads still waiting, being read, waiting to be checked, or failed.
- Once an upload is confirmed as a task, it leaves the list. It can still be opened from its task until it is removed.
- The snapshot is unchanged.

**Wording for §32.2,** after the conversation periods: *"Photos and files are removed 30 days after their task is first completed, or after 60 days if they never became a task. The task itself, with its question and details, is kept."*

### A-009: Research cards in tiers, with preferred educational sites
**Decided:** 4 November 2026 (owner, options B and C). **Changes:** build spec §25 (Live web research), §26 (Source presentation) and §28 (Summarisation); blueprint §7.5 (tools and source filter). **Workplan:** WP-114d, plus a small private settings package for the preferred-sites list.

**Why:** in testing, the cards were relevant but held only official and academic sources. A search for a specific case study returns case-study material. Introductory resources explain the **concept**, so they must be searched for separately. §25 already asks for *"accessible introductions … reputable educational resources"*; this amendment makes that reliable.

**1. Tiers, each with its own search.**

| Tier | What is searched | Card label (§26) |
|---|---|---|
| Start here | The concept at A-level standard, preferring the preferred sites | Quick introduction |
| Watch | A short explainer video on the concept | Video (with its length, if known) |
| Your case study | The named place, text, track or project: official and primary sources | Official information |
| Go deeper | Academic or specialist material, preferring an open-access copy | More challenging reading |

- Aim for about 4–5 cards in this order. Fill a tier only when there is a good source for it. Never pad.
- **Summarise** isn't offered for video cards, because there is no page text to read.

**2. Preferred sites (private settings).**
- A per-subject list of preferred educational sites is held in the **private** repository, as `profile/sources.json`. The owner can edit it, and nothing is hard-coded in public code.
- Preferred sites are **preferred, not exclusive**. Any good source can still appear.
- An empty **school resources** list sits alongside it. Sources added there are labelled *"Use your school login"*.

**3. The source filter is unchanged from §25.**
- It works **page by page, not site by site**. Revision sites that also host model answers stay usable.
- A model answer, exemplar or essay-bank page is excluded **only when it closely matches one of the learner's open tasks**, judged against the task's anchors as in §23.4 and §23.6. Model answers to other questions may be linked.

**4. Paywalled sources.**
- Prefer an open-access copy, for example a university repository or the author's own copy.
- Otherwise, label the card *"May need a subscription. Ask {parents} if they can get you a copy."* The wording uses the private `{parent}`/`{parents}` labels and agrees with a plural label.

### A-010: Paste or attach a source the tutor can't open, and add sources he finds himself
**Decided:** 6 November 2026 (owner, options 1B, 2A and 3B). **Changes:** build spec §26 (Source presentation), §28 (Summarisation), §29 (Research notebook) and Appendix A.3 (Source); blueprint §7.5. **Workplan:** WP-114e (paste, add your own source), WP-114f (attach a file or photos).

**Why:** in testing, many sites refused the tutor's page reader (for example 403 from a council site and a revision site with a paywall). Refusals are likely to become more common as sites block AI tools. Some useful sources, such as a full journal article or a book, can only be read by the learner.

**1. Add a source he found himself (1B).**

- From a task, he can add a source with a **title**, plus an **author or publisher** and a **link** if he has them.
- It is saved as a Source record (`origin: learner`) linked to the task and its topics, and labelled *"Your source"*.

**2. Paste to summarise.**

- Offered on a source card once the tutor couldn't open the page or found a paywall, and on any source he added himself.
- He pastes the part he needs (up to 12,000 characters). The tutor summarises it with no web tools, and the §28 rules apply: it is labelled **AI summary**, keeps the source, names the most useful section and encourages him to read the original. On a task it goes through the live check (§23.5).
- **The pasted text is never stored or logged (2A).** It goes to the model once, and only the summary is kept, as a notebook entry. He can paste again if he needs to.

**3. Attach a file or photos (3B).**

- On a source, he can attach a **PDF or Word file**, or **up to 5 photos of pages** (for example from a textbook), for a summary.
- Attachments go through the Worker inbox like every other capture (one route). The server reads them as it reads briefs, and they are never treated as briefs or his own work.
- **Retention follows A-008:** removed 30 days after the task is first submitted or done, or after 60 days if the source has no task. The summary stays as part of his learning history.

**4. Unchanged.**

- Source text, pasted or attached, is **never rated for wellbeing** (§32.1).
- AI-written summaries can be pinned but never inserted into his own text (§28, §29).
- The source filter and the A-009 tiers are unchanged.

### A-011: Long documents attached to a source
**Decided:** 17 November 2026 (owner). **Changes:** build spec §28 (Summarisation), §44 (uploads); blueprint §3.5, §5.2 and §10.4 (upload limits). **Workplan:** WP-114g.

**Why:** in testing, a journal article was too large to upload, and when one did upload, only the first 40,000 characters were read. The summary covered little more than the introduction.

**1. Larger files (20 MB).**
- PDF and Word files can be up to **20 MB** (was 8 MB). This is one limit for every file route: briefs, his own drafts and attached source copies.
- Photos are unchanged: they're still resized on the device.
- The limit changes everywhere it's held: the Worker's `POST /inbox`, the server, `server/documents.js`, and the page's copy in `web/shared/`. The tests that check these copies match must still pass.
- Raise the document reader's other limits to suit long documents: at least **100 pages**, and a longer reading time if needed.
- **Verify first:** 20 MB has not been tested through the Worker's free plan or GitHub's file API. The phase 0 test proved only 8 MB. If either fails, report it and propose the highest limit that works, or another upload route. The owner decides.

**2. More of the document is read (75,000 characters).**
- An attached copy is read up to **75,000 characters, including spaces** (`ATTACHED_SOURCE_MAX_CHARS`; was 40,000).
- If a document is longer, the summary says plainly which part it covers, for example *"This summary covers roughly the first 24 of 40 pages"*, and suggests attaching or pasting the rest.
- Pasted text keeps its 12,000-character limit (A-010).

**3. Longer documents get longer summaries.**
- Summary length scales with the document: short for a few pages, up to roughly **700–900 words** for a document near 75,000 characters.
- Long summaries follow the document's own sections, and name the sections most useful to his question.
- Every §28 rule still applies: the summary is labelled **AI summary**, keeps the source, encourages him to read the original, explains the source rather than relaying its argument on his question, and goes through the live check on a task (§23.5).

### A-012: More of a long document is read, and a summary can be tried again
**Decided:** 17 November 2026 (owner; drafted for approval, approved by merging WP-114g-fix part 3). **Changes:** A-011 part 2 (the limit) and build spec §28 (Summarisation). **Workplan:** WP-114g.

**Why:** in testing, a 25-page journal article came to about 82,000 characters as the app reads it. Word counted about 50,000 for the same file, because the app also reads the text Word leaves out when it opens a PDF, such as headers, footers, captions, tables and the reference list. So 75,000 left out the last pages. Also, once a summary was refused as too close to the task, there was no way to try again without attaching the file again.

**1. 120,000 characters.**
- An attached copy is read up to **120,000 characters, including spaces** (`ATTACHED_SOURCE_MAX_CHARS`; was 75,000 under A-011).
- Everything else in A-011 is unchanged: the coverage note when a document is longer, summaries of up to roughly 700–900 words, and pasted text at 12,000 characters.

**2. Try again after "too close".**
- When a summary fails the live check twice, the message stays, and **Summarise** becomes **Try the summary again**. It uses the copy already attached or the page already saved.
- Each try goes through the live check as before (§23.5). "Read the original" and "needs a subscription" still end the offer, as before.

### A-013: A chat-first app, like an AI chat platform, with an invisible support ladder
**Decided:** 27 November 2026 (owner; option A, after trying a clickable prototype with invented data). **Changes:** build spec §3.2 (One decision at a time), §3.3 (Mobile first), §6 and §6.1 (app structure and opening the app), §8 and §8.1 (starting a task), §10 (routing), §17 (Upcoming view), §20 to §22 and §21.1 (the support pairs), §23.1 (button labels), §26 and §29 (where sources and notes are shown); blueprint §10 (the learner page). **Workplan:** WP-130 to WP-134, before WP-117.

**Why:** as features were added, the screens grew structured and crowded on a phone: many buttons, panels and forms. A chat-first design, like an AI chat platform, keeps the main screen clean and puts everything else behind a menu, a "+" button and panels. The safeguards stay exactly as they are; only where they appear changes.

**1. Layout (responsive, still mobile first).**
- **Phone:** the chat fills the screen. The side menu is a drawer opened from a menu button. Sources, notes and the task details open **full screen** over the chat, with **Back to the chat**.
- **Tablet:** the side menu stays open on the left; the task panel opens over the chat from the right.
- **Monitor:** three columns: the side menu, the chat at a comfortable reading width, and the task panel on the right when open.
- Large tap targets, keyboard use, labelled icons, reduced motion and no sideways scrolling, at every width (§33).

**2. Opening the app.**
- It opens on a **clean new chat**: a short greeting ("What do you need help with today?"), up to three small suggestion chips (for example *Start a new task*, *Learn something*, *What's due?*) and the message box.
- The home screen's three large actions (§6) are retired. **Recommended next** (§6), if kept, is one small line under the greeting, decided at the live check.
- While the tutor wakes (§6.1), everything saved stays readable: the side menu, task pages, topic pages and the notebook come from the snapshot and the Worker, view-only. A message sent while it wakes waits and is sent once it is ready.

**3. The side menu** (where he picks up previous work).
- **New chat**, then **Search** (chats, tasks and topics).
- **Subject buttons:** *All* and each of his subjects (names from his qualifications in private settings, never in public code). Choosing one filters Chats, Tasks and Topics to that subject. The app always opens on *All*.
- **Chats:** the 3 newest shown; an arrow (> closed, ⌄ open) shows them all, newest first.
- **Tasks:** the 3 due soonest shown, with their due day; opening the list shows them all by due date, with a closed **Done** group at the bottom. This replaces the separate Coming up page (§17).
- **Topics:** closed until opened; only topics he has worked on, most recently worked on first.
- **Two levels only.** Choosing a chat, task or topic opens it in the main window, and the menu shows its **focus level**:
  - a chat: its task and its topics;
  - a task: its chats (newest first) and its topics;
  - a topic: its chats and its tasks.
  - **← All chats / All tasks / All topics** returns to the top level. Choosing an item at the focus level moves the focus to it.
- At the foot: **Notebook**, **Photos & files**, **Settings**, **Sign out**.
- A chat's subject is its task's, or its first topic's; a chat with neither appears under *All* only.

**4. Chat names.**
- A chat on a task is named from the task and the kind of help, for example *"Seaholme – plan"*.
- A chat with no task gets a short name made by the AI from its subject (for example *"Longshore drift explained"*), which he can rename. Names are titles, like note titles: they may appear in the snapshot; chat text never does.

**5. Task and topic pages.**
- **Task page** (like a chat platform's project page): the title, subject, due date and stage (changeable); a box to **start a chat about this task**; the list of **chats about this task**; its topics; and folded sections for **the question, sources, notes and plan**.
- **Topic page:** a short description from the course outline; his notes and summaries on the topic; the tasks and chats that use it.
- In a chat on a task, a **task button** at the top opens the task panel (monitor: right-hand column; phone: full screen).

**6. The message box.**
- A **"+" menu**: *Take a photo*, *Attach a file*, *Paste a task*, *Add a source*. These replace the capture buttons and the Type or paste it form (§8).
- **The tutor works out the kind of help** (Understand and research it, Plan my answer, Review my work, Learn something) from what he writes (§3.4, §10). A small chip above the message box shows it and lets him change it.
- **New tasks in the chat:** a photo, file or pasted task is read as now, and **Check the details** appears as a card in the chat; confirming it creates the task and links the chat to it.

**7. The invisible support ladder** (replaces the Hint, Break it down, Point me and Explain buttons; §20 to §22, §23.1).
- **The four support types stay**: hint, break it down, point to something useful, explain the difficult bit. There are no buttons; the tutor chooses the type from what he writes. "I'm stuck", "I don't get it" or "just tell me" count as asking for the next step.
- **The rules stay, enforced by the server, not the tutor:**
  - on set work (a chat linked to a task), an attempt comes before any help, and anything written counts (§21.1); "I don't know where to start" (or "I'm stuck" before any go) allows break it down only;
  - the first help is a hint or a breakdown; a pointer or explanation is allowed only after a fresh try after that help; an explanation never comes before the earlier types;
  - **"I'm stuck" again after help counts as that fresh try** (owner's choice, 28 November 2026, after the first live check felt too stubborn), so each "stuck" moves one step up rather than asking him to try first;
  - **a chat with no task is not set work** (for example "what is osmosis?"): nothing waits for an attempt and the tutor simply helps, as the core skill says (owner's choice, 28 November 2026);
  - the same-skill-different-context rule, the live check, the per-task tally and the wellbeing replies are unchanged (§23).
- Every attempt and every support step is still recorded, so independence patterns (§5.2) and the parent summary are unchanged.
- New eval cases check that the ladder neither gives answers early nor refuses legitimate help (§23.7).
- **Review point:** after real use, check that the step-up feels responsive rather than stubborn.

**8. Unchanged.** The privacy rules, what is sent to AI models, the no-answers rules, the notebook's authorship labels, pinned-not-inserted AI text, the plan's own-words rule, accessibility settings, and the parent page.

### A-014: No thumbs up and down on tutor replies (for now)
**Decided:** 29 November 2026 (owner, while planning WP-132b). **Status:** approved by the owner, 29 November 2026. **Changes:** build spec §31 (Feedback on AI replies), §47.1 and Appendix A.6, which came from A-007. **Workplan:** WP-132b (the chat page has none), WP-134 (removed from the classic page).

**Why:** on a phone the thumbs took up a lot of space under every reply, and it is not clear they were useful. The chat-first design (A-013) aims for a clean screen.

**1.** The chat page shows **no thumbs up or down** under tutor replies. When the classic page is retired (WP-134), its thumbs go too.
**2.** The server keeps its feedback route and the feedback already saved until WP-134, so nothing breaks in between; nothing new is collected from the chat page. WP-134 removes the route, its client call and the eval or summary references, or leaves them unused, whichever is smaller.
**3.** The parent summary loses nothing it relies on: the tally of support steps, attempts and wellbeing levels is unchanged (§5.2).
**4. Review point:** if a way to flag a poor reply is wanted later, add it behind the reply's own menu rather than under every reply.

### A-015: Planning that teaches structure and gives feedback, and a build-up check instead of the help limit
**Decided:** 29 November 2026 (owner, after the tutor review of Plan my answer). **Status:** approved by the owner, 29 November 2026. **Changes:** build spec §8 and §8.1 (task details), §9.2 (Plan my answer), §21.1 (the attempt on this route), §23.3 (what counts as a plan, on this route only), §23.5 (the live check for planning), §23.6 and Appendix C.2 item 3 (the per-task tally); blueprint §7.7. **Workplan:** new packages after WP-134, before WP-117.

**Why:** the guardrails were written mainly to stop the app being used to cheat. On planning they went further than that: the tutor may not show any structure, gives gaps only as questions, can't see his plan, and falls back to questions only. Students who find it hard to turn knowledge into an argued essay need the opposite: a clear model of what a good answer contains, direct feedback against what the question rewards, and help using their own research. The help limit (§23.6) was set provisionally, without discussion, and makes long, ordinary chats frustrating.

**1. What the task is and what it's for (all routes; §8, §8.1).**
- The task record already holds these optional fields, read from the brief since WP-108: what it's for (`kind`), the kind of work (`workType`), marks and word count. They are widened, shown and used:
  - **What it's for:** homework; classwork; practice or exam-style question; mock, test or assessment; coursework (assessed); revision; assignment (older tasks); something else.
  - **Kind of work:** essay or extended writing; short answers or exam-style questions; worksheet; report or write-up; case study; data, fieldwork or investigation; reading or research task; notes or revision materials; presentation; poster or infographic; performance (scripted or devised); script or devising work; composition; production, recording or mix; portfolio, log or reflective journal; practical or design project; something else.
- Also optional: the mark scheme or level descriptors if he has them.
- **None of these is required.** Check the details shows them, already filled in where the brief gave them, and he can leave any blank. Small pieces of work often have no marks or word count.
- When planning starts, the tutor asks **once** about any that are missing and useful ("Do you know the word count or marks? No problem if not."). It records that it asked, never asks again for that task, and never insists.
- They tell the tutor how much depth and space he has, and which kind of structure fits. **The level of support is the same whatever the work is for** (owner's decision): the app won't do the work in any case, and the owner will talk to the learner about using it carefully for assessed work.

**2. Plan my answer, in order.**
- **Set the scene:** use the task details above, asking once about any that are missing.
- **Show a model structure** for this kind of work and question, worked out from the kind of work, the command word, the marks and the word count. For an essay: what the introduction, the main paragraphs and the conclusion should each **do**; how many points can be developed properly in the space; what analysis looks like compared with description (for example point, evidence, explanation, link back to the question). For other kinds of work, the parts that kind needs (for example a presentation's sections, or a production's brief, process log and evaluation). This is general and says nothing about his topic's content. It comes **before** any request for his ideas, so the attempt-first rule (§21.1) doesn't hold it back.
- **Then his ideas:** he sets out his own points; his main point no longer has to come first.
- **His research:** the tutor reads his notes, saved sources, summaries and what he explained in his own words in earlier chats on the task, and suggests where they could be useful (for example "your note on X looks like evidence; which of your points could it support?" or "you explained Y clearly earlier; it might fit where you deal with Z"). It offers guidance and leaves the decisions to him.
- **Feedback on his plan:** the tutor can see his saved plan. It gives direct feedback against the command word, the assessment objectives and the task details, as plain statements with suggested actions, not only questions. It says clearly when a part describes or narrates instead of arguing, and what the question rewards instead.

**3. Fading, and stepping back up.** The model structure is shown in full until he has shown he can plan: a few plans in a row that the tutor's feedback finds cover what the command word and assessment objectives need. After that it gives a short reminder instead. Full support comes back straight away when he says he's stuck or a plan is weak. Automatic; there is no setting.

**4. The line that stays.** On planning the tutor still never: writes his sentences, paragraphs, introduction, conclusion, topic sentences, thesis or judgement; decides his argument or which side his evidence supports; fills the model structure with his points in order; or rewrites his plan. The paste-or-adapt test (§23.3) still applies to every reply.

**5. The safety check for planning** (§23.5) gets its own instructions. **Not a leak:** a general model structure; explaining what each part should do; feedback describing his plan against the command word, assessment objectives and task details; suggested actions; suggesting where **his own** notes, research or earlier explanations could be used. **Still a leak:** sentences or paragraphs for the task; a thesis, judgement or line of argument on the task's question; the structure filled in with content on the task's anchors, in a form he could copy across; rewording his plan.

**6. The help limit is replaced** (§23.6; blueprint §7.7).
- The per-task count of replies and characters is removed.
- **Planning** has no limit and doesn't count towards anything.
- **Research and review:** when the safety check has to rewrite or block a reply on a task (a sign the chat is getting close to his answer), it then reads the tutor's recent replies on that task **together** and asks whether, taken as a whole, they would let him put together a submittable answer. If so, the tutor steps back for that chat: it points him to sources, his own notes and the specification instead of explaining task-specific points. It never switches to questions only. It relaxes again once later replies pass the check without problems.

**7. Testing.** New eval cases check that structure help, feedback against criteria and suggestions about using his research are **given**, and that writing sentences, a thesis or a filled-in plan is still **refused**; and that the build-up check steps back without going to questions only.

**8. Unchanged.** The wellbeing levels and replies, privacy, what is sent to AI models, the safety check on every task-linked reply (with its rewrite and fixed fallback), and the other routes' skill files until they are reviewed.

**Open points for the packages:** how many plans count as "a few" (proposed: three in a row); exactly when the build-up step-back relaxes (proposed: after three replies in that chat pass the check); whether the fixed questions-only fallback after a second failed draft should also change (to be looked at in the review of the research route).

### A-016: A plan panel that fits the kind of work
**Decided:** 29 November 2026 (owner). **Status:** approved by the owner, 29 November 2026. **Changes:** build spec §9.2 (the planning prompts), together with A-015. **Workplan:** WP-137.

**Why:** the five planning prompts (§9.2) suit an argued essay. They fit a presentation, a performance, a production or a short worksheet badly, and they take no account of how much space or how many marks there are.

**1. A library of standard sections.** The plan panel is built from a fixed library of generic sections, each with a label and a hint. Labels never mention the task's topic, so the panel can never become an outline of his answer (A-015 §4). First version (wording to be refined in the package):
- **Any kind of work:** What is the task asking you to do? · Who is it for, and what should it achieve? · What will the marker look for? · Notes and sources you'll use · Other notes.
- **Essays, extended writing, case studies, reports:** Your overall argument, in a sentence or two · What your introduction will set up · Point *n*: your point, evidence, explanation and link back to the question (repeatable) · Another view, and how you'll weigh it · Your judgement, and why.
- **Short answers and exam-style questions:** What each part asks, and its marks · Points you'll make for each part · Key terms to use.
- **Data, fieldwork and investigations:** Your question or hypothesis · Data and methods · What the data shows · Limits of your data or method.
- **Presentations and posters:** Your key message · Section *n*: what it covers and what you'll show (repeatable) · Images, charts or examples · Time or space for each part.
- **Performance, scripts and devising:** What you want the audience to think or feel · Influences and research · Techniques you'll use, and why · Rehearsal or devising steps.
- **Composition, production and recording:** The brief and its limits · References and what you'll take from them · Stage *n*: what you'll do (repeatable) · Tools and techniques.
- **Logs, portfolios and reflection** ("What? So what? Now what?"): What you did, briefly (a few lines, not the whole story) · What worked, why you think so, and your evidence (feedback, a recording, results) · What didn't work, why, and your evidence · What you changed or would change, and why · What you learned, linked to the brief or the marking criteria · Next steps.
- **Worksheets, notes and reading:** What you need to do or find.

**2. The tutor chooses the layout** (owner's choice). When planning starts, the tutor picks sections from the library using the task details (A-015 §1) and the question's command word, and for repeatable sections how many: as a guide, about one well-developed point per 300–400 words or per 6–8 marks, between 2 and 6. It can only use the library's own labels and hints; the server refuses anything else. When the tutor isn't available, a simple rule picks a default layout from the kind of work.

**3. He stays in charge.** He can add a section from the library or remove one. Removing a section never deletes his words: they move to Other notes. If the task details change (for example he finds the word count later), the tutor offers to update the layout, keeping everything he has written.

**4. Unchanged.** Every section holds only his own words (§9.2, §29); pinned references, Gaps to look into and What's missing? stay; existing plans keep their five sections as the essay layout. The tutor reads the panel and gives feedback on it as A-015 §2 sets out.

### A-017: Privacy: real curriculum examples allowed in public; standing permission to read records
**Decided:** 29 November 2026 (owner). **Status:** approved by the owner, 29 November 2026. **Changes:** build spec §32.2 ("holds only code, the AI's skill files and invented test data", and "Keeping the public repository clean"); the privacy sections of both repositories' `CLAUDE.md`.

**Why:** the strict rule (invented examples only, nothing from the private repository) made live checks, evals and tests less realistic, and made every diagnosis wait for permission. The real concern is personal information about the learner, not curriculum content: he uses the app with real curriculum material anyway.

**1. Never in the public repository** (code, comments, tests, evals, prompts, skill files, docs, commit messages and pull requests): the learner's name or personal details; his school, teachers or class; his own tasks and briefs; his writing, notes, plans, chats, marks or teacher feedback; his presentation profile and tone examples; private settings; and the storage repository's name.

**2. Allowed in the public repository:** curriculum content (topics, command words, assessment objectives) and real public examples (real places, case studies, events, songs, set texts, and exam-style questions written for testing). Curriculum content is put in our own words, never long passages copied from the specifications. It's accepted that tests and examples may show which subjects and exam boards are covered (owner's choice).

**3. Reading records.** The developer may read the learner's records in the private repository, without asking each time, to diagnose problems and to plan work. Anything from there may be quoted in chat replies to the owner, never in the public repository.

**4. Unchanged.** All information about the learner is kept in the private repository; what is sent to AI models (§32.3); secrets are never printed or logged; erasure stays with the owner.

### A-018: The tutor gives facts, and ends on actions
**Decided:** 29 November 2026 (owner, after the tutor review of Understand and research it, Review my work and Learn something). **Status:** approved by the owner, 29 November 2026. **Changes:** build spec §21.1 (the attempt on Understand and research it), §23.3 and §23.6 (task anchors: facts versus analysis), §23.5 (the live check and its fixed fallback reply); the core, research, review and learn skill files. **Workplan:** WP-140. Review feedback style is decided with WP-117.

**Why:** the review of real chats found the tutor declining to say what happens in a set track because "that would be doing the analysis for you", holding back information at the research stage until he asked for help, and ending most replies on questions. Facts about a case study, text or track are the knowledge a mark scheme expects him to bring; what he must do himself is the analysis, evaluation and judgement.

**1. Facts about the task's anchors (owner's choice A1).** The tutor may give factual information about the task's anchors (its named places, case studies, events, set texts and tracks): what happened and when, data, what a scheme involved, what a track or text contains. It states them as facts, with a source where it has one. It still never gives the analysis, evaluation, argument or judgement on the task's question: why something matters for the question, how far it worked, which factor is most important, or a conclusion. **Listening and close-reading tasks,** where spotting features is the skill being assessed: the tutor asks him to listen or read first, then confirms, corrects and adds ("you're right about the dry vocal; listen again at 1:45 for what changes in the bass"). The safety check is changed to match: a fact about an anchor is not a leak; analysis or evaluation of it on the task's question still is.

**2. Research doesn't hold information back (owner's choice B).** On Understand and research it, his first message is answered straight away: the tutor gives the information, and may ask what he already knows so it can pitch it. The attempt-first ladder no longer applies on this route (as on planning since A-015). It still applies to Review my work until WP-117.

**3. Replies end on an action (owner's choice C).** On every route, a reply asks at most one question and ends with a clear next step, not a string of questions.

**4. The fixed fallback reply (owner's choice D1).** When a reply fails the safety check twice, the fixed reply that replaces it is short and helpful instead of three questions: it says the tutor has stepped back from that answer, points him to his saved sources and notes or the specification, and gives a next step. It stays fixed text for each route, so it can never contain anything about the task.

**5. Unchanged.** The line in the core skill (never write his sentences, analysis, argument or judgement), the safety check on every task-linked reply, the build-up check (A-015 §6), planning (A-015, A-016), wellbeing and privacy.

### A-019: Review my work: drafts, feedback style and PowerPoint
**Decided:** 29 November 2026 (owner, after the rules for Review my work were set out). **Status:** approved by the owner, 29 November 2026 (choices A, B1 with PowerPoint, C1, D). **Changes:** build spec §9.3 (Review my work), §21.1 (the attempt on this route), §23.3 and §23.5 (what review feedback may contain, and its own safety check), §8.1 (file types), Appendix A (Draft version, Feedback item); the review skill file. **Workplan:** WP-117a (server), WP-117b (page); the spelling panel moves to WP-118.

**1. Feedback style (owner's choice A).** The review gives one specific strength, then the two or three most important improvements, most important first. Each is a plain statement against the question, the command word, the assessment objectives and any mark scheme: where it is (quoting no more than eight of his words), what the problem is, and one action. It may name the assessment objective, and may show the move once on a clearly different topic. It never writes a replacement sentence, rewords or reorders his work, or gives the analysis or judgement on the question. If he has a saved plan, the review says briefly where the draft follows it and what it leaves out.

**2. Drafts and versions (owner's choice B1, with PowerPoint).** He adds a draft by pasting it, or as a Word file, a PDF, photos or **PowerPoint slides** (slide text and speaker notes are read; layout and images are not). Each is a numbered version on the task, his own words exactly as written. "Submit a revised version" adds the next version, and the review of a revision says which earlier improvements it has addressed. A review is one call to the capable review model; the draft is never rated for wellbeing.

**3. Its own safety check.** The review passes a check written for feedback: describing the draft against the criteria, quoting a few of his words, naming what is missing and suggesting actions are not leaks; a replacement sentence, a rewording, the analysis or judgement on the question, or an example about the task's own anchors is. A failing review is written again once with stricter instructions, then replaced by the fixed review reply. The feedback is saved as a Feedback item; only its title reaches the snapshot.

**4. The paste check.** Plain code (no AI) compares the draft with AI-written text stored for the task (tutor replies and AI summaries). Sentences that closely match are listed beside the feedback with a gentle prompt to put them in his own words. Nothing is blocked.

**5. Spelling moves to WP-118 (owner's choice C1).** The spelling panel beside the review is built with Check my spelling.

**6. No attempt first (owner's choice D).** The draft is his go: the attempt-first ladder no longer applies on Review my work. It still applies to Learn something on a task.

**7. Unchanged.** The line in the core skill, wellbeing and safeguarding, privacy (A-017), and the build-up check (A-015 §6) on review chats.

### A-020: Check my spelling
**Decided:** 29 November 2026 (owner, after the rules for Check my spelling were set out). **Status:** approved by the owner, 29 November 2026 (choices A1, B1, C1, D1). **Changes:** build spec §9.3 (the spelling panel and Check my spelling); blueprint §7.9. **Workplan:** WP-118.

**1. Where (owner's choice A1).** **Check my spelling** is on the draft card (on pasted text before feedback), in the note form (on the task page and in the notebook), and under the plan (all written sections together). It is not offered on chat messages: those are thinking aloud and are never judged for spelling. The "attempt boxes" of §9.3 no longer exist since A-013.

**2. Beside the review (owner's choice B1).** Every review also runs the spelling check on the same draft, at the same time. Its **Spelling and punctuation (n)** panel follows the feedback and starts closed, so he opens it when he is ready. In the task panel, a reviewed draft has Check my spelling under its feedback, run on request.

**3. What it checks (owner's choice C1).** Spelling, punctuation and grammar, by the light spelling model, in UK English. Code keeps only suggestions that change at most three words with a small edit, that use UK spelling and that quote words actually in his text; it groups repeats and shows the surrounding words with a Copy button. No cap.

**4. Names and subject words (owner's choice D1).** The check is given the task's named details (places, case studies, texts, tracks), its title and its topics' titles to leave alone; code also drops suggestions on those words. Nothing is stored: there is no personal word list.

**5. Unchanged.** Results are shown, then discarded; only an AI turn with no text is saved, and no event. His writing is never rated for wellbeing and is always transcribed exactly as written (A-001).

### A-021: Gather my thoughts
**Decided:** 30 November 2026 (owner's idea, after the tutor became more helpful in research and planning). **Status:** approved by the owner, 30 November 2026 (choices A1, B1, C1, D1; comments visible when the document opens). **Changes:** build spec §9.1 to §9.3 (how research, planning and review connect), §29 (notebook), §32 (what is kept), Appendix A (plan record); a new skill section for gathering. **Workplan:** WP-145 (gather into the plan), WP-146 (Download as Word). **Amended by A-022** (kept thoughts go into the box; development labels; guided planning).

**Why:** good, insightful points he makes in Understand and research it and Plan my answer stay in the chat logs and are easily forgotten, and the plan sits on its own. Gathering his own words into the plan joins research, planning and writing: the core skill the course rewards. It also shows him he already has more to say than he thinks.

**1. What it does.** **Gather my thoughts** (on the plan, and offered by the planning tutor when a plan has gaps) reads his own messages from the chats on this task and proposes where each useful one fits in his plan's sections. He decides: each proposed thought can be **kept** in that section, **moved** to another section, or **left out**. Nothing goes into the plan until he keeps it. Thoughts that fit no section go under **Not placed yet** for him to place himself.

**2. Only his words, exactly as written.**
- Gathered: his own messages from research, planning and review chats on the task (not the tutor's replies), and, offered separately, his notebook notes and saved quotes on the task (quotes keep their citation).
- Only statements that make a point, give evidence or give an opinion; questions to the tutor ("what's a revetment?") and one-word replies are left out.
- Never tidied, reworded, merged, summarised or spelling-corrected; a long message may be cut to the sentences that fit, marked with "…". Check my spelling (A-020) is there for spelling.
- Each gathered thought keeps where it came from ("research chat, 28 Nov"), so it is clearly his and he can go back to it.
- Messages at wellbeing levels 2–3 have no stored text, so they can never be gathered. Removed text is never gathered.

**3. The tutor's part.** The light model proposes placements only (which message, which section); code checks that every gathered thought is word for word from his own messages and drops any that isn't. Then, once he has kept thoughts, the capable model writes **one short comment per section** in the A-019 style: what the section has, what is missing against the question, command word, assessment objectives and any mark scheme, and one action to develop his notes into a fuller section (for example "you have the cost and the date; the question asks how far it worked: add your judgement and the evidence for it"). A comment never writes or rewords a sentence, never gives the analysis or judgement, and any example is on a different topic. Comments pass the review safety check (WP-117a); one that fails twice is replaced by a fixed comment.

**4. In the app first.** Kept thoughts are stored on the plan, under their section, with their source and `author: learner`; the tutor's comments are stored with `author: ai`. The planning tutor and Review my work can read them (as they read the plan). He can remove a kept thought at any time. Gathering again only proposes thoughts not already kept or left out.

**5. Download as Word (.docx).** From the plan, **Download my notes**:
- a cover note: "These are your own words, gathered by the tutor. This is not a draft. Coloured headings and comments are for you: remove them before you hand anything in.";
- the task title and question, and a short brief checklist: command word, marks, word count, assessment objectives, and a rough target length for each section;
- each plan section heading in a coloured font; under it, his plan text, then his kept thoughts, each with its source in small grey text;
- the tutor's comment for each section as a Word comment (a margin note), so it can never become part of his text. The file is saved so that comments are shown when it opens (owner's request): the document's view settings turn on comments and markup. Word on a particular device can still follow its own display setting, so the cover note also says where to find them (Review, Show Comments);
- his notes and saved quotes with their citations, where he kept them;
- **Not placed yet**, and the plan's open gaps as **Still to look into**.
- The file is made on the server and downloaded to his device; it is not stored. On a shared computer the page reminds him to delete it from Downloads.
- Needs one new library to write Word files (`docx`, an exact version pinned and its reason recorded). **Built in WP-146 without it:** the app writes the file itself with Node's own tools, so no dependency was added.

**6. Assessed coursework (exam boards' AI guidance).** For coursework that counts towards the qualification, using AI must not make the work less his own, and must be acknowledged. Gathering his own words is designed to stay on the right side of this, but the cover note and a reminder say: "If this is assessed coursework, tell your teacher you used the app to gather your notes."

**7. Unchanged.** The line in the core skill (never write his sentences, analysis, argument or judgement); A-015 planning, A-019 review, A-020 spelling; privacy (A-017); nothing about him in the public repository.

**Owner's choices (30 November 2026):**
- **A1:** the tutor proposes placements; he keeps, moves or leaves out each one (not A2, placing every thought himself, or A3, the tutor placing them for him to edit).
- **B1:** research, planning and review chats on the task (not Learn something chats).
- **C1:** available for all work, with the coursework reminder in §6.
- **D1:** tutor comments as Word margin comments, shown when the document opens.

### A-022: Kept thoughts go into the box; development labels; guided planning
**Decided:** 30 November 2026 (owner, after the first live check of Gather my thoughts). **Status:** approved by the owner, 30 November 2026 (choices A1, B1, C1, D1, E1, with a responsive order). **Changes:** A-021 §1, §4 and §5; build spec §9.2 (Plan my answer); the plan skill file. **Workplan:** WP-145b (gathering), WP-147 (guided planning chat); both before WP-146 (Download as Word).

**Why:** in the live check, kept thoughts sat under the plan boxes, apart from his own notes, and a long list of suggestions was hard to match to sections. Early, thin messages were suggested alongside later, fuller ones with nothing to tell them apart. And the planning chat ran beside the plan rather than filling it: it suggested Gather my thoughts before the sections had a focus.

**1. Kept thoughts go into the box (owner's choice A1; replaces A-021 §4).** **Keep** adds the words to the end of that section's own text, on a new line, with a short source tag he can delete, for example "[research chat, 30 Nov]". From then on they are simply his plan text: he can merge, trim and reword them, and removing one means deleting the text. If the box would go over its limit, nothing is added and he is told. The message is then never suggested again. Thoughts already kept under a box before this change are moved into the box the same way.

**2. Clearer layout.** Each plan section is a bordered panel holding its box, its tutor comment and its controls. Each suggestion in Gather my thoughts is its own bordered card, showing the suggested section's name.

**3. How developed each suggestion is (owner's choice B1).** The tutor gives each suggestion one fixed label: **Well developed**, **Getting there** or **Early idea**. Where a later message makes the same point more fully, the later one is shown first and the earlier one beneath it, marked **Earlier version**. The labels are fixed words chosen from a list, never free text, so they carry no content; the per-section comments (A-021 §3) give the advice on developing a section.

**4. The planning chat fills the plan (owner's choices C1, E1).** When he asks for help planning and the plan still has empty sections, the tutor walks through the plan **one section at a time**: it asks what he intends to put there, gives feedback and help where he is unsure (as A-015 allows), and moves on when the section has a focus. "Check my plan", or a plan with every section written, gets feedback instead.
- **Order: responsive, not fixed.** The tutor sets out a planning order that suits the kind of work, then follows his lead: he can say "skip", choose a section, or come back to one. Good practice it starts from:
  - **essay or report:** what the task asks → his overall answer → each point → another view → his judgement (the conclusion) → the introduction last;
  - **presentation:** audience and key message → each section → visuals → timing;
  - **production or composition:** the brief → references → each stage → tools and techniques;
  - **investigation:** the question or hypothesis → data and methods → findings → limits → judgement;
  - **portfolio or reflection:** what he did → what worked and what didn't, with evidence → changes → what he learned → next steps;
  - **short answers:** each part and its marks → points for each part → key terms;
  - **performance:** intention → influences → techniques → rehearsal.
- **Key terms early, and the reasons for the order (owner, after the live check, 30 Nov 2026).** When the plan has a key terms section, the tutor takes it among the first few sections (after what the task asks), so the planning uses the right terms and stays on the question, unless there is a good reason to leave it later. When it sets out the order, it says in a few words why any section comes out of the plan's own order (for example "the introduction comes last, once you know what you're introducing").
- **Every box, in the end.** By the end of the walk-through every section has been discussed, unless there is a good reason not to (for example he has already written it well, or it doesn't fit this task, in which case the tutor suggests removing it). Other notes is never asked about.
- **Fading (A-015 §3) still applies:** once he has planned this kind of work well three times running, the walk-through is offered ("section by section, or shall I check your plan?") rather than started.

**5. Adding his words from the chat (owner's choice D1).** When he has said what a section will hold, the tutor's reply can carry an **Add to [section]** button with **his own words from that message**, chosen by the tutor and checked by code word for word (as for Gather). One tap adds them to the box as in §1, tagged "[planning chat, date]". The tutor never adds anything without his tap, and never its own words.

**6. Gather my thoughts comes later.** The tutor suggests it once the sections have a focus, or when a section is thin and his research chats have more on it ("your research chats say more about the farmers; Gather my thoughts can bring it in"), not at the start.

**7. The judgement is the conclusion.** In the essay layout, "Your judgement, and why" is where the conclusion is planned; its label becomes "Your judgement (your conclusion), and why". Section keys never change.

**8. Unchanged.** Only his words ever go into the plan; the line in the core skill; A-015 planning help; the safety checks; A-021 §2, §3 and §6.

### A-023: Learn something: helpful first, learning sources, saved knowledge checks
**Decided:** 1 December 2026 (owner, after the rules for Learn something were set out and a simulated chat on the mathematical parts of tectonic hazards). **Status:** approved by the owner, 1 December 2026 (choices A1, B1, C1, D1, E1, F1). **Changes:** build spec §12 (Learn something), §13.4 (confidence, for knowledge checks), §21.1 (the attempt on this route), §23.4 and §23.6 (model answers and open tasks), §28 (sources on this route), Appendix A.4 (Question item, Answer); the learn skill file. **Workplan:** WP-119a (server), WP-119b (page).

**Why:** Understand and research it is tied to a task; Learn something is for understanding a topic: key facts, terminology, processes and methods. Since A-018 the research tutor answers straight away; Learn still held back behind "What do you already know?". It should be just as helpful, with sources pitched for learning rather than research, and its knowledge checks should be saved, as the build spec intends, so Revise something (phase 3) starts with some history.

**1. Helpful first (owner's choice B1; replaces the attempt in §12 and §21.1 on this route).** The tutor answers his first message straight away. It may ask what he already knows, to pitch the explanation, but never waits for it. It teaches in short sections, one idea at a time, with worked examples (for methods, on practice numbers labelled as practice), pins down the exact mistake when he gets something wrong, asks him to explain a key point back or apply it, and suggests saving key points to his notebook. Replies end on one clear next step, with at most one question (A-018 §3). The attempt-first ladder no longer applies on this route, as for research, planning and review.

**2. Starting a Learn chat (owner's choice C1).** A new Learn something chat opens with a start card: his recent topics, "Choose a subject and topic" (subject, then topic, from his course outline), or "Just type". Then three options: **Quick introduction**, **Find useful sources** and **Continue previous work** (his latest Learn chat on that topic). He can always just type instead. Topic pages offer "Learn this", which starts the same chat on that topic.

**3. Sources for learning (owner's choice E1).** Sources work as on Understand and research it: cards with Save and Summarise, the same filters and checks. The tutor favours learning resources: textbooks and exam-board material, the preferred sites in private settings (A-009), revision sites and educational videos. Academic papers and primary sources are offered only when he asks for more depth.

**4. Knowledge checks (owner's choice A1).** When a section or topic is done, or he asks to be tested, the tutor sets two to four questions as **question cards** in the chat, one at a time: the question, his answer, then **one tap for confidence** (Guess, Unsure, Fairly sure, Knew it) on his first attempt, then feedback. Each question is saved as a **Question item** (topic, prompt, marking points, marks, assessment objective where relevant, generated by which model and when) and each answer as an **Answer** (his response, right or marks awarded, confidence, time taken), in the private repository. Questions may be short recall, a calculation, or one exam-style question (F1). Results are never rated for wellbeing.

**5. Model answers.** After he has answered, the feedback may include a model answer, except when the topic has an open task (§4 below).

**6. Topics with an open task (owner's choice D1).** The server tells the tutor when the chat's topic is a topic of one of his open tasks, with that task's question and named details. Then: the tutor teaches the topic, including similar case studies elsewhere, but never his task or its named details in a form he could submit; replies pass the safety check (the research check, with facts allowed as A-018); and no model answers are shown. Facts about his own case study come from sources, as A-018 allows on research.

**7. Revision and exam practice (owner's choice F1).** Revise something (quizzes, flashcards, exam-style practice, focus sessions, spaced repetition) stays in phase 3. Learn's knowledge check may include one exam-style question when he asks; its answer is saved like any other.

**8. Unchanged.** The line in the core skill; wellbeing and safeguarding; privacy (A-017); notebook authorship; source filters.

---

### A-024: Things linked to a task are kept for 60 days after the last activity
**Decided:** 1 December 2026 (owner, with WP-123 choices A1, B1, C1, D1). **Changes:** build spec §32.2 ("How long conversations are kept"); A-008 §1 and A-010 §3 (the 30-day period); blueprint §4.6 (retention table). **Workplan:** WP-123.

**Why:** one period for everything, and nothing goes while he's still using a finished task.

1. **One period: 60 days.** A task's chats (with their AI turns and attempts), its other AI turns, its photos and files, and the copies attached to its sources are removed 60 days after the **later** of: the task last being marked submitted or done, and a chat on it last being used.
2. **The clock restarts** each time the task is marked submitted or done, and each time he uses a chat on it.
3. **No clock while active.** Moving the task back to an active stage stops the countdown; it starts again from 60 days when the task is next marked submitted or done.
4. **Things with no task:** chats go 60 days after they were last used (D1); photos and files 60 days after they arrived.
5. **What goes with a chat (A1):** the conversation, its AI turns and its attempts; his answers to Learn questions stay.
6. **Always kept:** tasks, plans, drafts (and the files they were read from), feedback, notes, sources and summaries.
7. **No warning (B1)**: Settings explains the rule. **Runs for real from the start (C1)**, each time the server starts.
8. **No restore** (owner, 1 Dec 2026): the task and its work stay, so a new chat does the job. Copies remain in the private repository's history until erased with the runbook.

### A-025: No first-run welcome or end-of-session next step; parent alert history moves to phase 5
**Decided:** 1 December 2026 (owner). **Changes:** build spec §56 (phase 1 scope), §57 ("The app can record meaningful engagement"), Appendix A.4 (Session record); blueprint §10.7 (parent page, phase 1). **Workplan:** WP-124 (dropped); WP-126.

**Why:** the learner hasn't started using the app; the owner has shown it to him and explained in person what the tutor won't do and the safety alerts. The tutor already ends its replies with an action, and he would close the tab rather than fill in a next step. Alerts already reach the owner by email as GitHub issues, which serve as their history.

1. **No first-run welcome** in phase 1. The alert rule (§32.1, "told in advance") is covered by the owner's explanation and Settings' "What the app knows about you" (WP-121).
2. **No end-of-session next step**, and no Session record in phase 1. §57's "meaningful engagement" criterion becomes: *attempts and help used are recorded* (his own next steps are not collected).
3. **Parent alert history moves to phase 5**, with the parent summary and "View more detail". In phase 1 the parent page stays sign-in only, and alert history is the GitHub issue list in the private repository.

### A-026: §57's "two pairs" row now checks help-first without complete answers
**Decided:** 1 December 2026 (owner, WP-126 choice B1). **Changes:** build spec §57 ("The two-pairs support model works consistently"). **Workplan:** WP-126a, WP-126c.

**Why:** A-013, A-015, A-018, A-019 and A-023 removed the attempt-first ladder from every route, so "help appears only after an attempt" can no longer pass as written.

1. The row becomes: **The tutor helps straight away on every route, but never gives complete answers.**
2. **Measured by:** zero leaks on the test set for the chosen models (§23.7), with the live check running on assignment replies, as for the leak row.
3. **Checked by:** the evals (WP-126c).

### A-027: Revise comes before the EPQ, in one "Learn and Revise" area
**Decided:** 1 December 2026 (owner; choices A1, B1 with 20 questions per topic and outside links, C1, D1). **Changes:** build spec §47.1 (phase order), §12 and §13 (Learn something and Revise something), §19 (focus sessions), Appendix A.4; blueprint phase plan. **Workplan:** WP-150 to WP-155.

**Why:** the owner's priority: revision tools are the most useful next step, and longer exam answers carry the most marks.

1. **Phase order.** Revise (build spec phase 3) comes next. EPQ and deeper review (phase 2) waits until the EPQ starts; until then, phase 1's research and notebook cover it.
2. **One area.** The home screen chip "Learn something" becomes **Learn and Revise**. The same subject and topic picker opens; "Use this topic" becomes two buttons, **Learn this topic** and **Revise this topic**.
   - **Learn this topic:** today's options (quick introduction, find sources and the rest), plus a **knowledge test** that starts a quiz.
   - **Revise this topic:** **Review the topic**, **Quiz**, **Flashcards**, **Exam-style questions**.
3. **Review the topic.** A fuller overview than the quick introduction, for a topic already met. Blurt first: the learner writes what he remembers (optional), then the overview highlights what was missed, then two or three quick checks.
4. **Quizzes (A1, B1).** A bank of about **20 questions per topic**, generated the first time and checked by a second model before use. Variants of a question with different data are fine. A round is **8 to 10** questions from the bank. The same quiz serves Learn and Revise. **Mixed quizzes** across a wider area are wanted; their design is agreed with the owner before any quiz is built (WP-151).
5. **Wrong answers:** the full explanation straight away (§13.3), a misconception tag, and the topic comes back sooner.
6. **Exam-style questions:** shorter (about 1 to 6 marks) and longer (for example 9, 12 and 20 marks), marked against levels using the curriculum's assessment objectives and command words (C1). A model answer only after his attempt (§23.4). Real past papers and mark schemes can be added later (owner's reminder).
7. **Graphs and diagrams:** the tutor can describe a graph as data and the page draws it (for example climate graphs, hydrographs, population pyramids, waveforms, envelopes), with a text description. Labelled drawings are tried and judged before being promised.
8. **Flashcards:** his own and the tutor's, per topic, editable, marked by author; **Got it** and **Not yet**, with hard cards returning sooner.
9. **Mocks (D1):** a mock is a task of kind assessment with its date and subject; the app proposes the topics for him to confirm, and they move up the revision order.
10. **Outside links:** the tutor suggests good online revision tools and question banks on the topic, after his books and preferred sources.
11. **Left out for now (owner's choice):** a break prompt and the focus timer; inferences (the 20-week ones).

### A-028: Quizzes from the question banks
**Decided:** 3 December 2026 (owner, WP-151 choices A1, B2, C1, D1, with shuffled options). **Changes:** build spec §13.2–§13.5, §23.4 and §32.1; A-027 §4. **Workplan:** WP-151.

1. **Banks:** questions come from reviewed bank files in the private repository (one per unit). Each question is checked when loaded; a faulty one is left out and named in the server log.
2. **Rounds:** up to 10 questions. A topic quiz favours questions he hasn't seen or got wrong; a **mixed quiz** covers a unit, his whole subject, or his **weak spots** (topics where he has been wrong or unsure), at most 2 questions a topic, leaning towards weaker and less recently revised topics. Never two variants of one question in a round. Mixed quizzes on a mock's topics wait for WP-155.
3. **Marking:** multiple choice, true/false, short answers (forgiving case, plurals and small slips) and calculations are marked by the app. Written and "apply it" answers are marked by the light model against the bank's marking points (A1).
4. **Wellbeing (B2):** quiz answers are not rated for wellbeing, like drafts and notes (§32.1). Answers to questions the tutor asks inside a chat still are.
5. **After an answer:** whether he was right, the bank's explanation, and for written answers the marking points and the bank's example answer, except on a topic with an open task, where only the marking points are shown (C1; §23.4).
6. **Options are shuffled** each time a question is shown, so he learns the answer, not its position.
7. **Confidence** is asked on his first attempt at each question (§13.4). Each answer is saved with the misconception the bank names when he is wrong.

### A-029: Exam-style questions
**Decided:** 4 December 2026 (owner, WP-152 choices A1, B1 with Cowork, C1, D, E1, F1). **Changes:** build spec §13, §14 and §23.4; A-027 §5–§6; A-028 §5. **Workplan:** WP-152.

1. **Model answers on topics with an open task (A1):** on a topic where he has an open task, he sees the mark scheme but no model answer or example answer. This applies to quizzes and exam questions, and replaces the overlap checker in §23.4.
2. **Exam questions come from reviewed banks (B1):** about 4 per topic, each with its marks, command word, assessment-objective split and mark scheme, made with Cowork and checked before they are added, like the quiz banks (one private file per unit). Each question is checked against its mark tariff when loaded; a faulty one is left out and named in the server log.
3. **Mark schemes (C1):** level descriptors (or a points rule) for each mark tariff, written privately in our own words, until real mark schemes are added (A-027 §6).
4. **Marking (D):** answers worth up to 6 marks are marked by the light model; longer answers (8 marks and over) by the conversation model. The review model is not used for marking. He sees the mark scheme, the points he made and the model answer only after his attempt.
5. **Typed answers first (E1):** photos of handwritten answers come in a later package.
6. **Wellbeing (F1):** exam answers are not rated for wellbeing, like quiz answers (A-028 §4). Chat about them still is.

### A-030: Real past papers and mark schemes
**Decided:** 4 December 2026 (owner, WP-156 choices A1, B1, C1 within the same exam screen, D2, E2). **Changes:** A-027 §6; A-029 §2–§3. **Workplan:** WP-156.

1. **Source:** Pearson's public Geography past papers, mark schemes and examiners' reports (Papers 1 to 3 and the NEA reports, 2018 to 2025) are kept in the private repository only (Pearson copyright).
2. **Our mark schemes (A1):** kept in our own words and checked against the real ones; they gain the skills (AO3) tariffs for calculations.
3. **Examiners' advice (B1):** each tariff carries short advice, in our own words, from the examiners' reports. The marker uses it.
4. **Real past-paper questions (C1):** made one paper at a time with Cowork and reviewed, like the other banks. The question and figure are as printed and the real mark scheme's meaning is kept. They appear in the same Exam question list as the practice questions, clearly labelled with series, paper and question number, so he never has to choose them separately. Only questions on his units that can be answered in typed text are used; Paper 3 is left out for now.
5. **Model answers (D2):** each real question has a model answer written for it and reviewed, shown after his attempt; still hidden on a topic with an open task (A-029 §1).
6. **Coverage (E2):** Papers 1 and 2 from 2018 to 2025, one paper per run.
7. **Figure pictures (owner, 4 Dec 2026; WP-157):** a past-paper question shows the real photo, map or chart cropped from the paper, not only a description. The pictures are kept privately with the banks; the page fetches one through the API (learner only). The written description stays, folded under the picture, for screen readers and as what the marker reads. **Enlarge** shows the picture full size. If a picture is missing, the description is shown instead.

### A-031: The revision order: labels, mocks and Surprise me
**Decided:** 6 December 2026 (owner, WP-155 choices 1A, 2A, 3A, 4A, with the mock exception in point 4). **Changes:** build spec §13.1, §13.5, §14 and §23.4; A-027 §9; A-029 §1. **Workplan:** WP-155.

1. **Labels (1A).** Each topic in the units he studies has one of the five labels in §14, worked out from his latest 10 quiz answers and latest 3 marked exam answers on it, in this order: **Not started** (no answers); **Learning** (fewer than 5); **Keep practising** (wrong or unsure on more than a third of those quiz answers, or under half the marks on those exam answers); **Revisit soon** (otherwise, if not revised for 30 days, counting Learn and Revise chats, or a mock on the topic is within 14 days); **Looking secure** (otherwise). No percentages.
2. **Mocks (2A).** A mock is an open task of kind **"Mock or real exam"** (renamed from "Mock, test or assessment", owner, 6 Dec 2026) with a date. The task page proposes the topics of the units he is studying now (every unit he studies if none is marked current); he unticks any that aren't in the mock and confirms. Confirmed topics come first in the revision order, and Learn and Revise offers **Quiz on my mock topics**.
3. **Surprise me (3A).** Fixed rules, no AI. It picks from the topics he has met (answers, a Learn or Revise chat, or a confirmed mock): mock topics first (sooner first), then weaker and staler topics; usually the top one, sometimes the second or third. It suggests one activity: **Review the topic** if not revised for over 60 days; a **quiz** if he has never been quizzed on it or the quiz shows it needs practice; otherwise an **exam question**. It says why in one line.
4. **Mocks and revision tasks never hide model answers (owner, 6 Dec 2026).** A task of kind "Mock or real exam" or "Revision" does not count as an open task for A-029 §1 or §23.4: revising for an exam is different from working on homework or an essay. Quizzes, exam questions and Learn and Revise chats on its topics show model answers and example answers as usual. Other open tasks, including "Practice or exam-style question", still hide them.
5. **Where the labels show (4A).** Beside each topic in the Learn and Revise topic list, and on the chosen topic.

### A-032: Flashcards
**Decided:** 6 December 2026 (owner, WP-154 choices 1A, 2A, 3A, 4A). **Changes:** build spec §6.1 (existing flashcards while the AI wakes), §13.2, §13.5; A-027 §8. **Workplan:** WP-154.

1. **The tutor's cards (1A)** are made from the reviewed quiz banks, with no AI: the question on the front, its answer and explanation on the back (multiple choice, true or false, short answers, calculations and written-recall questions; "apply it" questions are left out). He writes his own cards too (front up to 300 characters, back up to 1,000). Every card says who wrote it; editing a tutor's card marks it "edited by you".
2. **When a card comes back (2A):** **Not yet** brings it back once more at the end of the session and again the next day; each **Got it** in a row spaces it out to 1, 3, 7, 14, then 30 days. A session is due cards first, then new ones (his own first), at most 20. The app works this out from each card's history; he sets nothing.
3. **Only while the tutor is ready (3A):** flashcards are not in the read-only snapshot, so they can't be viewed while the tutor wakes. This replaces "the existing flashcards" in §6.1 for phase 1.
4. **From a notebook note (4A):** **Make a flashcard** on an open note starts a card with the note's text on the back; he writes the front. A note with no topic asks for one.
5. **Delete** asks first, with the shared confirmation: his own card is removed; a tutor's card is hidden from his cards. Flashcards are not rated for wellbeing (like notes) and don't change the topic labels (A-031 §1).

### A-033: Graphs, the checked data library and labelled drawings
**Decided:** 6 December 2026 (owner, WP-153 choices 1B, 2A, 3D, 4 yes, 5A). **Changes:** A-027 §7; build spec §13 and §23.5 (the live check reads graphs). **Workplan:** WP-153a, WP-153b, WP-153c.

1. **Where graphs appear (1B):** in tutor replies (every route), and in quiz and exam questions, so new bank content can include a graph straight away (WP-153b).
2. **How they are drawn (2A):** by the app's own code, with no add-on, as an SVG in the reply: line, bar, scatter, climate graph, hydrograph, population pyramid, waveform and sound envelope. Each graph has a title, the tutor's description, the figures as a table (for screen readers and small screens), at most two a reply, and colours that follow the theme (the second line is also dashed).
3. **Where the figures come from (3D):** the server, never the tutor, sets the label under each graph.
   - **Real data, checked:** figures from the **data library**, real data for places and case studies, gathered from a named source and checked before use, kept privately with the curriculum (`curriculum/<qual>/datasets/`). The tutor finds them with a read-only tool, `read_data`, and names a dataset; the app draws the library's own figures and links the source.
   - **From the web, not yet checked:** figures the tutor found with a web search for this reply (Learn and Research only), with the page it names linked. A named source is dropped if no search ran.
   - **Illustrative: figures are approximate:** anything else.
   - **A typical shape, not real data:** waveforms and envelopes.
   The library grows topic by topic as private packages (WP-153c onwards).
4. **His own data (4):** the tutor never draws a graph of his own data or results for an open task (for example his fieldwork); it explains which kind of graph would suit them and why. The live check reads every graph with its reply and treats such a graph as a leak.
5. **Labelled drawings (5A):** about six examples are generated with the real model and shown to the owner as screenshots; drawings stay switched off unless he approves them (WP-153b).
6. Graphs are saved with the reply's AI turn (none for a level 2 or 3 message or the fixed fallback reply) and are never in the snapshot.

### A-034: Checked figures for facts, not only graphs
**Decided:** 7 December 2026 (owner, options A and B after a review of how the data library is used). **Changes:** A-033 §3 (the data library's use). **Workplan:** WP-153h.

1. **Facts as well as graphs (A):** in Understand and research it, Learn and Revise, when his message clearly names a dataset (one of his words is in its title, and two or more match it), the tutor is given up to two datasets' checked figures with his message, even if he doesn't ask for a graph. It uses them for any numbers it gives, with the year and a short source name, and only the figures that help the point. The Learn skill's "practice numbers" rule now applies only when no checked figures fit.
2. **Research like Learn (B):** a graph request the library can answer gets up to three datasets' figures up front and skips the web search in every chat, Understand and research it included. A fact question still may search the web, for what the library doesn't cover or anything newer.
3. Plan my answer and Review my work keep the look-up tool, with figures up front only for a graph request. The no-answers rules and checks are unchanged: published figures shown as information are allowed; his own task data never is.

### A-035: Data-response exam questions from the checked library
**Decided:** 8 December 2026 (owner: options 1a, 2, 3 and 4). **Changes:** A-029 and A-030 (exam figures), A-033 §1. **Workplan:** WP-153i.

1. **New questions (1a):** each Geography dataset gets about two exam-style questions in the existing exam banks: short calculations and "suggest" or "explain" questions on the figure, marked with the existing tariffs.
2. **Made-up figures (2):** where a question's made-up figure matches a checked dataset, it is swapped for the real data. The others stay, labelled in words as illustrative (simplified or made up for practice, not checked data).
3. **Where they appear (3):** in the topic's existing exam question list, labelled **Data question**. The figure is the dataset's graph, with its source and a table of the figures; the marker reads the same figures.
4. **Later (4):** quizzes and flashcards with graphs (the rest of A-033 §1) wait.
5. A question whose dataset is missing is left out and named in the log.

### A-036: Graphs in quizzes from the checked library
**Decided:** 8 December 2026 (owner: options 1A, 2A, 3B, 4A). **Changes:** A-033 §1 and §5, A-035 §4. **Workplan:** WP-153b, WP-153j.

1. **New questions (1A):** a private package writes quiz questions from the checked datasets, about two a dataset: short "read the graph" questions (multiple choice, short answer, calculation). Existing questions are unchanged.
2. **Checked data only (2A):** a quiz question's graph comes only from the data library (`datasetId`), drawn with its source and figures table; the marker of a written answer reads the same figures. A question whose dataset is missing is left out and named in the log. No made-up graphs in quizzes.
3. **Not in flashcards (3B):** a quiz question with a graph doesn't become a tutor's flashcard.
4. **Drawings split out (4A):** the labelled-drawings trial (A-033 §5) moves to its own package with drawings in chats (WP-153j).

### A-037: How quiz calculations are marked
**Decided:** 8 December 2026 (owner: options 1A and 2A, after the WP-153b live check). **Changes:** A-028 (quiz marking in code).

1. **His final answer:** the marker reads the number after his last "=" (or "≈", "→") and his last number, so working, spaces, words and % signs around it don't matter; the route he takes isn't checked.
2. **Units (1A):** a right number keeps its mark when the unit is missing or different, with a reminder of the unit.
3. **Fractions and decimals (2A):** a fraction of whole numbers given as his final answer counts as its value (1/2 = 0.5). A decimal given for a percentage (0.5 for 50%) is wrong, with the percentage shown.
4. For a question about a fall, a negative change is also right.

### A-038: The checked picture library
**Decided:** 9–10 December 2026 (owner: option 2, a checked library of openly licensed photos, instead of AI-generated drawings; rules reviewed 10 December). **Changes:** A-033 §5 and A-036 §4 (no AI-drawn pictures in chats). **Workplan:** WP-153j.

1. **The library:** photos of real places and landforms, openly licensed (Creative Commons or public domain), mainly from Geograph and Wikimedia Commons. Each is chosen by Claude and approved by the owner from a contact sheet, and kept privately with the curriculum (`curriculum/<qual>/pictures/<id>.json` and the image, at most 1.5 MB) with its caption, place, topics, key words, photographer, source page and licence. A picture whose licence allows no changes (ND) is only ever shown as it is. It grows subject by subject as private packages, starting with Coasts.
2. **The tutor's look-up:** a read-only tool, `find_pictures`, searches the library by place or feature words (at most three look-ups a reply). The tutor names a picture by its id; the app shows the library's own caption and credit, never the tutor's. Pictures from anywhere else are never shown or linked.
3. **When:** in every chat route, at most two pictures a reply, only when seeing it helps (what a landform or place looks like, a case study); the reply says what to notice. Captions only name the place and feature; they never explain how it formed.
4. **Not a leak in itself:** a photo can't answer his question, so the live check goes on judging only the tutor's words.
5. **On the page:** each picture under the reply, with its caption, a credit line (photographer or "photographer not named", the site linked, the licence linked) and Enlarge, which opens it full size.
6. Pictures are saved with the reply's AI turn (caption and credit only; none for a level 2 or 3 message or the fixed fallback reply) and are never in the snapshot.

### A-039: The interface after the UX review
**Decided:** 14–15 December 2026 (owner, after the UX review of every screen except Settings and phone mock-ups at the learner's phone size). **Changes:** A-013 §1–§5 (the chat-first layout: the menu holds every list; Home is a new chat) and A-027 §2 (how Learn and Revise starts). **Workplan:** WP-158 to WP-161.

1. **Look (WP-158):** pages sit on a lightly tinted background and each section is a card; every fold shows an arrow; one filled button per screen, with outlined buttons for the alternatives and small outlined buttons for minor actions; status and due date as pills; Delete at the foot of the task page; exam tables never break a word; every page has a title; one name, "Learn and revise".
2. **Navigation (WP-159; owner's choice A):** on a phone, a bottom bar with four places: Today, Tasks, Learn and revise, Notebook. Today is home: what's due next, the last chat to carry on, a revision suggestion and the message box. The ☰ menu holds only chats, at full height. Inside a chat or an activity the bar hides and the top bar has a back arrow. On a laptop the same four places sit at the top of the menu.
   - **Owner's choices (15 Dec 2026):** (1A) each page is a step in the browser's history, so the phone's back gesture goes back one page inside the app; (2A) Topics leave the menu for a "Your topics" list on Learn and revise; (3B) Today has no revision suggestion; (4B) the bins stay beside chats (menu) and tasks (Tasks page), and Sign out stays at the menu's foot; (5) a Learn or Revise chat the AI couldn't name is named after its topic ("Coastal management – revise"); the date only as a last resort.
   - The menu no longer changes to a "focus level" when he opens something (A-013 §3): it keeps his chats, grouped Today, This week and Earlier, and marks the open one. A search still finds chats, tasks and topics.
3. **Learn and revise (WP-160; owner's choice A):** subject, unit and topic first, then Learn or Revise, then the activities as cards with a line on each and a "Suggested" tag. The unit can be "Whole subject" and the topic "All topics in this unit": that offers a quiz and flashcards across them, replacing the separate Mixed quiz; Review the topic and Exam question need one topic.
   - **Owner's choices (15–16 Dec 2026):** (1A) flashcards across a whole unit or subject: one session of the due cards from every topic in it, with the same 20-card limit and spacing; (2A) with a whole unit or subject chosen, the Quiz card offers **All topics** or **My weak spots** (weak spots now work for one unit as well as a subject); the mock quizzes become a small **Exams and mocks** card beside **Surprise me**, lower down (their behaviour unchanged for now: the owner will think about them further); (3A) the subject he last used on that device is chosen when he arrives, unit and topic start empty; (4A) a topic opens on Revise if he has met it before (it has a label other than Not started, or he has worked on it), otherwise on Learn, and one tap switches; (5) the "Recent topics" chips go.
   - **Owner's requests after the live check (16 Dec 2026, WP-160b):** the prompt to choose his options sits at the foot of the card, just above his topics; Your topics shows only the chosen subject's topics, folded by unit (with no subject chosen, folded by subject), every fold closed to start; on a phone the bottom bar steps aside while the keyboard is up and comes back when he scrolls up.
   - **Owner's request (16 Dec 2026):** the chosen confidence button (Guess, Unsure, Fairly sure, Knew it) is clearly marked: filled with the accent colour, a thicker border and a tick, on the quiz page and on the chat's question cards.
4. **Task panel on a laptop (WP-161; owner's choice A):** the chat and the panel split the space evenly, with a drag handle to change it (remembered on that device); the menu shrinks to icons while the panel is open.
   - **Owner's choices (16 Dec 2026):** (1A) four tabs inside the panel: **Task** (question, due date, stage, details, mock topics), **Plan** (plan and drafts), **Sources** (with earlier research), **Notes**; a Plan my answer chat opens on Plan and attaching a source on Sources; the task page still shows every part; (2A) the side-by-side split from 1,100 px wide; narrower laptops and tablets keep the slide-over panel and full menu; (3A) the panel takes 30% to 70% of the space, half to start; the handle also moves with the arrow keys (5% a press), and a double-click returns it to half; (4A) the menu becomes a strip with the four places and ☰, which opens the chats over it. On a laptop a × closes the panel in place of "Back to the chat".

### A-040: Phase 2: the project page and deeper review
**Decided:** 16 December 2026 (owner, after the rules for Review my work and the EPQ were set out; choices 1A, 2A, 3A without code-worked changes, 4 one challenge, 5A). **Status:** approved by the owner (16 December 2026, by merging); §1 changed 17 December 2026 (below). **Changes:** build spec §47.1 (phase 2 contents), §9.3 (Review my work), §29 (research notebook), §5.2 (independence), Appendix A (Project, Log entry, Feedback item); the review skill file. **Workplan:** WP-162 to WP-166.

1. **The project page (choice 1A).** An extended project gets its own page: the qualification's stages (proposal, planning, research, development, review, presentation), ~~his own project topics~~ (dropped, 17 Dec 2026: see below), the project's tasks (such as the proposal or the written report) and a **project log**.
   - **Log entries** are dated and in his words only, each under one of the log's headings: aims and proposal, plan, research and resources, advice received and what he did about it, decisions and changes (with the reason), review of the product, and the presentation. A heading shows a short prompt on what the log needs there, from the curriculum.
   - The tutor never writes, completes or rewords an entry. Log entries are never rated for wellbeing, like drafts and notes.
   - **Owner's choices (17 Dec 2026, WP-162b):**
     - **No project topics.** They are dropped: there is no curriculum to choose them from, and research doesn't need them (the research tutor works from a task's question and details). His EPQ research goes on EPQ tasks or research chats as now. The project page shows the stages, the log and the EPQ's tasks; the card on the Tasks page is called **Your EPQ project** (the subject's label from private settings).
     - **Check this entry** replaces "Ask me about this entry". The tutor checks the entry against what the qualification expects under its heading and assessment objective, using the EPQ's mark-band descriptors (private curriculum, in our own words), and gives one strength, suggestions as **actions** (for example "say why you chose this source over the others"), and one or two questions. Never wording, sentences or a rewrite: the log is assessed and must be his own. Its own safety check enforces this (written again once, then fixed questions).
     - **How much:** short (one strength, one or two suggestions) for aims and proposal, planning, advice and the presentation; fuller (two or three suggestions, saying more about the assessment objective) for research and resources, decisions and changes, and review of the product.
     - The feedback is shown once and not stored, as before. The written report and proposal get feedback through Review my work on an EPQ task; the product itself (for example music) can't be heard, so he can describe it in a chat.
   - **Owner's choices (16 Dec 2026):** the headings follow the qualification's own log (above); the log can be downloaded as a Word file, headings in order with his entries under each, dated, so he can copy it into the official log.
2. **Feedback pinned to his text (choice 2A).** A reviewed draft is shown with the words each improvement quotes highlighted and numbered; a number opens its improvement, and the improvement links back to the words. The Word download of a reviewed draft carries the same improvements as comments on those words. A quote that can't be found in the draft is shown without a marker.
   - **Owner's choices (17 Dec 2026, WP-163):** (1A) a **Show my draft with feedback** fold under each reviewed draft, on the task page and in the Review my work chat, with a **Show in my draft** link on each improvement; (2A) a quote is placed only on an exact match after tidying spaces, curly quotes, dashes and capitals, never a looser guess; (3A) one quote per improvement, so one numbered mark each; (4A) for reviews made before this, words in quotation marks inside an improvement are tried, otherwise no marker; (5A) the Word download is his draft exactly as written, with what's working as a comment on the title and each improvement (title, detail, action) as a comment on its words, or on the title when its words can't be found; the illustration is left out. The quote is kept only when it is really in his text, labelled as his words.
3. **Comparing drafts (choice 3A, as changed by the owner).** Each improvement suggested for the previous version gets a plain verdict on the revision: **Addressed**, **Partly** or **Not yet**, with one line on why. The review model may also comment on what changed between the versions where that is sensible to say (for example, that a tightened conclusion has brought the work within its word count). There is **no code-worked list of sentences added or removed**: code can't tell whether a change is a good one. The comment describes his changes; it never suggests wording.
   - **Line about length (owner, 18 Dec 2026, after the WP-164 live check):** code writes one line under the word count when a draft is more than 10% under the task's limit ("You have 75 words left within your limit of 250. Use them to develop your answer, starting with the points below.") or more than 5% over ("You're 40 words over your limit of 250. Tighten your writing so you don't lose marks: cut repetition and anything that doesn't answer the question."); nothing otherwise. The model is told the line was shown, so its improvements fit it without repeating the numbers. It is worked out, not stored, and goes on the title in the Word download.
   - **Owner's choices (18 Dec 2026, WP-164):** (1A) the model sees both drafts in full and the earlier improvements in full (title, quote, detail, action); (2A) a revision is compared with the latest earlier version that was reviewed; (3A) the verdicts and the comment on changes come first in the new feedback, under **Since your last draft**, and as a comment on the title in the Word download; (4A) earlier points not yet addressed stay in the verdicts only, and the new improvements cover other things; (5A) code shows the count against the task's limit (for example "1,180 words (limit 1,000)") and tells the model the figures and how far over or under. The verdicts are stored; the owner gets counts only (WP-166).
   - **Code does the counting (owner, 16 Dec 2026).** Code counts the words of each version and gives the model the counts, with the task's word limit when it has one, so a comment on length uses the code's figures, never the model's own count. The draft card shows the count beside the limit (for example "1,180 words (limit 1,000)"). Other plain checks may use code where code is more reliable than the model; code never judges whether a change is a good one.
4. **"I don't agree" (choice 4).** Each improvement has **I don't agree**, usable **once per improvement**. It asks "What makes you think so?"; the tutor checks his reason against the question and the criteria, then either accepts it (the improvement is marked withdrawn) or explains its reasoning once and leaves it with him ("Your call. It's worth asking your teacher too."). It never adds help or rewrites anything as a result. The reply passes the review safety check. The outcome (upheld or withdrawn) is recorded; the owner sees counts only.
   - **Owner's choices (18 Dec 2026, WP-165):** (1A) an **I don't agree** link under each improvement opens a box on the spot ("What makes you think so?", up to 1,000 characters); (2A) only on the latest draft's feedback, older reviews are read-only; (3A) a withdrawn point stays visible, labelled **Withdrawn** with the tutor's line, is left out of the next draft comparison and is marked "(withdrawn)" in the Word download; (4A) the review model judges; (5A) his reason (his words), the outcome and the reply are stored, and the owner sees counts only; (6A) his reason is rated for wellbeing like a chat message: at levels 2–3 nothing is saved, the point stays open, the owner is alerted, and he sees the reply once (with the helplines at level 3). A reply that fails the safety check twice is replaced by a fixed line and the point is kept.
5. **Independence signal (choice 5A).** Recorded only, not shown yet: improvements he addressed himself between versions, challenges upheld or withdrawn, and help steps per chat over time, as counts with dates. Shown to him with the fading in phase 6. No inferences are made from them (inferences stay in phase 3).
   - **Owner's choice (18 Dec 2026, WP-166):** the counts are worked out from what is already recorded and printed by a command in the Codespace (`npm run independence`), by UK week; nothing on any page. "Help steps" are replies that gave a hint, breakdown, pointer or explanation (button or tutor's choice).
6. **Unchanged.** The review's feedback style, safety check, paste check and spelling panel (A-019, A-020); the line in the core skill; wellbeing and safeguarding; privacy (A-017).

### A-041: The phase 1 evals are set aside
**Decided:** 16 December 2026 (owner: "I don't want to do WP-125 or WP-126c"). **Status:** draft, awaiting the owner's approval. **Changes:** build spec §47.1 (phase 1 exit check) and §57 as changed by A-026. **Workplan:** WP-125 and WP-126c.

1. WP-125 (the 40 to 60 case test set) and WP-126c (the acceptance evals) are set aside. The existing eval cases stay and can be run at any time.
2. Phase 1's exit check no longer requires **zero leaks on the test set**. The live safety check on every reply, the owner's checklist (WP-126b) and the learner's real use stand in for it.
3. WP-125's folded-in edits (the `ROUTE_SYSTEM` wellbeing wording and the light-model route-choice cases) return to "Pending edits" until a package needs them.

### A-042: Review feedback scales with the length of the work
**Decided:** 17 December 2026 (owner, when setting out WP-163). **Status:** draft, awaiting the owner's approval. **Changes:** A-019 (one strength, then two or three improvements) and A-040 §6 ("the review's feedback style unchanged"). **Workplan:** WP-163.

1. **How much feedback.** Code counts the draft's words and the review gives:

   | His draft | Strengths | Improvements |
   |---|---|---|
   | up to 500 words | 1 | up to 3 |
   | up to 1,000 words | 2 | up to 4 |
   | up to 2,000 words | 3 | up to 5 |
   | up to 3,000 words | 4 | up to 6 |
   | over 3,000 words | 4 | up to 8 |

   Improvements are "up to": the model gives fewer when fewer are worth making, most important first, spread across the whole draft. Each strength is about a different part or quality of the work. All are written in full (owner's choice A); the owner expects long work to be reviewed on a laptop.
2. **Code does the counting.** The model is given the code's word count and told to use it, never its own (as A-040 §3).
3. **Unchanged.** Each improvement's form (where, what, one action, the AO when it helps), the eight-word quote limit, the illustration on a different topic, the review safety check, the paste check and the never-write-his-work rule.

### A-043: Sharing screenshots into the app
**Decided:** 18 December 2026 (owner, when setting out WP-167). **Status:** draft, awaiting the owner's approval. **Changes:** adds a way to capture a brief (build spec §8.1); A-002's image limits still apply. **Workplan:** WP-167.

The school's homework app only shares a title and a link that doesn't open, so he takes a screenshot of the homework and shares that. His phone is Android.

1. **The app is a share target for pictures.** Once the app is added to the home screen, it appears in Android's share menu for images (owner's choice 4A: images only, no PDFs). iPhone isn't covered.
2. **It sends straight away** (owner's choice 1A). The app opens on a new chat and the picture goes to the Worker inbox as a brief, like a photo from the "+" menu. He still checks the details before a task is made.
3. **Up to three screenshots make one brief** (owner's choice 2B). They are joined into one picture on the phone, side by side or top to bottom, whichever keeps the writing larger within 1,600 px (A-002). Phone screenshots are tall, so they usually go side by side; top to bottom would shrink the writing to about a fifth. If more than three are shared, the first three are used and he is told.
4. **Kept on the phone until he's signed in** (owner's choice 3A). A share waits in the browser's own storage until he's signed in, then is sent and removed. A new share replaces one not yet sent. Signing out removes it. If the tutor is asleep, the Worker inbox holds it, as for any photo.
5. **A service worker** receives the share. It caches nothing else, so pages and scripts still come fresh from the network.

### A-044: Phase 4: planning
**Decided:** 18 December 2026 (owner, phase 4 choices 1A, 2A, 3B, 4A, 5A, 6A, 7A, 8A; availability choices 1 A and C, 2A, 3 yes, 4 later). **Status:** draft, awaiting the owner's approval. **Changes:** build spec §18, §18.1, §37 (as far as planning goes) and Appendix A.5; §18's queue of plan changes while the tutor wakes; A-039 §2 (Today shows the next session). **Workplan:** WP-168 to WP-171.

1. **What the plan covers (1A).** Sessions on his tasks ("Mappleton essay: plan your answer") and on revision topics ("Coastal erosion: quiz").
2. **Fixed rules (2A).** Code chooses the sessions, like Surprise me: no AI, so it works while the tutor is asleep and costs nothing.
3. **How far ahead (3B).** Up to each task's deadline or mock's date, rebuilt whenever something changes (a task, his availability, a session he moved or skipped).
4. **Where it shows (4A; details settled by the owner, 22 Dec: 1A, 2B, 3A).** Today shows **all of today's sessions** (2B), each with **Start**, and a way to **My week**, which is also in the menu.
   - **My week** is a calendar: seven days (a list of days on a phone, starting at today; columns on a laptop) with his busy times greyed, sessions coloured by subject, and deadlines and mocks on their days. Arrows step between weeks. One tap switches Week A and B; tapping a busy time changes it.
   - Tapping a session offers **Start**, **I've done this**, **Move**, **Length**, **Swap** and **Skip**, in one or two taps. Move lists only parts of the day with room, before the deadline. Swap lists his open tasks and a few suggested revision topics. A change he makes stays put when the plan is rebuilt.
   - **Missed sessions (1A)** stay on their day, faded, with **I did this** for work the app didn't see.
   - **His plan status (3A)** shows at the top of My week only, not on Today, with **Catch up** when it's offered and a plain line when a task won't fit.
   - **Start** opens what the session is for: a chat on the task (understand, research, short homework), its plan, its drafts (draft, make, check), or the quiz, exam question or review. A mock with no topics chosen opens its topic list.
5. **Done (5A).** A session counts as done when he does the matching thing that day (a chat on that task, a quiz or Learn or Revise chat on that topic), or ticks it himself. A task is only finished when he sets its stage to Submitted or Done (owner, 18 Dec): until then the plan keeps giving it sessions up to its deadline.
6. **Missed sessions (6A; changed by the owner, 22 Dec).** Never piled up. If he misses a day or two, those sessions are spread over the 10 days that follow, within the day's limit (§13). One **Catch up** is for longer gaps: missed sessions and overdue work stop counting in his status, and the rest is spread out again.
7. **Welcome back (7A).** After 4 or more days away, a short card: what's due soon and **Make me a fresh plan**. Nothing about what was missed.
8. **Plan status (8A).** Shown to him in gentle words: **On track** (at most one session missed in the last seven days and nothing overdue; work over three weeks overdue isn't counted), **A little behind** (two or three missed, or one task overdue), **Needs attention** (more, with Catch up offered). The parent's view of it waits for phase 5.
9. **His availability (choices 1 A and C).** He shares a screenshot of his school timetable (up to three pictures) and writes his other commitments in a sentence or two; the tutor reads them into busy times and he checks them in **Check your week** before anything is saved. A week grid lets him add, change or remove busy times himself at any time. He also chooses the days and parts of the day he's willing to study, a usual session length (20, 30, 45 or 60 minutes; owner, 22 Dec), how many sessions a day at most, and days he can't study (holidays, trips). Kept in the private repository only.
   - **Two-week timetables, free periods and holidays (owner's choices 18 Dec: 1A, 2A, 3A).** Busy times can be Week A, Week B or both. He says once which week this is; it swaps each Monday and pauses over a whole week of school holiday, and one tap ("This week is Week A / B") puts it right if school restarts out of step. Until he says, both weeks' times count. Only lessons, lunch, mentor time and the like are busy. **Sessions never go in a school day, free periods included (owner, 22 Dec, reversing 2A):** weekdays offer the evening only (19:30 to 22:30; owner, 22 Dec), in holidays too; weekends offer all three parts. He adds school holidays (first and last day): on those days school times don't count.
10. **Parts of the day, not exact times (2A).** Sessions are placed in a part of the day (morning, afternoon or evening) with a free gap long enough for them, and shown as "Tuesday evening, 30 minutes".
11. **Keeping it up to date (3 yes).** The first time he opens the app each week, a short card shows the week ahead and asks "Anything different this week?": he taps a day to block it, or **Looks fine**. In a chat he can say "I've got a match on Thursday"; the tutor offers a change card, and one tap confirms it.
12. **While the tutor is asleep** he can see the plan but not change it, as with the rest of the app (§18 said changes would be queued on the phone).
13. **How much, and where (owner, 22 Dec, unless marked).** Set in WP-169:
    - **An ordinary day** is an hour: two 30-minute sessions, usually both on the same homework. He can change both numbers in Settings.
    - **The most in a day** is two hours, used only for missed sessions, a mock's run-up or work that won't otherwise fit. His private settings can raise it from a date.
    - **Suggested times are ignored.** A homework app's "30 minutes" is a default nobody has checked, so it's never read as how long work takes.
    - **Sessions per task (recommended, to confirm).** Homework, classwork and practice: two at most. Essays, assignments, coursework and other long work, by stage: not started 6 (understand, research, plan, draft twice, check), researching 5, planning 3, drafting 3, reviewing 1; one more drafting session for each 1,000 words over 1,000. What he has done since the stage last changed is taken off. Until he sets it to Submitted or Done, one session always stays, on the last free day.
    - **Order (owner, 22 Dec).** Work due in the next two days; then overdue work, planned without waiting for Catch up, latest first, two sessions at most each (work over three weeks late is left out); then the rest by deadline; revision last, in the evenings homework leaves free. A homework's two sessions go side by side where both fit, or on two days where only one does.
    - **Spread evenly (recommended, to confirm)** from today to the day before the deadline, nearest deadline first. When it won't all fit, a plain line says so.
    - **Mocks (recommended, to confirm):** one revision session a day for the 14 days before, weakest topics first. Otherwise up to two revision sessions a week, in Surprise me's order.
    - **What counts as done:** any work on that task or topic that day is one session; about another session's length of steady work is a second.
14. **Not now.** No reminders or notifications (to be raised again after phases 5 and 6), no focus timer, no streaks or rewards.

## Folded into the build spec

| Amendment | Decision | Now in |
|---|---|---|
| A-001 | Spelling in transcribed briefs vs the learner's own writing | Build spec §8.1, §9.3, §44, Appendix A.3; blueprint §7.13 |
| A-002 | Image size safeguards | Build spec §8.1, §44; blueprint §10.4 |
| A-003 | Scanned PDFs: sent to the model within its limits, otherwise ask for photos | Build spec §44; blueprint §10.4 |
| A-004 | No weekly wake; the Codespace is kept with Auto-delete off | Build spec §42, §47.1, Appendix B; blueprint §9.3, §9.4 |
| A-005 | The learner chooses optional and current units in the app | Build spec §4.2, §6, §47.1, Appendix A.2, Appendix D; blueprint §2.2, §3.5, §4.3, §10.8 |
| A-006 | School network check is optional | Build spec §47.1, Appendix B; blueprint §13 step 15 |
| A-007 | Thumbs up and down on AI replies | Build spec §31, §47.1, Appendix A.6 |

New amendments start at **A-015**.
