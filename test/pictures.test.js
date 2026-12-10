// WP-153j (A-038): the checked picture library: loading, look-up, the tutor's choice, records and the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  checkPicture, checkCredit, loadPictures, findPictures, resolvePictures, storedPicture, storedPictures, pictureFile,
  clearPictureCache, PICTURE_LIMITS,
} from '../server/domain/pictures.js';
import { findPicturesTool, createReadTools, FIND_PICTURES, FIND_PICTURES_LIMIT, FIND_PICTURES_STOP } from '../server/ai/read-tools.js';
import { liveCheck } from '../server/ai/check.js';
import { REPLY_CONTRACT } from '../server/ai/prompt.js';
import { turnFromReply, turnsFromServer } from '../web/shared/conversation.js';
import { createChatPictures, creditParts, PICTURE_TEXT } from '../web/chat-pictures.js';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { aiTurnPath } from '../server/domain/work.js';

const DOOR = {
  id: 'durdle-door-arch', title: 'Durdle Door: a natural arch', place: 'Durdle Door, Dorset',
  keywords: ['arch', 'limestone', 'erosion'], topicIds: ['demo-geo-1a'], file: 'durdle-door-arch.jpg',
  credit: { author: 'A Photographer', site: 'Geograph', url: 'https://www.geograph.org.uk/photo/1', licence: 'CC BY-SA 2.0' },
  checkedAt: '2026-12-10',
};
const SPIT = {
  id: 'spurn-from-the-air', title: 'Spurn: the spit from the air', place: 'Spurn, East Yorkshire',
  keywords: ['spit', 'deposition', 'longshore drift'], topicIds: [], file: 'spurn-from-the-air.jpg',
  credit: { author: 'Another Photographer', site: 'Flickr', url: 'https://www.flickr.com/photos/1', licence: 'CC BY-ND 2.0' },
  checkedAt: '2026-12-10',
};
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const curriculum = {
  qualifications: new Map([['demo-geo', { id: 'demo-geo', title: 'Invented Geography', awardingBody: null, specificationCode: null, units: [], aos: [], commandWords: [] }]]),
  topics: new Map([['demo-geo-1a', { id: 'demo-geo-1a', qualId: 'demo-geo', unitId: null, title: 'Invented coasts topic', record: { id: 'demo-geo-1a', title: 'Invented coasts topic' } }]]),
};
const silent = { log() {}, error() {}, warn() {} };

async function libraryDir(files) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wp153j-'));
  const pics = path.join(dir, 'curriculum', 'demo-geo', 'pictures');
  await mkdir(pics, { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    await writeFile(path.join(pics, name), Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
  }
  return dir;
}

test('checkCredit and checkPicture: a known licence, a site and an https source; ND licences are marked', () => {
  assert.deepEqual(checkCredit(DOOR.credit), {
    author: 'A Photographer', site: 'Geograph', url: 'https://www.geograph.org.uk/photo/1', licence: 'CC BY-SA 2.0',
    licenceUrl: 'https://creativecommons.org/licenses/by-sa/2.0/', noChanges: false,
  });
  assert.equal(checkCredit(SPIT.credit).noChanges, true);
  // a photographer may be unnamed (a public-domain photo); the licence and source may not
  assert.equal(checkCredit({ site: 'PickPik', url: 'https://www.pickpik.com/x', licence: 'Public domain' }).author, null);
  assert.equal(checkCredit({ ...DOOR.credit, licence: 'All rights reserved' }), null);
  assert.equal(checkCredit({ ...DOOR.credit, url: 'http://www.geograph.org.uk/photo/1' }), null);
  assert.ok(checkPicture(DOOR, { curriculum }).picture);
  assert.match(checkPicture({ ...DOOR, file: 'other.jpg' }).problem, /file must be/);
  assert.match(checkPicture({ ...DOOR, file: 'durdle-door-arch.gif' }).problem, /file must be/);
  assert.match(checkPicture({ ...DOOR, checkedAt: 'soon' }).problem, /checkedAt/);
  assert.match(checkPicture({ ...DOOR, topicIds: ['nope-1'] }, { curriculum }).problem, /unknown topic nope-1/);
  assert.match(checkPicture({ ...DOOR, id: 'X' }).problem, /bad id/);
});

test('loadPictures: checked pairs only; a missing or oversized image and each other problem is named', async () => {
  const dir = await libraryDir({
    'durdle-door-arch.json': DOOR, 'durdle-door-arch.jpg': JPEG,
    'spurn-from-the-air.json': SPIT, // no image
    'broken.json': '{nope',
    'mismatch.json': { ...DOOR, id: 'mismatch-id', file: 'mismatch-id.jpg' },
  });
  const { byId, problems } = await loadPictures({ storageDir: dir, curriculum });
  assert.deepEqual([...byId.keys()], ['durdle-door-arch']);
  assert.equal(byId.get('durdle-door-arch').type, 'image/jpeg');
  assert.ok(problems.some((p) => /spurn-from-the-air\.json: image file missing/.test(p)));
  assert.ok(problems.some((p) => /broken\.json: not readable JSON/.test(p)));
  assert.ok(problems.some((p) => /mismatch\.json: id doesn't match/.test(p)));
  const big = await loadPictures({ storageDir: dir, info: async () => ({ isFile: () => true, size: PICTURE_LIMITS.bytes + 1 }) });
  assert.ok(big.problems.some((p) => /larger than 1\.5 MB/.test(p)));
  await rm(dir, { recursive: true, force: true });
});

test('findPictures and find_pictures: search by words, list by topic, one by id; the tool stops after its limit', async () => {
  const byId = new Map([[DOOR.id, checkPicture(DOOR).picture], [SPIT.id, checkPicture(SPIT).picture]]);
  assert.deepEqual(findPictures(byId, { query: 'arches in Dorset' }).pictures.map((p) => p.id), ['durdle-door-arch']);
  assert.deepEqual(findPictures(byId, { query: 'spits' }).pictures.map((p) => p.id), ['spurn-from-the-air']);
  assert.deepEqual(findPictures(byId, {}, { topicIds: ['demo-geo-1a'] }).pictures.map((p) => p.id), ['durdle-door-arch']);
  assert.equal(findPictures(byId, {}).pictures.length, 2);
  assert.match(findPictures(byId, { query: 'volcano' }).note, /No checked picture matches/);
  assert.equal(findPictures(byId, { id: 'spurn-from-the-air' }).place, 'Spurn, East Yorkshire');
  assert.match(findPictures(byId, { id: 'nope-nope' }).error, /No picture/);
  // the caption and place only: never the file's place
  assert.equal(JSON.stringify(findPictures(byId, {})).includes('.jpg'), false);
  const tool = findPicturesTool({ getPictures: async () => byId });
  assert.equal(tool.name, FIND_PICTURES);
  for (let i = 0; i < FIND_PICTURES_LIMIT; i += 1) assert.ok((await tool.handler({ query: 'arch' })).pictures);
  assert.equal((await tool.handler({ query: 'arch' })).error, FIND_PICTURES_STOP);
  assert.equal(tool.describe({ query: 'Durdle Door' }, { pictures: [1] }), 'query 2 words: 1 found');
  assert.ok(createReadTools({ getCurriculum: () => null, getStorageDir: () => null, getPictures: async () => byId }).some((t) => t.name === FIND_PICTURES));
  assert.equal(createReadTools({ getCurriculum: () => null, getStorageDir: () => null }).some((t) => t.name === FIND_PICTURES), false);
  assert.match(REPLY_CONTRACT, /"pictures": \[\]/);
});

test('resolvePictures: library pictures only, at most two, no repeats; records are checked again', () => {
  const byId = new Map([[DOOR.id, checkPicture(DOOR).picture], [SPIT.id, checkPicture(SPIT).picture]]);
  const { pictures, dropped } = resolvePictures([{ pictureId: DOOR.id }, { pictureId: DOOR.id }, { pictureId: 'made-up-photo' }, SPIT.id, { pictureId: DOOR.id }], byId);
  assert.deepEqual(pictures.map((p) => p.id), ['durdle-door-arch', 'spurn-from-the-air']);
  assert.equal(dropped, 3);
  // the library's caption and credit, never the tutor's
  assert.deepEqual(resolvePictures([{ pictureId: DOOR.id, title: 'Tutor caption' }], byId).pictures[0].title, DOOR.title);
  assert.deepEqual(Object.keys(pictures[0]), ['id', 'title', 'credit']);
  assert.equal(storedPicture({ ...pictures[0], credit: { ...pictures[0].credit, licence: 'Unknown' } }), null);
  assert.equal(storedPicture({ ...pictures[0], id: '../x' }), null);
  assert.equal(storedPictures([...pictures, pictures[0]]).length, 2);
});

test('liveCheck keeps the pictures with the shown reply; the fixed fallback has none', async () => {
  const answer = { reply: 'Look at the arch.', pictures: [{ id: 'durdle-door-arch' }], ms: 1 };
  const passed = await liveCheck({ answer, route: 'learn', check: async () => ({ leak: false }), regenerate: async () => null, log: silent });
  assert.equal(passed.answer.pictures.length, 1);
  const failed = await liveCheck({ answer, route: 'learn', check: async () => ({ leak: true }), regenerate: async () => null, log: silent });
  assert.deepEqual(failed.answer.pictures, []);
});

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });

async function setup({ pictures, level = 0 }) {
  const dir = await libraryDir({ 'durdle-door-arch.json': DOOR, 'durdle-door-arch.jpg': JPEG });
  clearPictureCache();
  const store = {
    dir, events: [],
    status: () => ({ ready: true }),
    async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
    async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
    async logEvent(type, options = {}) { const e = makeEvent(type, options); this.events.push(e); return e; },
  };
  const tutorCalls = [];
  const ai = createMockAi({
    replies: {
      [MODELS.conversation]: ({ prompt, toolResults }) => {
        tutorCalls.push({ prompt, toolResults });
        return JSON.stringify({ reply: 'Notice the arch. What shaped it?', replyType: 'explanation', taskSpecific: false, wellbeingLevel: level, sources: [], graphs: [], pictures });
      },
      [MODELS.checker]: () => JSON.stringify({ leak: false, reason: 'invented' }),
    },
    toolCalls: { [MODELS.conversation]: [{ name: 'find_pictures', args: { query: 'Durdle Door' } }] },
  });
  const call = async (method, url, body, role = 'learner') => handleApi({
    match: matchApiRoute(method, url), pass: { role }, store, body, getCurriculum: () => curriculum,
    getAi: () => ({ ai, models: MODELS }), aiCeiling: null, settings: {}, log: silent,
  });
  return { store, call, tutorCalls };
}

test('a learn chat: a library picture is shown with its credit, saved with the turn and named to the tutor next time', async () => {
  const { store, call, tutorCalls } = await setup({ pictures: [{ pictureId: DOOR.id }, { pictureId: 'invented-photo' }] });
  const c = (await call('POST', '/api/conversations', { route: 'learn', topicId: 'demo-geo-1a' })).body.conversation;
  const r = await call('POST', `/api/conversations/${c.id}/messages`, { text: 'What does Durdle Door look like?' });
  assert.equal(r.status, 201);
  assert.match(tutorCalls[0].toolResults[0].text, /durdle-door-arch/);
  assert.deepEqual(r.body.turn.pictures.map((p) => [p.id, p.title, p.credit.licence]), [[DOOR.id, DOOR.title, 'CC BY-SA 2.0']]);
  assert.equal((await store.read(aiTurnPath(r.body.turn.id))).pictures.length, 1);
  assert.equal(turnFromReply(r.body.turn).pictures[0].id, DOOR.id);
  const opened = (await call('GET', `/api/conversations/${c.id}`)).body.conversation;
  assert.equal(turnsFromServer(opened)[0].pictures[0].credit.site, 'Geograph');
  await call('POST', `/api/conversations/${c.id}/messages`, { text: 'And how did it form?' });
  assert.match(tutorCalls[1].prompt, /\[Pictures shown: Durdle Door: a natural arch\]/);
  // the image itself: learner only, base64 JSON; unknown ids are not found
  const img = await call('GET', `/api/pictures/${DOOR.id}`);
  assert.deepEqual(img.body, { type: 'image/jpeg', data: JPEG.toString('base64') });
  assert.equal((await call('GET', '/api/pictures/invented-photo')).status, 404);
  assert.equal((await call('GET', `/api/pictures/${DOOR.id}`, undefined, 'parent')).status, 403);
  await rm(store.dir, { recursive: true, force: true });
});

test('a level 2 message: no pictures are kept or shown', async () => {
  const { store, call } = await setup({ pictures: [{ pictureId: DOOR.id }], level: 2 });
  const c = (await call('POST', '/api/conversations', { route: 'learn', topicId: 'demo-geo-1a' })).body.conversation;
  const r = await call('POST', `/api/conversations/${c.id}/messages`, { text: 'invented upset message' });
  assert.deepEqual(r.body.turn.pictures, []);
  assert.equal((await store.read(aiTurnPath(r.body.turn.id))).pictures, undefined);
  await rm(store.dir, { recursive: true, force: true });
});

test('pictureFile: a file that has gone is not found', async () => {
  const dir = await libraryDir({ 'durdle-door-arch.json': DOOR, 'durdle-door-arch.jpg': JPEG });
  clearPictureCache();
  await assert.rejects(pictureFile({ dir }, DOOR.id, { curriculum, log: silent }, { read: async () => { throw new Error('gone'); } }), /Picture/);
  await rm(dir, { recursive: true, force: true });
  clearPictureCache();
});

// ---------- on the page ----------

class Node {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.text = ''; this.className = ''; this.handlers = {}; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  append(...nodes) { this.children.push(...nodes); }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  set textContent(v) { this.text = String(v); }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  all(tag) { return [...(this.tag === tag ? [this] : []), ...this.children.flatMap((c) => (c.all ? c.all(tag) : []))]; }
}
const doc = {
  body: new Node('body'),
  createElement: (t) => new Node(t),
  createTextNode: (t) => { const n = new Node('#text'); n.text = t; return n; },
};

test('the page: a figure with the photo, caption and linked credit; loading and failure are said', async () => {
  const credit = checkCredit(SPIT.credit);
  assert.deepEqual(creditParts(credit).map((p) => p.href ?? null), [null, 'https://www.flickr.com/photos/1', null, 'https://creativecommons.org/licenses/by-nd/2.0/']);
  assert.match(creditParts({ ...credit, author: null }).map((p) => p.text).join(''), /photographer not named, via Flickr, CC BY-ND 2.0/);
  let changes = 0;
  let fail = false;
  const api = { picture: async () => (fail ? { kind: 'error', status: 404 } : { kind: 'ok', body: { type: 'image/jpeg', data: 'AAAA' } }) };
  const pics = createChatPictures({ doc, api, onChange: () => { changes += 1; } });
  const turn = { pictures: [{ id: SPIT.id, title: SPIT.title, credit }] };
  assert.equal(pics.render({ pictures: [] }), null);
  let box = pics.render(turn);
  assert.match(box.textContent, new RegExp(PICTURE_TEXT.loading));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(changes, 1);
  box = pics.render(turn);
  const img = box.all('img')[0];
  assert.equal(img.attrs.src, 'data:image/jpeg;base64,AAAA');
  assert.equal(img.attrs.alt, SPIT.title);
  assert.equal(box.all('a').length, 2);
  assert.equal(box.all('a')[0].attrs.rel, 'noopener noreferrer');
  assert.ok(box.all('button')[0].attrs['aria-label'].startsWith('Enlarge'));
  fail = true;
  const other = createChatPictures({ doc, api, onChange: () => {} });
  other.render(turn);
  await new Promise((r) => setTimeout(r, 0));
  assert.match(other.render(turn).textContent, new RegExp(PICTURE_TEXT.failed));
});
