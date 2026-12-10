// WP-153j (A-038): the checked picture library. Each picture is a private pair of files,
// curriculum/<qualificationId>/pictures/<id>.json and <id>.jpg (or .png): an openly licensed photo chosen and
// approved by the owner, with its photographer, source page and licence. The tutor finds pictures with
// find_pictures and names one by its id; the server then sends the library's own caption and credit, so the
// tutor can't change them. A file that fails the checks is left out and named in the log. Read again at most
// once a minute, so a new picture is used without a restart.
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { stemsOf } from './datasets.js';
import { notFound } from './fields.js';

export const PICTURE_DIR = 'pictures';
export const PICTURE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,79}$/;
export const PICTURE_LIMITS = Object.freeze({
  title: 120, place: 120, keyword: 60, keywords: 20, topics: 40, author: 120, site: 60, perReply: 2, found: 8, bytes: 1_500_000,
});
const IMAGE_TYPES = Object.freeze({ '.jpg': 'image/jpeg', '.png': 'image/png' });
// the licences a picture may have; "noChanges" licences (ND) mean the picture is only ever shown as it is
export const LICENCES = Object.freeze({
  'CC0': { url: 'https://creativecommons.org/publicdomain/zero/1.0/', noChanges: false },
  'Public domain': { url: null, noChanges: false },
  'CC BY 2.0': { url: 'https://creativecommons.org/licenses/by/2.0/', noChanges: false },
  'CC BY 4.0': { url: 'https://creativecommons.org/licenses/by/4.0/', noChanges: false },
  'CC BY-SA 2.0': { url: 'https://creativecommons.org/licenses/by-sa/2.0/', noChanges: false },
  'CC BY-SA 3.0': { url: 'https://creativecommons.org/licenses/by-sa/3.0/', noChanges: false },
  'CC BY-SA 4.0': { url: 'https://creativecommons.org/licenses/by-sa/4.0/', noChanges: false },
  'CC BY-ND 2.0': { url: 'https://creativecommons.org/licenses/by-nd/2.0/', noChanges: true },
});
const CACHE_MS = 60_000;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
const https = (v) => {
  try { return typeof v === 'string' && new URL(v).protocol === 'https:' ? new URL(v).href : null; } catch { return null; }
};

/** A credit, checked: { author (or null: not named), site, url, licence, licenceUrl, noChanges }, or null. */
export function checkCredit(raw) {
  if (!isObject(raw)) return null;
  const licence = typeof raw.licence === 'string' ? raw.licence.trim() : '';
  const known = Object.hasOwn(LICENCES, licence) ? LICENCES[licence] : null;
  const site = str(raw.site, PICTURE_LIMITS.site);
  const url = https(raw.url);
  if (!known || !site || !url) return null;
  return { author: str(raw.author, PICTURE_LIMITS.author), site, url, licence, licenceUrl: known.url, noChanges: known.noChanges };
}

/** One picture's details, checked: { picture } or { problem }. curriculum: when given, topicIds must exist. */
export function checkPicture(raw, { curriculum = null } = {}) {
  if (!isObject(raw)) return { problem: 'not an object' };
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!PICTURE_ID_PATTERN.test(id)) return { problem: 'bad id' };
  const title = str(raw.title, PICTURE_LIMITS.title);
  if (!title) return { problem: `${id}: no title` };
  const file = typeof raw.file === 'string' ? raw.file : '';
  const ext = path.extname(file);
  if (file !== `${id}${ext}` || !IMAGE_TYPES[ext]) return { problem: `${id}: file must be ${id}.jpg or ${id}.png` };
  const credit = checkCredit(raw.credit);
  if (!credit) return { problem: `${id}: needs a credit with a site, an https address and a known licence` };
  if (typeof raw.checkedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.checkedAt)) return { problem: `${id}: needs checkedAt (YYYY-MM-DD)` };
  const keywords = Array.isArray(raw.keywords) ? raw.keywords.map((k) => str(k, PICTURE_LIMITS.keyword)).filter(Boolean).slice(0, PICTURE_LIMITS.keywords) : [];
  const topicIds = Array.isArray(raw.topicIds) ? raw.topicIds.filter((t) => typeof t === 'string').slice(0, PICTURE_LIMITS.topics) : [];
  if (curriculum) {
    const unknown = topicIds.find((t) => !curriculum.topics?.get?.(t));
    if (unknown) return { problem: `${id}: unknown topic ${unknown}` };
  }
  return { picture: { id, title, place: str(raw.place, PICTURE_LIMITS.place), keywords, topicIds, file, type: IMAGE_TYPES[ext], credit, checkedAt: raw.checkedAt } };
}

/** Every picture in the storage clone: { byId: Map, problems }. */
export async function loadPictures({ storageDir, curriculum = null, read = readFile, list = readdir, info = stat } = {}) {
  const out = { byId: new Map(), problems: [] };
  if (!storageDir) return out;
  let quals = [];
  try { quals = await list(path.join(storageDir, 'curriculum'), { withFileTypes: true }); } catch { return out; }
  for (const q of quals) {
    if (!q.isDirectory()) continue;
    const dir = path.join(storageDir, 'curriculum', q.name, PICTURE_DIR);
    let files = [];
    try { files = await list(dir); } catch { continue; }
    for (const name of files.filter((f) => /^[a-z0-9-]+\.json$/.test(f)).sort()) {
      let raw;
      try { raw = JSON.parse(await read(path.join(dir, name), 'utf8')); } catch {
        out.problems.push(`${q.name}/${name}: not readable JSON`);
        continue;
      }
      const { picture, problem } = checkPicture(raw, { curriculum });
      if (problem) { out.problems.push(`${q.name}/${name}: ${problem}`); continue; }
      if (`${picture.id}.json` !== name) { out.problems.push(`${q.name}/${name}: id doesn't match the file name`); continue; }
      if (out.byId.has(picture.id)) { out.problems.push(`${q.name}/${name}: duplicate id`); continue; }
      const imagePath = path.join(dir, picture.file);
      let size = 0;
      try { const s = await info(imagePath); size = s.isFile() ? s.size : 0; } catch { size = 0; }
      if (!size) { out.problems.push(`${q.name}/${name}: image file missing`); continue; }
      if (size > PICTURE_LIMITS.bytes) { out.problems.push(`${q.name}/${name}: image larger than 1.5 MB`); continue; }
      out.byId.set(picture.id, { ...picture, qualId: q.name, imagePath });
    }
  }
  return out;
}

let cache = null;
/** loadPictures, kept for a minute; problems are named in the log once per load. */
export async function getPictures(store, curriculum, { log = console, now = Date.now(), load = loadPictures } = {}) {
  const key = `${store?.dir ?? ''}|${curriculum?.topics?.size ?? 0}`;
  if (cache && cache.key === key && now - cache.at < CACHE_MS) return cache.value;
  const value = await load({ storageDir: store?.dir, curriculum });
  if (value.problems.length) log.error?.(`[pictures] ${value.problems.length} left out: ${value.problems.slice(0, 10).join('; ')}`);
  cache = { key, at: now, value };
  return value;
}
export function clearPictureCache() { cache = null; }

/**
 * What find_pictures returns. args: { query?, id? }. scope: { topicIds } of this request.
 * With an id: that picture's caption and place. Otherwise: up to 8 matches, best first, for the query's words
 * (word endings may differ), or, with no query, those on this request's topics (every picture when there are none).
 */
export function findPictures(byId, args = {}, scope = {}) {
  const use = 'To show one, add {"pictureId": "<id>"} to `pictures` (at most two). The app shows the picture with its own '
    + 'caption and credit; describe what to notice in your reply.';
  const brief = (p) => ({ id: p.id, title: p.title, place: p.place });
  const id = typeof args.id === 'string' ? args.id.trim() : '';
  if (id) {
    const p = byId.get(id);
    return p ? { ...brief(p), keywords: p.keywords, use } : { error: 'No picture with that id.' };
  }
  const topics = new Set(Array.isArray(scope.topicIds) ? scope.topicIds : []);
  const all = [...byId.values()];
  const words = [...new Set(stemsOf(typeof args.query === 'string' ? args.query : ''))].slice(0, 10);
  let picked;
  if (words.length) {
    picked = all.map((p) => {
      const hay = stemsOf(`${p.title} ${p.place ?? ''} ${p.keywords.join(' ')}`);
      // word endings may differ (spit, spits; arch, arches): one word starts the other
      const hit = (w) => hay.some((h) => h === w || (Math.min(h.length, w.length) >= 4 && (h.startsWith(w) || w.startsWith(h))));
      return { p, score: words.filter(hit).length + (p.topicIds.some((t) => topics.has(t)) ? 0.5 : 0) };
    }).filter((x) => x.score >= 1).sort((a, b) => b.score - a.score).map((x) => x.p);
  } else {
    picked = topics.size ? all.filter((p) => p.topicIds.some((t) => topics.has(t))) : all;
  }
  return {
    pictures: picked.slice(0, PICTURE_LIMITS.found).map(brief),
    more: Math.max(0, picked.length - PICTURE_LIMITS.found),
    ...(picked.length ? { use } : { note: 'No checked picture matches. Describe it in words instead; never link to or invent a picture.' }),
  };
}

/** What the page shows for one picture: caption and credit only (never the file's place). */
export const pictureView = (p) => ({ id: p.id, title: p.title, credit: { ...p.credit } });

/**
 * rawList: the reply's "pictures" value. byId: the library. Returns { pictures, dropped }: at most two,
 * each a library picture named by its id (the library's caption and credit, never the tutor's).
 */
export function resolvePictures(rawList, byId = new Map()) {
  const list = Array.isArray(rawList) ? rawList : [];
  const out = [];
  let dropped = 0;
  for (const raw of list) {
    const id = typeof raw === 'string' ? raw.trim() : typeof raw?.pictureId === 'string' ? raw.pictureId.trim() : '';
    const p = PICTURE_ID_PATTERN.test(id) ? byId.get(id) : null;
    if (!p || out.some((o) => o.id === p.id) || out.length >= PICTURE_LIMITS.perReply) { dropped += 1; continue; }
    out.push(pictureView(p));
  }
  return { pictures: out, dropped };
}

/** A saved or shown picture, checked again (records are data): the picture, or null. */
export function storedPicture(raw) {
  if (!isObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id : '';
  const title = str(raw.title, PICTURE_LIMITS.title);
  const credit = checkCredit(raw.credit);
  return PICTURE_ID_PATTERN.test(id) && title && credit ? { id, title, credit } : null;
}
export const storedPictures = (list) => (Array.isArray(list) ? list.slice(0, PICTURE_LIMITS.perReply).map(storedPicture).filter(Boolean) : []);

/** The picture's image as base64 JSON (learner only): { type, data }. */
export async function pictureFile(store, id, ctx = {}, { read = readFile } = {}) {
  const { byId } = await getPictures(store, ctx.curriculum, { log: ctx.log });
  const p = PICTURE_ID_PATTERN.test(String(id ?? '')) ? byId.get(id) : null;
  if (!p) throw notFound('Picture');
  let data;
  try { data = await read(p.imagePath); } catch { throw notFound('Picture'); }
  if (data.length > PICTURE_LIMITS.bytes) throw notFound('Picture');
  return { type: p.type, data: data.toString('base64') };
}
