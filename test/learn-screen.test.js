// WP-119b (A-023 §2, §4): Learn something on the page. The start card, question cards with one-tap
// confidence, the mark line, "Learn this", and the route listing a subject's topics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchApiRoute, handleApi } from '../server/api.js';
import { LEARN_TEXT, CONFIDENCE_CHOICES, learnStart, questionCard, markLine } from '../web/learn-parts.js';
import { CONFIDENCE } from '../server/domain/knowledge.js';
import { turnFromReply, turnsFromServer } from '../web/shared/conversation.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
class El {
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, dataset: {}, listeners: {}, value: '', ownText: '', disabled: false, open: false }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  append(...n) { this.children.push(...n); }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
}
const doc = { createElement: (t) => new El(t) };
const buttons = (el) => el.all((e) => e.tagName === 'BUTTON');

test('the start card: recent topics, choose a subject then a topic, then the three options', () => {
  const calls = [];
  const on = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, ...a]) });
  let card = learnStart(doc, { state: { topic: null, subject: 'geo', topics: [{ id: 'geo-1-5', title: 'Tectonic hazard profiles' }] }, recent: [{ id: 'geo-1-4', title: 'Hazards, vulnerability, resilience and disaster' }], subjects: [{ id: 'geo', label: 'Geography' }], on });
  buttons(card).find((b) => b.textContent === 'Hazards, vulnerability, resilience and disaster').listeners.click();
  assert.deepEqual(calls.at(-1), ['pickTopic', { id: 'geo-1-4', title: 'Hazards, vulnerability, resilience and disaster' }]);
  const topic = card.all((e) => e.attributes.id === 'learn-topic')[0];
  const use = buttons(card).find((b) => b.textContent === LEARN_TEXT.use);
  assert.equal(use.disabled, true);
  topic.value = 'geo-1-5';
  topic.listeners.change();
  use.listeners.click();
  assert.deepEqual(calls.at(-1), ['pickTopic', { id: 'geo-1-5', title: 'Tectonic hazard profiles' }]);
  card = learnStart(doc, { state: { topic: { id: 'geo-1-5', title: 'Tectonic hazard profiles' } }, canCarryOn: () => false, on });
  assert.deepEqual(buttons(card).map((b) => b.textContent), [LEARN_TEXT.quick, LEARN_TEXT.sources, LEARN_TEXT.change], 'no Continue without an earlier Learn chat');
  card = learnStart(doc, { state: { topic: { id: 'geo-1-5', title: 'Tectonic hazard profiles' } }, canCarryOn: () => true, on });
  assert.ok(buttons(card).some((b) => b.textContent === LEARN_TEXT.carryOn));
  assert.equal(LEARN_TEXT.quickText('Tectonic hazard profiles'), 'Give me a quick introduction to Tectonic hazard profiles.');
});

test('the question card: his answer, one tap for how sure he is (the server\'s words), Check my answer; answered once', () => {
  assert.deepEqual(CONFIDENCE_CHOICES.map(([v]) => v), [...CONFIDENCE]);
  const changes = [];
  let submitted = 0;
  const q = { id: 'q_1', prompt: 'About how many times more energy does a magnitude 7 earthquake release than a magnitude 5?', marks: 1, number: 1, of: 3 };
  const card = questionCard(doc, q, { form: { confidence: 'unsure' }, on: { change: (c) => changes.push(c), submit: () => { submitted += 1; } } });
  assert.match(card.textContent, /^Question 1 of 3 · 1 markAbout how many times more energy/);
  const sure = buttons(card).filter((b) => b.dataset.confidence);
  assert.deepEqual(sure.map((b) => [b.textContent, b.attributes['aria-pressed']]), [['Guess', 'false'], ['Unsure', 'true'], ['Fairly sure', 'false'], ['Knew it', 'false']]);
  sure[2].listeners.click();
  sure[1].listeners.click();
  assert.deepEqual(changes, [{ confidence: 'fairly-sure' }, { confidence: null }], 'tapping the chosen one clears it');
  card.all((e) => e.tagName === 'FORM')[0].listeners.submit({ preventDefault() {} });
  assert.equal(submitted, 1);
  assert.match(questionCard(doc, q, { done: true, on: {} }).textContent, /Answered\.$/);
  assert.equal(markLine({ correct: true, marks: 1 }), 'Right · 1 mark');
  assert.equal(markLine({ correct: false, marks: 0 }), 'Not quite · 0 marks');
  assert.equal(markLine({ correct: null }), null);
});

test('turns carry the question card and the mark; reopened turns say whether it was answered', () => {
  const t = turnFromReply({ id: 'turn_1', reply: 'Try this.', question: { id: 'q_1', prompt: 'Define magnitude.', marks: 2, number: 1, of: 2, markingPoints: ['never shown'] }, answered: { correct: true, marks: 2 } });
  assert.deepEqual(t.question, { id: 'q_1', prompt: 'Define magnitude.', marks: 2, number: 1, of: 2 });
  assert.deepEqual(t.answered, { correct: true, marks: 2 });
  const [r] = turnsFromServer({ turns: [{ id: 'turn_1', reply: 'x', question: { id: 'q_1', prompt: 'Define magnitude.' }, questionAnswered: true }] });
  assert.equal(r.questionAnswered, true);
});

test('the topics route lists a subject\'s topics from the course outline; the page wires it all up', async () => {
  const curriculum = {
    qualifications: new Map([['demo-geo', { id: 'demo-geo' }]]),
    topics: new Map([['geo-1-5', { id: 'geo-1-5', qualId: 'demo-geo', title: 'Tectonic hazard profiles', record: { kind: 'key idea' } }], ['dr-1', { id: 'dr-1', qualId: 'demo-drama', title: 'Other', record: {} }]]),
  };
  const call = (url) => handleApi({ match: matchApiRoute('GET', url.split('?')[0]), pass: { role: 'learner' }, store: { status: () => ({ ready: true }) }, query: new URLSearchParams(url.split('?')[1] ?? ''), getCurriculum: () => curriculum, log: { log() {}, error() {} } });
  assert.deepEqual((await call('/api/curriculum/topics?qualId=demo-geo')).body, { topics: [{ id: 'geo-1-5', title: 'Tectonic hazard profiles', kind: 'key idea' }] });
  assert.equal((await call('/api/curriculum/topics?qualId=nope')).status, 404);
  const parent = await handleApi({ match: matchApiRoute('GET', '/api/curriculum/topics'), pass: { role: 'parent' }, store: { status: () => ({ ready: true }) }, query: new URLSearchParams('qualId=demo-geo'), getCurriculum: () => curriculum });
  assert.equal(parent.status, 403);
  const app = read('web/chat-app.js');
  assert.match(app, /if \(view\.kind === "new" && pendingRoute === "learn"\)/);
  assert.match(app, /const extra = \{ answerTo: q\.id, timeMs:/);
  assert.match(app, /LEARN_TEXT\.learnThis/);
  assert.doesNotMatch(read('web/learn-parts.js'), /innerHTML|confirm\(/);
});
