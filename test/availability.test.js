// WP-168 (A-044 §9–§11): his availability.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi, PICTURE_BODY_LIMIT } from '../server/api.js';
import { AVAILABILITY_FILE, parseWeek, AVAILABILITY_MESSAGES, updateAvailability, getAvailability, availabilityView } from '../server/domain/availability.js';
import { freeParts, dayOf, weekOf, busyOn, AVAILABILITY_DEFAULTS } from '../web/shared/availability.js';

const MODELS = { conversation: 'conv-model', light: 'light-model', review: 'review-model', checker: 'checker-model' };
const WEEK = {
  busy: [
    { day: 'mon', start: '08:40', end: '15:20', label: 'School', kind: 'school' },
    { day: 'tue', start: '16:00', end: '18:00', label: 'Football training', kind: 'activity' },
    { day: 'tue', start: '25:00', end: '26:00', label: 'Broken', kind: 'activity' },
  ],
  unclear: 'I guessed football ends at 6pm.',
  wellbeingLevel: 0,
};
const PIC = Buffer.from('fake jpeg bytes').toString('base64');

async function setup({ reply = () => JSON.stringify(WEEK) } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp168-'));
  const store = {
    dir, events: [], status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
  };
  const calls = [];
  const ai = createMockAi({ replies: { [MODELS.conversation]: (req) => { calls.push(req); return reply(calls.length, req); } } });
  const alerts = [];
  const call = (method, url, body) => handleApi({
    wellbeing: { alert: (level) => alerts.push(level) },
    match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => null,
    getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} },
  });
  return { store, call, calls, alerts, done: () => rm(dir, { recursive: true, force: true }) };
}

test('before he sets it, the defaults show and set is false', async () => {
  const s = await setup();
  try {
    const r = await s.call('GET', '/api/availability');
    assert.equal(r.status, 200);
    assert.equal(r.body.availability.set, false);
    assert.deepEqual(r.body.availability.study, AVAILABILITY_DEFAULTS.study);
    assert.equal(r.body.availability.length, 30);
  } finally { await s.done(); }
});

test('saving: busy times sorted with ids, study parts, length, blocked dates; the event has counts only', async () => {
  const s = await setup();
  try {
    const r = await s.call('PATCH', '/api/availability', {
      busy: [
        { day: 'tue', start: '16:00', end: '18:00', label: 'Football training', kind: 'activity' },
        { day: 'mon', start: '08:40', end: '15:20', label: 'School', kind: 'school' },
      ],
      study: { mon: ['evening', 'afternoon'], sat: ['evening', 'morning'] },
      length: 45, perDay: 1,
      blocked: [{ date: '2026-12-25', label: 'Christmas' }, { date: '2026-12-24' }],
    });
    assert.equal(r.status, 200);
    const a = r.body.availability;
    assert.equal(a.set, true);
    assert.deepEqual(a.busy.map((b) => [b.id, b.day, b.label]), [['b1', 'mon', 'School'], ['b2', 'tue', 'Football training']]);
    // weekdays keep only their evening (owner, 22 Dec)
    assert.deepEqual(a.study.mon, ['evening']);
    assert.deepEqual(a.study.sat, ['morning', 'evening']);
    assert.deepEqual(a.study.tue, []);
    assert.deepEqual([a.length, a.perDay], [45, 1]);
    assert.deepEqual(a.blocked.map((b) => b.date), ['2026-12-24', '2026-12-25']);
    const saved = await s.store.read(AVAILABILITY_FILE);
    for (const k of ['id', 'createdAt', 'updatedAt', 'createdBy', 'schemaVersion']) assert.ok(saved[k], k);
    const e = s.store.events.at(-1);
    assert.equal(e.type, 'availability.updated');
    assert.doesNotMatch(JSON.stringify(e), /Football|Christmas/);
    // a later change keeps the rest
    const again = await s.call('PATCH', '/api/availability', { perDay: 3 });
    assert.equal(again.body.availability.length, 45);
    assert.equal(again.body.availability.busy.length, 2);
  } finally { await s.done(); }
});

test('bad availability is refused without echoing his words', async () => {
  const s = await setup();
  try {
    for (const body of [
      { busy: [{ day: 'mon', start: '15:00', end: '09:00', label: 'Backwards', kind: 'school' }] },
      { busy: [{ day: 'funday', start: '09:00', end: '10:00', label: 'x' }] },
      { busy: [{ day: 'mon', start: '09:00', end: '10:00' }] },
      { length: 25 }, { perDay: 9 }, { study: { mon: ['night'] } }, { blocked: [{ date: '2026-02-30' }] }, { colour: 'red' },
    ]) {
      const r = await s.call('PATCH', '/api/availability', body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.doesNotMatch(r.body.error, /Backwards/);
    }
  } finally { await s.done(); }
});

test('Read my week: pictures and his words go to the tutor; a proposal comes back and nothing is saved', async () => {
  const s = await setup();
  try {
    const r = await s.call('POST', '/api/availability/read', { images: [{ mimeType: 'image/jpeg', data: PIC }], text: 'Football Tuesday after school' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.proposal.busy.map((b) => b.label), ['School', 'Football training']);
    assert.equal(r.body.proposal.unclear, 'I guessed football ends at 6pm.');
    assert.equal(await s.store.read(AVAILABILITY_FILE), null);
    assert.equal(s.calls[0].attachments.length, 1);
    assert.equal(s.calls[0].attachments[0].type, 'blob');
    assert.match(s.calls[0].prompt, /<learner_message>Football Tuesday after school<\/learner_message>/);
    const e = s.store.events.find((x) => x.type === 'availability.read');
    assert.deepEqual(e.payload, { pictures: 1, wrote: true, found: 2 });
  } finally { await s.done(); }
});

test('Read my week: needs something; checks pictures; says when nothing was found', async () => {
  const s = await setup({ reply: () => JSON.stringify({ busy: [], unclear: null, wellbeingLevel: 0 }) });
  try {
    assert.equal((await s.call('POST', '/api/availability/read', {})).status, 400);
    assert.equal((await s.call('POST', '/api/availability/read', { images: [{ mimeType: 'image/gif', data: PIC }] })).status, 400);
    assert.equal((await s.call('POST', '/api/availability/read', { images: [1, 2, 3, 4].map(() => ({ mimeType: 'image/png', data: PIC })) })).status, 400);
    const r = await s.call('POST', '/api/availability/read', { text: 'Nothing much' });
    assert.equal(r.status, 422);
    assert.equal(r.body.error, AVAILABILITY_MESSAGES.nothingFound);
  } finally { await s.done(); }
});

test('Read my week: a disclosure in his words is never kept and alerts as a chat message would', async () => {
  const s = await setup({ reply: () => JSON.stringify({ ...WEEK, wellbeingLevel: 3 }) });
  try {
    const r = await s.call('POST', '/api/availability/read', { text: 'I am busy every day' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { disclosure: { wellbeingLevel: 3 } });
    assert.deepEqual(s.alerts, [3]);
    assert.ok(!s.store.events.some((e) => e.type === 'availability.read'));
  } finally { await s.done(); }
});

test('the read route takes a larger body than other routes', () => {
  assert.equal(matchApiRoute('POST', '/api/availability/read').route.bodyLimit, PICTURE_BODY_LIMIT);
  assert.equal(matchApiRoute('PATCH', '/api/availability').route.bodyLimit, null);
});

test('parseWeek drops bad entries and keeps good ones', () => {
  const p = parseWeek(JSON.stringify(WEEK));
  assert.equal(p.busy.length, 2);
  assert.equal(parseWeek('not json'), null);
});

test('freeParts: chosen parts with room once busy times are taken out; weekdays have only their evening', () => {
  const a = {
    busy: [{ day: 'mon', start: '17:00', end: '22:00' }, { day: 'sat', start: '13:00', end: '15:20' }, { day: 'tue', start: '16:00', end: '18:00' }],
    study: { mon: ['afternoon', 'evening'], tue: ['morning', 'evening'], sat: ['afternoon', 'evening'] },
    blocked: [{ date: '2026-12-29' }],
  };
  assert.equal(dayOf('2026-12-21'), 'mon');
  assert.deepEqual(freeParts(a, '2026-12-21', 30), [{ part: 'evening', gap: 30 }]);
  assert.deepEqual(freeParts(a, '2026-12-21', 45), []);
  assert.deepEqual(freeParts(a, '2026-12-26', 30), [{ part: 'afternoon', gap: 100 }, { part: 'evening', gap: 180 }]);
  // a blocked Tuesday has none; an ordinary Tuesday has its evening
  assert.deepEqual(freeParts(a, '2026-12-29', 30), []);
  assert.deepEqual(freeParts(a, '2026-12-22', 30), [{ part: 'evening', gap: 180 }]);
  // today, once some of it has gone; and every part of the day for a session he moves himself
  assert.deepEqual(freeParts(a, '2026-12-22', 30, { after: 22 * 60 + 10 }), []);
  assert.deepEqual(freeParts(a, '2026-12-26', 30, { anyPart: true }).map((p) => p.part), ['morning', 'afternoon', 'evening']);
  assert.deepEqual(freeParts(a, 'not a date'), []);
});

test('session lengths saved before 22 Dec map to the nearest one offered now', () => {
  assert.deepEqual([15, 25, 45, 7].map((length) => availabilityView({ length }).length), [20, 30, 45, 30]);
});

test('Week A and B (owner, 18 Dec): busy times by week; this week set with one tap; holidays pause the swap', async () => {
  const s = await setup();
  try {
    const r = await s.call('PATCH', '/api/availability', {
      busy: [
        { day: 'mon', start: '08:45', end: '10:05', label: 'Geography', kind: 'school', weeks: 'A' },
        { day: 'mon', start: '08:45', end: '10:05', label: 'Drama', kind: 'school', weeks: 'B' },
        { day: 'mon', start: '12:05', end: '12:50', label: 'Lunch', kind: 'school' },
      ],
      holidays: [{ start: '2027-02-15', end: '2027-02-19', label: 'February half term' }],
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.availability.twoWeeks, true);
    assert.equal(r.body.availability.busy[2].weeks, 'both');
    assert.equal(r.body.availability.holidays[0].label, 'February half term');
  } finally { await s.done(); }
});

test('weekOf and busyOn: swap each Monday, pause over a whole holiday week, school drops out in holidays', () => {
  const a = {
    cycle: { anchor: '2027-01-04', week: 'A' },
    holidays: [{ start: '2027-02-15', end: '2027-02-19' }],
    busy: [
      { day: 'mon', start: '08:45', end: '10:05', label: 'Geography', kind: 'school', weeks: 'A' },
      { day: 'mon', start: '08:45', end: '10:05', label: 'Drama', kind: 'school', weeks: 'B' },
      { day: 'mon', start: '17:00', end: '18:00', label: 'Football', kind: 'activity', weeks: 'both' },
    ],
    study: { mon: ['morning'] },
  };
  assert.equal(weekOf(a, '2027-01-06'), 'A');
  assert.equal(weekOf(a, '2027-01-11'), 'B');
  assert.equal(weekOf(a, '2027-02-08'), 'B'); // 5 weeks on
  // half term (15–19 Feb) doesn't count: the week after carries on from the week before
  assert.equal(weekOf(a, '2027-02-22'), 'A');
  assert.equal(weekOf(a, '2026-12-28'), 'B'); // a week before
  assert.equal(weekOf({ ...a, cycle: null }, '2027-01-06'), null);
  assert.deepEqual(busyOn(a, '2027-01-04').map((b) => b.label), ['Geography', 'Football']);
  assert.deepEqual(busyOn(a, '2027-01-11').map((b) => b.label), ['Drama', 'Football']);
  // in a holiday, school times drop out and the rest stay
  assert.deepEqual(busyOn(a, '2027-02-15').map((b) => b.label), ['Football']);
  // not set: both weeks count, the safe way round
  assert.equal(busyOn({ ...a, cycle: null }, '2027-01-04').length, 3);
  // a weekday morning is never offered, even with a free period (owner, 22 Dec)
  assert.deepEqual(freeParts(a, '2027-01-04', 30), []);
});

test('thisWeek starts the count from this Monday; bad holidays are refused', async () => {
  const s = await setup();
  try {
    const call = (body) => handleApi({
      match: matchApiRoute('PATCH', '/api/availability'), pass: { role: 'learner' }, store: s.store, body, getCurriculum: () => null,
      getAi: () => null, settings: {}, log: { log() {}, error() {}, warn() {} },
    });
    const r = await updateAvailability(s.store, { thisWeek: 'B' }, { now: new Date('2027-01-06T12:00:00Z') });
    assert.deepEqual(r.cycle, { anchor: '2027-01-04', week: 'B' });
    const later = await getAvailability(s.store, { now: new Date('2027-01-12T09:00:00Z') });
    assert.deepEqual([later.weekNow, later.weekNext], ['A', 'B']);
    for (const holidays of [[{ start: '2027-02-19', end: '2027-02-15' }], [{ start: '2027-01-01', end: '2027-12-31' }], [{ start: '2027-02-15' }]]) {
      assert.equal((await call({ holidays })).status, 400);
    }
    assert.equal((await call({ thisWeek: 'C' })).status, 400);
  } finally { await s.done(); }
});
