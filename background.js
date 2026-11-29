'use strict';

/**
 * Spell Tracker — background service worker.
 *
 * Owns all state and all spelling decisions:
 *   - loads the dictionary, the common-word frequency list, and the
 *     known-misspellings list (lazily, once per worker lifetime)
 *   - receives finished words from the content script and counts repeats
 *   - handles one-off word tests from the popup
 *   - provides the right-click menu for manually adding a selected word
 *
 * Everything is stored in chrome.storage.local. Nothing leaves the device.
 */

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const BADGE_COLOR = '#b45309';
const REPEAT_THRESHOLD = 2;
const MAX_CONTEXTS_PER_WORD = 3;
const MAX_CONTEXT_LENGTH = 120;
const MAX_SUGGESTIONS = 3;
const WORD_PATTERN = /^[a-z']+$/;

/* ------------------------------------------------------------------ */
/* Dictionary loading                                                  */
/* ------------------------------------------------------------------ */

let dictionary = null;
let dictionaryPromise = null;

/** word -> frequency rank (lower is more common); ranks suggestions. */
const commonWordRank = new Map();

/** Known misspelling -> correct spelling. Checked before the dictionary. */
const knownMisspellings = new Map();

async function fetchText(path) {
  const response = await fetch(chrome.runtime.getURL(path));
  return response.text();
}

/**
 * Load the word lists exactly once. Some misspellings are technically
 * archaic dictionary words ("alow" is an old nautical term), so the
 * known-misspellings list is kept separate and takes precedence.
 */
function loadDictionary() {
  if (dictionary) return Promise.resolve(dictionary);
  if (!dictionaryPromise) {
    dictionaryPromise = Promise.all([
      fetchText('words.txt'),
      fetchText('common.txt'),
      fetchText('modern-words.txt'),
      fetchText('misspellings.csv'),
    ]).then(([words, common, modern, misspellings]) => {
      dictionary = new Set(words.split('\n'));
      // The main dictionary is a traditional word list and is missing
      // hundreds of everyday modern words ("website", "blog", "wifi").
      // The common-word list and the modern supplement are therefore
      // unioned into the dictionary, not just used for ranking.
      common.split('\n').forEach((word, index) => {
        const trimmed = word.trim();
        if (!trimmed) return;
        commonWordRank.set(trimmed, index);
        dictionary.add(trimmed);
      });
      modern.split('\n').forEach((word) => {
        if (word.trim()) dictionary.add(word.trim());
      });
      misspellings.split('\n').forEach((line) => {
        const [wrong, right] = line.split(',');
        if (wrong && right) {
          knownMisspellings.set(wrong.trim().toLowerCase(), right.trim().toLowerCase());
        }
      });
      return dictionary;
    });
  }
  return dictionaryPromise;
}

/* ------------------------------------------------------------------ */
/* Spelling logic                                                      */
/* ------------------------------------------------------------------ */

/** Every string one edit away from `word` (delete, transpose, replace, insert). */
function editsAtDistanceOne(word) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  const results = new Set();

  for (let i = 0; i <= word.length; i += 1) {
    const left = word.slice(0, i);
    const right = word.slice(i);
    if (right) results.add(left + right.slice(1));
    if (right.length > 1) results.add(left + right[1] + right[0] + right.slice(2));
    if (right) {
      for (const letter of alphabet) {
        if (letter !== right[0]) results.add(left + letter + right.slice(1));
      }
    }
    for (const letter of alphabet) results.add(left + letter + right);
  }
  return results;
}

/**
 * Best correction candidates for a misspelled word, most likely first.
 * Distance-one candidates win; distance two is only tried when distance
 * one finds nothing. Everyday words outrank obscure ones.
 */
function findSuggestions(word) {
  let candidates = [...editsAtDistanceOne(word)].filter((candidate) => dictionary.has(candidate));

  if (candidates.length === 0) {
    const seen = new Set();
    for (const intermediate of editsAtDistanceOne(word)) {
      for (const candidate of editsAtDistanceOne(intermediate)) {
        if (dictionary.has(candidate)) seen.add(candidate);
      }
      if (seen.size >= MAX_SUGGESTIONS) break;
    }
    candidates = [...seen];
  }

  const rankOf = (candidate) => (commonWordRank.has(candidate)
    ? commonWordRank.get(candidate)
    : 100_000 + Math.abs(candidate.length - word.length) * 1_000);

  return candidates.sort((a, b) => rankOf(a) - rankOf(b)).slice(0, MAX_SUGGESTIONS);
}

/** Suggestions with the known correction (if any) first. */
function suggestionsFor(word) {
  const suggestions = findSuggestions(word);
  if (!knownMisspellings.has(word)) return suggestions;
  const known = knownMisspellings.get(word);
  return [known, ...suggestions.filter((suggestion) => suggestion !== known)];
}

function isKnownMisspelling(word, personalWords) {
  return knownMisspellings.has(word) && !personalWords.has(word);
}

/**
 * True when `word` should be accepted as spelled correctly.
 * The dictionary already contains plurals and -ed/-ing/-ly forms, so the
 * only extra rule needed is the possessive; looser suffix rules would
 * wrongly accept misspellings such as "occured" ("occur" + "ed").
 */
function isSpelledCorrectly(word, personalWords) {
  if (dictionary.has(word) || personalWords.has(word)) return true;
  if (word.endsWith("'s")) return isSpelledCorrectly(word.slice(0, -2), personalWords);
  return false;
}

/* ------------------------------------------------------------------ */
/* Storage helpers                                                     */
/* ------------------------------------------------------------------ */

async function readStore(keys) {
  return chrome.storage.local.get(keys);
}

async function updateBadge(entries) {
  // The badge counts candidates waiting for a pick, not study words.
  const candidates = Object.values(entries)
    .filter((entry) => entry.count >= REPEAT_THRESHOLD && !entry.mastered && !entry.inStudyList).length;
  await chrome.action.setBadgeText({ text: candidates ? String(candidates) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
}

function emptyStats() {
  return { checked: 0, flagged: 0, lastWord: '', lastFlagged: '', lastAt: 0 };
}

function createEntry(word, suggestions = suggestionsFor(word)) {
  const now = Date.now();
  return {
    word,
    count: 0,
    firstSeen: now,
    lastSeen: now,
    suggestions,
    contexts: [],
    mastered: false,
    studyStreak: 0,
    // Whitelist: auto-flagged words are candidates only. This flips to
    // true only when Steve picks the word in the popup (or adds it
    // manually by right-click, which goes straight to the study list).
    inStudyList: false,
  };
}

/**
 * The flagging decision, in one place:
 *   - a known misspelling always flags;
 *   - a correctly spelled word never flags;
 *   - any other unknown word flags ONLY when a plausible correction
 *     exists. Real typos sit one or two edits from the intended word,
 *     while names and technical terms ("hyperliquid") usually have no
 *     dictionary word anywhere near them — treating those as
 *     misspellings was the main source of false positives.
 *
 * Returns the entry's suggestions when the word should flag, else null.
 */
function flaggingSuggestions(word, personalWords, ignoredWords) {
  if (ignoredWords.has(word)) return null;
  if (isKnownMisspelling(word, personalWords)) return suggestionsFor(word);
  if (isSpelledCorrectly(word, personalWords)) return null;
  const suggestions = suggestionsFor(word);
  return suggestions.length > 0 ? suggestions : null;
}

function recordContext(entry, rawContext, saveContext) {
  if (!saveContext || !rawContext) return;
  const context = String(rawContext).slice(0, MAX_CONTEXT_LENGTH);
  if (!entry.contexts.includes(context)) {
    entry.contexts = [...entry.contexts, context].slice(-MAX_CONTEXTS_PER_WORD);
  }
}

/* ------------------------------------------------------------------ */
/* Message handling (content script + popup)                           */
/* ------------------------------------------------------------------ */

async function handleTestWord(word) {
  await loadDictionary();
  const { personal = [], ignored = [] } = await readStore(['personal', 'ignored']);
  const personalWords = new Set(personal);

  if (ignored.includes(word)) return { verdict: 'ignored' };
  if (isKnownMisspelling(word, personalWords)) {
    return { verdict: 'misspelling', suggestion: knownMisspellings.get(word) };
  }
  if (isSpelledCorrectly(word, personalWords)) return { verdict: 'correct' };
  const [suggestion] = findSuggestions(word);
  // Unknown word with no plausible correction: most likely a name or a
  // technical term, so it is not flagged.
  if (!suggestion) return { verdict: 'unknown' };
  return { verdict: 'misspelling', suggestion };
}

async function handleCheckWords(items) {
  await loadDictionary();
  const store = await readStore(['entries', 'personal', 'ignored', 'enabled', 'saveContext', 'stats']);
  if (store.enabled === false) return { ok: true, skipped: 'disabled' };

  const entries = store.entries || {};
  const stats = store.stats || emptyStats();
  const personalWords = new Set(store.personal || []);
  const ignoredWords = new Set(store.ignored || []);
  let entriesChanged = false;

  for (const item of items) {
    const word = String(item.word || '').toLowerCase();
    if (word.length < 3 || !WORD_PATTERN.test(word)) continue;

    stats.checked += 1;
    stats.lastWord = word;
    stats.lastAt = Date.now();

    const suggestions = flaggingSuggestions(word, personalWords, ignoredWords);
    if (!suggestions) continue;

    stats.flagged += 1;
    stats.lastFlagged = word;
    if (!entries[word]) {
      entries[word] = createEntry(word, suggestions);
      entriesChanged = true;
    }
    entries[word].count += 1;
    entries[word].lastSeen = Date.now();
    recordContext(entries[word], item.context, store.saveContext);
    entriesChanged = true;
  }

  await chrome.storage.local.set({ stats });
  if (entriesChanged) await chrome.storage.local.set({ entries });
  await updateBadge(entries);
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'TEST_WORD') {
    handleTestWord(String(message.word || '').toLowerCase().trim()).then(sendResponse);
    return true;
  }
  if (message.type === 'CHECK_WORDS' && Array.isArray(message.items)) {
    handleCheckWords(message.items).then(sendResponse);
    return true;
  }
  return false;
});

/* ------------------------------------------------------------------ */
/* Right-click menu: manually add a selected word                      */
/* ------------------------------------------------------------------ */

const MENU_ADD_MISSPELLING = 'add-misspelling';
const MENU_ADD_CORRECT = 'add-correct';

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ADD_MISSPELLING,
      title: 'Spell Tracker: Add "%s" as a misspelling',
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: MENU_ADD_CORRECT,
      title: 'Spell Tracker: "%s" is correct — never flag it',
      contexts: ['selection'],
    });
  });
}

function firstWordOf(text) {
  const match = String(text || '').trim().toLowerCase().match(/[a-z][a-z']{2,}/);
  return match ? match[0] : '';
}

function notify(message) {
  chrome.notifications.create({
    type: 'basic',
    iconUrl: 'icon128.png',
    title: 'Spell Tracker',
    message,
  });
}

async function markWordCorrect(word) {
  const store = await readStore(['entries', 'personal', 'ignored']);
  const entries = store.entries || {};
  const personal = new Set(store.personal || []);
  const ignored = new Set(store.ignored || []);

  personal.add(word);
  ignored.delete(word);
  delete entries[word];

  await chrome.storage.local.set({ personal: [...personal], ignored: [...ignored], entries });
  await updateBadge(entries);
  notify(`"${word}" marked correct — it will not be flagged again.`);
}

async function addWordAsMisspelling(word) {
  await loadDictionary();
  const store = await readStore(['entries', 'ignored']);
  const entries = store.entries || {};
  const ignored = new Set(store.ignored || []);

  ignored.delete(word);
  if (!entries[word]) {
    entries[word] = { ...createEntry(word), manual: true };
  }
  // A deliberate manual add goes straight onto the study list.
  entries[word].inStudyList = true;
  entries[word].count = Math.max(entries[word].count + 1, REPEAT_THRESHOLD);
  entries[word].lastSeen = Date.now();

  await chrome.storage.local.set({ ignored: [...ignored], entries });
  await updateBadge(entries);

  const [topSuggestion] = entries[word].suggestions;
  notify(topSuggestion
    ? `Added "${word}" — did you mean "${topSuggestion}"? It is on your study list.`
    : `Added "${word}" to your study list.`);
}

chrome.contextMenus.onClicked.addListener((info) => {
  const word = firstWordOf(info.selectionText);
  if (!word) return;
  if (info.menuItemId === MENU_ADD_CORRECT) markWordCorrect(word);
  if (info.menuItemId === MENU_ADD_MISSPELLING) addWordAsMisspelling(word);
});

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */

/**
 * One-time cleanup after an update: entries collected under older,
 * looser rules that the current rules would never flag are removed.
 * Manual adds and mastered words are always kept.
 */
async function pruneStaleEntries() {
  await loadDictionary();
  const store = await readStore(['entries', 'personal', 'ignored']);
  const entries = store.entries || {};
  const personalWords = new Set(store.personal || []);
  const ignoredWords = new Set(store.ignored || []);

  let removed = false;
  for (const [word, entry] of Object.entries(entries)) {
    if (entry.manual || entry.mastered) continue;
    if (!flaggingSuggestions(word, personalWords, ignoredWords)) {
      delete entries[word];
      removed = true;
    }
  }
  if (removed) {
    await chrome.storage.local.set({ entries });
    await updateBadge(entries);
  }
}

/**
 * One-time migration to the whitelist study list: entries collected
 * before v1.3 joined the study list automatically, so they go back to
 * candidates for Steve to re-pick. Manual adds and mastered words
 * stay on the study list. Only entries with no inStudyList flag at
 * all are touched, so picks made after the migration are kept.
 */
async function migrateToWhitelist() {
  const { entries = {} } = await readStore(['entries']);
  let changed = false;
  for (const entry of Object.values(entries)) {
    if (entry.inStudyList === undefined) {
      entry.inStudyList = Boolean(entry.manual || entry.mastered);
      changed = true;
    }
  }
  if (changed) {
    await chrome.storage.local.set({ entries });
    await updateBadge(entries);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const { enabled } = await readStore(['enabled']);
  if (enabled === undefined) {
    await chrome.storage.local.set({ enabled: true, saveContext: false });
  }
  loadDictionary();
  setupContextMenus();
  await migrateToWhitelist();
  pruneStaleEntries();
});

chrome.runtime.onStartup.addListener(setupContextMenus);
