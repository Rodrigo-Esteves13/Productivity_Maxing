// Name of a language code in the app language; a code the browser does not
// know (it comes from the client) appears as is.
export function languageName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
