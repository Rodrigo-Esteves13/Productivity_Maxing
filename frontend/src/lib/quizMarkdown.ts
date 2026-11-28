// Minimal markdown for quizzes, rendered as React elements (never HTML):
// **bold**, *italic*, `code`, ``` blocks and line breaks. Everything else
// appears as it was written.

export type InlineToken = { type: 'text' | 'bold' | 'italic' | 'code'; text: string };
export type QuizBlock = { type: 'code'; text: string } | { type: 'text'; lines: InlineToken[][] };

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*)/g;

const INLINE_TYPES: { open: string; type: InlineToken['type'] }[] = [
  { open: '`', type: 'code' },
  { open: '**', type: 'bold' },
  { open: '*', type: 'italic' },
];

// split with a capture group: the odd parts are the marks found.
export function parseInline(line: string): InlineToken[] {
  return line
    .split(INLINE)
    .map((part, i): InlineToken => {
      const mark = i % 2 === 1 ? INLINE_TYPES.find(({ open }) => part.startsWith(open)) : undefined;
      return mark
        ? { type: mark.type, text: part.slice(mark.open.length, part.length - mark.open.length) }
        : { type: 'text', text: part };
    })
    .filter((token) => token.text !== '');
}

export function parseQuizMarkdown(text: string): QuizBlock[] {
  const blocks: QuizBlock[] = [];
  const parts = text.split(/```[^\n]*\n?/);
  parts.forEach((part, i) => {
    // Odd parts are inside a code block.
    if (i % 2 === 1) {
      blocks.push({ type: 'code', text: part.replace(/\n$/, '') });
      return;
    }
    const trimmed = part.replace(/^\n+|\n+$/g, '');
    if (trimmed) blocks.push({ type: 'text', lines: trimmed.split('\n').map(parseInline) });
  });
  return blocks;
}

// Text without marks (for the flashcards).
export function stripQuizMarkdown(text: string): string {
  return text.replace(/```[^\n]*\n?/g, '').replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/\*([^*\s][^*\n]*)\*/g, '$1').replace(/`([^`\n]+)`/g, '$1').trim();
}
