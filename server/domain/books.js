// His own books as first sources (owner's request, 1 Dec 2026). The private profile/books.json lists
// each book's chapters or sections with a page number and the curriculum unit and enquiry question it
// covers. When a chat's topics match, the tutor is told those chapters and pages and recommends them
// first, before web sources. Book details are private settings: they live only in the storage clone,
// are read at run time and are never logged.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const BOOKS_FILE = 'profile/books.json';
export const BOOK_ROUTES = Object.freeze(['research', 'learn', 'plan', 'revise']);
export const BOOK_LIMITS = Object.freeze({ books: 10, sections: 200, label: 120, lines: 8 });

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : null);

/** His books from private settings, checked: [{ id, qualificationId, shortName, title, url, sections }]. [] if none. */
export async function loadBooks({ storageDir, read = readFile } = {}) {
  if (!storageDir) return [];
  let raw;
  try {
    raw = JSON.parse(await read(path.join(storageDir, BOOKS_FILE), 'utf8'));
  } catch {
    return [];
  }
  const books = Array.isArray(raw?.books) ? raw.books : [];
  return books.slice(0, BOOK_LIMITS.books).map((b) => ({
    id: str(b?.id, 60),
    qualificationId: str(b?.qualificationId, 40),
    shortName: str(b?.shortName, 80) ?? str(b?.title, 80),
    title: str(b?.title, BOOK_LIMITS.label),
    url: typeof b?.url === 'string' && /^https:\/\/[^\s]+$/.test(b.url) ? b.url : null,
    urlNote: str(b?.urlNote, BOOK_LIMITS.label),
    sections: (Array.isArray(b?.sections) ? b.sections : []).slice(0, BOOK_LIMITS.sections).map((s) => ({
      unitId: str(s?.unitId, 40),
      topicIds: (Array.isArray(s?.topicIds) ? s.topicIds : []).map((t) => str(t, 80)).filter(Boolean),
      label: str(s?.label, BOOK_LIMITS.label),
      page: Number.isInteger(s?.page) && s.page > 0 ? s.page : null,
    })).filter((s) => s.label && s.unitId),
  })).filter((b) => b.id && b.shortName && b.sections.length);
}

/**
 * The sections of his books that cover these topics: those naming the topic or its enquiry question
 * first; if none, the topic's whole unit. Returns [{ book, label, page }].
 */
export function bookSectionsFor(books, curriculum, topicIds) {
  const out = [];
  const seen = new Set();
  for (const topicId of Array.isArray(topicIds) ? topicIds : []) {
    const topic = curriculum?.topics?.get?.(topicId);
    if (!topic) continue;
    const parent = typeof topic.record?.parentId === 'string' ? topic.record.parentId : null;
    for (const book of books) {
      if (book.qualificationId && book.qualificationId !== topic.qualId) continue;
      const exact = book.sections.filter((s) => s.topicIds.includes(topic.id) || (parent && s.topicIds.includes(parent)));
      const chosen = exact.length ? exact : book.sections.filter((s) => s.unitId === topic.unitId);
      for (const s of chosen) {
        const key = `${book.id}|${s.label}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ book, label: s.label, page: s.page });
      }
    }
  }
  return out.slice(0, BOOK_LIMITS.lines);
}

/** The instruction listing his own books for this chat, or '' when none cover it. */
export function booksInstruction(sections) {
  if (!sections.length) return '';
  const lines = sections.map((s) => `- ${s.book.shortName}: ${s.label}${s.page ? ` (page ${s.page})` : ''}`);
  const web = [...new Map(sections.filter((s) => s.book.url).map((s) => [s.book.url, s.book])).values()]
    .map((b) => `- ${b.shortName}, online: ${b.url}${b.urlNote ? ` (${b.urlNote})` : ''}`);
  return [
    'The student owns these books, and they cover this topic. Whenever you point them to sources or reading, recommend the',
    'right one of these first, by chapter or section and page (they are on the student\'s shelf, so no link), then any web sources:',
    ...lines,
    ...web,
  ].join('\n');
}
