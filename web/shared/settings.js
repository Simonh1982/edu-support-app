// WP-121 (build spec §30, §32, §33; owner's choices A1, B1, C1): the wording for Settings. No DOM here,
// so it can be tested in Node. PRESENTATION_CHOICES copies the keys and values of server/ai/prompt.js
// PRESENTATION_WORDINGS (checked by test/settings.test.js); the accessibility keys come from
// ./accessibility.js.

/** Each accessibility setting: its label and the words for each choice, in the order shown. */
export const ACCESSIBILITY_CHOICES = Object.freeze([
  { key: "textSize", label: "Text size", choices: { standard: "Standard", large: "Large", larger: "Larger", "x-large": "Extra large", largest: "Largest" } },
  { key: "font", label: "Font", choices: { standard: "Standard", "dyslexia-friendly": "Dyslexia-friendly" } },
  { key: "lineSpacing", label: "Space between lines", choices: { standard: "Standard", wide: "Wide", wider: "Wider" } },
  { key: "paragraphSpacing", label: "Space between paragraphs", choices: { standard: "Standard", wide: "Wide", wider: "Wider" } },
  { key: "theme", label: "Colours", choices: { system: "Match my device", light: "Light", dark: "Dark", cream: "Cream" } },
  { key: "contrast", label: "Contrast", choices: { standard: "Standard", high: "High" } },
]);

/** Each presentation choice: "" is "no preference" (nothing is added to the tutor's instructions). */
export const PRESENTATION_CHOICES = Object.freeze([
  { key: "paragraphLength", label: "Paragraph length", choices: { short: "Short", medium: "Medium" } },
  { key: "numberedSteps", label: "Numbered steps", choices: { on: "Use them", off: "Don't use them" } },
  { key: "bullets", label: "Bullet points", choices: { fewer: "Fewer", more: "More" } },
  { key: "explanations", label: "Explanations", choices: { brief: "Brief", fuller: "Fuller" } },
]);

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
// "Sam and Alex are told", "a parent is told": the verb agrees with the label
const plural = (label) => /\band\b|\s&\s/i.test(label ?? "");

export const SETTINGS_TEXT = Object.freeze({
  heading: "Settings",
  intro: "Change how the app looks and how the tutor explains things. Your choices are saved and follow you to your other devices.",
  waiting: "Your settings can be changed once the tutor is ready.",
  loading: "Loading your settings…",
  failed: "Your settings couldn't be loaded. Try again in a minute.",
  saveFailed: "That couldn't be saved. Check your connection, then try again.",
  saving: "Saving…",
  saved: "Saved.",
  // Accessibility
  accessHeading: "Accessibility",
  accessIntro: "Changes show straight away.",
  motion: "Reduce movement",
  motionHint: "When this is off, the app follows your device's own setting.",
  reset: "Back to standard",
  // How the tutor presents things
  presentHeading: "How the tutor presents things",
  presentIntro: "Changes apply from the tutor's next reply.",
  noPreference: "No preference",
  // What the app knows about you
  knowsHeading: "What the app knows about you",
  keptHeading: "What's kept",
  kept: [
    "Your tasks, plans, drafts and the tutor's feedback.",
    "Your notes, saved sources and answers to the tutor's questions.",
    "Your chats with the tutor.",
    "Photos and files you send.",
    "Your subjects, units and these settings.",
    "When you're busy and when you study, if you add them. Timetable screenshots are read once and not kept.",
  ],
  keptWhere: "They're kept in a private store that only the app and the person who looks after it can open.",
  tutorHeading: "What the tutor is sent",
  tutor: "Only what the chat you're in needs: the task or topic, your recent messages, the notes and sources that go with it, and how you like things presented. Never your other tasks, your history or anything in this section.",
  alertsHeading: (labels) => `When ${labels.parent} ${plural(labels.parent) ? "are" : "is"} told`,
  alerts: (labels) => `If something you type sounds like you're upset about something personal, or might not be safe, the app lets ${labels.parent} know. The alert gives the date and how serious it seemed, never your words, and those messages aren't saved.`,
  alertsNote: "The app can get this wrong either way, so if something's wrong, talk to someone you trust.",
  seesHeading: (labels) => `What ${labels.parent} ${plural(labels.parent) ? "see" : "sees"}`,
  sees: (labels) => `Only those alerts. ${cap(labels.parent)} can't open your chats, work, notes or marks in the app.`,
  howLongHeading: "How long things are kept",
  howLong: (r) => [
    `A task's chats, photos and files, and copies attached to its sources: ${r.afterTaskDone} days after the task is marked submitted or done. Using one of its chats starts the ${r.afterTaskDone} days again, and nothing goes while the task is active.`,
    `The same things with no task: ${r.noTask} days after they were last used or sent.`,
    "Tasks, plans, drafts, feedback, notes, sources and your answers stay as your learning history.",
  ],
  deleteHeading: "Deleting things",
  deleting: (labels) => `You can delete chats, tasks, notes, sources, drafts, photos and files yourself, from the menu or their page. A backup copy stays in the app's history; ask ${labels.parent} if you want it erased completely.`,
});

/** The text for a choice's value, or the "no preference" text. */
export function choiceText(entry, value) {
  return Object.hasOwn(entry.choices, value ?? "") ? entry.choices[value] : SETTINGS_TEXT.noPreference;
}
