'use strict';

/**
 * Spell Tracker — popup.
 *
 * Shows the repeat-misspelling list, the tracker's status, and a
 * test-a-word box. All state lives in chrome.storage.local and is
 * written through the small helpers below.
 */

const REPEAT_THRESHOLD = 2;

/* ------------------------------ donate ------------------------------- */
// The donation panel at the bottom of the popup shows DONATE_MESSAGE
// and sends donors to DONATE_URL (a paypal.me link). To use your own
// link, paste it between the quotes — that is the only edit needed.
const DONATE_MESSAGE = 'Help me continue to make software that helps improve people\'s lives.';
const DONATE_URL = 'https://paypal.me/StephenMoltz';

const elements = {
  enabled: document.getElementById('enabled'),
  saveContext: document.getElementById('save-context'),
  status: document.getElementById('status'),
  repeatList: document.getElementById('repeat-list'),
  seenOnceList: document.getElementById('seen-once-list'),
  testWord: document.getElementById('test-word'),
  testResult: document.getElementById('test-result'),
  donatePanel: document.getElementById('donate-panel'),
  donateMessage: document.getElementById('donate-message'),
  donateGo: document.getElementById('donate-go'),
  donateNote: document.getElementById('donate-note'),
};

/* ------------------------------ storage ------------------------------ */

function readStore(keys) {
  return chrome.storage.local.get(keys);
}

function writeStore(values) {
  return chrome.storage.local.set(values);
}

/* ------------------------------ rendering ---------------------------- */

function createButton(label, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function emptyMessage(text) {
  const div = document.createElement('div');
  div.className = 'empty';
  div.textContent = text;
  return div;
}

function entryRow(entry, isCandidate = false) {
  const row = document.createElement('div');
  row.className = 'entry';

  const word = document.createElement('span');
  word.className = 'word';
  word.textContent = entry.word;

  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = `${entry.count}×`;

  const spacer = document.createElement('span');
  spacer.className = 'spacer';

  row.append(word, count);

  if ((entry.suggestions || []).length > 0) {
    const arrow = document.createElement('span');
    arrow.textContent = '→';
    row.append(arrow, correctionElement(entry));
  } else {
    row.append(correctionElement(entry));
  }

  row.append(spacer);
  if (isCandidate) {
    row.append(createButton('Add to study list', () => addToStudyList(entry.word)));
  }
  // One dismissal action only: Ignore. It covers "not a mistake" and
  // plain deletion — the word is removed and never flagged again.
  row.append(createButton('Ignore', () => ignoreWord(entry.word)));
  return row;
}

/* ------------------------- correction editing ------------------------ */

/**
 * The green correct spelling for a row. Clicking it swaps in a small
 * inline editor; saving makes the typed spelling the entry's official
 * correction — suggestions[0], which the study page and CSV export use.
 */
function correctionElement(entry) {
  const [topSuggestion] = entry.suggestions || [];
  const span = document.createElement('span');
  span.className = topSuggestion ? 'suggestion' : 'no-suggestion';
  span.textContent = topSuggestion || 'no suggestion';
  span.title = 'Click to edit the correct spelling';
  span.addEventListener('click', () => span.replaceWith(correctionEditor(entry)));
  return span;
}

function correctionEditor(entry) {
  const wrap = document.createElement('span');
  wrap.className = 'correction-editor';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'correction-input';
  input.value = (entry.suggestions || [])[0] || '';
  input.placeholder = 'correct spelling';
  input.autocomplete = 'off';
  input.spellcheck = false;

  const save = async () => {
    const correction = input.value.trim().toLowerCase();
    if (!correction || correction === entry.word) {
      render();
      return;
    }
    await setCorrection(entry.word, correction);
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') save();
    if (event.key === 'Escape') render();
  });

  wrap.append(input, createButton('Save', save), createButton('Cancel', () => render()));
  setTimeout(() => {
    input.focus();
    input.select();
  }, 0);
  return wrap;
}

/** Make `correction` the entry's official correction, keeping the rest as alternates. */
async function setCorrection(word, correction) {
  const { entries = {} } = await readStore(['entries']);
  const entry = entries[word];
  if (!entry) return;
  entry.suggestions = [correction, ...(entry.suggestions || []).filter((s) => s !== correction)];
  await writeStore({ entries });
  render();
}

function renderStatus(stats) {
  elements.status.textContent = stats && stats.checked
    ? `Working — checked ${stats.checked} words so far, flagged ${stats.flagged}. `
      + `Last word checked: "${stats.lastWord}".`
      + (stats.lastFlagged ? ` Last flagged: "${stats.lastFlagged}".` : '')
    : 'Nothing yet — e.g. type recieve twice in any text box '
      + 'and it lands here.';
}

async function render() {
  const store = await readStore(['entries', 'enabled', 'saveContext', 'stats']);

  elements.enabled.checked = store.enabled !== false;
  elements.saveContext.checked = Boolean(store.saveContext);
  renderStatus(store.stats);

  const active = Object.values(store.entries || {})
    .filter((entry) => !entry.mastered)
    .sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen);
  // Candidates are repeats Steve has not picked yet. Picked words
  // leave this list — they are on the study list only, not in both.
  const candidates = active.filter(
    (entry) => entry.count >= REPEAT_THRESHOLD && !entry.inStudyList,
  );
  const seenOnce = active.filter((entry) => entry.count < REPEAT_THRESHOLD);

  elements.repeatList.replaceChildren(
    ...(candidates.length
      ? candidates.map((entry) => entryRow(entry, true))
      : [emptyMessage('No candidates yet. Keep typing normally — words you misspell twice will land here.')]),
  );
  elements.seenOnceList.replaceChildren(
    ...(seenOnce.length ? seenOnce.map(entryRow) : [emptyMessage('Nothing yet.')]),
  );

  await chrome.action.setBadgeText({ text: candidates.length ? String(candidates.length) : '' });
}

/* ------------------------------- actions ----------------------------- */

/** Pick a candidate: it joins the study list right away, no confirm. */
async function addToStudyList(word) {
  const { entries = {} } = await readStore(['entries']);
  if (!entries[word]) return;
  entries[word].inStudyList = true;
  await writeStore({ entries });
  render();
}

/** Ignore a word: remove its entry and never flag it again. */
async function ignoreWord(word) {
  const { entries = {}, ignored = [] } = await readStore(['entries', 'ignored']);
  delete entries[word];
  await writeStore({ ignored: [...new Set([...ignored, word])], entries });
  render();
}

async function clearMastered() {
  const { entries = {} } = await readStore(['entries']);
  for (const [word, entry] of Object.entries(entries)) {
    if (entry.mastered) delete entries[word];
  }
  await writeStore({ entries });
  render();
}

function csvCell(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

async function exportCsv() {
  const { entries = {} } = await readStore(['entries']);
  const header = ['misspelled', 'suggested', 'count', 'first_seen', 'last_seen'];
  const rows = Object.values(entries)
    .sort((a, b) => b.count - a.count)
    .map((entry) => [
      entry.word,
      (entry.suggestions || [])[0] || '',
      entry.count,
      new Date(entry.firstSeen).toISOString(),
      new Date(entry.lastSeen).toISOString(),
    ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');

  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  link.download = 'my-misspellings.csv';
  link.click();
  URL.revokeObjectURL(link.href);
}

async function testWord() {
  const word = elements.testWord.value.trim().toLowerCase();
  if (!word) return;

  const result = await chrome.runtime.sendMessage({ type: 'TEST_WORD', word });
  if (!result) {
    elements.testResult.textContent = 'No answer from the checker — try reloading the extension.';
    return;
  }
  elements.testResult.textContent = {
    correct: `"${word}" — spelled correctly, would NOT be flagged.`,
    ignored: `"${word}" — on your ignore list.`,
    unknown: `"${word}" — not in the dictionary, but no close correction exists either, so it is treated as a name or term and would NOT be flagged.`,
    misspelling: `"${word}" — would be flagged${result.suggestion ? ` → "${result.suggestion}"` : ''}.`,
  }[result.verdict] || '';
}

/* ------------------------------- wiring ------------------------------ */

elements.enabled.addEventListener('change', () => writeStore({ enabled: elements.enabled.checked }));
elements.saveContext.addEventListener('change', () => writeStore({ saveContext: elements.saveContext.checked }));
document.getElementById('open-study').addEventListener('click', () => chrome.runtime.openOptionsPage());
document.getElementById('github-link').addEventListener('click', (event) => {
  event.preventDefault();
  chrome.tabs.create({ url: 'https://github.com/stephenmoltz/spell-tracker' });
});
document.getElementById('export-csv').addEventListener('click', exportCsv);
document.getElementById('clear-mastered').addEventListener('click', clearMastered);
document.getElementById('test-button').addEventListener('click', testWord);
elements.testWord.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') testWord();
});

elements.donateMessage.textContent = DONATE_MESSAGE;
if (!DONATE_URL) {
  elements.donateGo.disabled = true;
  elements.donateNote.hidden = false;
}
document.getElementById('donate-button').addEventListener('click', () => {
  elements.donatePanel.hidden = !elements.donatePanel.hidden;
});
elements.donateGo.addEventListener('click', () => chrome.tabs.create({ url: DONATE_URL }));

render();
