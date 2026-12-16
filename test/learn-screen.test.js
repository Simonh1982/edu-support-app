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
  constructor(tag) { Object.assign(this, { tagName: tag.toUpperCase(), children: [], attributes: {}, dataset: {}, listeners: {}, value: '', ownText: '', disabled: false, open: false, className: '' }); }
  set textContent(v) { this.ownText = String(v); this.children = []; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  setAttribute(n, v) { this.attributes[n] = String(v); }
  append(...n) { this.children.push(...n); }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  all(match) { const out = []; const walk = (el) => { for (const c of el.children) { if (match(c)) out.push(c); walk(c); } }; walk(this); return out; }
}
const doc = { createElement: (t) => new El(t) };
const buttons = (el) => el.all((e) => e.tagName === 'BUTTON');

test('the Learn and revise picker (WP-160, A-039 §3): subject chips, unit, topic, Learn | Revise, activity cards', () => {
  const calls = [];
  const on = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, ...a]) });
  const byId = (c, id) => c.all((e) => e.attributes.id === id)[0];
  const t5 = { id: 'geo-1-5', title: 'Tectonic hazard profiles' };
  const units = [
    { id: 'geo-1', code: 'Topic 1', title: 'Tectonic Processes and Hazards', current: true, topics: [t5, { id: 'geo-1-6', title: 'Disaster management' }] },
    { id: 'geo-2b', code: 'Topic 2B', title: 'Coastal Landscapes and Change', current: false, topics: [{ id: 'geo-2b-5', title: 'Sediment transport' }] },
  ];
  const subjects = [{ id: 'geo', label: 'Geography' }, { id: 'eng', label: 'English Literature' }];
  // nothing chosen: the subject chips, and no recent-topic chips (owner's choice 5)
  let card = learnStart(doc, { state: { topic: null, subject: null }, subjects, on });
  assert.equal(card.all((e) => e.tagName === 'H1')[0].textContent, 'What would you like to learn or revise?');
  const chips = card.all((e) => e.attributes['data-subject']);
  assert.deepEqual(chips.map((c) => [c.textContent, c.attributes['aria-pressed']]), [['Geography', 'false'], ['English Literature', 'false']]);
  assert.ok(!byId(card, 'learn-topic'), 'no topic list until a subject is chosen');
  chips[0].listeners.click();
  assert.deepEqual(calls.at(-1), ['pickSubject', 'geo']);
  // a subject: Unit (Whole subject first), then Topic (all of them first, under unit headings)
  card = learnStart(doc, { state: { topic: null, subject: 'geo', topics: [], units, unit: null }, subjects, on });
  assert.equal(card.all((e) => e.attributes['data-subject'] === 'geo')[0].attributes['aria-pressed'], 'true');
  const unit = byId(card, 'learn-unit');
  assert.deepEqual(unit.children.map((o) => o.textContent), ['Whole subject', 'Topic 1: Tectonic Processes and Hazards (studying now)', 'Topic 2B: Coastal Landscapes and Change']);
  unit.value = 'geo-2b';
  unit.listeners.change();
  assert.deepEqual(calls.at(-1), ['pickUnit', 'geo-2b']);
  let topic = byId(card, 'learn-topic');
  assert.equal(topic.children[0].textContent, 'All topics in this subject');
  assert.equal(topic.all((e) => e.tagName === 'OPTGROUP').length, 2);
  topic.value = 'geo-1-5';
  topic.listeners.change();
  assert.deepEqual(calls.at(-1), ['pickTopic', t5]);
  topic.value = '';
  topic.listeners.change();
  assert.deepEqual(calls.at(-1), ['pickTopic', null]);
  // one unit: its topics only
  card = learnStart(doc, { state: { topic: null, subject: 'geo', topics: [], units, unit: 'geo-1' }, subjects, on });
  topic = byId(card, 'learn-topic');
  assert.deepEqual(topic.children.map((o) => o.textContent), ['All topics in this unit', 'Tectonic hazard profiles', 'Disaster management']);
  // a topic, on Learn: the switch, then the Learn activities (Test my knowledge, A1)
  card = learnStart(doc, { state: { topic: t5, mode: 'learn', subject: 'geo', topics: [], units, unit: 'geo-1' }, subjects, canCarryOn: () => false, on });
  assert.equal(byId(card, 'learn-topic').value, 'geo-1-5');
  assert.deepEqual([byId(card, 'learn-learn').attributes['aria-pressed'], byId(card, 'learn-revise').attributes['aria-pressed']], ['true', 'false']);
  assert.deepEqual(card.all((e) => e.className?.startsWith?.('activity') && e.tagName === 'BUTTON').map((b) => b.attributes.id), ['learn-quick', 'learn-sources', 'learn-test'], 'no Continue without an earlier Learn chat');
  assert.match(byId(card, 'learn-quick').textContent, /^Quick introductionA short explanation/);
  byId(card, 'learn-revise').listeners.click();
  assert.deepEqual(calls.at(-1), ['chooseMode', 'revise']);
  const before = calls.length;
  byId(card, 'learn-learn').listeners.click();
  assert.equal(calls.length, before, 'the chosen side does nothing');
  card = learnStart(doc, { state: { topic: t5, mode: 'learn' }, canCarryOn: (id, route) => route === 'learn', on });
  byId(card, 'learn-carry-on').listeners.click();
  assert.deepEqual(calls.at(-1), ['carryOn', 'learn']);
  assert.equal(LEARN_TEXT.quickText('Tectonic hazard profiles'), 'Give me a quick introduction to Tectonic hazard profiles.');
  assert.equal(LEARN_TEXT.testText('Tectonic hazard profiles'), 'Test my knowledge of Tectonic hazard profiles.');
  // Revise: Review the topic leads; Flashcards always; Continue previous revision when there is one
  card = learnStart(doc, { state: { topic: t5, mode: 'revise' }, canCarryOn: (id, route) => route === 'revise', on });
  assert.deepEqual(card.all((e) => e.tagName === 'BUTTON' && /\bactivity\b/.test(e.className)).map((b) => b.attributes.id), ['learn-review', 'learn-flashcards', 'learn-carry-on']);
  assert.match(byId(card, 'learn-review').className, /\blead\b/);
  byId(card, 'learn-carry-on').listeners.click();
  assert.deepEqual(calls.at(-1), ['carryOn', 'revise']);
  byId(card, 'learn-review').listeners.click();
  assert.deepEqual(calls.at(-1), ['review']);
  // the page: the remembered subject (3A), Revise when he has met the topic (4A), no composer while he blurts
  const app = read('web/chat-app.js');
  assert.match(app, /const SUBJECT_KEY = "edu-support\.learn\.subject";/);
  assert.match(app, /local\.setItem\(SUBJECT_KEY, id\)/);
  assert.match(app, /return \(label && label !== "not-started"\) \|\| menuData\.topics\.some\(\(x\) => x\.id === topicId\) \? "revise" : "learn";/);
  assert.match(app, /pickTopic: \(t\) => \{ learn = \{ \.\.\.learn, topic: t \? \{ id: t\.id, title: t\.title \} : null, mode: t \? defaultMode\(t\.id\) : null/);
  assert.match(app, /!\(view\.kind === "new" && pendingRoute === "learn" && learn\.blurt\)/);
});

test('Review the topic (A-027 §3): blurt first, or skip; what is sent', () => {
  const calls = [];
  const on = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, ...a]) });
  const card = learnStart(doc, { state: { topic: { id: 'geo-1-5', title: 'Tectonic hazard profiles' }, mode: 'revise', blurt: true }, on });
  const area = card.all((e) => e.attributes.id === 'learn-blurt')[0];
  assert.ok(area, 'a box to write in');
  assert.match(card.textContent, /Write down everything you remember about Tectonic hazard profiles\. Rough notes are fine\./);
  area.value = '  Magnitude, depth, speed of onset; Pacific ring of fire  ';
  card.all((e) => e.tagName === 'FORM')[0].listeners.submit({ preventDefault() {} });
  assert.deepEqual(calls.at(-1), ['sendReview', 'Magnitude, depth, speed of onset; Pacific ring of fire']);
  buttons(card).find((b) => b.textContent === LEARN_TEXT.blurtSkip).listeners.click();
  assert.deepEqual(calls.at(-1), ['sendReview', '']);
  assert.equal(LEARN_TEXT.reviewText('Tectonic hazard profiles', ''), 'Help me revise Tectonic hazard profiles: give me an overview.');
  assert.equal(LEARN_TEXT.reviewText('Tectonic hazard profiles', 'Magnitude'), "Help me revise Tectonic hazard profiles. Here's what I remember:\n\nMagnitude");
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
  assert.deepEqual((await call('/api/curriculum/topics?qualId=demo-geo')).body.topics, [{ id: 'geo-1-5', title: 'Tectonic hazard profiles', kind: 'key idea' }]);
  assert.equal((await call('/api/curriculum/topics?qualId=nope')).status, 404);
  const parent = await handleApi({ match: matchApiRoute('GET', '/api/curriculum/topics'), pass: { role: 'parent' }, store: { status: () => ({ ready: true }) }, query: new URLSearchParams('qualId=demo-geo'), getCurriculum: () => curriculum });
  assert.equal(parent.status, 403);
  const app = read('web/chat-app.js');
  assert.match(app, /if \(view\.kind === "new" && pendingRoute === "learn"\)/);
  assert.match(app, /const extra = \{ answerTo: q\.id, timeMs:/);
  assert.match(app, /LEARN_TEXT\.learnTopic\], \["revise", LEARN_TEXT\.reviseTopic\]/, 'the topic page offers both');
  assert.match(app, /sendReview: \(blurt\) => sendText\(LEARN_TEXT\.reviewText\(learn\.topic\.title, blurt\), \{ topicId: learn\.topic\.id, route: "revise" \}\)/);
  assert.match(app, /if \(pendingRoute === "learn" && learn\.mode === "revise"\) return "revise";/);
  assert.doesNotMatch(read('web/learn-parts.js'), /innerHTML|confirm\(/);
});

test('WP-160b (owner\'s requests): the options prompt at the foot; Your topics folded and filtered; the bar steps aside while typing', () => {
  const card = learnStart(doc, { state: { topic: null, subject: null }, subjects: [{ id: 'geo', label: 'Geography' }], nudge: { text: 'Choose your options', button: 'Choose' }, on: {} });
  assert.equal(card.children.at(-1).className, 'learn-nudge', 'the prompt is last on the card, just above his topics');
  const app = read('web/chat-app.js');
  assert.match(app, /menuData\.topics\.filter\(\(t\) => !learn\.subject \|\| t\.qualId === learn\.subject\)/, 'only the chosen subject\'s topics');
  assert.match(app, /const d = make\(doc, "details", \{ className: "more" \}\);/, 'each unit or subject is a fold');
  assert.match(app, /const on = phone\(\) && typingField\(doc\.activeElement\) && keyboardUp\(\);/, 'only with the keyboard really up');
  assert.match(app, /const peek = dy < -12 \? true : dy > 12 \? false : null;/, 'scrolling up brings the bar back');
  assert.match(read('web/chat.css'), /\.shell\.typing:not\(\.bar-peek\) \.tabbar \{\s*display: none;/);
});
