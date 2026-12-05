# Changelog

## v1.5.0 — 2026-12-05
- The correct spelling is editable: click the green word on a popup
  candidate (or in the study page's word table) and it becomes an
  inline editor — Enter/Save keeps the typed spelling as the word's
  official correction, Esc/Cancel backs out. "No suggestion" rows are
  clickable too, so a correction can be typed from scratch. The study
  cards and CSV export use the edited spelling automatically.

## v1.4.2 — 2026-11-29
- The donation link is set (paypal.me/StephenMoltz); the Donate via
  PayPal button is live.

## v1.4.1 — 2026-11-29
- The popup's main screen now carries the openness note ("completely
  offline and open source. No tracking no anything. Enjoy!") with a
  link to the GitHub repo.

## v1.4.0 — 2026-11-29
- Donate button at the bottom of the popup: opens a small panel with
  the author's message and a "Donate via PayPal" button that opens
  the author's paypal.me link in a new tab. The message and link are
  the DONATE_MESSAGE / DONATE_URL constants at the top of popup.js.

## v1.3.2 — 2026-11-29
- The "Tracking on" checkbox is now an on/off switch.
- The empty status text is a short example ("type recieve twice in
  any text box and it lands here") instead of the long explanation.

## v1.3.1 — 2026-11-29
- Popup dismissal is one button now: "Not a mistake", "Ignore", and
  the ✕ delete were merged into a single "Ignore" — the word is
  removed and never flagged again. There is no delete-only option.

## v1.3.0 — 2026-11-28
- Study list is now a whitelist:
  - Words misspelled 2+ times become candidates in the popup instead
    of joining the study list automatically.
  - Each candidate has an "Add to study list" button that adds it
    right away; picked words leave the candidate list.
  - Existing auto-added study words were moved back to candidates
    to re-pick (manual right-click adds and mastered words stay).
  - Right-click manual adds still go straight to the study list.
  - The toolbar badge now counts candidates waiting to be picked.
  - Not a mistake / Ignore / delete on candidates are unchanged,
    and seen-once words are unchanged in this release.

## v1.2.0 — 2026-11-28
- Stricter detection, far fewer false positives:
  - Correctness is now judged against the dictionary **plus** the 10k
    common-word list **plus** a new modern supplement
    (`modern-words.txt`) — the old dictionary alone was missing 682 of
    the 10k most common words, including "website", "blog", and "wifi".
  - An unknown word is only flagged when a plausible correction
    exists (a dictionary word 1–2 edits away). Names and technical
    terms with no close neighbor are left alone.
  - On update, previously collected entries that the new rules would
    never flag are pruned automatically (manual adds and mastered
    words are kept).
  - Popup test box gained an "unknown word" verdict explaining this.
- License changed from MIT to Beerware (Revision 42).
- `tools/verify.js` now covers 24 cases, including the false-positive
  set (website, wifi, smartphone, spellcheck, hyperliquid).

## v1.1.1 — 2026-11-28
- Code cleanup for public release; no behavior changes.
- Every script rewritten with named constants, sectioned structure,
  and documentation comments; inline styles split into `popup.css`
  and `study.css`; DOM built with `textContent`/`createElement`
  throughout (no `innerHTML` with tracked words).
- Added `tools/verify.js` — dependency-free checks for the manifest,
  file references, JavaScript syntax, and 14 spelling test cases.
- Added MIT `LICENSE` and `.editorconfig`.
- Data fix: "Wednesday" correction in `misspellings.csv` lowercased
  for consistent matching.
- README rewritten as a public project page.

## v1.1.0 — 2026-11-28
- Right-click context menu: highlight any word → "Add as a misspelling"
  (goes straight onto the study list, with a confirmation notification),
  or "…is correct — never flag it" for names/slang.
- Fix: known common misspellings (214-word list) now override the
  dictionary — v1.0 let "alow" through because it's an archaic word.
- Fix: checker now looks at the word just finished, so clearing a text
  box and retyping the same word still counts.
- Popup: status line (words checked / flagged, last word checked),
  "Test a word" box, and the seen-once list is open by default.
- Extension icons added.

## v1.0.0 — 2026-11-28
- Initial release: tracks words misspelled 2+ times while typing on the
  web, suggests the correct spelling, badge count of repeats.
- Popup list with Not a mistake / Ignore / delete, CSV export.
- Study page: reveal the correct spelling, type it, 3-in-a-row = mastered.
- Fully offline and private: 370k-word dictionary + 10k common-word
  ranking stored locally, never touches password fields, no data leaves
  the computer.
