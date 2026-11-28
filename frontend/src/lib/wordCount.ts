// Word count of the Notebook notes, with the Word rules:
// Chinese/Japanese ideograms and kana count one by one (those languages do not
// separate words with spaces); the rest counts as blocks between spaces
// that have at least one letter or number ("guarda-chuva" is 1, "-" is 0).
// Regex and not Intl.Segmenter: runs on every keystroke on texts of 50 000
// characters and must give the same number in all browsers.

const EAST_ASIAN_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/gu;
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export function countWords(text: string): number {
  const eastAsian = text.match(EAST_ASIAN_CHAR)?.length ?? 0;
  let words = 0;
  for (const token of text.replace(EAST_ASIAN_CHAR, ' ').split(/\s+/)) {
    if (HAS_LETTER_OR_DIGIT.test(token)) words++;
  }
  return eastAsian + words;
}
