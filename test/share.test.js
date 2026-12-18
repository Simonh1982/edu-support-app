// WP-167 (A-043): sharing screenshots into the app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { SHARE_ACTION, SHARE_CACHE, SHARE_FIELD, SHARE_MAX, SHARE_TEXT, clearShared, joinLayout, takeShared } from "../web/shared/share.js";

const WEB = join(import.meta.dirname, "..", "web");
const SW = readFileSync(join(WEB, "sw.js"), "utf8");
const SCOPE = "https://example.github.io/app/";

function fakeCaches() {
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      put: async (url, res) => { m.set(String(url), { body: Buffer.from(await res.arrayBuffer()), type: res.headers.get("Content-Type") }); },
      keys: async () => [...m.keys()].map((url) => ({ url })),
      match: async (url) => { const e = m.get(String(url)); return e ? new Response(e.body, { headers: { "Content-Type": e.type } }) : undefined; },
    };
  };
  return { stores, has: async (n) => stores.has(n), open, delete: async (n) => stores.delete(n), keys: async () => [...stores.keys()] };
}

function loadWorker(caches) {
  const handlers = {};
  const self = { addEventListener: (type, fn) => { handlers[type] = fn; }, registration: { scope: SCOPE }, skipWaiting() {}, clients: { claim: async () => {} } };
  vm.runInNewContext(SW, { self, caches, URL, Response, console });
  return async (request) => {
    let reply = null;
    handlers.fetch({ request, respondWith: (p) => { reply = p; } });
    return reply ? await reply : null;
  };
}

function shareRequest(files, field = SHARE_FIELD) {
  const form = new FormData();
  for (const f of files) form.append(field, f);
  return new Request(new URL(SHARE_ACTION, SCOPE), { method: "POST", body: form });
}
const png = (name) => new File([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], name, { type: "image/png" });

test("the manifest makes the app a share target for images only", () => {
  const m = JSON.parse(readFileSync(join(WEB, "manifest.webmanifest"), "utf8"));
  assert.equal(m.share_target.action, SHARE_ACTION);
  assert.equal(m.share_target.method, "POST");
  assert.equal(m.share_target.enctype, "multipart/form-data");
  assert.deepEqual(m.share_target.params.files, [{ name: SHARE_FIELD, accept: ["image/*"] }]);
});

test("the service worker's names match the page's", () => {
  for (const [name, value] of Object.entries({ SHARE_CACHE, SHARE_FIELD, SHARE_ACTION })) {
    assert.ok(SW.includes(`const ${name} = "${value}";`), name);
  }
  assert.ok(!/^\s*import\s/m.test(SW), "no imports in the service worker");
});

test("a shared screenshot is kept and the app opens", async () => {
  const caches = fakeCaches();
  const handle = loadWorker(caches);
  const res = await handle(shareRequest([png("a.png")]));
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("Location"), `${SCOPE}?shared=1`);
  const got = await takeShared(caches);
  assert.equal(got.files.length, 1);
  assert.equal(got.files[0].type, "image/png");
  assert.equal(got.extra, 0);
  await clearShared(caches);
  assert.equal(await caches.has(SHARE_CACHE), false);
  assert.deepEqual(await takeShared(caches), { files: [], extra: 0 });
});

test("more than three: the first three are used and the rest counted", async () => {
  const caches = fakeCaches();
  const handle = loadWorker(caches);
  await handle(shareRequest(["1", "2", "3", "4", "5"].map((n) => png(`${n}.png`))));
  const got = await takeShared(caches);
  assert.equal(got.files.length, SHARE_MAX);
  assert.equal(got.extra, 2);
  assert.match(SHARE_TEXT.tooMany, /first 3/);
});

test("a new share replaces one not yet sent; non-images are dropped", async () => {
  const caches = fakeCaches();
  const handle = loadWorker(caches);
  await handle(shareRequest([png("1.png"), png("2.png")]));
  await handle(shareRequest([png("3.png"), new File(["x"], "n.pdf", { type: "application/pdf" })]));
  const got = await takeShared(caches);
  assert.equal(got.files.length, 1);
});

test("other requests are left to the network", async () => {
  const handle = loadWorker(fakeCaches());
  assert.equal(await handle(new Request(`${SCOPE}index.html`)), null);
  assert.equal(await handle(new Request(`${SCOPE}api`, { method: "POST", body: "{}" })), null);
});

test("joinLayout: phone screenshots go side by side within 1,600 px", () => {
  const shot = { width: 1080, height: 2400 };
  const plan = joinLayout([shot, shot, shot], 1600, 16);
  assert.equal(plan.layout, "row");
  assert.ok(plan.width <= 1600 && plan.height <= 1600);
  assert.equal(plan.places.length, 3);
  assert.equal(plan.places[1].x, plan.places[0].w + 16);
  // the writing keeps about half its size, not a fifth as it would top to bottom
  assert.ok(plan.places[0].w / 1080 > 0.45, `kept ${plan.places[0].w / 1080}`);
});

test("joinLayout: wide pictures go top to bottom; mixed heights share one height", () => {
  const wide = joinLayout([{ width: 2400, height: 1080 }, { width: 2400, height: 1080 }], 1600, 16);
  assert.equal(wide.layout, "column");
  assert.ok(wide.height <= 1600);
  const mixed = joinLayout([{ width: 1080, height: 2400 }, { width: 720, height: 1600 }], 1600, 16);
  assert.equal(mixed.places[0].h, mixed.places[1].h);
  assert.equal(joinLayout([]), null);
});

test("small screenshots are never enlarged", () => {
  const plan = joinLayout([{ width: 300, height: 600 }, { width: 300, height: 600 }], 1600, 16);
  assert.deepEqual([plan.width, plan.height], [616, 600]);
});
