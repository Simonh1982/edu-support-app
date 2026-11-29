// Server-side text extraction for Word and PDF uploads (build spec §44; blueprint §10.4, §16).
// Word: mammoth (raw text only). PDF: Mozilla's pdf.js, legacy build for Node. Both are imported
// dynamically, so the server still starts if either is missing. Nothing here logs or returns content
// except the extracted text itself, which callers must treat as learner data.
import { createRequire } from 'node:module';
import path from 'node:path';
import { INBOX_MAX_BYTES } from './storage/inbox.js';
import { openZip } from './zip.js';

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const PDF_TYPE = 'application/pdf';
// WP-117a: PowerPoint slides, read with server/zip.js (slide text and speaker notes)
export const PPTX_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const DOCUMENT_TYPES = Object.freeze([DOCX_TYPE, PDF_TYPE, PPTX_TYPE]);

// Same ceiling as the inbox, so anything the Worker accepts can be read.
export const MAX_DOCUMENT_BYTES = INBOX_MAX_BYTES;
// A long PDF is read up to this many pages and marked truncated. A-011 (WP-114g): long documents
// attached to a source, such as a journal article, so at least 100 pages and a longer reading time.
export const MAX_PAGES = 100;
export const MAX_TEXT_CHARS = 300_000;
export const EXTRACT_TIMEOUT_MS = 60_000;
// A-003: a PDF counts as a scan when it has almost no text. Measured as non-space characters per page
// read, so a scan with a printed page number or footer still counts as a scan.
export const SCANNED_CHARS_PER_PAGE = 40;
// Pages below this in an otherwise readable PDF are reported, so WP-107 can flag them as uncertain.
export const LOW_TEXT_PAGE_CHARS = 10;

export const EXTRACT_REASONS = Object.freeze([
  'unsupported-type', 'too-large', 'empty', 'not-installed', 'unreadable', 'password', 'timeout',
]);

const MAMMOTH_PACKAGE = 'mammoth';
const PDFJS_PACKAGE = 'pdfjs-dist';
// VERIFY: the legacy build's entry point in the installed pdfjs-dist is legacy/build/pdf.mjs.
const PDFJS_ENTRY = 'pdfjs-dist/legacy/build/pdf.mjs';

/** Removes control characters (keeping tabs and line breaks), tidies spaces and blank lines. */
export function cleanText(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Non-space characters, used for the scan check. */
export function textChars(text) {
  return typeof text === 'string' ? text.replace(/\s+/g, '').length : 0;
}

/** Joins pdf.js text items into lines. Items without `str` are layout markers and are skipped. */
export function joinTextItems(items) {
  let out = '';
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item.str !== 'string') continue;
    if (out && !out.endsWith('\n') && !out.endsWith(' ') && item.str && !item.str.startsWith(' ')) out += ' ';
    out += item.str;
    if (item.hasEOL) out += '\n';
  }
  return out;
}

/** A-003 decision from per-page character counts. */
export function judgePages(pageChars) {
  const counts = Array.isArray(pageChars) ? pageChars : [];
  const total = counts.reduce((sum, n) => sum + n, 0);
  const average = counts.length ? total / counts.length : 0;
  const scanned = average < SCANNED_CHARS_PER_PAGE;
  const lowTextPages = scanned ? [] : counts.flatMap((n, i) => (n < LOW_TEXT_PAGE_CHARS ? [i + 1] : []));
  return { scanned, lowTextPages, totalChars: total };
}

// Reasons come from error names only, never messages, which can quote the document.
function reasonFor(err) {
  if (err?.reason && EXTRACT_REASONS.includes(err.reason)) return err.reason;
  if (err?.name === 'PasswordException') return 'password';
  return 'unreadable';
}

function fail(kind, reason, ms = 0) {
  return { ok: false, kind, reason, ms };
}

function capText(text) {
  if (text.length <= MAX_TEXT_CHARS) return { text, cut: false };
  return { text: text.slice(0, MAX_TEXT_CHARS), cut: true };
}

/** Rejects after `ms`, calling onTimeout first so the work can be cancelled. */
function withTimeout(promise, ms, onTimeout) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try {
        onTimeout?.();
      } catch {
        // cancelling is best effort
      }
      reject(Object.assign(new Error('timed out'), { reason: 'timeout' }));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// ---- library adapters (the only code that touches mammoth or pdf.js) ----

/** Loads mammoth. Returns { lib } or { error }. */
export async function loadMammoth(importer = (name) => import(name)) {
  try {
    const mod = await importer(MAMMOTH_PACKAGE);
    // VERIFY: mammoth 1.13.0 is CommonJS, so its functions arrive on the default export.
    const lib = mod?.extractRawText ? mod : mod?.default;
    if (typeof lib?.extractRawText !== 'function') return { error: 'mammoth has no extractRawText' };
    return { lib };
  } catch (err) {
    return { error: `${MAMMOTH_PACKAGE} not available (${err?.code ?? err?.name ?? 'error'})` };
  }
}

/** Loads pdf.js and finds its font folders. Returns { lib, fontDir, cmapDir } or { error }. */
export async function loadPdfjs(importer = (name) => import(name), resolver = defaultResolver) {
  try {
    const lib = await importer(PDFJS_ENTRY);
    if (typeof lib?.getDocument !== 'function') return { error: 'pdf.js has no getDocument' };
    let fontDir = null;
    let cmapDir = null;
    try {
      // VERIFY: pdfjs-dist ships standard_fonts/ and cmaps/ beside package.json.
      const root = path.dirname(resolver(`${PDFJS_PACKAGE}/package.json`));
      fontDir = path.join(root, 'standard_fonts') + path.sep;
      cmapDir = path.join(root, 'cmaps') + path.sep;
    } catch {
      // text extraction still works for most PDFs without them
    }
    return { lib, fontDir, cmapDir };
  } catch (err) {
    return { error: `${PDFJS_PACKAGE} not available (${err?.code ?? err?.name ?? 'error'})` };
  }
}

function defaultResolver(specifier) {
  return createRequire(import.meta.url).resolve(specifier);
}

async function readDocx(lib, bytes) {
  // VERIFY: extractRawText({ buffer }) takes a Node Buffer and resolves { value, messages }.
  const result = await lib.extractRawText({ buffer: Buffer.from(bytes) });
  return { text: typeof result?.value === 'string' ? result.value : '', warnings: Array.isArray(result?.messages) ? result.messages.length : 0 };
}

function pdfOptions(loaded, bytes) {
  // VERIFY: these getDocument options exist in pdfjs-dist 6.4.299.
  return {
    data: new Uint8Array(bytes),
    isEvalSupported: false, // never compile code found inside an uploaded file
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    verbosity: 0,
    ...(loaded.fontDir ? { standardFontDataUrl: loaded.fontDir } : {}),
    ...(loaded.cmapDir ? { cMapUrl: loaded.cmapDir, cMapPacked: true } : {}),
  };
}

async function readPdf(loaded, bytes, { maxPages, onTask }) {
  const task = loaded.lib.getDocument(pdfOptions(loaded, bytes));
  onTask?.(task);
  const doc = await task.promise;
  const pageCount = doc.numPages;
  const readCount = Math.min(pageCount, maxPages);
  const pages = [];
  for (let n = 1; n <= readCount; n += 1) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    pages.push(cleanText(joinTextItems(content?.items)));
    page.cleanup?.();
  }
  return { pageCount, pages };
}

// ---- public entry point ----

const XML_ENTITIES = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&amp;': '&' };
const unxml = (t) => t.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m) => {
  if (XML_ENTITIES[m]) return XML_ENTITIES[m];
  const code = m[2] === 'x' || m[2] === 'X' ? Number.parseInt(m.slice(3, -1), 16) : Number.parseInt(m.slice(2, -1), 10);
  return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
});

/** The text of one slide's (or notes page's) XML: each paragraph on its own line. */
export function slideXmlText(xml) {
  return String(xml ?? '').split(/<\/a:p>/).map((para) => [...para.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => unxml(m[1])).join(''))
    .map((line) => line.trim()).filter(Boolean).join('\n');
}

/** What a ZIP holds: 'pptx', 'docx' or null (Office files share a MIME family, so the contents decide). */
export function officeKind(bytes) {
  const zip = openZip(bytes);
  if (!zip) return null;
  if (zip.names.includes('ppt/presentation.xml')) return 'pptx';
  if (zip.names.includes('word/document.xml')) return 'docx';
  return null;
}

/**
 * The slides of a .pptx in order, with their speaker notes: "Slide 1\n…\nSpeaker notes: …".
 * Returns { slides: [string] }. Throws if it can't be read.
 */
export function readPptx(bytes, { maxSlides = MAX_PAGES } = {}) {
  const zip = openZip(bytes);
  if (!zip) throw new Error('not a zip');
  const num = (name) => Number(/(\d+)\.xml$/.exec(name)?.[1]);
  const slideNames = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b)).slice(0, maxSlides);
  const slides = slideNames.map((name, i) => {
    const text = slideXmlText(zip.read(name)?.toString('utf8'));
    // its notes page, from the slide's relationships
    const rels = zip.read(name.replace('ppt/slides/', 'ppt/slides/_rels/').replace(/\.xml$/, '.xml.rels'))?.toString('utf8') ?? '';
    const target = /Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/.exec(rels)?.[1];
    const notes = target ? slideXmlText(zip.read(`ppt/notesSlides/${target}`)?.toString('utf8')).replace(/^\d+$/m, '').trim() : '';
    return [`Slide ${i + 1}`, text || '(no text on this slide)', notes ? `Speaker notes: ${notes}` : ''].filter(Boolean).join('\n');
  });
  return { slides, slideCount: zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length };
}

/**
 * Extracts text from one Word or PDF file held in memory.
 * Returns { ok: true, kind, text, pageCount, pagesRead, pageChars, scanned, lowTextPages, truncated, warnings, ms }
 * or { ok: false, kind, reason, ms } where reason is one of EXTRACT_REASONS.
 * A scanned PDF is ok with scanned: true and text '' — the caller applies A-003.
 */
export async function extractDocument({
  bytes, mimeType, timeoutMs = EXTRACT_TIMEOUT_MS, maxPages = MAX_PAGES,
  loaders = {}, clock = () => Date.now(),
}) {
  const started = clock();
  const elapsed = () => clock() - started;
  let kind = mimeType === DOCX_TYPE ? 'docx' : mimeType === PDF_TYPE ? 'pdf' : mimeType === PPTX_TYPE ? 'pptx' : null;
  if (!kind) return fail(null, 'unsupported-type');
  const size = bytes?.byteLength ?? bytes?.length ?? 0;
  if (!size) return fail(kind, 'empty');
  if (size > MAX_DOCUMENT_BYTES) return fail(kind, 'too-large');
  // a ZIP from a phone with no type is sent as Word: its contents decide (WP-117a)
  if (kind !== 'pdf') {
    let inside = null;
    try { inside = officeKind(bytes); } catch { inside = null; }
    if (inside) kind = inside;
  }

  if (kind === 'pptx') {
    try {
      const read = readPptx(bytes);
      const capped = capText(cleanText(read.slides.join('\n\n')));
      return {
        ok: true, kind, text: capped.text, pageCount: read.slideCount, pagesRead: read.slides.length, pageChars: null, pageEnds: null,
        scanned: false, lowTextPages: [], truncated: capped.cut || read.slides.length < read.slideCount, warnings: 0, ms: elapsed(),
      };
    } catch {
      return fail(kind, 'unreadable', elapsed());
    }
  }

  if (kind === 'docx') {
    const loaded = await (loaders.mammoth ?? loadMammoth)();
    if (loaded.error) return fail(kind, 'not-installed', elapsed());
    try {
      const raw = await withTimeout(readDocx(loaded.lib, bytes), timeoutMs);
      const capped = capText(cleanText(raw.text));
      return {
        ok: true, kind, text: capped.text, pageCount: null, pagesRead: null, pageChars: null, pageEnds: null,
        scanned: false, lowTextPages: [], truncated: capped.cut, warnings: raw.warnings, ms: elapsed(),
      };
    } catch (err) {
      return fail(kind, reasonFor(err), elapsed());
    }
  }

  const loaded = await (loaders.pdfjs ?? loadPdfjs)();
  if (loaded.error) return fail(kind, 'not-installed', elapsed());
  let task = null;
  try {
    const result = await withTimeout(
      readPdf(loaded, bytes, { maxPages, onTask: (t) => { task = t; } }),
      timeoutMs,
      () => task?.destroy?.(),
    );
    const pageChars = result.pages.map(textChars);
    const judged = judgePages(pageChars);
    const joined = judged.scanned ? '' : result.pages.join('\n\n');
    const capped = capText(joined);
    // where each page read ends in the text (WP-114g), so a summary can say which pages it covers
    let at = 0;
    const pageEnds = judged.scanned ? [] : result.pages
      .map((page, i) => (at += (i ? 2 : 0) + page.length))
      .filter((end) => end <= capped.text.length);
    return {
      ok: true, kind, text: capped.text, pageCount: result.pageCount, pagesRead: result.pages.length,
      pageChars, pageEnds, scanned: judged.scanned, lowTextPages: judged.lowTextPages,
      truncated: capped.cut || result.pages.length < result.pageCount, warnings: 0, ms: elapsed(),
    };
  } catch (err) {
    return fail(kind, reasonFor(err), elapsed());
  } finally {
    // release pdf.js memory after every file; the server is long-running
    try {
      await task?.destroy?.();
    } catch {
      // already destroyed
    }
  }
}
