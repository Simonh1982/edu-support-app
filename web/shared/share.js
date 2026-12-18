// WP-167 (A-043): sharing screenshots into the app from Android's share menu. The service worker
// (web/sw.js) keeps what was shared in Cache Storage; the page picks it up once he's signed in,
// joins up to SHARE_MAX screenshots into one picture and sends it as one brief.
// These names are copied in web/sw.js (a service worker can't import modules); a test keeps them equal.
export const SHARE_CACHE = "shared-files";
export const SHARE_FIELD = "shots";
export const SHARE_ACTION = "share-target";
export const SHARE_MAX = 3;
export const SHARE_GAP = 16; // white space between joined screenshots, in output pixels

export const SHARE_TEXT = Object.freeze({
  label: "Shared screenshot",
  labelJoined: (n) => `${n} shared screenshots`,
  tooMany: `Only ${SHARE_MAX} screenshots can be joined into one task. The first ${SHARE_MAX} were used.`,
  unreadable: "That screenshot couldn't be read. Try sharing it again.",
});

/**
 * Where each screenshot goes when joined. Side by side (all scaled to the same height) or top to
 * bottom (all the same width), whichever keeps the writing larger once the whole picture fits
 * within maxEdge (A-002). Phone screenshots are tall, so side by side usually wins.
 * @param {{ width: number, height: number }[]} sizes
 * @returns {{ width, height, layout: "row" | "column", places: { x, y, w, h }[] }}
 */
export function joinLayout(sizes, maxEdge = 1600, gap = SHARE_GAP) {
  const list = sizes.filter((s) => s.width > 0 && s.height > 0);
  if (!list.length) return null;
  const plan = (layout) => {
    // the common edge: the smallest height (row) or width (column), so nothing is enlarged
    const common = Math.min(...list.map((s) => (layout === "row" ? s.height : s.width)));
    const along = list.map((s) => (layout === "row" ? (s.width * common) / s.height : (s.height * common) / s.width));
    const length = along.reduce((a, b) => a + b, 0);
    // scale once for the whole picture; the gaps stay a fixed size
    const gaps = gap * (list.length - 1);
    const scale = Math.min(1, (maxEdge - gaps) / length, maxEdge / common);
    let at = 0;
    const places = along.map((a) => {
      const size = Math.max(1, Math.floor(a * scale));
      const edge = Math.max(1, Math.floor(common * scale));
      const p = layout === "row" ? { x: at, y: 0, w: size, h: edge } : { x: 0, y: at, w: edge, h: size };
      at += size + gap;
      return p;
    });
    const total = at - gap;
    const edge = Math.max(1, Math.floor(common * scale));
    // how much of each screenshot's own width is kept: the size the writing ends up
    const kept = Math.min(...list.map((s, i) => places[i].w / s.width));
    return { layout, width: layout === "row" ? total : edge, height: layout === "row" ? edge : total, places, kept };
  };
  const row = plan("row");
  const column = plan("column");
  const best = row.kept >= column.kept ? row : column;
  const { kept, ...out } = best;
  return out;
}

/** Reads what the service worker kept: { files: Blob[], extra } (extra: how many more than SHARE_MAX). */
export async function takeShared(cacheStorage) {
  if (!cacheStorage) return { files: [], extra: 0 };
  try {
    if (!(await cacheStorage.has(SHARE_CACHE))) return { files: [], extra: 0 };
    const cache = await cacheStorage.open(SHARE_CACHE);
    let total = 0;
    const files = [];
    const keys = (await cache.keys()).map((r) => r.url).sort();
    for (const url of keys) {
      const res = await cache.match(url);
      if (!res) continue;
      if (url.endsWith("/meta")) { total = Number((await res.json())?.count) || 0; continue; }
      const blob = await res.blob();
      if (blob.size && /^image\//.test(blob.type)) files.push(blob);
    }
    const kept = files.slice(0, SHARE_MAX);
    return { files: kept, extra: Math.max(0, Math.max(total, files.length) - kept.length) };
  } catch {
    return { files: [], extra: 0 };
  }
}

/** Removes what was shared, once it's sent (or on signing out). */
export async function clearShared(cacheStorage) {
  try { await cacheStorage?.delete(SHARE_CACHE); } catch { /* nothing to clear */ }
}
