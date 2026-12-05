'use strict';

/**
 * Spell Tracker — study page.
 *
 * A minimal flashcard loop over the repeat misspellings: see the word as
 * it was typed, reveal the correct spelling, then type it from memory.
 * Three correct answers in a row mark the word as mastered.
 */

const STREAK_TO_MASTER = 3;

const cardElement = document.getElementById('card');
const tableElement = document.getElementById('word-table');

let studyQueue = [];

/* ------------------------------ storage ------------------------------ */

function readEntries() {
  return chrome.storage.local.get(['entries']).then(({ entries }) => entries || {});
}

function writeEntries(entries) {
  return chrome.storage.local.set({ entries });
}

/* ----------------------------- full list ----------------------------- */

function renderTable(entries) {
  // The study page shows only words Steve picked (plus mastered ones).
  const sorted = Object.values(entries)
    .filter((entry) => entry.inStudyList || entry.mastered)
    .sort((a, b) => b.count - a.count);
  if (sorted.length === 0) {
    tableElement.textContent = 'No words on your study list yet. Add some from the candidates in the popup.';
    return;
  }

  const table = document.createElement('table');
  const header = table.insertRow();
  for (const label of ['You typed', 'Correct', 'Times', 'Status']) {
    const cell = document.createElement('th');
    cell.textContent = label;
    header.append(cell);
  }
  for (const entry of sorted) {
    const row = table.insertRow();
    row.insertCell().textContent = entry.word;
    const correctCell = row.insertCell();
    correctCell.append(correctionElement(entry));
    row.insertCell().textContent = String(entry.count);
    row.insertCell().textContent = entry.mastered ? 'Mastered' : 'Learning';
  }
  tableElement.replaceChildren(table);
}

/* ------------------------- correction editing ------------------------ */

/**
 * The correct spelling in the table. Clicking it swaps in a small
 * inline editor (same behavior as the popup); saving makes the typed
 * spelling suggestions[0], which the study cards quiz on.
 */
function correctionElement(entry) {
  const span = document.createElement('span');
  span.className = 'editable-correction';
  span.textContent = (entry.suggestions || [])[0] || '—';
  span.title = 'Click to edit the correct spelling';
  span.addEventListener('click', () => span.replaceWith(correctionEditor(entry)));
  return span;
}

function correctionEditor(entry) {
  const wrap = document.createElement('span');
  wrap.className = 'correction-editor';

  const input = document.createElement('input');
  input.value = (entry.suggestions || [])[0] || '';
  input.placeholder = 'correct spelling';
  input.autocomplete = 'off';
  input.spellcheck = false;

  const save = async () => {
    const correction = input.value.trim().toLowerCase();
    if (!correction || correction === entry.word) {
      refresh();
      return;
    }
    await setCorrection(entry.word, correction);
  };
  const saveButton = document.createElement('button');
  saveButton.type = 'button';
  saveButton.textContent = 'Save';
  saveButton.addEventListener('click', save);
  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.textContent = 'Cancel';
  cancelButton.addEventListener('click', () => refresh());
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') save();
    if (event.key === 'Escape') refresh();
  });

  wrap.append(input, saveButton, cancelButton);
  setTimeout(() => {
    input.focus();
    input.select();
  }, 0);
  return wrap;
}

/** Make `correction` the entry's official correction, keeping the rest as alternates. */
async function setCorrection(word, correction) {
  const entries = await readEntries();
  const entry = entries[word];
  if (!entry) return;
  entry.suggestions = [correction, ...(entry.suggestions || []).filter((s) => s !== correction)];
  await writeEntries(entries);
  refresh();
}

/* ---------------------------- study session -------------------------- */

function studyableEntries(entries) {
  return Object.values(entries)
    .filter((entry) => !entry.mastered
      && entry.inStudyList
      && entry.suggestions
      && entry.suggestions[0]);
}

async function refresh() {
  const entries = await readEntries();
  renderTable(entries);
  studyQueue = studyableEntries(entries);
  showNextCard();
}

function showNextCard() {
  const entry = studyQueue.shift();
  if (!entry) {
    cardElement.replaceChildren();
    const done = document.createElement('div');
    done.className = 'misspelling';
    done.textContent = 'Done';
    const note = document.createElement('p');
    note.textContent = 'Nothing left to study right now. Words you add from the candidates in the popup will show up here.';
    cardElement.append(done, note);
    return;
  }
  showQuestionCard(entry);
}

function showQuestionCard(entry) {
  const label = document.createElement('div');
  label.className = 'label';
  label.textContent = 'You often type';

  const word = document.createElement('div');
  word.className = 'misspelling';
  word.textContent = entry.word;

  const meta = document.createElement('p');
  meta.className = 'label';
  meta.textContent = `Seen ${entry.count} times · study streak ${entry.studyStreak || 0}/${STREAK_TO_MASTER}`;

  const revealButton = document.createElement('button');
  revealButton.type = 'button';
  revealButton.textContent = 'Show correct spelling';
  revealButton.addEventListener('click', () => showAnswerCard(entry));

  cardElement.replaceChildren(label, word, meta, revealButton);
}

function showAnswerCard(entry) {
  const [correctSpelling] = entry.suggestions;

  const correction = document.createElement('div');
  correction.className = 'correction';
  correction.textContent = correctSpelling;

  const prompt = document.createElement('p');
  prompt.textContent = 'Now type it correctly:';

  const input = document.createElement('input');
  input.autocomplete = 'off';
  input.spellcheck = false;

  const checkButton = document.createElement('button');
  checkButton.type = 'button';
  checkButton.textContent = 'Check';

  const feedback = document.createElement('div');
  feedback.className = 'feedback';

  const check = () => recordAttempt(entry, input.value, feedback);
  checkButton.addEventListener('click', check);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') check();
  });

  cardElement.replaceChildren(correction, prompt, input, checkButton, feedback);
  input.focus();
}

async function recordAttempt(entry, typed, feedback) {
  const [correctSpelling] = entry.suggestions;
  const entries = await readEntries();
  const stored = entries[entry.word];
  if (!stored) return;

  if (typed.trim().toLowerCase() === correctSpelling) {
    stored.studyStreak = (stored.studyStreak || 0) + 1;
    stored.mastered = stored.studyStreak >= STREAK_TO_MASTER;
    feedback.textContent = stored.mastered
      ? 'Mastered'
      : `Correct — streak ${stored.studyStreak}/${STREAK_TO_MASTER}`;
    feedback.className = 'feedback correct';
  } else {
    stored.studyStreak = 0;
    feedback.textContent = `Not quite — it is "${correctSpelling}"`;
    feedback.className = 'feedback wrong';
  }

  await writeEntries(entries);
  setTimeout(refresh, 900);
}

refresh();
