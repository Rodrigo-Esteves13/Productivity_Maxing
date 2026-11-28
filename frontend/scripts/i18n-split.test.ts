import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  computeCoreKeys,
  listLanguages,
  readDictionary,
  scanCoreZone,
  splitDictionary,
  unreviewedIndirectCalls,
  type CoreZoneScan,
} from './i18n-split.ts';

const LANGS = listLanguages();
// Importing the 8 languages (hundreds of files) takes long with the whole suite running.
const IMPORT_ALL_LANGS_TIMEOUT_MS = 60_000;

describe('readDictionary', () => {
  it('reads each language equal to the dictionary the app imports (keys, texts and order)', async () => {
    expect(LANGS).toHaveLength(8);
    for (const lang of LANGS) {
      const runtime = ((await import(`../src/i18n/messages/${lang}/index.ts`)) as Record<string, Record<string, string>>)[lang];
      const parsed = readDictionary(lang);
      expect([...parsed.keys()], lang).toEqual(Object.keys(runtime));
      expect(Object.fromEntries(parsed), lang).toEqual(runtime);
    }
  }, IMPORT_ALL_LANGS_TIMEOUT_MS);
});

describe('scanCoreZone (codigo real)', () => {
  const scan = scanCoreZone();
  const enKeys = [...readDictionary('en').keys()];
  const core = computeCoreKeys(enKeys, scan);

  it('all t(variable) calls in startup code are reviewed', () => {
    expect(unreviewedIndirectCalls(scan)).toEqual([]);
  });

  it('includes login and leaves out the lazyWithPreload pages', () => {
    expect(scan.files).toContain('pages/Login.tsx');
    expect(scan.files).toContain('i18n/I18nProvider.tsx');
    expect(scan.files).not.toContain('pages/Dashboard.tsx');
    expect(scan.files).not.toContain('pages/Finance.tsx');
    expect(scan.files.some((file) => file.startsWith('i18n/messages/'))).toBe(false);
  });

  it('the core has the login keys and not those of lazy pages', () => {
    expect(core.has('auth.loginTitle')).toBe(true);
    expect(core.has('common.error.title')).toBe(true);
    expect(core.has('ux4fin.deleteAccountConfirm')).toBe(false);
    expect(core.size).toBeLessThan(enKeys.length / 2);
  });

  it('core + rest = whole dictionary, without repeated keys, in all languages', () => {
    for (const lang of LANGS) {
      const dict = readDictionary(lang);
      const corePart = splitDictionary(dict, core, 'core');
      const restPart = splitDictionary(dict, core, 'rest');
      expect(Object.keys(corePart).filter((key) => key in restPart), lang).toEqual([]);
      expect({ ...corePart, ...restPart }, lang).toEqual(Object.fromEntries(dict));
    }
  });
});

describe('computeCoreKeys', () => {
  const keys = ['auth.title', 'auth.body', 'nav.home', 'nav.tasks', 'badges.streak.one', 'badges.streak.two', 'other.x'];
  const scanOf = (strings: string[], prefixes: string[] = []): CoreZoneScan => ({
    files: [],
    strings: new Set(strings),
    prefixes: new Set(prefixes),
    indirectCalls: [],
  });

  it('exact literal, literal with a dot as prefix and template with prefix', () => {
    const core = computeCoreKeys(keys, scanOf(['auth.title', 'nav.', 'irrelevante'], ['badges.streak.']));
    expect([...core].sort()).toEqual(['auth.title', 'badges.streak.one', 'badges.streak.two', 'nav.home', 'nav.tasks']);
  });

  it('a literal without a dot does not pull keys by prefix', () => {
    expect([...computeCoreKeys(keys, scanOf(['nav', 'auth']))]).toEqual([]);
  });
});

describe('scanCoreZone (import graph)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'i18n-split-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const write = (name: string, code: string) => writeFileSync(join(dir, name), code);

  write(
    'main.tsx',
    [
      "import { a } from './a';",
      "import type { D } from './d';",
      "const lazyWithPreload = (f: () => unknown) => f;",
      "export const Page = lazyWithPreload(() => import('./gated'));",
      "export const later = () => import('./dynamic');",
      "declare const t: (k: string) => string; declare const k: string; declare const n: number;",
      "export const x = [t('lit.key'), t(`tpl.${n}`), t(n ? 'a.b' : 'c.d'), t(k), t(`${k}.title`)];",
      'export type { D };',
      'export { a };',
    ].join('\n'),
  );
  write('a.ts', "export const a = 'from.a';");
  write('d.ts', "export type D = 'from.d';");
  write('gated.tsx', "export default 'from.gated';");
  write('dynamic.ts', "export default 'from.dynamic';");

  const scan = scanCoreZone(join(dir, 'main.tsx'));
  const files = scan.files.map((file) => file.split('/').pop());

  it('follows static imports and normal import(), not lazyWithPreload ones or type-only ones', () => {
    expect(files.sort()).toEqual(['a.ts', 'dynamic.ts', 'main.tsx']);
    expect(scan.strings.has('from.a')).toBe(true);
    expect(scan.strings.has('from.dynamic')).toBe(true);
    expect(scan.strings.has('from.gated')).toBe(false);
    expect(scan.strings.has('from.d')).toBe(false);
  });

  it('flags t(variable) and templates without prefix; accepts literals, prefixes and ternaries', () => {
    expect(scan.prefixes.has('tpl.')).toBe(true);
    expect(scan.indirectCalls.map((call) => call.split(': ').pop())).toEqual(['k', '`${k}.title`']);
  });
});
