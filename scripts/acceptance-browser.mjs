// WP-126a (build spec §57): the browser parts of the phase 1 acceptance checks, run by Claude Code with
// its own Chromium and Playwright (owner's choice C1: no new dependency; not part of npm test).
// The real page runs against a fake Worker and a fake tutor: requests are answered in this process by
// the server's own handleApi over a temporary store with invented data (15 tasks across 4 subjects,
// chats, a plan, a note) and the mock AI. Nothing real is contacted.
//
// Checks, on every main screen, at phone width (390 px) with standard, largest-text and dark
// high-contrast settings: no sideways scrolling, tap targets at least 44 px, no page errors. Then:
// keyboard focus is visible on the laptop; reduced motion leaves nothing animating; a shared-computer
// sign-out leaves nothing in the browser. Prints a JSON report.
//
//   node scripts/acceptance-browser.mjs
import { createRequire } from 'node:module';
import http from 'node:http';
import { mkdtemp, mkdir, readFile, writeFile, unlink, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { loadCurriculum } from '../server/curriculum.js';
import { buildSnapshot } from '../server/storage/snapshot.js';
import { config } from '../web/config.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const BACKEND = 'https://tutor.invalid';
const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const MIN_TAP = 44;
const rec = (extra) => ({ createdAt: '2026-11-01T10:00:00+00:00', updatedAt: '2026-11-01T10:00:00+00:00', createdBy: 'system', schemaVersion: 1, author: 'source', ...extra });

// Four invented subjects with real public curriculum names (allowed: curriculum content)
const SUBJECTS = [
  ['geo', 'Geography', [['geo-1', 'Topic 1', 'Tectonic Processes and Hazards'], ['geo-2b', 'Topic 2B', 'Coastal Landscapes and Change']]],
  ['drama', 'Drama', [['drama-1', 'Component 1', 'Devising'], ['drama-3', 'Component 3', 'Theatre Makers in Practice']]],
  ['music', 'Music Production', [['mus-1', 'Unit 1', 'Recording and mixing']]],
  ['epq', 'EPQ', [['epq-1', 'Project', 'Extended Project']]],
];
const TASKS = [
  ['geo', 'Holderness coast essay', 'Assess the success of coastal management along the Holderness coast.'],
  ['geo', 'Tōhoku earthquake case study', 'Explain the impacts of the 2011 Tōhoku earthquake.'],
  ['geo', 'Hazard profile comparison', 'Compare the hazard profiles of two volcanic eruptions.'],
  ['geo', 'Sediment cell notes', 'Make notes on sediment cells.'],
  ['drama', 'Devising log entry', 'Write a log entry on your devising rehearsals this week.'],
  ['drama', 'Live theatre evaluation', 'Evaluate a live production you have seen.'],
  ['drama', 'Practitioner research', 'Research the influence of Frantic Assembly.'],
  ['drama', 'Monologue rehearsal plan', 'Plan your rehearsal for the monologue.'],
  ['music', 'Mix evaluation', 'Evaluate your mix of the set track.'],
  ['music', 'Microphone techniques', 'Explain three microphone placement techniques.'],
  ['music', 'Compression worksheet', 'Complete the compression worksheet.'],
  ['epq', 'EPQ research log', 'Update your research log.'],
  ['epq', 'EPQ literature review', 'Draft the plan for your literature review.'],
  ['epq', 'EPQ mid-project review', 'Prepare for the mid-project review.'],
  ['epq', 'EPQ presentation plan', 'Plan your EPQ presentation.'],
];

async function makeStore() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'acceptance-'));
  for (const [id, label, units] of SUBJECTS) {
    const q = path.join(dir, 'curriculum', id);
    await mkdir(q, { recursive: true });
    await writeFile(path.join(q, 'qualification.json'), JSON.stringify(rec({ id, title: label, ...(id === 'epq' ? { project: true } : {}), structure: { mandatoryUnits: units.map((u) => u[0]), optionalUnits: [] }, selectedUnits: units.map((u) => u[0]), currentUnits: [], optionalChoiceComplete: true })));
    await writeFile(path.join(q, 'units.json'), JSON.stringify(units.map(([uid, code, title]) => rec({ id: uid, qualificationId: id, code, title }))));
    await writeFile(path.join(q, 'topics.json'), JSON.stringify(units.map(([uid, , title]) => rec({ id: `${uid}-1`, qualificationId: id, unitId: uid, title: `${title}: key ideas`, kind: 'key idea' }))));
    // WP-151: a small invented question bank for the first unit
    const [firstUnit] = units[0];
    await mkdir(path.join(q, 'question-bank'), { recursive: true });
    await writeFile(path.join(q, 'question-bank', `${firstUnit}.json`), JSON.stringify({ schemaVersion: 1, qualificationId: id, unitId: firstUnit, topics: [{ topicId: `${firstUnit}-1`, questions: [
      { id: `${firstUnit}-1-q01`, type: 'mcq', prompt: 'Which type of plate boundary is found where the Nazca Plate meets the South American Plate?', options: ['Divergent', 'Conservative', 'Convergent oceanic–continental', 'Convergent continental–continental'], answer: 2, marks: 1, explanation: 'The oceanic Nazca Plate is subducted beneath the continental South American Plate.' },
      { id: `${firstUnit}-1-q02`, type: 'true-false', prompt: 'S waves can travel through the liquid outer core.', answer: false, marks: 1, explanation: 'S waves cannot travel through liquids.' },
      { id: `${firstUnit}-1-q03`, type: 'recall', prompt: 'Explain why the 2010 Haiti earthquake caused a high death toll.', markingPoints: ['Poorly built buildings collapsed', 'Poverty limited the emergency response'], exampleAnswer: 'Many buildings in Port-au-Prince were poorly built and collapsed, and poverty meant rescue and medical care were limited.', marks: 2, explanation: 'Vulnerability, not just magnitude.' },
    ] }] }));
    // WP-152: an invented exam bank (with a figure table) and a mark scheme for the first unit
    await mkdir(path.join(q, 'exam-bank', 'img'), { recursive: true });
    // WP-157: a figure picture, drawn here (a wide, plain chart-like image)
    await writeFile(path.join(q, 'exam-bank', 'img', 'tohoku-chart.png'), await chartPng());
    await writeFile(path.join(q, 'mark-schemes.json'), JSON.stringify({ general: ['Mark positively.'], tariffs: [
      { id: 't4', marks: 4, marking: 'points', ao: { AO1: 2, AO2: 2 }, commandWords: ['explain'], rule: 'One mark for each valid point and one for its development.' },
      { id: 't8', marks: 8, marking: 'levels', ao: { AO1: 3, AO2: 5 }, commandWords: ['assess'], levels: [
        { level: 1, marks: [1, 3], descriptor: ['Isolated knowledge with little judgement'] },
        { level: 2, marks: [4, 6], descriptor: ['Some linked knowledge and a partial judgement'] },
        { level: 3, marks: [7, 8], descriptor: ['Accurate, linked knowledge and a supported judgement'] },
      ], ao1OnlyCap: 'Knowledge without assessment stays in Level 1.' },
    ] }));
    await writeFile(path.join(q, 'exam-bank', `${firstUnit}.json`), JSON.stringify({ schemaVersion: 1, qualificationId: id, unitId: firstUnit, topics: [{ topicId: `${firstUnit}-1`, questions: [
      { id: `${firstUnit}-1-x01`, type: 'exam', tariff: 't8', marks: 8, commandWord: 'Assess', ao: { AO1: 3, AO2: 5 }, prompt: 'Study Figure 1. Assess the extent to which the level of development explains the different death tolls of the two earthquakes.',
        figure: { title: 'Figure 1: Two earthquakes in 2010', text: 'Earthquake | Magnitude | Deaths (approx.) | GDP per head (US$)\nHaiti, January 2010 | 7.0 | 160,000 | 1,200\nChile, February 2010 | 8.8 | 525 | 12,800\nFigures rounded.' },
        indicativeContent: { AO1: ['Building codes are enforced in Chile', 'Haiti had weak governance'], AO2: ['Chile was stronger yet far fewer died', 'Depth and distance from cities also mattered'] },
        levelGuide: 'Weigh development against other factors.', pastPaper: { series: 'June 2023', paper: 1, question: '1(b)' }, modelAnswer: 'Development explains much of the difference.\n\nBut the Haiti epicentre was close to Port-au-Prince.', modelNotes: ['Uses the figure.'], examinerTip: 'Use the figure’s numbers.', difficulty: 2 },
      { id: `${firstUnit}-1-x02`, type: 'exam', tariff: 't4', marks: 4, commandWord: 'Explain', ao: { AO1: 2, AO2: 2 }, prompt: 'Explain why the 2011 Tōhoku tsunami caused so much damage.',
        figure: { title: 'Figure 2', text: 'A drawn chart: the tsunami wave height at three places on the coast.', image: 'tohoku-chart.png' },
        indicativeContent: { AO1: ['Large sea-floor displacement'], AO2: ['Waves overtopped sea walls'] }, markingNote: 'Two developed points.', modelAnswer: 'The sea floor rose sharply, so a very large wave formed.', modelNotes: [], examinerTip: null, difficulty: 1 },
    ] }] }));
  }
  await mkdir(path.join(dir, 'profile'), { recursive: true });
  await writeFile(path.join(dir, 'profile', 'subjects.json'), JSON.stringify({ subjects: SUBJECTS.map(([id, label]) => ({ qualificationId: id, label })) }));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async remove(rel) { await unlink(path.join(dir, rel)).catch(() => {}); },
    async append() {},
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  return { dir, store, curriculum: await loadCurriculum({ dir }) };
}

function fakeTutor({ store, curriculum }) {
  const ai = createMockAi({
    replies: {
      // WP-162b: Check this entry on the project page gets feedback; everything else a chat reply
      [MODELS.conversation]: (req) => (/usual week/.test(req?.prompt ?? '') ? JSON.stringify({ busy: [{ day: 'mon', start: '08:45', end: '10:05', label: 'Geography', kind: 'school', weeks: 'A' }, { day: 'mon', start: '08:45', end: '10:05', label: 'Drama', kind: 'school', weeks: 'B' }, { day: 'mon', start: '12:05', end: '12:50', label: 'Lunch', kind: 'school', weeks: 'both' }, { day: 'tue', start: '16:00', end: '18:00', label: 'Football training', kind: 'activity' }, { day: 'sat', start: '09:30', end: '11:30', label: 'Guitar lesson', kind: 'activity' }], unclear: 'I guessed the guitar lesson lasts two hours.', wellbeingLevel: 0 }) : /extended project log/.test(req?.system ?? '') ? JSON.stringify({ strength: 'You give a clear reason for your choice of focus.', suggestions: ['Say which sources led you to this question.', 'Note how this links to your aims.'], questions: ['Why this case rather than another?'] }) : JSON.stringify({ reply: 'Start with what the question asks you to judge. Which two places on the Holderness coast will you compare?', replyType: 'clarification', taskSpecific: true, sources: [], wellbeingLevel: 0,
        // WP-153: a graph in each reply, so the chat screen checks one at phone width
        graphs: [{ type: 'hydrograph', title: 'A storm hydrograph', description: 'Discharge peaks about six hours after the heaviest rain.', hours: [0, 3, 6, 9, 12, 15, 18, 21, 24], discharge: [5, 6, 14, 30, 34, 24, 14, 8, 6], rainfall: [2, 12, 6, 0, 0, 0, 0, 0, 0] }] })),
      // WP-163: a review whose quotes are in the seeded draft (two pinned, one not found)
      [MODELS.review]: (req) => (/<improvement>/.test(req?.prompt ?? '') ? JSON.stringify({ decision: 'keep', reply: 'The question asks how far the scheme succeeded; that sentence says what happened rather than judging it.', wellbeingLevel: 0 }) : JSON.stringify({ ...(/This is version 2/.test(req?.prompt ?? '') ? { since: { verdicts: [{ n: 1, verdict: 'addressed', why: 'You now say how far it worked, and for whom.' }, { n: 2, verdict: 'partly', why: 'You name the cost to the south but do not weigh it yet.' }, { n: 3, verdict: 'not-yet', why: 'Mappleton is still the only place.' }], changes: 'You added a closing judgement, which takes the draft to 49 words.' } } : {}), strengths: ['You give precise evidence: the date and the number of groynes.', 'Your paragraphs follow a clear order.'],
        improvements: [
          { title: 'Judge how far it worked', quote: 'the beach got wider', detail: 'This describes an effect; the question rewards a judgement on success.', action: 'Say how successful it was, and for whom.', ao: 'AO3' },
          { title: 'Weigh the costs', quote: 'eroded faster than before', detail: 'You note the cost to the south but leave it there.', action: 'Say whether that cost outweighs the benefit.', ao: null },
          { title: 'Use a second place', quote: 'words that are not in the draft', detail: 'One place makes the judgement narrow.', action: 'Compare Mappleton with another stretch of the coast.', ao: 'AO2' },
        ], illustration: null, taskSpecific: true })),
      [MODELS.light]: () => JSON.stringify({ route: 'research', confidence: 'high' }),
      [MODELS.checker]: () => JSON.stringify({ leak: false, reason: 'fine' }),
    },
  });
  return (method, url, body) => handleApi({
    match: matchApiRoute(method, url.pathname), pass: { role: 'learner' }, store, body, query: url.searchParams,
    getCurriculum: () => curriculum, getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} },
  });
}

async function seed(call, store) {
  const ids = [];
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  for (const [i, [qual, title, questionText]] of TASKS.entries()) {
    const r = await call('POST', new URL(`${BACKEND}/api/tasks`), { title, questionText, qualificationId: qual, deadline: day(i - 2) });
    ids.push(r.body?.task?.id);
  }
  const conv = (await call('POST', new URL(`${BACKEND}/api/conversations`), { route: 'research', taskId: ids[0] })).body?.conversation;
  await call('POST', new URL(`${BACKEND}/api/conversations/${conv.id}/messages`), { text: 'What happened at Mappleton after the groynes were built?' });
  // WP-162b: a project log entry (a real public example)
  const logged = await call('POST', new URL(`${BACKEND}/api/projects/epq/log`), { heading: 'aims', text: 'I chose the 1953 North Sea flood because it led to the Thames Barrier. My supervisor said to narrow it to England.' });
  if (logged.status !== 201) throw new Error(`project log seed failed: ${logged.status} ${JSON.stringify(logged.body)}`);
  // WP-163: a reviewed draft (a real public example), so the task page shows the pinned draft
  const draft = (await call('POST', new URL(`${BACKEND}/api/tasks/${ids[0]}/drafts`), { text: 'At Mappleton two rock groynes were built in 1991 to protect the village and the road.\n\nThe groynes trapped sand and the beach got wider. South of the groynes the cliffs eroded faster than before.' })).body?.draft;
  const reviewed = await call('POST', new URL(`${BACKEND}/api/tasks/${ids[0]}/drafts/${draft?.id}/review`));
  if (reviewed.status !== 200) throw new Error(`draft review seed failed: ${reviewed.status} ${JSON.stringify(reviewed.body)}`);
  // WP-164: a revised version, compared with the first
  const draft2 = (await call('POST', new URL(`${BACKEND}/api/tasks/${ids[0]}/drafts`), { text: 'At Mappleton two rock groynes were built in 1991 to protect the village and the road.\n\nThe groynes trapped sand and the beach got wider. South of the groynes the cliffs eroded faster than before. Overall the scheme worked for Mappleton but not for the coast to the south.' })).body?.draft;
  const reviewed2 = await call('POST', new URL(`${BACKEND}/api/tasks/${ids[0]}/drafts/${draft2?.id}/review`));
  if (!reviewed2.body?.feedback?.since) throw new Error(`revision review seed failed: ${reviewed2.status} ${JSON.stringify(reviewed2.body)}`);
  await call('PATCH', new URL(`${BACKEND}/api/tasks/${ids[0]}/plan`), { sections: { mainPoint: 'Management protected some towns but moved erosion south.' } });
  await call('POST', new URL(`${BACKEND}/api/notebook/notes`), { text: 'Mappleton: two rock groynes in 1991; erosion increased to the south.', taskId: ids[0] });
  // WP-170: a week with busy times, and yesterday's session missed
  const busy = [['tue', '16:00', '18:00', 'Football training'], ['sat', '09:30', '11:30', 'Guitar lesson']].map(([d, start, end, label]) => ({ day: d, start, end, label, kind: 'activity', weeks: 'both' }));
  for (const d of ['mon', 'tue', 'wed', 'thu', 'fri']) busy.push({ day: d, start: '08:45', end: '10:05', label: 'Geography', kind: 'school', weeks: 'A' }, { day: d, start: '13:30', end: '15:10', label: 'Drama', kind: 'school', weeks: 'both' });
  const set = await call('PATCH', new URL(`${BACKEND}/api/availability`), { busy, thisWeek: 'A', length: 30 });
  if (set.status !== 200) throw new Error(`availability seed failed: ${set.status} ${JSON.stringify(set.body)}`);
  await call('GET', new URL(`${BACKEND}/api/plan`));
  const saved = await store.read('planner/plan.json');
  if (saved?.sessions?.[0]) await store.put('planner/plan.json', { ...saved, sessions: [{ ...saved.sessions[0], id: 'ses_seedmissed1', date: day(-1) }, { ...saved.sessions[0], id: 'ses_seedtoday01', date: day(0), pinned: true }, { ...saved.sessions[0], id: 'ses_seedtoday02', date: day(0), ticked: true }, ...saved.sessions] });
  return { taskId: ids[0], chatId: conv.id };
}

function staticServer() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = http.createServer(async (req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.join(WEB, rel);
    if (!file.startsWith(WEB)) { res.writeHead(403).end(); return; }
    try { res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' }).end(await readFile(file)); } catch { res.writeHead(404).end(); }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const pass = (shared) => `${b64url({ role: 'learner', exp: Math.floor(Date.now() / 1000) + 3600, shared })}.${Buffer.from('invented-signature').toString('base64url')}`;

async function wire(page, { call, dir, curriculum, codespace = () => 'Available' }) {
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }, body: JSON.stringify(body) });
  await page.route(`${config.workerUrl}/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return json(route, 204, {});
    const p = new URL(req.url()).pathname;
    if (p === '/status') return json(route, 200, { state: codespace(), backendUrl: BACKEND });
    if (p === '/snapshot') { const s = await buildSnapshot({ dir, curriculum }); return json(route, 200, { generatedAt: s.generatedAt, ...s.learner }); }
    if (p === '/inbox' || p.startsWith('/inbox')) return json(route, 200, { items: [] });
    return json(route, 404, { error: 'not found' });
  });
  await page.route(`${BACKEND}/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return json(route, 204, {});
    const url = new URL(req.url());
    if (url.pathname === '/api/health') return json(route, 200, { ok: true, ai: { ready: true, mode: 'ready' } });
    let body = null;
    try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch { body = null; }
    const r = await call(req.method(), url, body);
    return json(route, r.status ?? 200, r.body ?? {});
  });
}

// Measures the screen: sideways overflow, small tap targets, the widest offenders.
const MEASURE = (minTap) => {
  const vw = document.documentElement.clientWidth;
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !el.closest('[hidden],dialog:not([open])'); };
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}"`;
  const wide = [...document.querySelectorAll('body *')].filter(visible).filter((el) => el.getBoundingClientRect().right > vw + 1).map(name).slice(0, 5);
  const inText = (el) => el.tagName === 'A' && el.closest('p,li') && !el.closest('nav,.menu-list');
  const small = [...document.querySelectorAll('button, a[href], select, summary, [role="button"], input:not([type="hidden"]), textarea')]
    .filter(visible).filter((el) => !inText(el))
    .filter((el) => {
      let r = el.getBoundingClientRect();
      // a checkbox or radio counts with its label, which is the real target
      if ((el.type === 'checkbox' || el.type === 'radio') && el.id) {
        const label = document.querySelector(`label[for="${el.id}"]`);
        const row = label?.parentElement;
        if (row) r = row.getBoundingClientRect();
      }
      return r.height < minTap - 0.5 || r.width < minTap - 0.5;
    }).map(name);
  const tasksListed = document.querySelectorAll('.task-card').length;
  const heading = [...document.querySelectorAll('h1')].filter(visible).map((h) => h.textContent.trim().slice(0, 40))[0] ?? null;
  const send = document.getElementById('send')?.getBoundingClientRect();
  return { tasksListed, send: send ? [Math.round(send.width), Math.round(send.height)] : null, heading, menuOpen: document.getElementById('menu-open')?.getAttribute('aria-expanded') === 'true', overflow: document.documentElement.scrollWidth > vw + 1, wide, small: [...new Set(small)].slice(0, 10), smallCount: small.length };
};

async function openScreen(page, screen, ids) {
  const foot = async (kind) => { if (await page.isVisible('#menu-open')) await page.click('#menu-open'); await page.click(`[data-foot="${kind}"]`); };
  // WP-159 (A-039 §2): Today is home; the four places are the bottom bar; the menu holds the chats
  const place = (p) => page.click(`#tabbar [data-place="${p}"]`);
  // WP-160: Learn and revise, the Geography chip, the first topic, then the Revise side
  const pickSubject = async () => {
    await place('learn');
    const chip = page.locator('[data-subject="geo"]');
    if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click();
    await page.waitForSelector('#learn-topic');
  };
  const reviseTopic = async () => {
    await pickSubject();
    await page.selectOption('#learn-topic', { index: 1 });
    await page.click('#learn-revise');
  };
  if (screen === 'menu') { await page.click('#menu-open'); }
  if (screen === 'all-tasks') await place('tasks');
  if (screen === 'chat') { await page.click('#menu-open'); await page.locator('.menu-item[data-kind="chat"]').first().click(); }
  if (screen === 'task' || screen === 'draft-pinned' || screen === 'draft-since' || screen === 'draft-challenge') { await place('tasks'); await page.locator('.task-card:not(.project-card)').first().click(); }
  if (screen === 'draft-challenge') {
    // WP-165: I don't agree on the latest draft's first point, then the tutor's answer
    await page.waitForSelector('#task-panel-drafts:not([hidden])');
    await page.click('#task-panel-drafts-label');
    await page.waitForSelector('#task-panel-drafts-body .draft-item');
    await page.getByText('Show the feedback', { exact: true }).first().click();
    await page.getByRole('button', { name: "I don't agree" }).first().click();
    await page.getByLabel('What makes you think so?').fill('My last sentence already judges how far it worked.');
    await page.click('.challenge-form button[type="submit"]');
    await page.waitForSelector('.challenge');
    await page.locator('.challenge').first().scrollIntoViewIfNeeded();
  }
  if (screen === 'draft-since') {
    // WP-164: the revised draft's feedback, starting with the verdicts on the earlier improvements
    await page.waitForSelector('#task-panel-drafts:not([hidden])');
    await page.click('#task-panel-drafts-label');
    await page.waitForSelector('#task-panel-drafts-body .draft-item');
    await page.getByText('Show the feedback', { exact: true }).first().click();
    await page.locator('.feedback-since').first().scrollIntoViewIfNeeded();
  }
  if (screen === 'draft-pinned') {
    // WP-163: the reviewed draft with its improvements pinned to his words
    await page.waitForSelector('#task-panel-drafts:not([hidden])');
    await page.click('#task-panel-drafts-label');
    await page.waitForSelector('#task-panel-drafts-body .draft-item');
    await page.getByText('Show the feedback', { exact: true }).first().click();
    await page.getByText('Show in my draft', { exact: true }).first().click();
    await page.waitForSelector('.draft-marked mark');
  }
  if (screen === 'project' || screen === 'project-form') {
    // WP-162b: Your EPQ project from Tasks; the first heading open with Check this entry, or a new entry
    await place('tasks');
    await page.click('.project-card');
    await page.waitForSelector('.project-page .project-log details');
    if (screen === 'project') {
      await page.waitForSelector('.project-entry .actions', { state: 'attached' });
      await page.locator('.project-log details summary').first().click();
      await page.getByRole('button', { name: 'Check this entry' }).first().click();
      await page.waitForSelector('.project-feedback h4');
    } else {
      await page.getByRole('button', { name: 'Add an entry', exact: true }).click();
      await page.waitForSelector('#project-entry-text');
    }
  }
  if (screen === 'chat' || screen === 'task') {
    // WP-153a: the sample reply's graph must be drawn (stops the check if it isn't)
    if (screen === 'chat') await page.waitForSelector('.graph svg rect', { timeout: 15000 });
  }
  if (screen === 'quiz' || screen === 'quiz-result') {
    // WP-151: a topic quiz from Revise this topic; then a written answer checked
    await reviseTopic();
    await page.waitForSelector('#learn-quiz');
    await page.click('#learn-quiz');
    await page.waitForSelector('#quiz-check');
    if (screen === 'quiz-result') {
      // answer whatever comes first, then Check
      if (await page.locator('.quiz-choice').count()) await page.locator('.quiz-choice').first().click();
      else await page.fill('.quiz-answer textarea, .quiz-answer input', 'Buildings collapsed.');
      await page.click('#quiz-check');
      await page.waitForSelector('.quiz-result');
    }
  }
  if (screen === 'flashcards') {
    // WP-154: Flashcards from Revise this topic; a card with its answer showing
    await reviseTopic();
    await page.click('#learn-flashcards');
    await page.waitForSelector('#flash-start');
    await page.click('#flash-start');
    await page.click('#flash-show');
    await page.waitForSelector('#flash-got');
  }
  if (screen === 'exam' || screen === 'exam-result' || screen === 'exam-picture') {
    // WP-152: an exam question from Revise this topic (the one with a figure table); then marked
    await reviseTopic();
    await page.waitForSelector('#learn-exam');
    await page.click('#learn-exam');
    await page.locator('.exam-list button')[screen === 'exam-picture' ? 'first' : 'last']().click();
    await page.waitForSelector('#exam-mark');
    if (screen === 'exam-picture') { await page.waitForSelector('img.exam-picture'); await page.click('#exam-enlarge'); await page.waitForSelector('dialog.exam-zoom[open]'); }
    if (screen === 'exam-result') {
      await page.fill('#exam-answer', 'Haiti was far less developed, so buildings collapsed, but the epicentre was also near the capital.');
      await page.click('#exam-mark');
      await page.waitForSelector('#exam-verdict');
    }
  }
  if (screen === 'learn-unit') {
    // WP-160: a whole unit (or the whole subject): Quiz with All topics or My weak spots, and Flashcards across it
    await pickSubject();
    if (await page.locator('#learn-unit').count()) await page.selectOption('#learn-unit', { index: 1 });
    await page.waitForSelector('#learn-flashcards');
  }
  if (screen === 'learn-revise') {
    // WP-150: the Learn and Revise card, a topic, Revise this topic, Review the topic (the blurt card)
    await reviseTopic();
    await page.click('#learn-review');
    await page.waitForSelector('#learn-blurt');
  }
  if (screen === 'notebook') await place('notebook');
  if (screen === 'files') await foot(screen);
  // WP-170: My week, its boxes, and next week
  if (screen.startsWith('week')) {
    await foot('week');
    await page.waitForSelector('.plan-days', { timeout: 10000 });
    await page.waitForTimeout(600);
    if (screen === 'week-next') await page.click('#plan-next');
    if (screen === 'week-busy') { await page.click('#plan-next'); await page.click('.plan-busy:has-text("Football")'); }
    if (['week-session', 'week-move', 'week-swap'].includes(screen)) {
      if (!(await page.$('.plan-days .plan-session[data-state="planned"]'))) await page.click('#plan-next');
      await page.click('.plan-days .plan-session[data-state="planned"]');
    }
    if (screen === 'week-move') { await page.keyboard.press('Escape'); await page.click('#plan-next'); await page.locator('.plan-days .plan-session[data-state="planned"]').last().click(); await page.click('.plan-choices button:has-text("Move")'); }
    if (screen === 'week-swap') await page.click('.plan-choices button:has-text("Swap")');
    await page.waitForTimeout(200);
  }
  // WP-168: When you study; Read my week from his words, then Check your week
  if (screen === 'settings-week') {
    await foot('settings');
    await page.click('details.settings-fold:has(#settings-week-h) > summary');
    await page.fill('#week-words', 'Football Tuesday 4 to 6, guitar Saturday morning');
    await page.click('#week-read');
    await page.waitForSelector('#week-check-h', { timeout: 10000 });
  }
  if (screen === 'settings-week-saved') {
    await foot('settings');
    await page.click('details.settings-fold:has(#settings-week-h) > summary');
    await page.fill('#week-words', 'Football Tuesday 4 to 6, guitar Saturday morning');
    await page.click('#week-read');
    await page.waitForSelector('#week-check-h', { timeout: 10000 });
    await page.click('#week-cycle-A');
    await page.click('#week-save');
    await page.waitForSelector('#week-add-saved', { timeout: 10000 });
    await page.waitForSelector('#week-cycle-A[aria-pressed="true"]', { timeout: 10000 });
    await page.fill('#week-hol-start', '2027-02-15');
    await page.fill('#week-hol-end', '2027-02-19');
    await page.fill('#week-hol-what', 'February half term');
    await page.click('form:has(#week-hol-start) button[type="submit"]');
    await page.waitForSelector('text=February half term:', { timeout: 10000 });
    await page.click('#week-sat-morning');
    await page.waitForSelector('#week-sat-morning[aria-pressed="true"]', { timeout: 10000 });
    await page.click('#week-add-saved');
  }
  if (screen === 'settings') { await foot('settings'); await page.evaluate(() => document.querySelectorAll('details.settings-fold').forEach((d) => { d.open = true; })); }
  await page.waitForTimeout(700);
}

/** A 1200 by 500 PNG of bars, built with zlib (no image library needed). */
async function chartPng() {
  const { deflateSync, crc32 } = await import('node:zlib');
  const w = 1200; const h = 500;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const bar = [[150, 300, 400], [500, 650, 220], [850, 1000, 320]].find(([a, b]) => x >= a && x < b);
    const on = bar && y > h - bar[2] - 40 && y < h - 40;
    raw.set(on ? [30, 90, 160] : (y === h - 40 ? [0, 0, 0] : [255, 255, 255]), y * (w * 3 + 1) + 1 + x * 3);
  }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const SETTINGS = {
  standard: {},
  largest: { textSize: 'largest', lineSpacing: 'wider', paragraphSpacing: 'wider', font: 'dyslexia-friendly' },
  'dark-high': { theme: 'dark', contrast: 'high' },
};
const SCREENS = ['home', 'menu', 'all-tasks', 'chat', 'task', 'draft-pinned', 'draft-since', 'draft-challenge', 'project', 'project-form', 'learn-unit', 'learn-revise', 'quiz', 'quiz-result', 'exam', 'exam-result', 'exam-picture', 'flashcards', 'notebook', 'files', 'settings', 'settings-week', 'settings-week-saved', 'week', 'week-next', 'week-session', 'week-move', 'week-swap', 'week-busy'];

async function openWeekFrom(page) {
  await page.goto(`${new URL(page.url()).origin}/index.html`);
  await page.waitForSelector('.plan-today', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.click('.plan-today button:has-text("See my week")');
  await page.waitForSelector('.plan-days');
  await page.waitForTimeout(500);
}

async function main() {
  const report = { phone: [], errors: [], keyboard: null, motion: null, shared: null };
  const server = await staticServer();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const [label, a11y] of Object.entries(SETTINGS).filter(([l]) => !process.env.SET || process.env.SET.split(',').includes(l))) {
      const data = await makeStore();
      const call = fakeTutor(data);
      const ids = await seed(call, data.store);
      await data.store.put('profile/accessibility.json', { id: 'accessibility', ...a11y });
      for (const screen of SCREENS.filter((x) => !process.env.ONLY || process.env.ONLY.split(',').includes(x))) {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
        const page = await ctx.newPage();
        page.on('pageerror', (e) => report.errors.push(`${label}/${screen}: ${e.message}`));
        await wire(page, { call, ...data });
        await page.goto(`${origin}/index.html#pass=${pass(false)}`);
        await page.waitForSelector('#shell:not([hidden])', { timeout: 15000 });
        await page.waitForTimeout(1200);
        await openScreen(page, screen, ids);
        if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${label}-${screen}.png`) });
        report.phone.push({ settings: label, screen, ...(await page.evaluate(MEASURE, MIN_TAP)) });
        await ctx.close();
      }
      await rm(data.dir, { recursive: true, force: true });
    }

    // WP-170: Today and My week with room for seven columns
    if ((!process.env.ONLY || /week|home/.test(process.env.ONLY)) && (!process.env.SET || process.env.SET.includes('laptop'))) {
      const data = await makeStore();
      const call = fakeTutor(data);
      const ids = await seed(call, data.store);
      for (const [width, screen] of [[1280, 'home'], [1280, 'week'], [1280, 'week-next'], [1500, 'week'], [900, 'week']].filter(([, x]) => !process.env.ONLY || process.env.ONLY.split(',').includes(x))) {
        const ctx = await browser.newContext({ viewport: { width, height: 800 } });
        const page = await ctx.newPage();
        page.on('pageerror', (e) => report.errors.push(`laptop/${screen}: ${e.message}`));
        await wire(page, { call, ...data });
        await page.goto(`${origin}/index.html#pass=${pass(false)}`);
        await page.waitForSelector('#shell:not([hidden])', { timeout: 15000 });
        await page.waitForTimeout(1200);
        await openScreen(page, screen, ids);
        if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `laptop${width}-${screen}.png`) });
        report.phone.push({ settings: `laptop${width}`, screen, ...(await page.evaluate(MEASURE, MIN_TAP)) });
        await ctx.close();
      }
      // WP-170: Start goes to the right place, a change says what it did, and Back returns to My week
      {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
        const page = await ctx.newPage();
        page.on('pageerror', (e) => report.errors.push(`week-flow: ${e.message} ${(e.stack ?? "").split("\n").slice(1, 3).join(" ").trim()}`));
        page.setDefaultTimeout(8000);
        await wire(page, { call, ...data });
        await page.goto(`${origin}/index.html#pass=${pass(false)}`);
        await page.waitForSelector('.plan-today', { timeout: 15000 });
        const at = () => page.evaluate(() => ({ title: document.getElementById('top-title')?.textContent ?? document.querySelector('.top-title')?.textContent ?? '', h1: document.querySelector('#view h1')?.textContent ?? '', focus: document.activeElement?.id || document.activeElement?.textContent?.slice(0, 40) || document.activeElement?.tagName }));
        const steps = {};
        const plan = await data.store.read('planner/plan.json');
        const first = plan.sessions.find((x) => x.id === 'ses_seedtoday01');
        for (const [name, over] of [['chat', { taskId: ids.taskId, step: 'research' }], ['plan', { taskId: ids.taskId, step: 'plan' }], ['drafts', { taskId: ids.taskId, step: 'draft' }], ['quiz', { activity: 'quiz' }], ['exam', { activity: 'exam' }], ['review', { activity: 'review' }]]) {
          // the server would choose the step itself, so the page is given each kind in turn
          await page.unrouteAll({ behavior: 'ignoreErrors' });
          await wire(page, { call: async (m, u, b) => {
            const r = await call(m, u, b);
            if (m === 'GET' && u.pathname === '/api/plan') { const s = r.body.plan.sessions.find((x) => x.id === first.id); if (s) Object.assign(s, over.activity ? { taskId: null, kind: 'revision', step: null, topicId: `${SUBJECTS[0][2][0][0]}-1`, qualId: SUBJECTS[0][0], ...over } : over); }
            return r;
          }, ...data });
          await page.goto(`${origin}/index.html`);
          await page.waitForSelector('.plan-start', { timeout: 15000 });
          await page.waitForTimeout(700);
          await page.click('.plan-start');
          await page.waitForTimeout(1200);
          steps[name] = await at();
          if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `start-${name}.png`) });
        }
        await openWeekFrom(page);
        await page.click('.plan-days .plan-session[data-state="planned"]');
        await page.click('.plan-choices button:has-text("Skip")');
        await page.waitForTimeout(700);
        steps.skipped = { ...(await at()), said: await page.textContent('#plan-status') };
        await page.click('.plan-days .plan-due');
        await page.waitForTimeout(500);
        steps.due = await at();
        await page.click('#top-back');
        await page.waitForTimeout(500);
        steps.back = await at();
        report.week = steps;
        await ctx.close();
      }
      await rm(data.dir, { recursive: true, force: true });
    }

    // keyboard on the laptop: every focused element shows a visible focus indicator
    {
      const data = await makeStore();
      const call = fakeTutor(data);
      await seed(call, data.store);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await wire(page, { call, ...data });
      await page.goto(`${origin}/index.html#pass=${pass(false)}`);
      await page.waitForSelector('#shell:not([hidden])', { timeout: 15000 });
      await page.waitForTimeout(1200);
      const seen = [];
      for (let i = 0; i < 60; i += 1) {
        await page.keyboard.press('Tab');
        seen.push(await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return null;
          // the element's own outline, or one on a box around it (:focus-within), counts
          const marked = (x) => { const s = getComputedStyle(x); return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'; };
          let shown = false;
          for (let x = el, i = 0; x && i < 4 && !shown; x = x.parentElement, i += 1) shown = marked(x);
          return { el: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 25)}"`, shown };
        }));
      }
      const reached = seen.filter(Boolean);
      report.keyboard = { stops: new Set(reached.map((x) => x.el)).size, noIndicator: [...new Set(reached.filter((x) => !x.shown).map((x) => x.el))] };
      await ctx.close();

      // reduced motion: nothing keeps animating once the page has settled
      const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
      const mpage = await mctx.newPage();
      await wire(mpage, { call, ...data });
      await mpage.goto(`${origin}/index.html#pass=${pass(false)}`);
      await mpage.waitForSelector('#shell:not([hidden])', { timeout: 15000 });
      await mpage.waitForTimeout(1500);
      await mpage.click('#menu-open');
      await mpage.waitForTimeout(100);
      report.motion = { running: await mpage.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName || a.constructor.name)) };
      await mctx.close();

      // a shared computer: after signing out, nothing is left in the browser
      const sctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const spage = await sctx.newPage();
      await wire(spage, { call, ...data });
      await spage.goto(`${origin}/index.html#pass=${pass(true)}`);
      await spage.waitForSelector('#shell:not([hidden])', { timeout: 15000 });
      await spage.waitForTimeout(1200);
      const during = await spage.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }));
      await spage.click('#menu-open').catch(() => {});
      await spage.click('[data-foot="sign-out"]');
      await spage.click('#sign-out-confirm');
      await spage.waitForTimeout(500);
      const after = await spage.evaluate(async () => ({
        local: Object.keys(localStorage), session: Object.keys(sessionStorage),
        caches: 'caches' in window ? (await caches.keys()).length : 0, cookies: document.cookie,
      }));
      report.shared = { during, after, signedOut: await spage.evaluate(() => !document.getElementById('sign-in-screen').hidden) };
      await sctx.close();

      // the tutor falls asleep in the middle of a quiz (owner's live check, 3 Dec 2026)
      let state = 'Available';
      const zctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const zpage = await zctx.newPage();
      await wire(zpage, { call, ...data, codespace: () => state });
      await zpage.goto(`${origin}/index.html#pass=${pass(false)}`);
      await zpage.waitForSelector('#shell:not([hidden])', { timeout: 15000 });
      await zpage.waitForFunction(() => document.getElementById('tutor-dot').dataset.tutor === 'ready', null, { timeout: 15000 });
      await openScreen(zpage, 'quiz');
      const before = await zpage.textContent('.quiz-card .card-sub');
      state = 'Shutdown';
      await zpage.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
      await zpage.waitForFunction(() => document.getElementById('tutor-dot').dataset.tutor === 'offline', null, { timeout: 5000 }).catch(() => {});
      const resting = await zpage.evaluate(() => ({ light: document.getElementById('tutor-dot').dataset.tutor, note: document.getElementById('composer-note')?.textContent ?? '' }));
      state = 'Available';
      await zpage.click('#tutor-check');
      await zpage.waitForFunction(() => document.getElementById('tutor-dot').dataset.tutor === 'ready', null, { timeout: 15000 }).catch(() => {});
      const after2 = await zpage.evaluate(() => ({ light: document.getElementById('tutor-dot').dataset.tutor, card: document.querySelector('.quiz-card .card-sub')?.textContent ?? null }));
      const tap = await zpage.evaluate(() => { const r = document.getElementById('tutor-check').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
      report.sleep = { before, resting, after: after2, samePlace: after2.card === before, tap };
      await zctx.close();

      // WP-167 (A-043): three phone screenshots shared from Android's share menu, through the real
      // service worker, arrive as one joined picture in one brief card
      const hctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const hpage = await hctx.newPage();
      hpage.on('pageerror', (e) => report.errors.push(`share: ${e.message}`));
      await wire(hpage, { call, ...data });
      const inbox = [];
      await hpage.route((u) => u.href.startsWith(`${config.workerUrl}/inbox?`), async (route) => {
        const req = route.request();
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
        if (req.method() !== 'POST') return route.fulfill({ status: 204, headers });
        const q = new URL(req.url()).searchParams;
        inbox.push({ contentKind: q.get('kind'), mimeType: q.get('type'), source: q.get('source'), base64: req.postData() });
        return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ clientId: q.get('clientId') }) });
      });
      await hpage.goto(`${origin}/index.html#pass=${pass(false)}`);
      await hpage.waitForSelector('#shell:not([hidden])', { timeout: 15000 });
      await hpage.evaluate(() => navigator.serviceWorker.ready);
      // as Android does: POST the screenshots to the share target, then open where it sends us
      const landed = await hpage.evaluate(async () => {
        const shot = async (n) => {
          const c = document.createElement('canvas'); c.width = 1080; c.height = 2400;
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1080, 2400); g.fillStyle = '#222'; g.font = '44px sans-serif';
          const lines = ['Geography homework', 'Due: Friday', 'Coastal management at Mappleton:', 'explain how the 1991 rock groynes', 'changed erosion further south.', 'Use one map and 400 words.'];
          lines.forEach((t, i) => g.fillText(`${t} (${n})`, 60, 200 + i * 90));
          return new File([await new Promise((r) => c.toBlob(r, 'image/png'))], `shot${n}.png`, { type: 'image/png' });
        };
        const form = new FormData();
        for (const n of [1, 2, 3, 4]) form.append('shots', await shot(n));
        const r = await fetch('share-target', { method: 'POST', body: form });
        return r.url;
      });
      await hpage.goto(landed);
      await hpage.waitForFunction(() => document.querySelector('.chat-card, .card, [class*="card"]') && /shared screenshots/.test(document.body.textContent), null, { timeout: 15000 }).catch(() => {});
      await hpage.waitForTimeout(800);
      const shareSeen = await hpage.evaluate(async () => ({
        url: location.search, note: document.getElementById('composer-note')?.textContent ?? '',
        label: /3 shared screenshots/.test(document.body.textContent), left: (await caches.keys()).includes('shared-files'),
      }));
      const sent = inbox[0];
      let size = null;
      if (sent?.base64) {
        const bytes = Buffer.from(sent.base64, 'base64');
        // JPEG: find the SOF0/SOF2 marker for width and height
        for (let i = 2; i < bytes.length - 9; i += 1) {
          if (bytes[i] === 0xff && (bytes[i + 1] === 0xc0 || bytes[i + 1] === 0xc2)) { size = [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)]; break; }
        }
        if (process.env.SHOTS) await writeFile(path.join(process.env.SHOTS, 'share-joined.jpg'), bytes);
      }
      report.share = { ...shareSeen, sent: inbox.length, kind: sent?.contentKind ?? null, mime: sent?.mimeType ?? null, source: sent?.source ?? null, size };
      await hctx.close();
      await rm(data.dir, { recursive: true, force: true });
    }
  } finally {
    await browser.close();
    server.close();
  }
  const failures = report.phone.filter((r) => r.overflow || r.smallCount);
  report.summary = {
    screensChecked: report.phone.length,
    sidewaysScroll: report.phone.filter((r) => r.overflow).map((r) => `${r.settings}/${r.screen}`),
    smallTapTargets: failures.filter((r) => r.smallCount).map((r) => `${r.settings}/${r.screen}: ${r.smallCount}`),
    pageErrors: report.errors.length,
  };
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
