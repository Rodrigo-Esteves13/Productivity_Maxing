// Plain text attachments (md, txt, py, json, csv) have no magic bytes, so
// the validation is "does it look like text?". Windows Notepad often
// saves in UTF-16 ("Unicode"), which has a NUL byte on every ASCII character and
// was rejected as binary (it was why a .md would not upload). Here a
// UTF-16 with BOM is converted to UTF-8 before the check.

const UTF16_LE_BOM = [0xff, 0xfe];
const UTF16_BE_BOM = [0xfe, 0xff];

function startsWith(buffer: Buffer, bom: number[]): boolean {
  return bom.every((byte, index) => buffer[index] === byte);
}

function decodeUtf16(buffer: Buffer, bigEndian: boolean): Buffer {
  const body = Buffer.from(buffer.subarray(2));
  if (bigEndian) body.swap16();
  return Buffer.from(body.toString('utf16le'), 'utf8');
}

// "Does this look like text or binary" heuristic: a NUL byte does not appear in
// normal UTF-8/Latin1 text, it is the classic sign of binary content
// (the same one git uses for the same decision). It is not a formal proof,
// but combined with the requested extension and the file never being executed
// anywhere, it is a reasonable barrier for what remains after
// magic byte detection.
function looksLikeBinary(buffer: Buffer): boolean {
  return buffer.includes(0);
}

/**
 * File content as UTF-8 text ready to store, or null if the
 * file looks binary. UTF-16 with BOM (valid byte pair) is converted.
 */
export function toUtf8TextBuffer(buffer: Buffer): Buffer | null {
  const hasEvenLength = buffer.length % 2 === 0;
  let text = buffer;
  if (hasEvenLength && startsWith(buffer, UTF16_LE_BOM)) {
    text = decodeUtf16(buffer, false);
  } else if (hasEvenLength && startsWith(buffer, UTF16_BE_BOM)) {
    text = decodeUtf16(buffer, true);
  }
  return looksLikeBinary(text) ? null : text;
}
