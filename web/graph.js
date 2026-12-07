// WP-153 (A-033): draws a graph (checked by web/shared/graph.js) as an SVG inside a <figure>, with
// its title, a label saying where the figures come from (set by the server, never the tutor), the
// tutor's description and the figures as a table. Built with createElementNS and textContent only:
// no markup is ever parsed. Colours come from the theme (chat.css), so every theme and contrast works.
import { plotModel, tableModel, checkGraph, GRAPH_TEXT } from "./shared/graph.js";

const NS = "http://www.w3.org/2000/svg";
const W = 360;
const H = 230;
let counter = 0;

function el(doc, tag, attrs = {}, text) {
  const node = doc.createElementNS ? doc.createElementNS(NS, tag) : doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  return node;
}
function html(doc, tag, { className, text, attrs } = {}) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  for (const [k, v] of Object.entries(attrs ?? {})) if (v !== null && v !== undefined) node.setAttribute(k, v);
  return node;
}

/** A tick value as short text: 1200 → "1,200", 0.5 → "0.5". */
export function tickText(v) {
  const r = Math.round(v * 1000) / 1000;
  return Math.abs(r) >= 1000 ? r.toLocaleString("en-GB") : String(r);
}
const r1 = (v) => Math.round(v * 10) / 10;

/** Where on the plot a value sits: lo..hi mapped onto a..b. */
const scale = (lo, hi, a, b) => (v) => (hi === lo ? (a + b) / 2 : a + ((v - lo) / (hi - lo)) * (b - a));

function yAxis(doc, g, axis, { x, top, bottom, side }) {
  const y = scale(axis.min, axis.max, bottom, top);
  for (const t of axis.ticks) {
    const ty = r1(y(t));
    if (side === "left") g.append(el(doc, "line", { x1: x, x2: W - 8, y1: ty, y2: ty, class: "g-grid" }));
    g.append(el(doc, "text", { x: side === "left" ? x - 4 : x + 4, y: ty + 3.5, class: "g-tick", "text-anchor": side === "left" ? "end" : "start" }, tickText(t)));
  }
  if (axis.label) {
    const lx = side === "left" ? 10 : W - 6;
    g.append(el(doc, "text", { x: lx, y: (top + bottom) / 2, class: "g-axis-label", "text-anchor": "middle", transform: `rotate(-90 ${lx} ${(top + bottom) / 2})` }, axis.label));
  }
  return y;
}

function categoryChart(doc, svg, m) {
  const left = 50;
  const right = m.axes.y2 ? W - 46 : W - 10;
  const top = 12;
  const bottom = H - 42;
  const g = el(doc, "g");
  const ys = { y: yAxis(doc, g, m.axes.y, { x: left, top, bottom, side: "left" }) };
  if (m.axes.y2) ys.y2 = yAxis(doc, g, m.axes.y2, { x: right, top, bottom, side: "right" });
  const n = m.categories.length;
  const band = (right - left) / n;
  // label spacing from the longest label (about 5.5 units a character at the tick size)
  const longest = Math.max(...m.categories.map((c) => c.length));
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((right - left) / (longest * 5.5 + 8)))));
  m.categories.forEach((c, i) => {
    if (i % every) return;
    g.append(el(doc, "text", { x: r1(left + band * (i + 0.5)), y: bottom + 14, class: "g-tick", "text-anchor": "middle" }, c));
  });
  g.append(el(doc, "line", { x1: left, x2: right, y1: bottom, y2: bottom, class: "g-axis" }));
  if (m.xLabel) g.append(el(doc, "text", { x: (left + right) / 2, y: H - 8, class: "g-axis-label", "text-anchor": "middle" }, m.xLabel));
  const bars = m.series.filter((s) => s.mark === "bar");
  const bw = (band * 0.7) / Math.max(1, bars.length);
  bars.forEach((s, b) => {
    const y = ys[s.axis];
    const base = y(Math.max(m.axes[s.axis].min, Math.min(0, m.axes[s.axis].max)));
    s.values.forEach((v, i) => {
      if (v === null) return;
      const x = left + band * i + band * 0.15 + bw * b;
      const yv = y(v);
      g.append(el(doc, "rect", { x: r1(x), y: r1(Math.min(yv, base)), width: r1(bw), height: r1(Math.abs(base - yv)), class: `g-bar g-s${s.index}` }));
    });
  });
  for (const s of m.series.filter((x) => x.mark === "line")) {
    const y = ys[s.axis];
    let run = [];
    const flush = () => {
      if (run.length > 1) g.append(el(doc, "polyline", { points: run.join(" "), class: `g-line g-s${s.index}` }));
      run = [];
    };
    s.values.forEach((v, i) => {
      if (v === null) { flush(); return; }
      const x = r1(left + band * (i + 0.5));
      run.push(`${x},${r1(y(v))}`);
      if (n <= 24) g.append(el(doc, "circle", { cx: x, cy: r1(y(v)), r: 2.5, class: `g-dot g-s${s.index}` }));
    });
    flush();
  }
  svg.append(g);
}

/** True for a bar-only chart whose labels are too long to sit under the bars: drawn sideways instead. */
export function sideways(m) {
  return m.kind === "category" && !m.axes.y2 && m.series.every((s) => s.mark === "bar")
    && Math.max(...m.categories.map((c) => c.length)) * 5.5 + 8 > 300 / m.categories.length;
}

/** Horizontal bars: categories down the left, one row each; returns the drawing's height. */
function sidewaysChart(doc, svg, m) {
  const left = 150;
  const right = W - 12;
  const top = 8;
  const n = m.categories.length;
  const k = m.series.length;
  const row = Math.max(16, 7 * k + 8);
  const bottom = top + n * row;
  const g = el(doc, "g");
  const axis = m.axes.y;
  const x = scale(axis.min, axis.max, left, right);
  for (const t of axis.ticks) {
    const tx = r1(x(t));
    g.append(el(doc, "line", { x1: tx, x2: tx, y1: top, y2: bottom, class: "g-grid" }));
    g.append(el(doc, "text", { x: tx, y: bottom + 12, class: "g-tick", "text-anchor": "middle" }, tickText(t)));
  }
  const bh = (row * 0.72) / k;
  m.categories.forEach((c, i) => {
    const y0 = top + row * i;
    g.append(el(doc, "text", { x: left - 4, y: r1(y0 + row / 2 + 3.5), class: "g-tick g-cat", "text-anchor": "end" }, c));
    m.series.forEach((s, b) => {
      const v = s.values[i];
      if (v === null) return;
      const x0 = x(Math.max(axis.min, 0));
      const xv = x(v);
      g.append(el(doc, "rect", { x: r1(Math.min(x0, xv)), y: r1(y0 + row * 0.14 + bh * b), width: r1(Math.abs(xv - x0)), height: r1(bh), class: `g-bar g-s${s.index}` }));
    });
  });
  g.append(el(doc, "line", { x1: left, x2: left, y1: top, y2: bottom, class: "g-axis" }));
  const h = bottom + 34;
  if (axis.label) g.append(el(doc, "text", { x: (left + right) / 2, y: h - 6, class: "g-axis-label", "text-anchor": "middle" }, axis.label));
  svg.append(g);
  return h;
}

function pyramidChart(doc, svg, m) {
  const top = 22;
  const bottom = H - 34;
  const mid = W / 2;
  const gap = 26;
  const span = mid - gap - 10;
  const g = el(doc, "g");
  const n = m.categories.length;
  const row = (bottom - top) / n;
  const w = (v) => (v / m.scale.max) * span;
  g.append(el(doc, "text", { x: mid - gap - 2, y: 12, class: "g-axis-label", "text-anchor": "end" }, m.left.name));
  g.append(el(doc, "text", { x: mid + gap + 2, y: 12, class: "g-axis-label", "text-anchor": "start" }, m.right.name));
  for (const t of m.scale.ticks) {
    for (const sign of [-1, 1]) {
      const x = r1(mid + sign * (gap + w(t)));
      g.append(el(doc, "line", { x1: x, x2: x, y1: top, y2: bottom, class: "g-grid" }));
      g.append(el(doc, "text", { x, y: bottom + 12, class: "g-tick", "text-anchor": "middle" }, tickText(t)));
    }
  }
  const every = Math.max(1, Math.ceil(n / 13));
  // youngest at the bottom
  m.categories.forEach((c, i) => {
    const y = bottom - row * (i + 1);
    for (const [side, sign] of [[m.left, -1], [m.right, 1]]) {
      const v = side.values[i];
      const bw = w(v);
      g.append(el(doc, "rect", { x: r1(sign < 0 ? mid - gap - bw : mid + gap), y: r1(y + row * 0.08), width: r1(bw), height: r1(row * 0.84), class: `g-bar g-s${side.index}` }));
    }
    if (!(i % every)) g.append(el(doc, "text", { x: mid, y: r1(y + row / 2 + 3.5), class: "g-tick", "text-anchor": "middle" }, c));
  });
  g.append(el(doc, "text", { x: mid, y: H - 6, class: "g-axis-label", "text-anchor": "middle" }, m.xLabel));
  svg.append(g);
}

const POINT_LABELS_MAX = 16;

/**
 * Where a point's name can go without overlapping another name: right, left, above or below the dot,
 * inside the plot. null when none is free (the name is still the dot's title and in the table).
 */
export function labelSpot(placed, ax, ay, label, box) {
  const w = String(label).length * 5.2 + 2;
  const h = 10;
  const tries = [
    { x: ax + 5, y: ay + 3.5, anchor: "start", x0: ax + 4 },
    { x: ax - 5, y: ay + 3.5, anchor: "end", x0: ax - 5 - w },
    { x: ax, y: ay - 6, anchor: "middle", x0: ax - w / 2 },
    { x: ax, y: ay + 13, anchor: "middle", x0: ax - w / 2 },
    { x: ax + 3, y: ay - 6, anchor: "start", x0: ax + 3 },
    { x: ax + 3, y: ay + 13, anchor: "start", x0: ax + 3 },
    { x: ax - 3, y: ay - 6, anchor: "end", x0: ax - 3 - w },
    { x: ax - 3, y: ay + 13, anchor: "end", x0: ax - 3 - w },
  ];
  for (const t of tries) {
    const r = { x0: t.x0, x1: t.x0 + w, y0: t.y - 8.5, y1: t.y - 8.5 + h };
    if (r.x0 < box.left || r.x1 > box.right + 8 || r.y0 < box.top - 10 || r.y1 > box.bottom + 2) continue;
    if (placed.some((p) => r.x0 < p.x1 && p.x0 < r.x1 && r.y0 < p.y1 && p.y0 < r.y1)) continue;
    placed.push(r);
    return t;
  }
  return null;
}

function xyChart(doc, svg, m) {
  const left = 50;
  const right = W - 10;
  const top = m.marks ? 24 : 12;
  const bottom = H - 42;
  const g = el(doc, "g");
  const y = yAxis(doc, g, { ...m.y, label: m.yLabel }, { x: left, top, bottom, side: "left" });
  const x = scale(m.x.min, m.x.max, left, right);
  for (const t of m.hideXTicks ? [] : m.x.ticks) g.append(el(doc, "text", { x: r1(x(t)), y: bottom + 14, class: "g-tick", "text-anchor": "middle" }, tickText(t)));
  const axisY = m.y.min < 0 && m.y.max > 0 ? y(0) : bottom;
  g.append(el(doc, "line", { x1: left, x2: right, y1: r1(axisY), y2: r1(axisY), class: "g-axis" }));
  if (m.xLabel) g.append(el(doc, "text", { x: (left + right) / 2, y: H - 8, class: "g-axis-label", "text-anchor": "middle" }, m.xLabel));
  // the dots themselves, so a name never covers another point
  const placed = m.curves.filter((c) => c.mark === "dots" && c.labels).flatMap((c) => c.points.map(([px, py]) => ({ x0: x(px) - 4, x1: x(px) + 4, y0: y(py) - 4, y1: y(py) + 4 })));
  for (const c of m.curves) {
    if (c.mark === "dots") {
      // named points: the name beside each dot while there are few enough to read; always as the dot's title
      const named = c.labels && m.curves.reduce((n, k) => n + (k.labels ? k.points.length : 0), 0) <= POINT_LABELS_MAX;
      c.points.forEach(([px, py], i) => {
        const dot = el(doc, "circle", { cx: r1(x(px)), cy: r1(y(py)), r: 3, class: `g-dot g-s${c.index}` });
        if (c.labels?.[i]) dot.append(el(doc, "title", {}, c.labels[i]));
        g.append(dot);
        if (named && c.labels[i]) {
          const spot = labelSpot(placed, x(px), y(py), c.labels[i], { left, right, top, bottom });
          if (spot) g.append(el(doc, "text", { x: r1(spot.x), y: r1(spot.y), class: "g-tick g-point", "text-anchor": spot.anchor }, c.labels[i]));
        }
      });
    } else {
      g.append(el(doc, "polyline", { points: c.points.map(([px, py]) => `${r1(x(px))},${r1(y(py))}`).join(" "), class: `g-line g-s${c.index}` }));
    }
  }
  for (const [mx, label] of m.marks ?? []) g.append(el(doc, "text", { x: r1(x(mx)), y: top - 8, class: "g-tick", "text-anchor": "middle" }, label));
  svg.append(g);
}

function legend(doc, m) {
  const items = m.kind === "pyramid" ? [] : m.kind === "xy" ? m.curves : m.series;
  const named = items.filter((s) => s.name);
  if (named.length < 2) return null;
  const list = html(doc, "ul", { className: "graph-legend", attrs: { "aria-hidden": "true" } });
  for (const s of named) {
    const li = html(doc, "li");
    li.append(html(doc, "span", { className: `graph-key g-s${s.index} ${s.mark === "bar" ? "graph-key-bar" : "graph-key-line"}` }), doc.createTextNode ? doc.createTextNode(s.name) : html(doc, "span", { text: s.name }));
    list.append(li);
  }
  return list;
}

/** The origin line: what kind of figures these are and, for library and web graphs, the source link. */
function originLine(doc, graph) {
  const p = html(doc, "p", { className: `graph-origin graph-origin-${graph.origin}` });
  p.append(html(doc, "strong", { text: GRAPH_TEXT[graph.origin] ?? GRAPH_TEXT.illustrative }));
  if (graph.source && (graph.origin === "library" || graph.origin === "web")) {
    p.append(html(doc, "span", { text: `. ${GRAPH_TEXT.source}: ` }));
    p.append(html(doc, "a", { text: graph.source.title, attrs: { href: graph.source.url, target: "_blank", rel: "noopener noreferrer" } }));
  }
  return p;
}

function figuresTable(doc, graph) {
  const t = tableModel(graph);
  if (!t) return null;
  const details = html(doc, "details", { className: "graph-table" });
  details.append(html(doc, "summary", { text: GRAPH_TEXT.table }));
  const wrap = html(doc, "div", { className: "graph-table-wrap" });
  const table = html(doc, "table");
  const head = html(doc, "tr");
  for (const h of t.headers) head.append(html(doc, "th", { text: h, attrs: { scope: "col" } }));
  const thead = html(doc, "thead");
  thead.append(head);
  const tbody = html(doc, "tbody");
  for (const r of t.rows) {
    const tr = html(doc, "tr");
    r.forEach((c, i) => tr.append(html(doc, i === 0 ? "th" : "td", { text: c, attrs: i === 0 ? { scope: "row" } : {} })));
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrap.append(table);
  details.append(wrap);
  return details;
}

/** One graph as a <figure>. graph: a checked graph with origin and source (server/ai/graphs.js). */
export function renderGraph(doc, graph) {
  counter += 1;
  const id = `graph-${counter}`;
  const fig = html(doc, "figure", { className: "graph" });
  fig.append(html(doc, "figcaption", { className: "graph-title", text: graph.title, attrs: { id: `${id}-t` } }));
  const svg = el(doc, "svg", { viewBox: `0 0 ${W} ${H}`, class: "graph-svg", role: "img", "aria-labelledby": `${id}-t`, "aria-describedby": `${id}-d`, focusable: "false" });
  const m = plotModel(graph);
  if (sideways(m)) svg.setAttribute("viewBox", `0 0 ${W} ${sidewaysChart(doc, svg, m)}`);
  else if (m.kind === "category") categoryChart(doc, svg, m);
  else if (m.kind === "pyramid") pyramidChart(doc, svg, m);
  else xyChart(doc, svg, m);
  fig.append(svg);
  const key = legend(doc, m);
  if (key) fig.append(key);
  fig.append(originLine(doc, graph));
  fig.append(html(doc, "p", { className: "graph-desc", text: graph.description, attrs: { id: `${id}-d` } }));
  const table = figuresTable(doc, graph);
  if (table) fig.append(table);
  return fig;
}

/** A reply's graphs, or null when it has none (a drawing failure never stops the reply showing). */
export function renderGraphs(doc, graphs) {
  if (!Array.isArray(graphs) || !graphs.length) return null;
  const box = html(doc, "div", { className: "graphs" });
  for (const g of graphs) {
    // the server checked it; checked again here, so a graph that can't be drawn is simply left out
    if (!checkGraph(g).graph) continue;
    try { box.append(renderGraph(doc, g)); } catch { /* left out */ }
  }
  return box.childNodes?.length === 0 ? null : box;
}
