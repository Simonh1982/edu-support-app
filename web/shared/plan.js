// WP-116: Plan my answer, for the page (build spec §9.2). No imports, no DOM. PLAN_SECTIONS and the
// limits are copies of server/domain/plan.js; test/plan.test.js checks they match.

export const PLAN_SECTIONS = Object.freeze([
  Object.freeze({ key: "mainPoint", label: "What is your main point?" }),
  Object.freeze({ key: "evidence", label: "What evidence supports it?" }),
  Object.freeze({ key: "otherView", label: "Is there another view?" }),
  Object.freeze({ key: "answersQuestion", label: "How does this answer the question?" }),
  Object.freeze({ key: "judgement", label: "What judgement can you justify?" }),
]);
export const PLAN_SECTION_MAX = 3000;
export const GAP_MAX = 300;

export const PLAN_TEXT = Object.freeze({
  heading: "Your plan for this task",
  intro: "Your own words, in short notes. The tutor won't fill these in for you.",
  hints: Object.freeze({
    mainPoint: "One sentence: what you are arguing.",
    evidence: "Facts, examples, data or quotes you will use. Name where they come from.",
    otherView: "What might someone who disagrees say?",
    answersQuestion: "Link your point back to the exact words of the question.",
    judgement: "How far do you agree, and why?",
  }),
  save: "Save the plan",
  saving: "Saving…",
  saved: "Plan saved.",
  unsaved: "You have changes that aren't saved yet.",
  tooLong: (max) => `Please keep each part under ${max.toLocaleString("en-GB")} characters.`,
  failed: "That didn't work. Please try again.",
  viewOnly: "The tutor is resting, so your plan can't be changed just now.",
  // pinned references (§29: pinned, never inserted)
  pinnedHeading: "Pinned for reference",
  pinnedNone: "Nothing pinned yet. Pin notes, quotes or summaries below, to keep them beside your plan.",
  pinHeading: "Pin from your notes",
  pinNone: "No notes for this task yet.",
  pin: "Pin",
  unpin: "Unpin",
  // gaps (§9.2: identify gaps requiring further research)
  gapsHeading: "Gaps to look into",
  gapsNone: "No gaps listed.",
  gapLabel: "Add a gap",
  gapHint: "Something you still need to find out or decide.",
  addGap: "Add",
  done: "Done",
  remove: "Remove",
  fromTutor: "Question from the tutor",
  findGaps: "What's missing?",
  finding: "Looking at your plan… this can take a minute.",
  findHint: "The tutor reads your plan and asks what you still need to find out. It won't answer for you.",
  needText: "Type something first.",
  // WP-137 (A-016)
  fitting: "Fitting the sections to this task…",
  fitNote: "Fit the sections to this kind of work? Your words are kept: anything that doesn't fit moves to Other notes.",
  fit: "Fit the sections",
  addSection: "Add a section",
  addSectionButton: "Add",
  removeSection: "Remove this section",
  removed: "Section removed. Anything you'd written is in Other notes.",
  autosaved: "Saved.",
  // WP-145 (A-021): Gather my thoughts
  gatherHeading: "Gather my thoughts",
  gatherHint: "The tutor looks through what you've written in your chats on this task and suggests where each point fits in your plan. Only your own words, exactly as you wrote them. You decide what goes in.",
  gather: "Gather my thoughts",
  gathering: "Looking through your chats… this can take a minute.",
  proposalsHeading: "Thoughts from your chats",
  proposalsHint: "Keep puts your words at the end of that section's box, where you can edit them. Choose another section, or leave it out.",
  suggestedFor: (label) => `Suggested for: ${label}`,
  levels: Object.freeze({ developed: "Well developed", "getting-there": "Getting there", early: "Early idea" }),
  earlierVersion: "Earlier version",
  notPlaced: "Not placed yet",
  notPlacedHint: "These didn't fit a section. Choose one, or leave them out.",
  sectionLabel: "Section",
  chooseSection: "Choose a section",
  keep: "Keep",
  leaveOut: "Leave out",
  fromChats: "From your chats",
  moveTo: "Move to",
  removeThought: "Remove",
  cut: "(part of a longer message)",
  routeNames: Object.freeze({ research: "research chat", plan: "planning chat", review: "review chat" }),
  comments: "Ask the tutor how to develop these",
  commenting: "The tutor is reading your plan… this can take a minute or two.",
  commentsHint: "One comment for each section: what you have, what's missing for the question, and one thing to do. It won't write it for you.",
  commentLabel: "Tutor's comment:",
  // WP-146 (A-021 §5): Download my notes
  downloadHeading: "Download my notes",
  downloadHint: "A Word file of your plan, with the question, the brief, your words in each section and the tutor's comments in the margin. It's notes, not a draft.",
  download: "Download my notes (Word)",
  downloading: "Making your file…",
  downloaded: (name) => `Downloaded: ${name}. On a shared computer, delete it from Downloads when you've finished.`,
});

/** "(research chat, 28 Nov)" for a gathered thought's source. */
export function thoughtSource(source) {
  const name = PLAN_TEXT.routeNames[source?.route] ?? "chat";
  const at = new Date(source?.at ?? "");
  const day = Number.isNaN(at.getTime()) ? "" : new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" }).format(at);
  return `(${[name, day].filter(Boolean).join(", ")})`;
}

/**
 * The sections he has changed, ready to send, or { error }. values: { key: text }. layout (WP-137):
 * the plan's sections as the server sends them ({ key, max }); the original five when not given.
 */
export function planChanges(values, saved = {}, layout = null) {
  const sections = {};
  const list = Array.isArray(layout) && layout.length ? layout : PLAN_SECTIONS.map(({ key }) => ({ key, max: PLAN_SECTION_MAX }));
  for (const { key, max = PLAN_SECTION_MAX } of list) {
    const value = String(values?.[key] ?? "").trim();
    if (value.length > max) return { error: PLAN_TEXT.tooLong(max), field: key };
    if (value !== String(saved?.[key] ?? "").trim()) sections[key] = value;
  }
  return { sections };
}

/** A gap he typed, ready to send, or { error }. */
export function checkGap(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return { error: PLAN_TEXT.needText };
  if (text.length > GAP_MAX) return { error: PLAN_TEXT.tooLong(GAP_MAX) };
  return { text };
}
