'use strict';

/**
 * Dependency-free sanity checks for the extension. Run with:
 *
 *   node tools/verify.js
 *
 * Verifies that the manifest parses, every file it references exists,
 * all JavaScript is syntactically valid, and the spelling logic flags
 * known misspellings (including "alow", which is an archaic dictionary
 * word) while accepting correctly spelled words.
 */

const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

/* ------------------------------ manifest ----------------------------- */

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
assert.strictEqual(manifest.manifest_version, 3, 'manifest must be MV3');

const referencedFiles = [
  manifest.background.service_worker,
  manifest.options_page,
  manifest.action.default_popup,
  ...manifest.content_scripts.flatMap((script) => script.js),
  ...Object.values(manifest.icons),
  'words.txt',
  'common.txt',
  'modern-words.txt',
  'misspellings.csv',
];
for (const file of referencedFiles) {
  assert.ok(fs.existsSync(path.join(root, file)), `missing referenced file: ${file}`);
}
console.log(`manifest OK — ${referencedFiles.length} referenced files present`);

/* --------------------------- syntax checks --------------------------- */

// Manifest-referenced scripts plus the page scripts the manifest does
// not name directly (popup.js, study.js are loaded by their HTML files).
const javaScriptFiles = fs.readdirSync(root)
  .filter((file) => file.endsWith('.js'))
  .concat('tools/verify.js');
for (const file of javaScriptFiles) {
  execFileSync(process.execPath, ['--check', path.join(root, file)]);
}
console.log(`syntax OK — ${javaScriptFiles.length} JavaScript files`);

/* ---------------------------- logic checks --------------------------- */

// background.js cannot run outside Chrome, so extract its pure spelling
// functions and exercise them against the real word lists.
const backgroundSource = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
const pureLogic = backgroundSource.slice(
  backgroundSource.indexOf('function editsAtDistanceOne'),
  backgroundSource.indexOf('async function handleTestWord'),
);

// Mirror loadDictionary() in background.js: the common-word list and the
// modern supplement are unioned into the dictionary.
const loadWordLists = `
  const MAX_SUGGESTIONS = 3;
  const dictionary = new Set(
    require('fs').readFileSync(${JSON.stringify(path.join(root, 'words.txt'))}, 'utf8').split('\\n'));
  const commonWordRank = new Map();
  require('fs').readFileSync(${JSON.stringify(path.join(root, 'common.txt'))}, 'utf8')
    .split('\\n').forEach((word, index) => {
      const trimmed = word.trim();
      if (!trimmed) return;
      commonWordRank.set(trimmed, index);
      dictionary.add(trimmed);
    });
  require('fs').readFileSync(${JSON.stringify(path.join(root, 'modern-words.txt'))}, 'utf8')
    .split('\\n').forEach((word) => { if (word.trim()) dictionary.add(word.trim()); });
  const knownMisspellings = new Map();
  require('fs').readFileSync(${JSON.stringify(path.join(root, 'misspellings.csv'))}, 'utf8')
    .split('\\n').forEach((line) => {
      const [wrong, right] = line.split(',');
      if (wrong && right) knownMisspellings.set(wrong.trim().toLowerCase(), right.trim().toLowerCase());
    });
`;

const assertions = `
  const noPersonalWords = new Set();
  const noIgnoredWords = new Set();
  const cases = [
    // [typed, expected top suggestion] — expected null means "not flagged":
    // either spelled correctly, or an unknown word with no plausible
    // correction (a name or technical term), which v1.2 leaves alone.
    ['alow', 'allow'],
    ['recieve', 'receive'],
    ['seperate', 'separate'],
    ['occured', 'occurred'],
    ['definately', 'definitely'],
    ['teh', 'the'],
    ['goverment', 'government'],
    ['wensday', 'wednesday'],
    ['neccessary', 'necessary'],
    ['allow', null],
    ['because', null],
    ['separate', null],
    ['running', null],
    ['studies', null],
    // Everyday modern words the old single-dictionary check flagged:
    ['website', null],
    ['blog', null],
    ['wifi', null],
    ['apps', null],
    ['smartphone', null],
    ['spellcheck', null],
    ['github', null],
    ['screenshot', null],
    ['javascript', null],
    // Technical term with no close dictionary neighbor:
    ['hyperliquid', null],
  ];
  for (const [word, expected] of cases) {
    const suggestions = flaggingSuggestions(word, noPersonalWords, noIgnoredWords);
    if (expected === null) {
      if (suggestions) throw new Error(word + ' should NOT be flagged but was, as ' + suggestions[0]);
    } else {
      if (!suggestions) throw new Error(word + ' should be flagged but was not');
      if (suggestions[0] !== expected) {
        throw new Error(word + ' -> ' + suggestions[0] + ', expected ' + expected);
      }
    }
  }
  console.log('logic OK — ' + cases.length + ' spelling cases pass');
`;

eval(loadWordLists + pureLogic + assertions); // eslint-disable-line no-eval

console.log('All checks passed.');
