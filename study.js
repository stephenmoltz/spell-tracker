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
    const values = [
      entry.word,
      (entry.suggestions || [])[0] || '—',
      String(entry.count),
      entry.mastered ? 'Mastered' : 'Learning',
    ];
    for (const value of values) row.insertCell().textContent = value;
  }
  tableElement.replaceChildren(table);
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
