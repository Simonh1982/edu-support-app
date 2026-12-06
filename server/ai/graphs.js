// WP-153 (A-033 §3): the graphs a tutor reply asks the page to draw. The server, never the tutor,
// decides each graph's origin and so the label under it:
// - a datasetId found in the checked data library → the library's own figures and source ("library");
// - waveforms and envelopes → "shape" (a typical shape);
// - a source the tutor names, kept only when a web tool really ran for this reply → "web" (not yet checked);
// - anything else → "illustrative" (figures are approximate), with any claimed source dropped.
import { checkGraph, checkSource, graphSummary, GRAPH_LIMITS, SHAPE_TYPES, DATASET_ID_PATTERN } from '../../web/shared/graph.js';

/**
 * rawList: the reply's "graphs" value. datasets: Map(id → dataset) from server/domain/datasets.js.
 * webUsed: a web tool ran on the try that gave this reply. Returns { graphs, dropped }.
 */
export function resolveGraphs(rawList, { datasets = new Map(), webUsed = false } = {}) {
  const out = [];
  let dropped = 0;
  for (const raw of Array.isArray(rawList) ? rawList.slice(0, GRAPH_LIMITS.perReply) : []) {
    const id = typeof raw?.datasetId === 'string' ? raw.datasetId.trim() : '';
    const dataset = DATASET_ID_PATTERN.test(id) ? datasets.get(id) : null;
    if (dataset) {
      out.push({ ...dataset.graph, datasetId: dataset.id, origin: 'library', source: { ...dataset.source } });
      continue;
    }
    const { graph } = checkGraph(raw);
    if (!graph) { dropped += 1; continue; }
    if (SHAPE_TYPES.includes(graph.type)) { out.push({ ...graph, origin: 'shape', source: null }); continue; }
    const source = webUsed ? checkSource(raw.source) : null;
    out.push({ ...graph, origin: source ? 'web' : 'illustrative', source });
  }
  if (Array.isArray(rawList) && rawList.length > GRAPH_LIMITS.perReply) dropped += rawList.length - GRAPH_LIMITS.perReply;
  return { graphs: out, dropped };
}

/** A saved or shown graph, checked again (records are data): the graph, or null. */
export function storedGraph(raw) {
  const { graph } = checkGraph(raw);
  if (!graph) return null;
  const origin = ['library', 'web', 'illustrative', 'shape'].includes(raw.origin) ? raw.origin : 'illustrative';
  const source = origin === 'library' || origin === 'web' ? checkSource(raw.source) : null;
  return {
    ...graph,
    ...(origin === 'library' && DATASET_ID_PATTERN.test(String(raw.datasetId ?? '')) ? { datasetId: raw.datasetId } : {}),
    origin: (origin === 'library' || origin === 'web') && !source ? 'illustrative' : origin,
    source,
  };
}

export const storedGraphs = (list) => (Array.isArray(list) ? list.slice(0, GRAPH_LIMITS.perReply).map(storedGraph).filter(Boolean) : []);

const ORIGIN_WORDS = Object.freeze({
  library: 'real data from the checked library',
  web: 'figures found on the web',
  illustrative: 'illustrative figures',
  shape: 'a typical shape',
});

/** The graphs as text after a reply, so the live check reads them with it (A-033 §4). */
export function graphLines(graphs) {
  if (!Array.isArray(graphs) || !graphs.length) return '';
  return `\n\nGraphs drawn with this reply:\n${graphs.map((g) => `- ${graphSummary(g)} [${ORIGIN_WORDS[g.origin] ?? 'illustrative figures'}]`).join('\n')}`;
}
