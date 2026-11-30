// WP-120 (A-005; owner's choices A1, B1, C2): his subjects and units. Compulsory units locked; options
// chosen to the number required, one from each either/or pair; "studying now" puts those topics first;
// learner only; written into the subject's qualification.json. The real public Edexcel A-level
// Geography structure (9GE0) is used: its unit titles are curriculum content.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { loadCurriculum, unitGroups } from '../server/curriculum.js';
import { topicCandidates } from '../server/ai/reading.js';
import { createUnitsPage, incompleteSubjects, UNITS_TEXT } from '../web/units.js';
import { learnStart } from '../web/learn-parts.js';
import { buildSnapshot } from '../server/storage/snapshot.js';

const rec = (extra) => ({ createdAt: '2026-10-30T15:00:00+00:00', updatedAt: '2026-10-30T15:00:00+00:00', createdBy: 'system', schemaVersion: 1, author: 'source', ...extra });
const UNITS = [['geo-1', 'Topic 1', 'Tectonic Processes and Hazards'], ['geo-2a', 'Topic 2A', 'Glaciated Landscapes and Change'], ['geo-2b', 'Topic 2B', 'Coastal Landscapes and Change'],
  ['geo-3', 'Topic 3', 'Globalisation'], ['geo-4a', 'Topic 4A', 'Regenerating Places'], ['geo-4b', 'Topic 4B', 'Diverse Places']];

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp120-'));
  const q = path.join(dir, 'curriculum', 'geo');
  await mkdir(q, { recursive: true });
  await writeFile(path.join(q, 'qualification.json'), JSON.stringify(rec({
    id: 'geo', title: 'Pearson Edexcel Level 3 Advanced GCE in Geography (9GE0)', awardingBody: 'Pearson',
    structure: { mandatoryUnits: ['geo-1', 'geo-3'], optionalUnits: ['geo-2a', 'geo-2b', 'geo-4a', 'geo-4b'], optionalToChoose: 2, optionalGroups: [['geo-2a', 'geo-2b'], ['geo-4a', 'geo-4b']] },
    selectedUnits: ['geo-1', 'geo-3'], currentUnits: [], optionalChoiceComplete: false,
  })));
  await writeFile(path.join(q, 'units.json'), JSON.stringify(UNITS.map(([id, code, title]) => rec({ id, qualificationId: 'geo', code, title }))));
  await writeFile(path.join(q, 'topics.json'), JSON.stringify([
    rec({ id: 'geo-1-5', qualificationId: 'geo', unitId: 'geo-1', title: 'Tectonic hazard profiles', kind: 'key idea' }),
    rec({ id: 'geo-2b-8', qualificationId: 'geo', unitId: 'geo-2b', title: 'Coastal management', kind: 'key idea' }),
    rec({ id: 'geo-3-1', qualificationId: 'geo', unitId: 'geo-3', title: 'Globalisation and its causes', kind: 'key idea' }),
  ]));
  await mkdir(path.join(dir, 'profile'), { recursive: true });
  await writeFile(path.join(dir, 'profile', 'subjects.json'), JSON.stringify({ subjects: [{ qualificationId: 'geo', label: 'Geography' }] }));
  const curriculum = await loadCurriculum({ dir });
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record, null, 2)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const call = (method, url, body, role = 'learner') => handleApi({
    match: matchApiRoute(method, url.split('?')[0]), pass: { role }, store, body, query: new URLSearchParams(url.split('?')[1] ?? ''),
    getCurriculum: () => curriculum, log: { log() {}, error() {} },
  });
  return { dir, store, call, curriculum, done: () => rm(dir, { recursive: true, force: true }) };
}

test('the loader reads the unit rules under "structure": compulsory, options, either/or pairs, and works out whether the choice is complete', async () => {
  const s = await setup();
  try {
    const st = s.curriculum.qualifications.get('geo').status;
    assert.deepEqual([st.complete, st.toChoose, st.groups, st.chosen, st.mandatory], [false, 2, [['geo-2a', 'geo-2b'], ['geo-4a', 'geo-4b']], [], ['geo-1', 'geo-3']]);
    assert.deepEqual(unitGroups([['a', 'b'], ['c'], { units: ['d', 'e'] }]), [['a', 'b'], ['d', 'e']]);
  } finally { await s.done(); }
});

test('his units: learner only; options checked against the rules; saved into the course file and used at once', async () => {
  const s = await setup();
  try {
    assert.equal((await s.call('GET', '/api/units', null, 'parent')).status, 403);
    const list = (await s.call('GET', '/api/units')).body.subjects;
    assert.deepEqual([list[0].label, list[0].complete, list[0].toChoose], ['Geography', false, 2]);
    assert.deepEqual(list[0].units.map((u) => [u.id, u.kind, u.selected]), [['geo-1', 'mandatory', true], ['geo-2a', 'optional', false], ['geo-2b', 'optional', false], ['geo-3', 'mandatory', true], ['geo-4a', 'optional', false], ['geo-4b', 'optional', false]]);
    const bad = async (body) => (await s.call('PATCH', '/api/units/geo', body)).status;
    assert.equal(await bad({ optional: ['geo-1'] }), 400, 'a compulsory unit is not an option');
    assert.equal(await bad({ optional: ['geo-2a', 'geo-2b'] }), 400, 'one from each pair');
    assert.equal(await bad({ optional: ['geo-2a', 'geo-4a', 'geo-4b'] }), 400, 'too many');
    assert.equal(await bad({ optional: ['geo-2b'], current: ['geo-4a'] }), 400, 'only units he studies can be current');
    assert.equal((await s.call('PATCH', '/api/units/nope', { optional: [] })).status, 404);
    const r = await s.call('PATCH', '/api/units/geo', { optional: ['geo-2b'], current: ['geo-2b', 'geo-1'] });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.subject.complete, r.body.subject.chosen], [false, 1]);
    let saved = await s.store.read('curriculum/geo/qualification.json');
    assert.deepEqual([saved.selectedUnits, saved.currentUnits, saved.optionalChoiceComplete], [['geo-1', 'geo-2b', 'geo-3'], ['geo-1', 'geo-2b'], false]);
    assert.equal(saved.title, 'Pearson Edexcel Level 3 Advanced GCE in Geography (9GE0)', 'the rest of the record is kept');
    await s.call('PATCH', '/api/units/geo', { optional: ['geo-2b', 'geo-4a'] });
    saved = await s.store.read('curriculum/geo/qualification.json');
    assert.equal(saved.optionalChoiceComplete, true);
    assert.deepEqual(saved.currentUnits, ['geo-1', 'geo-2b'], 'current kept when not sent');
    assert.deepEqual(s.store.events.at(-1).payload, { qualId: 'geo', selected: ['geo-2b', 'geo-4a'], current: ['geo-1', 'geo-2b'], complete: true });
    // used at once: topics grouped under their units, studying now first (A1); every unit shown (C2)
    const topics = (await s.call('GET', '/api/curriculum/topics?qualId=geo')).body.units;
    assert.deepEqual(topics.map((u) => [u.code, u.current, u.topics.map((t) => t.title)]), [
      ['Topic 1', true, ['Tectonic hazard profiles']], ['Topic 2B', true, ['Coastal management']], ['Topic 3', false, ['Globalisation and its causes']],
    ]);
    assert.deepEqual(topicCandidates(s.curriculum, 'geo').map((t) => t.id), ['geo-1-5', 'geo-2b-8', 'geo-3-1'], 'matching puts studying-now topics first');
    const snap = await buildSnapshot({ dir: s.dir, curriculum: s.curriculum });
    assert.deepEqual(snap.learner.settings.units.geo, { selected: ['geo-1', 'geo-3', 'geo-2b', 'geo-4a'], current: ['geo-1', 'geo-2b'], complete: true });
    assert.ok(!JSON.stringify(snap.parent ?? {}).includes('geo-2b'), 'never in the parent section');
    await s.call('PATCH', '/api/units/geo', { current: ['geo-3'] });
    assert.deepEqual(topicCandidates(s.curriculum, 'geo').map((t) => t.id)[0], 'geo-3-1');
  } finally { await s.done(); }
});

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, dataset: {}, listeners: {}, value: '', ownText: '', checked: false, disabled: false, open: false }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  append(...n) { this.children.push(...n); }
  replaceChildren(...n) { this.children = [...n]; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
}
const doc = { createElement: (t) => new El(t) };
const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };

test('the page: locked compulsory units, either/or pairs as one choice each, the plain incomplete message, Save sends his choice', async () => {
  const u = (id, code, title, kind, extra = {}) => ({ id, code, title, kind, selected: kind === 'mandatory', current: false, ...extra });
  const geo = { qualId: 'geo', label: 'Geography', toChoose: 2, complete: false, chosen: 0, groups: [['geo-2a', 'geo-2b'], ['geo-4a', 'geo-4b']],
    units: [u('geo-1', 'Topic 1', 'Tectonic Processes and Hazards', 'mandatory'), u('geo-2a', 'Topic 2A', 'Glaciated Landscapes and Change', 'optional'), u('geo-2b', 'Topic 2B', 'Coastal Landscapes and Change', 'optional'),
      u('geo-4a', 'Topic 4A', 'Regenerating Places', 'optional'), u('geo-4b', 'Topic 4B', 'Diverse Places', 'optional')] };
  const sent = [];
  const page = createUnitsPage({ api: { listUnits: async () => ({ kind: 'ok', body: { subjects: [geo] } }), updateUnits: async (q, b) => { sent.push([q, b]); return { kind: 'ok', body: { subject: { ...geo, chosen: 1 } } }; } }, doc });
  await page.load();
  const el = page.element;
  assert.match(el.textContent, /You've chosen 0 of 2 options\. Until you choose them all, the tutor treats every unit as possible\./);
  assert.match(el.textContent, /Everyone studies theseTopic 1: Tectonic Processes and HazardsStudying now/);
  const radios = el.all((e) => e.attributes.type === 'radio');
  assert.deepEqual(radios.map((r) => r.attributes.name), ['units-geo-pair-0', 'units-geo-pair-0', 'units-geo-pair-0', 'units-geo-pair-1', 'units-geo-pair-1', 'units-geo-pair-1']);
  radios.find((r) => r.attributes.value === 'geo-2b').listeners.change();
  el.all((e) => e.attributes.id === 'unit-now-geo-2b')[0].checked = true;
  el.all((e) => e.attributes.id === 'unit-now-geo-2b')[0].listeners.change();
  await el.all((e) => e.tagName === 'BUTTON' && e.textContent === UNITS_TEXT.save)[0].listeners.click();
  await flush();
  assert.deepEqual(sent, [['geo', { optional: ['geo-2b'], current: ['geo-2b'] }]]);
  assert.match(el.textContent, /Saved\./);
  assert.deepEqual(incompleteSubjects([{ label: 'Geography', complete: false }, { label: 'Drama', complete: true }]), ['Geography']);
});

test('the Learn start card: the prompt to choose options, and topics under unit headings with studying-now first', () => {
  const calls = [];
  const card = learnStart(doc, {
    state: { topic: null, subject: 'geo', topics: [{ id: 'x' }], units: [{ code: 'Topic 2B', title: 'Coastal Landscapes and Change', current: true, topics: [{ id: 'geo-2b-8', title: 'Coastal management' }] }, { code: 'Topic 1', title: 'Tectonic Processes and Hazards', current: false, topics: [{ id: 'geo-1-5', title: 'Tectonic hazard profiles' }] }] },
    subjects: [{ id: 'geo', label: 'Geography' }], nudge: { text: UNITS_TEXT.nudge(['Geography']), button: UNITS_TEXT.nudgeButton },
    on: { chooseUnits: () => calls.push('units') },
  });
  assert.match(card.textContent, /Your Geography options aren't all chosen yet/);
  card.all((e) => e.tagName === 'BUTTON' && e.textContent === UNITS_TEXT.nudgeButton)[0].listeners.click();
  assert.deepEqual(calls, ['units']);
  const groups = card.all((e) => e.tagName === 'OPTGROUP');
  assert.deepEqual(groups.map((g) => [g.attributes.label, g.children.map((o) => o.textContent)]), [
    ['Topic 2B: Coastal Landscapes and Change (studying now)', ['Coastal management']], ['Topic 1: Tectonic Processes and Hazards', ['Tectonic hazard profiles']],
  ]);
});

test('the page script makes the units section after the api it uses (live check, 1 Dec: a white screen)', () => {
  const app = readFileSync(new URL('../web/chat-app.js', import.meta.url), 'utf8');
  assert.ok(app.indexOf('const api = createApi(') < app.indexOf('createUnitsPage({ api'), 'used before it exists, the page script stops');
});
