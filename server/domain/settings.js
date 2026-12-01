// WP-121 (build spec §30, §32, §33; owner's choices A1, B1, C1): his own settings. Learner only.
// GET gives his accessibility and presentation choices, the parent label and how long things are kept;
// PATCH saves either set of choices into the private settings (profile/accessibility.json and the
// presentation part of profile/learner.json, keeping its other fields). Only the known keys and
// values are accepted. The event holds the names of the settings changed, never their values.
import { bad, plainObject, onlyKeys } from './fields.js';
import { ACCESSIBILITY_OPTIONS, ACCESSIBILITY_DEFAULTS, normaliseAccessibility } from '../../web/shared/accessibility.js';
import { PRESENTATION_WORDINGS, normalisePresentation, loadProfileSettings, PROFILE_FILES } from '../ai/prompt.js';
import { RETENTION_DAYS } from '../config.js';
import { ukIso, SCHEMA_VERSION } from '../storage/records.js';

export const ACCESSIBILITY_FILE = 'profile/accessibility.json';
const RECORD_KEYS = ['id', 'createdAt', 'updatedAt', 'createdBy', 'schemaVersion'];

/** His settings for the Settings page. */
export async function getSettings(store) {
  const profile = await loadProfileSettings({ storageDir: store.dir });
  return {
    accessibility: normaliseAccessibility(await store.read(ACCESSIBILITY_FILE)),
    presentation: normalisePresentation(profile.presentation),
    labels: profile.labels,
    retention: { ...RETENTION_DAYS },
  };
}

// a choice: a known value, or (presentation only) null for "no preference"
function checked(changes, options, name, { allowNull = false, booleans = [] } = {}) {
  plainObject(changes, name);
  onlyKeys(changes, [...Object.keys(options), ...booleans], name);
  for (const [key, value] of Object.entries(changes)) {
    if (booleans.includes(key)) {
      if (typeof value !== 'boolean') throw bad(`${name}: ${key} must be true or false`);
    } else if (!(allowNull && value === null) && !(typeof value === 'string' && Object.hasOwn(options[key], value))) {
      throw bad(`${name}: ${key} isn't one of the choices`);
    }
  }
  return changes;
}

const stamp = (current, now) => ({
  id: current?.id ?? null,
  createdAt: current?.createdAt ?? ukIso(now),
  updatedAt: ukIso(now),
  createdBy: current?.createdBy ?? 'learner',
  schemaVersion: current?.schemaVersion ?? SCHEMA_VERSION,
});
const without = (record, keys) => Object.fromEntries(Object.entries(record ?? {}).filter(([k]) => !keys.includes(k)));

/** body: { accessibility?: { key: value }, presentation?: { key: value | null } }. Returns getSettings(). */
export async function updateSettings(store, body, { now = new Date() } = {}) {
  plainObject(body, 'settings');
  onlyKeys(body, ['accessibility', 'presentation'], 'settings');
  const changed = [];
  if (body.accessibility !== undefined) {
    const changes = checked(body.accessibility, ACCESSIBILITY_OPTIONS, 'accessibility', { booleans: ['reducedMotion'] });
    const current = await store.read(ACCESSIBILITY_FILE);
    const next = { ...ACCESSIBILITY_DEFAULTS, ...normaliseAccessibility(current), ...changes };
    const record = { ...stamp(current, now), ...next };
    record.id ??= 'accessibility';
    await store.put(ACCESSIBILITY_FILE, record);
    changed.push(...Object.keys(changes).map((k) => `accessibility.${k}`));
  }
  if (body.presentation !== undefined) {
    const changes = checked(body.presentation, PRESENTATION_WORDINGS, 'presentation', { allowNull: true });
    const current = await store.read(PROFILE_FILES.learner);
    const presentation = { ...normalisePresentation(current?.presentation) };
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) delete presentation[key];
      else presentation[key] = value;
    }
    // his labels and anything else in the file are kept as they are
    const record = { ...stamp(current, now), ...without(current, RECORD_KEYS), presentation };
    record.id ??= 'learner';
    await store.put(PROFILE_FILES.learner, record);
    changed.push(...Object.keys(changes).map((k) => `presentation.${k}`));
  }
  if (changed.length) await store.logEvent('settings.updated', { createdBy: 'learner', links: {}, payload: { changed } });
  return getSettings(store);
}
