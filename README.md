# Spell Tracker — My Repeat Misspellings

A Chrome extension that notices the words *you personally* misspell over
and over, and turns them into a study list.

Generic spellcheck underlines a mistake and forgets it. Spell Tracker
remembers: when the same misspelling happens twice, it becomes a
candidate — with the correct spelling — and only the candidates you
pick join your study list, until you have mastered them.

Everything runs locally. No account, no network calls, no analytics.
Password fields are never read.

## Features

- **Automatic tracking** — words are checked as you finish typing them,
  anywhere on the web.
- **Repeat detection** — a word becomes a candidate after the second
  misspelling; the toolbar badge counts candidates waiting for a pick.
- **Whitelist study list** — candidates sit in the popup until you add
  the ones you want with "Add to study list"; nothing studies itself.
- **Accurate suggestions** — corrections are ranked by real word
  frequency, and a built-in list of 200+ common misspellings takes
  precedence over the dictionary (some misspellings, like "alow", are
  technically archaic words and would otherwise slip through).
- **Strict flagging, few false positives** — a word is only flagged
  when a plausible correction exists. Correctness is judged against
  the dictionary *plus* the 10k most common words *plus* a modern
  supplement, so everyday words like "website" and "wifi" pass, and
  names or technical terms with no close dictionary neighbor are
  left alone instead of being guessed at.
- **Right-click add** — highlight any word and choose
  *Add as a misspelling*, or *…is correct — never flag it* for names,
  slang, and technical terms.
- **Study mode** — flashcards built from your own list: reveal the
  correct spelling, type it from memory, three in a row marks it
  mastered.
- **Diagnostics** — the popup shows how many words have been checked
  and flagged, plus a test-a-word box.
- **Export** — download your list as CSV at any time.

## Install (developer mode)

1. Download or clone this repository.
2. In Chrome, open `chrome://extensions`.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select this folder.
5. Pin the extension from the puzzle-piece menu.

To update an existing install, replace the files and click the reload
arrow on the extension's card in `chrome://extensions`. Your saved
list is preserved.

## How it works

| File | Role |
| --- | --- |
| `content.js` | Watches text entry; reports each finished word. |
| `background.js` | Service worker: owns state, the dictionary, repeat counting, suggestions, and the context menu. |
| `popup.html` / `popup.js` / `popup.css` | The list, status, settings, and test box. |
| `study.html` / `study.js` / `study.css` | The flashcard study page. |
| `words.txt` | 370k-word English dictionary (fully offline checking). |
| `common.txt` | The 10k most common words; unioned into the dictionary and used to rank suggestions. |
| `modern-words.txt` | Modern/everyday words missing from both lists (e.g. "smartphone", "spellcheck"). |
| `misspellings.csv` | Known common misspellings → correct spellings. |

State is kept in `chrome.storage.local` only.

## Development

No build step and no dependencies. To sanity-check a change:

```
node tools/verify.js
```

This validates the manifest, checks every referenced file exists,
syntax-checks all JavaScript, and runs the spelling logic against
known cases.

## Known limitations

- Names, new slang, and rare technical terms may be flagged until you
  mark them "Not a mistake" once; they are never flagged again after that.
- Suggestions are the closest dictionary words, frequency-ranked —
  usually right, occasionally a best guess.
- Words are checked when finished (space, punctuation, or leaving the
  field), not letter-by-letter.

## License

Beerware — see [LICENSE](LICENSE). If we ever meet and you think this
is worth it, you can buy me a beer.
