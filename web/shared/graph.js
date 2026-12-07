// WP-153 (A-033): graphs drawn by the page from data, shared by the server and the page.
// checkGraph() checks and tidies one graph as the tutor (or a dataset or bank file) describes it;
// plotModel() turns a checked graph into what the page draws; tableModel() gives its figures as a table.
// Pure: no DOM, no storage. The label under each graph comes from its origin, which the server sets
// (never the tutor): library = real, checked data; web = found on the web this time, not checked;
// illustrative = approximate figures; shape = a typical shape (waveforms and envelopes).

export const GRAPH_TYPES = Object.freeze(['line', 'bar', 'scatter', 'climate', 'hydrograph', 'pyramid', 'waveform', 'envelope']);
export const SHAPE_TYPES = Object.freeze(['waveform', 'envelope']);
export const GRAPH_ORIGINS = Object.freeze(['library', 'web', 'illustrative', 'shape']);
export const WAVE_SHAPES = Object.freeze(['sine', 'square', 'sawtooth', 'triangle']);
export const PYRAMID_UNITS = Object.freeze(['%', 'thousands', 'millions']);
export const GRAPH_LIMITS = Object.freeze({
  perReply: 2, title: 120, description: 1500, label: 60, category: 30, categories: 60, series: 4, name: 40,
  points: 120, sourceTitle: 200, url: 500, datasetId: 80, waves: 3, hours: 72, ageGroups: 25, envelopeMs: 10_000,
});
export const MONTHS = Object.freeze(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
export const DATASET_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,79}$/;

export const GRAPH_TEXT = Object.freeze({
  library: 'Real data, checked',
  web: 'From the web, not yet checked',
  illustrative: 'Illustrative: figures are approximate',
  shape: 'A typical shape, not real data',
  source: 'Source',
  table: 'Figures as a table',
  description: 'What the graph shows',
  months: 'Month',
  rainfall: 'Rainfall (mm)',
  temperature: 'Temperature (°C)',
  hours: 'Hours',
  days: 'Days',
  discharge: 'Discharge (m³/s)',
  male: 'Male',
  female: 'Female',
  ageGroup: 'Age group',
  time: 'Time',
  ms: 'Time (ms)',
  level: 'Level (%)',
  amplitude: 'Amplitude',
  attack: 'Attack', decay: 'Decay', sustain: 'Sustain', release: 'Release',
  pyramidUnit: (u) => (u === '%' ? 'Share of the population (%)' : `Population (${u})`),
});

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim().replace(/\s+/g, ' ') : null);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const numOrNull = (v) => (v === null ? null : num(v));
/** A list of numbers (nulls allowed for gaps when gaps is true) of exactly n items, or null. */
function numbers(v, n, { gaps = false, min = -Infinity } = {}) {
  if (!Array.isArray(v) || v.length !== n) return null;
  const out = v.map((x) => (gaps ? numOrNull(x) : num(x)));
  if (out.some((x, i) => (x === null && !(gaps && v[i] === null)) || (x !== null && x < min))) return null;
  return out.some((x) => x !== null) ? out : null;
}
function labels(v, max, lo, hi) {
  if (!Array.isArray(v) || v.length < lo || v.length > hi) return null;
  const out = v.map((x) => (typeof x === 'number' && Number.isFinite(x) ? String(x) : text(x, max)));
  return out.every(Boolean) ? out : null;
}
const httpsUrl = (v) => {
  const s = text(v, GRAPH_LIMITS.url);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
};

/** { title, url } for a source, or null. */
export function checkSource(raw) {
  if (!isObject(raw)) return null;
  const title = text(raw.title, GRAPH_LIMITS.sourceTitle);
  const url = httpsUrl(raw.url);
  return title && url ? { title, url } : null;
}

/**
 * One graph, checked and tidied: { graph } or { problem }. The graph keeps only known fields;
 * origin and source are added by the caller (server/ai/graphs.js), never taken from here.
 */
export function checkGraph(raw) {
  if (!isObject(raw)) return { problem: 'not an object' };
  const type = raw.type;
  if (!GRAPH_TYPES.includes(type)) return { problem: 'unknown type' };
  const title = text(raw.title, GRAPH_LIMITS.title);
  const description = text(raw.description, GRAPH_LIMITS.description);
  if (!title || !description) return { problem: 'needs a title and a description' };
  const base = { type, title, description };
  const L = GRAPH_LIMITS;

  if (type === 'line' || type === 'bar') {
    const categories = labels(raw.categories, L.category, 2, L.categories);
    if (!categories) return { problem: 'needs 2 to 60 categories' };
    const series = checkSeries(raw.series, categories.length);
    if (!series) return { problem: 'series must match the categories' };
    return { graph: { ...base, xLabel: text(raw.xLabel, L.label) ?? '', yLabel: text(raw.yLabel, L.label) ?? '', categories, series } };
  }
  if (type === 'scatter') {
    if (!Array.isArray(raw.series) || !raw.series.length || raw.series.length > 3) return { problem: 'needs 1 to 3 series of points' };
    const series = [];
    for (const s of raw.series) {
      const pts = Array.isArray(s?.points) && s.points.length >= 2 && s.points.length <= L.points
        ? s.points.map((p) => (Array.isArray(p) && p.length === 2 && num(p[0]) !== null && num(p[1]) !== null ? [p[0], p[1]] : null))
        : null;
      if (!pts || pts.some((p) => !p)) return { problem: 'points must be [x, y] pairs' };
      // optional: a short name for each point (for example the country), shown beside it and in the table
      const labels = Array.isArray(s.labels) && s.labels.length === pts.length ? s.labels.map((l) => text(l, L.category) ?? '') : null;
      series.push({ name: text(s.name, L.name) ?? '', points: pts, ...(labels && labels.some(Boolean) ? { labels } : {}) });
    }
    return { graph: { ...base, xLabel: text(raw.xLabel, L.label) ?? '', yLabel: text(raw.yLabel, L.label) ?? '', series } };
  }
  if (type === 'climate') {
    const temperature = numbers(raw.temperature, 12);
    const rainfall = numbers(raw.rainfall, 12, { min: 0 });
    if (!temperature || !rainfall) return { problem: 'needs 12 temperatures and 12 rainfall figures' };
    return { graph: { ...base, temperature, rainfall } };
  }
  if (type === 'hydrograph') {
    const n = Array.isArray(raw.hours) ? raw.hours.length : 0;
    const hours = n >= 3 && n <= L.hours ? numbers(raw.hours, n, { min: -1000 }) : null;
    if (!hours || hours.some((h, i) => i && h <= hours[i - 1])) return { problem: 'hours must rise' };
    const discharge = numbers(raw.discharge, n, { min: 0 });
    if (!discharge) return { problem: 'needs a discharge figure for each hour' };
    const rainfall = raw.rainfall === undefined || raw.rainfall === null ? null : numbers(raw.rainfall, n, { gaps: true, min: 0 });
    if (raw.rainfall && !rainfall) return { problem: 'rainfall must match the hours' };
    // optional: daily figures (a real river's daily mean flow), and the time axis's own label
    const days = raw.timeUnit === 'days';
    const xLabel = text(raw.xLabel, L.label);
    return { graph: { ...base, hours, discharge, ...(rainfall ? { rainfall } : {}), ...(days ? { timeUnit: 'days' } : {}), ...(xLabel ? { xLabel } : {}) } };
  }
  if (type === 'pyramid') {
    const ageGroups = labels(raw.ageGroups, L.category, 2, L.ageGroups);
    if (!ageGroups) return { problem: 'needs 2 to 25 age groups' };
    const male = numbers(raw.male, ageGroups.length, { min: 0 });
    const female = numbers(raw.female, ageGroups.length, { min: 0 });
    if (!male || !female) return { problem: 'male and female must match the age groups' };
    const unit = PYRAMID_UNITS.includes(raw.unit) ? raw.unit : '%';
    return { graph: { ...base, ageGroups, male, female, unit } };
  }
  if (type === 'waveform') {
    if (!Array.isArray(raw.waves) || !raw.waves.length || raw.waves.length > L.waves) return { problem: 'needs 1 to 3 waves' };
    const waves = [];
    for (const w of raw.waves) {
      if (!WAVE_SHAPES.includes(w?.shape)) return { problem: 'unknown wave shape' };
      const cycles = num(w.cycles) ?? 2;
      const amplitude = num(w.amplitude) ?? 1;
      if (cycles < 0.5 || cycles > 10 || amplitude <= 0 || amplitude > 1) return { problem: 'cycles 0.5 to 10, amplitude up to 1' };
      waves.push({ shape: w.shape, cycles, amplitude, name: text(w.name, L.name) ?? '' });
    }
    return { graph: { ...base, waves } };
  }
  // envelope: attack, decay and release in milliseconds; sustain as a level (%)
  const [attack, decay, release] = [raw.attack, raw.decay, raw.release].map(num);
  const sustain = num(raw.sustain);
  if ([attack, decay, release].some((v) => v === null || v < 0 || v > L.envelopeMs) || sustain === null || sustain < 0 || sustain > 100) {
    return { problem: 'attack, decay and release in ms (0 to 10000); sustain 0 to 100' };
  }
  return { graph: { ...base, attack, decay, sustain, release } };
}

function checkSeries(raw, n) {
  if (!Array.isArray(raw) || !raw.length || raw.length > GRAPH_LIMITS.series) return null;
  const out = [];
  for (const s of raw) {
    const values = numbers(s?.values, n, { gaps: true });
    if (!values) return null;
    out.push({ name: text(s.name, GRAPH_LIMITS.name) ?? '', values });
  }
  return out;
}

/** Tick values for an axis from lo to hi (about 5 steps), widened to round numbers. */
export function niceScale(lo, hi, { zero = false } = {}) {
  let min = Math.min(lo, hi);
  let max = Math.max(lo, hi);
  if (zero) { min = Math.min(0, min); max = Math.max(0, max); }
  if (min === max) { max = min === 0 ? 1 : min + Math.abs(min); if (max === min) max = min + 1; }
  const raw = (max - min) / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
  return { min: start, max: end, ticks };
}

const finite = (list) => list.filter((v) => v !== null && Number.isFinite(v));

/** One wave's points (x from 0 to 1, y from -amplitude to +amplitude). */
export function wavePoints({ shape, cycles, amplitude }, steps = 240) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const x = i / steps;
    const phase = (x * cycles) % 1;
    let y;
    if (shape === 'sine') y = Math.sin(2 * Math.PI * x * cycles);
    else if (shape === 'square') y = phase < 0.5 ? 1 : -1;
    else if (shape === 'sawtooth') y = 2 * phase - 1;
    else y = phase < 0.25 ? 4 * phase : phase < 0.75 ? 2 - 4 * phase : 4 * phase - 4;
    pts.push([Number(x.toFixed(4)), Number((y * amplitude).toFixed(4))]);
  }
  return pts;
}

/** An envelope's corner points: the sustain stage is drawn as long as the longest other stage. */
export function envelopePoints({ attack, decay, sustain, release }) {
  const hold = Math.max(attack, decay, release, 100);
  const a = attack;
  const d = a + decay;
  const s = d + hold;
  return [[0, 0], [a, 100], [d, sustain], [s, sustain], [s + release, 0]];
}

/**
 * What the page draws: { kind: 'category' | 'xy' | 'pyramid', ... }. Series carry an index for their
 * colour and line style (0 to 3).
 */
export function plotModel(g) {
  const T = GRAPH_TEXT;
  if (g.type === 'line' || g.type === 'bar') {
    const all = finite(g.series.flatMap((s) => s.values));
    return {
      kind: 'category', categories: g.categories, xLabel: g.xLabel,
      axes: { y: { label: g.yLabel, ...niceScale(Math.min(...all), Math.max(...all), { zero: g.type === 'bar' }) } },
      series: g.series.map((s, i) => ({ name: s.name, values: s.values, axis: 'y', mark: g.type, index: i })),
    };
  }
  if (g.type === 'climate') {
    return {
      kind: 'category', categories: [...MONTHS], xLabel: T.months,
      axes: {
        y: { label: T.rainfall, ...niceScale(0, Math.max(...g.rainfall), { zero: true }) },
        y2: { label: T.temperature, ...niceScale(Math.min(...g.temperature, 0), Math.max(...g.temperature)) },
      },
      series: [
        { name: T.rainfall, values: g.rainfall, axis: 'y', mark: 'bar', index: 0 },
        { name: T.temperature, values: g.temperature, axis: 'y2', mark: 'line', index: 1 },
      ],
    };
  }
  if (g.type === 'hydrograph') {
    const series = [{ name: T.discharge, values: g.discharge, axis: 'y', mark: 'line', index: 0 }];
    const axes = { y: { label: T.discharge, ...niceScale(0, Math.max(...g.discharge), { zero: true }) } };
    if (g.rainfall) {
      series.unshift({ name: T.rainfall, values: g.rainfall, axis: 'y2', mark: 'bar', index: 1 });
      axes.y2 = { label: T.rainfall, ...niceScale(0, Math.max(...finite(g.rainfall)), { zero: true }) };
    }
    return { kind: 'category', categories: g.hours.map(String), xLabel: g.xLabel || (g.timeUnit === 'days' ? T.days : T.hours), axes, series };
  }
  if (g.type === 'pyramid') {
    const top = Math.max(...g.male, ...g.female);
    return {
      kind: 'pyramid', categories: g.ageGroups, unit: g.unit, xLabel: T.pyramidUnit(g.unit), yLabel: T.ageGroup,
      scale: niceScale(0, top, { zero: true }),
      left: { name: T.male, values: g.male, index: 0 }, right: { name: T.female, values: g.female, index: 1 },
    };
  }
  if (g.type === 'scatter') {
    const xs = g.series.flatMap((s) => s.points.map((p) => p[0]));
    const ys = g.series.flatMap((s) => s.points.map((p) => p[1]));
    return {
      kind: 'xy', xLabel: g.xLabel, yLabel: g.yLabel,
      x: niceScale(Math.min(...xs), Math.max(...xs)), y: niceScale(Math.min(...ys), Math.max(...ys)),
      curves: g.series.map((s, i) => ({ name: s.name, points: s.points, mark: 'dots', index: i, ...(s.labels ? { labels: s.labels } : {}) })),
    };
  }
  if (g.type === 'waveform') {
    return {
      kind: 'xy', xLabel: T.time, yLabel: T.amplitude, hideXTicks: true,
      x: { min: 0, max: 1, ticks: [] }, y: { min: -1, max: 1, ticks: [-1, 0, 1] },
      curves: g.waves.map((w, i) => ({ name: w.name || w.shape, points: wavePoints(w), mark: 'line', index: i })),
    };
  }
  const pts = envelopePoints(g);
  return {
    kind: 'xy', xLabel: T.ms, yLabel: T.level,
    x: niceScale(0, pts[pts.length - 1][0], { zero: true }), y: { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] },
    curves: [{ name: '', points: pts, mark: 'line', index: 0 }],
    marks: [[pts[1][0] / 2, T.attack], [(pts[1][0] + pts[2][0]) / 2, T.decay], [(pts[2][0] + pts[3][0]) / 2, T.sustain], [(pts[3][0] + pts[4][0]) / 2, T.release]],
  };
}

const show = (v) => (v === null || v === undefined ? '–' : String(v));

/** The graph's figures as { headers, rows } for a table, or null when it is a shape (described in words). */
export function tableModel(g) {
  const T = GRAPH_TEXT;
  if (g.type === 'line' || g.type === 'bar') {
    return { headers: [g.xLabel || '', ...g.series.map((s, i) => s.name || `${g.yLabel || 'Value'}${g.series.length > 1 ? ` ${i + 1}` : ''}`)], rows: g.categories.map((c, i) => [c, ...g.series.map((s) => show(s.values[i]))]) };
  }
  if (g.type === 'climate') return { headers: [T.months, T.temperature, T.rainfall], rows: MONTHS.map((m, i) => [m, show(g.temperature[i]), show(g.rainfall[i])]) };
  if (g.type === 'hydrograph') {
    return { headers: [g.xLabel || (g.timeUnit === 'days' ? T.days : T.hours), T.discharge, ...(g.rainfall ? [T.rainfall] : [])], rows: g.hours.map((h, i) => [show(h), show(g.discharge[i]), ...(g.rainfall ? [show(g.rainfall[i])] : [])]) };
  }
  if (g.type === 'pyramid') {
    const u = g.unit === '%' ? ' (%)' : ` (${g.unit})`;
    return { headers: [T.ageGroup, `${T.male}${u}`, `${T.female}${u}`], rows: g.ageGroups.map((a, i) => [a, show(g.male[i]), show(g.female[i])]) };
  }
  if (g.type === 'scatter') {
    const named = g.series.some((s) => s.labels);
    return {
      headers: [...(g.series.length > 1 ? [''] : []), ...(named ? [''] : []), g.xLabel || 'x', g.yLabel || 'y'],
      rows: g.series.flatMap((s) => s.points.map((p, i) => [...(g.series.length > 1 ? [s.name] : []), ...(named ? [s.labels?.[i] ?? ''] : []), show(p[0]), show(p[1])])),
    };
  }
  if (g.type === 'envelope') {
    return { headers: [T.attack, T.decay, T.sustain, T.release], rows: [[`${g.attack} ms`, `${g.decay} ms`, `${g.sustain}%`, `${g.release} ms`]] };
  }
  return null;
}

/** A short plain-text account of a graph, for the live check and the server log tests. */
export function graphSummary(g) {
  const t = tableModel(g);
  const figures = t ? t.rows.slice(0, 30).map((r) => r.join(' ')).join('; ') : g.waves.map((w) => `${w.shape} wave, ${w.cycles} cycles`).join('; ');
  return `${g.title} (${g.type}). ${g.description} Figures: ${figures}`;
}
