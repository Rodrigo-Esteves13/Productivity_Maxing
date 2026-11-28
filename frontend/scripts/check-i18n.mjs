// Checks the 8 languages against English: missing/extra keys, equal
// {name} placeholders and texts left equal to English (untranslated copy).
// Usage (in the frontend folder): node scripts/check-i18n.mjs
// Exits with code 1 if there are problems (you can put it in CI).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { computeCoreKeys, scanCoreZone, staleReviewedCalls, unreviewedIndirectCalls } from './i18n-split.ts';

const root = join(import.meta.dirname, '..', 'src', 'i18n', 'messages');
const langs = readdirSync(root).filter((d) => !d.includes('.'));
const entry = /^\s*['"]([^'"]+)['"]:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'),?\s*$/gm;

// Text equal to English only counts as a problem if it has at least this
// number of consecutive letters (short words like "OK", "Email", "Status"
// are equal in several languages on purpose).
const MIN_WORD_FOR_SAME_CHECK = /\p{L}{4,}.*\s.*\p{L}{4,}/u;

// Values that may stay equal to English in any language: brand/product
// names, technical terms and examples. Add here (with a reason)
// instead of translating a proper name.
const SAME_AS_EN_ALLOWED_VALUES = new Set([
  'Productivity Maxing',
  'Google Calendar',
  'Google Maps',
  // In German "Agent" is spelled the same.
  'EULA (Agent)',
]);
// Keys (prefix) that may stay equal to English in all languages.
const SAME_AS_EN_ALLOWED_KEY_PREFIXES = [
  // Schedule import placeholders: example keywords that appear
  // in real .ics/Excel files (they already mix languages on purpose).
  'ui.teacherProfessor',
  'ui.holidayExam',
  // Technical term (HTTP header), the same in all languages.
  'ui.userAgent',
  // Network interface names (Ethernet, GigabitEthernet...) and the CCNA term
  // "longest prefix match": they stay in English on equipment and in courses.
  'quizGen.ospfCost.iface.',
  'quizGen.longestMatch.name',
];

const load = (lang) => {
  const out = {};
  for (const file of readdirSync(join(root, lang))) {
    if (file === 'index.ts') continue;
    const src = readFileSync(join(root, lang, file), 'utf8');
    for (const m of src.matchAll(entry)) out[m[1]] = m[2];
  }
  return out;
};
const ph = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
const unquote = (s) => s.slice(1, -1);
const sameAsEnAllowed = (key, value) =>
  SAME_AS_EN_ALLOWED_VALUES.has(unquote(value)) ||
  SAME_AS_EN_ALLOWED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)) ||
  !MIN_WORD_FOR_SAME_CHECK.test(unquote(value).replace(/\{\w+\}/g, ''));

const en = load('en');
let problems = 0;
for (const lang of langs.filter((l) => l !== 'en')) {
  const dict = load(lang);
  for (const key of Object.keys(en)) {
    if (!(key in dict)) { console.log(`${lang}: missing ${key}`); problems++; }
    else if (ph(en[key]) !== ph(dict[key])) { console.log(`${lang}: different placeholders in ${key}`); problems++; }
    else if (dict[key] === en[key] && !sameAsEnAllowed(key, en[key])) {
      console.log(`${lang}: equal to English in ${key}`);
      problems++;
    }
  }
  for (const key of Object.keys(dict)) {
    if (!(key in en)) { console.log(`${lang}: extra key ${key}`); problems++; }
  }
}
// Core/rest split (F-43): a new t(variable) in startup code must
// be reviewed (see REVIEWED_INDIRECT_CALLS in scripts/i18n-split.ts).
const scan = scanCoreZone();
const coreKeys = computeCoreKeys(Object.keys(en), scan);
for (const call of unreviewedIndirectCalls(scan)) {
  console.log(`core: t(variable) to review in ${call}`);
  problems++;
}
for (const call of staleReviewedCalls(scan)) console.log(`core (warning): unused review, delete: ${call}`);
console.log(`core: ${coreKeys.size} keys from ${scan.files.length} startup files`);
console.log(`${Object.keys(en).length} keys, ${langs.length} languages, ${problems} problems`);
process.exit(problems ? 1 : 0);
