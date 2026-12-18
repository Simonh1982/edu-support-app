// WP-121: his settings (accessibility, presentation) and "What the app knows about you". Invented settings only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { buildSnapshot } from '../server/storage/snapshot.js';
import { loadProfileSettings, PRESENTATION_WORDINGS } from '../server/ai/prompt.js';
import { RETENTION_DAYS } from '../server/config.js';
import { ACCESSIBILITY_OPTIONS, ACCESSIBILITY_DEFAULTS, createAccessibility } from '../web/shared/accessibility.js';
import { ACCESSIBILITY_CHOICES, PRESENTATION_CHOICES, SETTINGS_TEXT } from '../web/shared/settings.js';
import { createSettingsPage, settingsFolds } from '../web/settings.js';

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'settings-'));
  await mkdir(path.join(dir, 'profile'), { recursive: true });
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { assert.ok(record.id, 'a record needs an id'); await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record, null, 2)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const call = (method, url, body, role = 'learner') => handleApi({
    match: matchApiRoute(method, url), pass: { role }, store, body, query: new URLSearchParams(),
    getCurriculum: () => null, log: { log() {}, error() {} },
  });
  return { dir, store, call, done: () => rm(dir, { recursive: true, force: true }) };
}

test('his settings: learner only; known choices only; saved to the private settings, other fields kept', async () => {
  const s = await setup();
  try {
    await writeFile(path.join(s.dir, 'profile', 'learner.json'), JSON.stringify({ labels: { parent: 'Alex', parents: 'Alex and Sam' }, presentation: { bullets: 'fewer' } }));
    assert.equal((await s.call('GET', '/api/settings', null, 'parent')).status, 403);
    assert.equal((await s.call('PATCH', '/api/settings', { presentation: {} }, 'parent')).status, 403);
    let r = await s.call('GET', '/api/settings');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.accessibility, ACCESSIBILITY_DEFAULTS);
    assert.deepEqual(r.body.presentation, { bullets: 'fewer' });
    assert.equal(r.body.labels.parent, 'Alex');
    assert.deepEqual(r.body.retention, { afterTaskDone: 60, noTask: 60 });

    const bad = async (body) => (await s.call('PATCH', '/api/settings', body)).status;
    assert.equal(await bad({ accessibility: { textSize: 'huge' } }), 400);
    assert.equal(await bad({ accessibility: { colour: 'red' } }), 400);
    assert.equal(await bad({ accessibility: { reducedMotion: 'yes' } }), 400);
    assert.equal(await bad({ accessibility: { textSize: null } }), 400, 'accessibility has no "no preference"');
    assert.equal(await bad({ presentation: { tone: 'jokey' } }), 400);
    assert.equal(await bad({ labels: { parent: 'X' } }), 400, 'labels are not his to change');
    assert.equal(s.store.events.length, 0);

    r = await s.call('PATCH', '/api/settings', { accessibility: { textSize: 'larger', theme: 'dark', reducedMotion: true } });
    assert.equal(r.status, 200);
    assert.equal(r.body.accessibility.textSize, 'larger');
    const a = await s.store.read('profile/accessibility.json');
    assert.deepEqual([a.id, a.createdBy, a.schemaVersion, a.textSize, a.theme, a.reducedMotion, a.font], ['accessibility', 'learner', 1, 'larger', 'dark', true, 'standard']);
    assert.ok(a.createdAt && a.updatedAt);
    await s.call('PATCH', '/api/settings', { accessibility: { font: 'dyslexia-friendly' } });
    const a2 = await s.store.read('profile/accessibility.json');
    assert.deepEqual([a2.textSize, a2.font, a2.createdAt], ['larger', 'dyslexia-friendly', a.createdAt], 'earlier choices and createdAt kept');

    r = await s.call('PATCH', '/api/settings', { presentation: { paragraphLength: 'short', bullets: null } });
    assert.deepEqual(r.body.presentation, { paragraphLength: 'short' });
    const l = await s.store.read('profile/learner.json');
    assert.deepEqual(l.labels, { parent: 'Alex', parents: 'Alex and Sam' }, 'labels kept');
    assert.deepEqual([l.id, l.createdBy, l.schemaVersion], ['learner', 'learner', 1]);
    assert.deepEqual((await loadProfileSettings({ storageDir: s.dir })).presentation, { paragraphLength: 'short' }, 'the tutor uses it from the next reply');

    // the event names the settings changed, never their values
    assert.deepEqual(s.store.events.map((e) => [e.type, e.payload]), [
      ['settings.updated', { changed: ['accessibility.textSize', 'accessibility.theme', 'accessibility.reducedMotion'] }],
      ['settings.updated', { changed: ['accessibility.font'] }],
      ['settings.updated', { changed: ['presentation.paragraphLength', 'presentation.bullets'] }],
    ]);
    // synced: the snapshot (which every device reads) carries the new choices, not the record fields
    const snap = await buildSnapshot({ dir: s.dir });
    assert.equal(snap.learner.settings.accessibility.textSize, 'larger');
    assert.equal(snap.learner.settings.accessibility.id, undefined);
    assert.deepEqual(snap.learner.settings.presentation, { paragraphLength: 'short' });
  } finally { await s.done(); }
});

test('the page copies match the server: every accessibility and presentation choice, nothing extra', () => {
  for (const [key, values] of Object.entries(ACCESSIBILITY_OPTIONS)) {
    const entry = ACCESSIBILITY_CHOICES.find((e) => e.key === key);
    assert.ok(entry, key);
    assert.deepEqual(Object.keys(entry.choices), Object.keys(values), key);
  }
  assert.equal(ACCESSIBILITY_CHOICES.length, Object.keys(ACCESSIBILITY_OPTIONS).length);
  assert.deepEqual(PRESENTATION_CHOICES.map((e) => [e.key, Object.keys(e.choices)]), Object.entries(PRESENTATION_WORDINGS).map(([k, v]) => [k, Object.keys(v)]));
  const lines = SETTINGS_TEXT.howLong(RETENTION_DAYS).join(' ');
  assert.match(lines, /60 days after the task is marked submitted or done\. Using one of its chats starts the 60 days again/);
  assert.match(lines, /60 days/);
});

class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, listeners: {}, value: '', ownText: '', checked: false, selected: false }); }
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

test('Settings page: each change shows at once and is saved; the knows section uses his label and the retention days', async () => {
  const sent = [];
  const shown = [];
  const page = createSettingsPage({
    doc,
    api: {
      getSettings: async () => ({ kind: 'ok', body: { accessibility: { ...ACCESSIBILITY_DEFAULTS, textSize: 'large' }, presentation: { bullets: 'more' }, labels: { parent: 'Alex', parents: 'Alex and Sam' }, retention: { afterTaskDone: 60, noTask: 60 } } }),
      updateSettings: async (b) => { sent.push(b); return { kind: 'ok', body: {} }; },
    },
    onAccessibility: (a) => shown.push(a),
  });
  assert.match(page.access.textContent, /Loading your settings/);
  await page.load();
  assert.equal(shown.at(-1).textSize, 'large', 'the saved settings are applied when the page loads');
  const field = (sec, id) => sec.all((c) => c.tagName === 'SELECT' && c.attributes.id === id)[0];
  const size = field(page.access, 'settings-textSize');
  assert.equal(size.value, 'large');
  const label = page.access.all((c) => c.tagName === 'LABEL' && c.attributes.for === 'settings-textSize')[0];
  assert.equal(label.textContent, 'Text size');
  size.value = 'largest';
  size.listeners.change();
  assert.equal(shown.at(-1).textSize, 'largest', 'shown straight away');
  const bullets = field(page.present, 'settings-bullets');
  assert.equal(bullets.value, 'more');
  bullets.value = '';
  bullets.listeners.change();
  await flush();
  assert.deepEqual(sent, [{ accessibility: { textSize: 'largest' } }, { presentation: { bullets: null } }]);
  assert.ok(page.access.all((c) => c.textContent === 'Saved.').length, 'says it saved');
  assert.equal(field(page.access, 'settings-textSize'), size, 'the field is not redrawn, so focus stays');
  const motion = page.access.all((c) => c.tagName === 'INPUT' && c.attributes.id === 'settings-reducedMotion')[0];
  motion.checked = true;
  motion.listeners.change();
  await flush();
  assert.deepEqual(sent.at(-1), { accessibility: { reducedMotion: true } });
  const k = page.knows.textContent;
  assert.match(k, /^What's kept/, 'its heading is in the fold around it');
  assert.match(k, /When Alex is told/);
  assert.match(k, /What Alex sees/);
  assert.match(k, /never your words/);
  assert.match(k, /60 days after the task is marked submitted or done/);
  assert.match(k, /ask Alex if you want it erased completely/);
});

test('Settings page: a failed load or save says so', async () => {
  let fail = false;
  const page = createSettingsPage({
    doc,
    api: {
      getSettings: async () => (fail ? { kind: 'error' } : { kind: 'ok', body: { accessibility: ACCESSIBILITY_DEFAULTS, presentation: {}, labels: { parent: 'a parent' }, retention: RETENTION_DAYS } }),
      updateSettings: async () => ({ kind: 'error' }),
    },
  });
  await page.load();
  const font = page.access.all((c) => c.tagName === 'SELECT' && c.attributes.id === 'settings-font')[0];
  font.value = 'dyslexia-friendly';
  font.listeners.change();
  await flush();
  assert.match(page.access.textContent, /couldn't be saved/);
  assert.match(page.knows.textContent, /A parent can't open your chats/);
  fail = true;
  await page.load();
  assert.match(page.access.textContent, /couldn't be loaded/);
});

test('use(): shows the chosen settings and keeps them on an own device', () => {
  const style = new Map();
  const attrs = new Map();
  const root = { style: { setProperty: (k, v) => style.set(k, v), removeProperty: (k) => style.delete(k) }, setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k) };
  const saved = new Map();
  const local = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
  const a = createAccessibility({ workerUrl: 'https://worker.invalid', root, local, fetchImpl: async () => { throw new Error('no'); } });
  a.start({ token: null, shared: false });
  a.use({ textSize: 'largest', theme: 'cream' });
  assert.equal(style.get('--text-scale'), '2');
  assert.equal(attrs.get('data-theme'), 'cream');
  assert.match([...saved.values()][0], /largest/);
});

test('the page script makes the settings sections after the api and accessibility they use', () => {
  const app = readFileSync(new URL('../web/chat-app.js', import.meta.url), 'utf8');
  const at = app.indexOf('createSettingsPage({ api');
  assert.ok(app.indexOf('const api = createApi(') < at && app.indexOf('const accessibility = createAccessibility(') < at);
  assert.ok(!app.includes('ask the person who looks after the app'), 'the old Settings text has gone');
});

test('Settings sections fold (Simon, 1 Dec): closed by default, each heading in its summary, bodies kept', () => {
  const page = createSettingsPage({ doc, api: { getSettings: async () => ({ kind: 'error' }), updateSettings: async () => ({ kind: 'ok' }) } });
  const units = new El('section');
  const folds = settingsFolds(doc, page, units, 'Your subjects and units');
  assert.deepEqual(Object.keys(folds), ['access', 'present', 'units', 'knows']);
  for (const [key, id, heading] of [['access', 'settings-access-h', 'Accessibility'], ['present', 'settings-present-h', 'How the tutor presents things'], ['units', 'units-h', 'Your subjects and units'], ['knows', 'settings-knows-h', 'What the app knows about you']]) {
    const f = folds[key];
    assert.equal(f.tagName, 'DETAILS');
    assert.ok(!f.open && !('open' in f.attributes), `${key} starts closed`);
    const [summary, body] = f.children;
    assert.equal(summary.tagName, 'SUMMARY');
    assert.deepEqual([summary.children[0].tagName, summary.children[0].attributes.id, summary.children[0].textContent], ['H2', id, heading]);
    assert.equal(body, key === 'units' ? units : page[key], 'the section itself, which keeps redrawing');
  }
  assert.equal(page.access.all((c) => c.tagName === 'H2').length, 0, 'no second heading inside');
  const app = readFileSync(new URL('../web/chat-app.js', import.meta.url), 'utf8');
  assert.match(app, /col\.append\(folds\.access, folds\.present, folds\.units, folds\.week, folds\.knows\)/);
  // WP-168: When you study is its own fold when given
  const week = new El('section');
  const withWeek = settingsFolds(doc, page, units, 'Your subjects and units', week, 'When you study');
  assert.equal(withWeek.week.children[1], week);
  assert.equal(withWeek.week.children[0].children[0].attributes.id, 'settings-week-h');
  assert.match(app, /chooseUnits: \(\) => \{ folds\.units\.open = true;/, 'Choose my options opens the units section');
});

test('the headings agree with a plural parent label', () => {
  assert.equal(SETTINGS_TEXT.alertsHeading({ parent: 'Sam and Alex' }), 'When Sam and Alex are told');
  assert.equal(SETTINGS_TEXT.seesHeading({ parent: 'Sam and Alex' }), 'What Sam and Alex see');
  assert.equal(SETTINGS_TEXT.alertsHeading({ parent: 'a parent' }), 'When a parent is told');
  assert.equal(SETTINGS_TEXT.seesHeading({ parent: 'Alex' }), 'What Alex sees');
});
