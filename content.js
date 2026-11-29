'use strict';

/**
 * Spell Tracker — content script.
 *
 * Watches text entry on the page and reports each word as it is finished
 * (followed by a space, punctuation, Enter, or leaving the field) to the
 * background worker, which decides whether it is misspelled.
 *
 * Checking the just-finished word — instead of rescanning the whole
 * field — means clearing a field and retyping the same word still
 * counts. Password fields are never read, and nothing is sent anywhere
 * except to this extension's own background worker.
 */

(() => {
  const SEND_DELAY_MS = 300;
  const PASTE_SCAN_LIMIT = 2000;
  const CONTEXT_RADIUS = 40;
  const WORD_FINISH_KEYS = new Set([' ', 'Enter', 'Tab', '.', ',', '!', '?', ';', ':']);

  let pendingItems = [];
  let sendTimer = null;

  /* ------------------------------ queue ------------------------------ */

  function flushQueue() {
    if (pendingItems.length === 0) return;
    const items = pendingItems;
    pendingItems = [];
    try {
      chrome.runtime.sendMessage({ type: 'CHECK_WORDS', items }).catch(() => {});
    } catch {
      // The worker can be unavailable during an extension reload; a lost
      // word is harmless, an exception in the page is not.
    }
  }

  function queueWord(word, context) {
    pendingItems.push({ word, context });
    clearTimeout(sendTimer);
    sendTimer = setTimeout(flushQueue, SEND_DELAY_MS);
  }

  /* --------------------------- field access -------------------------- */

  const TRACKABLE_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', '']);

  function isTrackable(element) {
    if (!element) return false;
    if (element.tagName === 'TEXTAREA') return true;
    if (element.tagName === 'INPUT') {
      return TRACKABLE_INPUT_TYPES.has((element.type || 'text').toLowerCase());
    }
    return element.isContentEditable === true;
  }

  function fieldText(element) {
    return element.isContentEditable ? (element.innerText || '') : (element.value || '');
  }

  /* ------------------------- word extraction ------------------------- */

  const TRAILING_WORD = /([A-Za-z][A-Za-z']{2,})\W*$/;

  /** The word immediately before the caret in an input or textarea. */
  function wordBeforeCaretInField(element) {
    if (element.selectionStart == null) return '';
    const beforeCaret = element.value.slice(0, element.selectionStart);
    const match = beforeCaret.match(TRAILING_WORD);
    return match ? match[1] : '';
  }

  /** The word immediately before the caret in a contenteditable element. */
  function wordBeforeCaretInEditable() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || !selection.anchorNode) return '';
    const beforeCaret = (selection.anchorNode.textContent || '').slice(0, selection.anchorOffset);
    const match = beforeCaret.match(TRAILING_WORD);
    return match ? match[1] : '';
  }

  function wordJustFinished(element) {
    return element.isContentEditable
      ? wordBeforeCaretInEditable()
      : wordBeforeCaretInField(element);
  }

  /** A short snippet around the last occurrence of `word`, for context. */
  function contextAround(element, word) {
    try {
      const text = fieldText(element);
      const index = text.toLowerCase().lastIndexOf(word.toLowerCase());
      if (index < 0) return '';
      return text
        .slice(Math.max(0, index - CONTEXT_RADIUS), index + word.length + CONTEXT_RADIUS)
        .replace(/\s+/g, ' ')
        .trim();
    } catch {
      return '';
    }
  }

  function checkJustFinishedWord(element) {
    const word = wordJustFinished(element);
    if (word) queueWord(word, contextAround(element, word));
  }

  /** Paste has no per-word key events, so scan the pasted text once. */
  function checkPastedText(element) {
    const words = fieldText(element).slice(-PASTE_SCAN_LIMIT)
      .match(/[A-Za-z][A-Za-z']{2,}/g) || [];
    const uniqueWords = [...new Set(words.map((word) => word.toLowerCase()))];
    uniqueWords.forEach((word) => queueWord(word, contextAround(element, word)));
  }

  /* ------------------------------ events ----------------------------- */

  document.addEventListener('keyup', (event) => {
    if (isTrackable(event.target) && WORD_FINISH_KEYS.has(event.key)) {
      checkJustFinishedWord(event.target);
    }
  }, true);

  document.addEventListener('focusout', (event) => {
    if (isTrackable(event.target)) checkJustFinishedWord(event.target);
  }, true);

  document.addEventListener('input', (event) => {
    if (event.inputType === 'insertFromPaste' && isTrackable(event.target)) {
      checkPastedText(event.target);
    }
  }, true);
})();
