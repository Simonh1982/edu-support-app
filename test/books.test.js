// His own books as first sources (owner, 1 Dec 2026): the private profile/books.json maps each chapter
// or section to a curriculum unit and enquiry question; the tutor is told the ones covering the chat's
// topics, by page, and recommends them before web sources. Invented books only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeEvent } from '../server/storage/records.js';
import { createMockAi } from '../server/ai/mock.js';
import { matchApiRoute, handleApi } from '../server/api.js';
import { loadBooks, bookSectionsFor, booksInstruction } from '../server/domain/books.js';

const MODELS = Object.freeze({ conversation: 'mock-conversation', review: 'mock-review', light: 'mock-light', spelling: 'mock-spelling', checker: 'mock-checker', judge: 'mock-judge' });
const BOOKS = { books: [
  { id: 'demo-text', qualificationId: 'demo-geo', shortName: 'your invented textbook', sections: [
    { unitId: 'u-coast', topicIds: ['demo-eq1'], label: 'Chapter 8: Invented coastal processes', page: 129 },
    { unitId: 'u-coast', topicIds: ['demo-eq2'], label: 'Chapter 10: Invented coastal risks', page: 155 },
  ] },
  { id: 'demo-notes', qualificationId: 'demo-geo', shortName: 'your invented revision notes', url: 'https://example.org/quizzes', urlNote: 'quick quizzes', sections: [
    { unitId: 'u-coast', topicIds: ['demo-eq2'], label: 'Invented coastal risks', page: 54 },
  ] },
  { id: 'other', qualificationId: 'demo-drama', shortName: 'a drama book', sections: [{ unitId: 'u-x', topicIds: [], label: 'x', page: 1 }] },
  { id: 'broken' },
] };
const curriculum = {
  qualifications: new Map([['demo-geo', { id: 'demo-geo', title: 'Invented Geography', units: [], aos: [], commandWords: [] }]]),
  topics: new Map([
    ['demo-eq2', { id: 'demo-eq2', qualId: 'demo-geo', unitId: 'u-coast', title: 'Invented risks question', record: {} }],
    ['demo-risk-1', { id: 'demo-risk-1', qualId: 'demo-geo', unitId: 'u-coast', title: 'Invented risk key idea', record: { parentId: 'demo-eq2' } }],
    ['demo-unit-only', { id: 'demo-unit-only', qualId: 'demo-geo', unitId: 'u-coast', title: 'Invented other key idea', record: {} }],
  ]),
};

test('books: checked on load; a topic gets the sections for its enquiry question, else its whole unit; the instruction lists them by page', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'books-'));
  try {
    assert.deepEqual(await loadBooks({ storageDir: dir }), [], 'no file: no books');
    await mkdir(path.join(dir, 'profile'), { recursive: true });
    await writeFile(path.join(dir, 'profile', 'books.json'), JSON.stringify(BOOKS));
    const books = await loadBooks({ storageDir: dir });
    assert.deepEqual(books.map((b) => b.id), ['demo-text', 'demo-notes', 'other'], 'a book with no sections is left out');
    const exact = bookSectionsFor(books, curriculum, ['demo-risk-1']);
    assert.deepEqual(exact.map((s) => [s.book.id, s.label, s.page]), [['demo-text', 'Chapter 10: Invented coastal risks', 155], ['demo-notes', 'Invented coastal risks', 54]]);
    assert.equal(bookSectionsFor(books, curriculum, ['demo-unit-only']).length, 3, 'no enquiry question named: the whole unit');
    const text = booksInstruction(exact);
    assert.match(text, /recommend the\nright one of these first, by chapter or section and page/);
    assert.match(text, /- your invented textbook: Chapter 10: Invented coastal risks \(page 155\)\n- your invented revision notes: Invented coastal risks \(page 54\)\n- your invented revision notes, online: https:\/\/example\.org\/quizzes \(quick quizzes\)/);
    assert.equal(booksInstruction([]), '');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the tutor gets his books on research, learn and plan chats for the topic, never on review', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'books-'));
  const prompts = [];
  try {
    await mkdir(path.join(dir, 'profile'), { recursive: true });
    await writeFile(path.join(dir, 'profile', 'books.json'), JSON.stringify(BOOKS));
    const store = {
      dir, events: [], status: () => ({ ready: true }),
      async put(rel, record) { await mkdir(path.dirname(path.join(dir, rel)), { recursive: true }); await writeFile(path.join(dir, rel), JSON.stringify(record)); return record; },
      async read(rel) { try { return JSON.parse(await readFile(path.join(dir, rel), 'utf8')); } catch { return null; } },
      async logEvent(type, options = {}) { const e = makeEvent(type, options); store.events.push(e); return e; },
    };
    const ai = createMockAi({ replies: {
      [MODELS.conversation]: ({ prompt }) => { prompts.push(prompt); return JSON.stringify({ reply: 'Invented reply.', replyType: 'other', taskSpecific: false, sources: [], wellbeingLevel: 0 }); },
      [MODELS.light]: () => 'not a layout', [MODELS.checker]: () => JSON.stringify({ leak: false, reason: 'fine' }),
    } });
    const call = (method, url, body) => handleApi({ match: matchApiRoute(method, url), pass: { role: 'learner' }, store, body, getCurriculum: () => curriculum, getAi: () => ({ ai, models: MODELS }), settings: {}, log: { log() {}, error() {}, warn() {} } });
    for (const route of ['learn', 'research', 'review']) {
      const conv = (await call('POST', '/api/conversations', { route, topicId: 'demo-risk-1' })).body.conversation;
      await call('POST', `/api/conversations/${conv.id}/messages`, { text: 'Where can I read about coastal risks?' });
      assert.equal(prompts.at(-1).includes('your invented textbook: Chapter 10: Invented coastal risks (page 155)'), route !== 'review', route);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
