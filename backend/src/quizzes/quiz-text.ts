// Quiz text cleaning, shared by the import check
// (quizImport.ts) and the diagrams (quizDiagram.ts).
// Copy of frontend/src/lib/quizText.ts: keep both identical.
//
// The result is always a fixed point: cleaning the cleaned text again changes
// nothing (nor counts as dangerous). The server depends on this to accept only
// quizzes that already arrive in canonical form (see recheckCanonicalQuiz).

// Markup is stripped by a single pass reader (stripMarkup), never by
// .replace(regex, ''): each '<' is read once, the regexes with the 'y' flag only
// test what starts exactly at that '<', and the result is built separately.

// Known HTML tags: only these are removed, so as not to eat text
// such as "<interface>" or "a < b" in technical questions.
const HTML_TAGS =
  'a|abbr|audio|b|base|blockquote|body|br|button|code|del|details|div|em|embed|form|frame|frameset|h[1-6]|head|hr|html|i|iframe|img|input|ins|kbd|label|li|link|mark|math|meta|object|ol|option|p|pre|s|script|select|small|source|span|strong|style|sub|summary|sup|svg|table|tbody|td|template|textarea|th|thead|tr|u|ul|video';
// Known tag (open or close, any case). Ends at the first
// '>': quotes are not read, so in '<b title="a>b">' the tag is
// '<b title="a>' and 'b">' stays as text (harmless: without '<' it opens nothing).
// [^<>] (and not [^>]) so that "<b<b<b..." does not make the search go to the end
// of the text at each "<".
const KNOWN_TAG = new RegExp(`<(\\/?)(${HTML_TAGS})\\b[^<>]*>`, 'iy');
// Blocks whose content is also removed (code or styles, never useful text), up to the
// closing tag; without closing, up to the end of the text.
const DROP_BLOCK_NAMES = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'template',
  'svg',
  'math',
];
const BLOCK_CLOSE = new Map(
  DROP_BLOCK_NAMES.map((name) => [
    name,
    new RegExp(`<\\/${name}\\b[^<>]*>`, 'gi'),
  ]),
);
const BREAK_TAG = 'br';
// <b>, <i> and <code> become minimal markdown (with markdown enabled).
const MARKDOWN_TAGS = new Map([
  ['b', '**'],
  ['strong', '**'],
  ['i', '*'],
  ['em', '*'],
  ['code', '`'],
]);
// HTML comments are removed entirely; without closing, up to the end of the text.
const COMMENT_OPEN = '<!--';
const COMMENT_CLOSE = '-->';
const DANGER_TAG_NAMES =
  'script|iframe|object|embed|style|svg|img|link|meta|form|base|frame';
// Dangerous content (counted in the 'content' warning). Each part has its own
// neutralization below, so the cleaned text never matches again.
const DANGER = new RegExp(
  `<\\s*(?:\\/\\s*)?(?:${DANGER_TAG_NAMES})\\b|javascript\\s*:|vbscript\\s*:|data\\s*:\\s*text\\/html|<\\/?[a-z][a-z0-9-]*[\\s/][^<>]*\\bon[a-z]+\\s*=`,
  'i',
);
// "<" of a dangerous tag that was not removed as a known tag (e.g.
// "< script", without ">"): the '<' is removed. "\s*(?:\/\s*)?" (and not "\s*\/?\s*", which is
// ambiguous) so that "<" followed by many spaces does not cost quadratic time.
const DANGER_TAG_START = new RegExp(
  `<\\s*(?:\\/\\s*)?(?:${DANGER_TAG_NAMES})\\b`,
  'iy',
);
// "<" of a tag with an event attribute (e.g. "<foo onerror=x>"): the '<'
// is removed. Text such as "a < b; x.onclick = f" stays the same.
const HANDLER_TAG_START = /<\/?[a-z][a-z0-9-]*[\s/][^<>]*\bon[a-z]+\s*=/iy;
// Final net: no '<' stays attached to a letter, '!', '?' or '/', so
// no HTML tag, comment or attribute survives. The '<' becomes the
// fullwidth sign (same number of code points), and '<interface>'
// remains readable.
const TAG_OPENER = /<[a-z!/?]/iy;
const SAFE_LESS_THAN = '＜';
const LESS_THAN = '<';
const SCHEME = /javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/gi;
const ENTITY = /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi;
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
const MAX_CODE_POINT = 0x10ffff;
const HEX_RADIX = 16;
const DECIMAL_RADIX = 10;

// Maximum passes until the text stabilizes ("&amp;amp;lt;..." loses one level
// per pass). If it does not stabilize, the text is removed entirely.
const CLEAN_MAX_PASSES = 8;
// Before cleaning, the text is cut to max * this factor (UTF-16 units): a
// huge field never costs more than a large field.
const CLEAN_INPUT_FACTOR = 8;

// Control (except tab and newline), zero-width, direction marks (swapped text),
// invisible characters (soft hyphen, Hangul fillers, formatting) and Unicode
// tags ("ASCII smuggling"), as code point ranges so as not to put
// invisible characters in the code. U+200D (ZWJ) stays: it joins composed emoji.
const UNSAFE_CHAR_RANGES: [number, number][] = [
  [0x00, 0x08],
  [0x0b, 0x1f],
  [0x7f, 0x9f],
  [0xad, 0xad],
  [0x34f, 0x34f],
  [0x61c, 0x61c],
  [0x115f, 0x1160],
  [0x200b, 0x200c],
  [0x200e, 0x200f],
  [0x202a, 0x202e],
  // Inclui 2060-2064 (invisiveis), 2066-2069 (isolamento bidi) e 206A-206F (obsoletos).
  [0x2060, 0x206f],
  [0x3164, 0x3164],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xe0000, 0xe007f],
  // Surrogates soltos (rebentam o jsonb e encodeURIComponent) e nao-caracteres.
  [0xd800, 0xdfff],
  [0xfffe, 0xffff],
];
const isUnsafeChar = (char: string) => {
  const code = char.codePointAt(0) ?? 0;
  return UNSAFE_CHAR_RANGES.some(([from, to]) => code >= from && code <= to);
};
export const stripUnsafeChars = (text: string) =>
  Array.from(text)
    .filter((char) => !isUnsafeChar(char))
    .join('');

function decodeEntities(text: string): string {
  return text.replace(ENTITY, (whole, body: string) => {
    if (body[0] === '#') {
      const isHex = body[1].toLowerCase() === 'x';
      const code = isHex
        ? parseInt(body.slice(2), HEX_RADIX)
        : parseInt(body.slice(1), DECIMAL_RADIX);
      return Number.isFinite(code) && code > 0 && code <= MAX_CODE_POINT
        ? String.fromCodePoint(code)
        : '';
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

// Spaces and tabs at the end of each line, without regex (a regex here would be quadratic
// on a line of only spaces).
function trimLineEnds(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      let end = line.length;
      while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t'))
        end -= 1;
      return line.slice(0, end);
    })
    .join('\n');
}

export interface QuizTextOptions {
  // Keeps line breaks (statements, explanations, code).
  multiline: boolean;
  // <b>, <i> and <code> become minimal markdown; without this they are removed like the others.
  markdown: boolean;
}

export interface QuizTextResult {
  text: string;
  // There was dangerous HTML, schemes or events (or the text did not stabilize).
  dangerous: boolean;
}

// What a '<' (and what follows it) produces, and where reading continues.
interface MarkupStep {
  emit: string;
  next: number;
}

// Regex with the 'y' flag: only matches if it starts exactly at `index`.
function matchAt(
  pattern: RegExp,
  text: string,
  index: number,
): RegExpExecArray | null {
  pattern.lastIndex = index;
  return pattern.exec(text);
}

function readKnownTag(
  text: string,
  tag: RegExpExecArray,
  markdown: boolean,
): MarkupStep {
  const end = tag.index + tag[0].length;
  const closing = tag[1] === '/';
  const name = tag[2].toLowerCase();
  const blockClose = BLOCK_CLOSE.get(name);
  if (blockClose && !closing) {
    blockClose.lastIndex = end;
    const close = blockClose.exec(text);
    return {
      emit: '',
      next: close ? close.index + close[0].length : text.length,
    };
  }
  if (name === BREAK_TAG && !closing) return { emit: '\n', next: end };
  const mark = MARKDOWN_TAGS.get(name);
  return { emit: markdown && mark ? mark : '', next: end };
}

// Reads the markup that starts at the '<' at `at`.
function readAngle(text: string, at: number, markdown: boolean): MarkupStep {
  if (text.startsWith(COMMENT_OPEN, at)) {
    const close = text.indexOf(COMMENT_CLOSE, at + COMMENT_OPEN.length);
    return {
      emit: '',
      next: close === -1 ? text.length : close + COMMENT_CLOSE.length,
    };
  }
  const tag = matchAt(KNOWN_TAG, text, at);
  if (tag) return readKnownTag(text, tag, markdown);
  if (
    matchAt(DANGER_TAG_START, text, at) ||
    matchAt(HANDLER_TAG_START, text, at)
  )
    return { emit: '', next: at + 1 };
  if (matchAt(TAG_OPENER, text, at))
    return { emit: SAFE_LESS_THAN, next: at + 1 };
  return { emit: LESS_THAN, next: at + 1 };
}

// Strips markup in a single pass, left to right. Never increases the
// number of code points: tags, blocks and comments are removed or shrink
// ('<b>' becomes '**', '<br>' becomes '\n') and '<' becomes '＜' (one by one). Removing
// a tag may join '<' and text ("<<b>script>"): the next pass
// (see converge) handles that.
function stripMarkup(text: string, markdown: boolean): string {
  const parts: string[] = [];
  let pos = 0;
  for (
    let at = text.indexOf(LESS_THAN);
    at !== -1;
    at = text.indexOf(LESS_THAN, pos)
  ) {
    parts.push(text.slice(pos, at));
    const step = readAngle(text, at, markdown);
    parts.push(step.emit);
    pos = step.next;
  }
  parts.push(text.slice(pos));
  return parts.join('');
}

// Removes "javascript:", "vbscript:" and "data:text/html", also without .replace.
function stripSchemes(text: string): string {
  const parts: string[] = [];
  let pos = 0;
  SCHEME.lastIndex = 0;
  for (
    let found = SCHEME.exec(text);
    found !== null;
    found = SCHEME.exec(text)
  ) {
    parts.push(text.slice(pos, found.index));
    pos = found.index + found[0].length;
  }
  parts.push(text.slice(pos));
  return parts.join('');
}

// One cleaning pass. Never increases the number of code points.
function cleanPass(
  text: string,
  options: QuizTextOptions,
  flag: { dangerous: boolean },
): string {
  let out = stripUnsafeChars(decodeEntities(stripUnsafeChars(text)));
  if (DANGER.test(out)) flag.dangerous = true;
  out = stripSchemes(stripMarkup(out, options.markdown)).replace(
    /\r\n?/g,
    '\n',
  );
  out = trimLineEnds(out).replace(/\n{3,}/g, '\n\n');
  if (!options.multiline) out = out.replace(/\s+/g, ' ');
  return out.trim();
}

// Repeats the pass until the text does not change; null if it does not stabilize.
function converge(
  text: string,
  options: QuizTextOptions,
  flag: { dangerous: boolean },
): string | null {
  let current = text;
  for (let pass = 0; pass < CLEAN_MAX_PASSES; pass += 1) {
    const next = cleanPass(current, options, flag);
    if (next === current) return current;
    current = next;
  }
  return null;
}

// Texto limpo e canonico: cleanQuizText(cleanQuizText(x).text) === cleanQuizText(x).text.
export function cleanQuizText(
  raw: unknown,
  max: number,
  options: QuizTextOptions,
): QuizTextResult {
  if (typeof raw !== 'string' && typeof raw !== 'number')
    return { text: '', dangerous: false };
  const flag = { dangerous: false };
  let text = converge(
    String(raw).slice(0, max * CLEAN_INPUT_FACTOR),
    options,
    flag,
  );
  // Cuts by code point (a slice could split a surrogate pair) and
  // stabilizes again: the cut may leave trailing spaces or an endless "<script".
  if (text !== null && Array.from(text).length > max)
    text = converge(Array.from(text).slice(0, max).join(''), options, flag);
  if (text === null) return { text: '', dangerous: true };
  return { text, dangerous: flag.dangerous };
}
