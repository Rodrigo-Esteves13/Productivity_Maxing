// Splits each dictionary into CORE + REST (F-43).
//
// Rule (verifiable, with no key list to maintain by hand):
// - The core takes all keys that "startup" code may use: the
//   files reachable from src/main.tsx through static imports and
//   dynamic import(), EXCEPT those going through lazyWithPreload(). That is the code
//   that may run before the rest arrives (login, route registration, global
//   hosts, toasts, global modals, translateNow in utils, etc.).
// - Everything coming through lazyWithPreload() (pages, palette, one-off modals) only
//   mounts after the whole dictionary is loaded: lazyWithPreload itself
//   waits for it (see src/lib/lazyWithPreload.ts).
// - Keys in startup code: each string literal that is a key; each
//   literal with a dot that is a key prefix ('ui.' + x); each template
//   `prefixo.${x}` (all keys with that prefix). t(variable) calls
//   depend on the variable coming from literals in the same code (which already enter by the
//   rule above): each one must be reviewed in REVIEWED_INDIRECT_CALLS, and
//   check-i18n fails if a new one appears.
//
// Without the plugin (vite dev, vitest) the src/i18n/split/<lang>.core.ts files
// carry the whole dictionary and the .rest.ts ones are empty: the behaviour is the
// same, only without the split. The plugin only runs in the build.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import type { Plugin } from 'vite';

export const SRC_DIR = fileURLToPath(new URL('../src/', import.meta.url));
const MESSAGES_DIR = join(SRC_DIR, 'i18n', 'messages');
const SPLIT_DIR = join(SRC_DIR, 'i18n', 'split');
const ENTRY_FILE = join(SRC_DIR, 'main.tsx');
// Whoever loads through here waits for the whole dictionary before mounting.
const GATED_LOADERS = new Set(['lazyWithPreload']);
// Translation functions whose key is checked.
const TRANSLATE_FUNCTIONS = new Set(['t', 'translateNow']);
const RESOLVE_SUFFIXES = ['', '.ts', '.tsx', `${sep}index.ts`, `${sep}index.tsx`];
// src/i18n/split/<lang>.<core|rest>.ts (Vite id, with / or \).
const SPLIT_MODULE_ID = /[\\/]src[\\/]i18n[\\/]split[\\/](\w+)\.(core|rest)\.ts$/;

export type SplitPart = 'core' | 'rest';

// t(variable) calls in startup code, reviewed one by one: the variable
// can only have values that are literals (or templates with prefix) in files
// of the startup code itself, or come from lazyWithPreload code (which only
// runs with the whole dictionary). Format: 'path/in/src: expression'.
// When adding one, confirm where the value comes from.
export const REVIEWED_INDIRECT_CALLS = new Set([
  // Label tables (Record/arrays of literals in the same file or in a
  // configuration module imported by it).
  'components/Accessibility/BadgeUnlockWatcher.tsx: badgeLabelKey(badge)',
  'lib/taskReadiness.ts: hiddenKey',
  'utils/taskDateStatus.ts: noCountdownKey',
  'context/FeedbackProvider.tsx: DEFAULT_CONFIRM_TITLE',
  'context/FeedbackProvider.tsx: DEFAULT_CONFIRM_LABEL',
  'context/FeedbackProvider.tsx: DEFAULT_CANCEL_LABEL',
  'components/Layout/SectionMenu.tsx: SECTION_LABEL_KEY[section]',
  'components/Layout/SectionMenu.tsx: page.labelKey',
  'components/Layout/RelatedLinks.tsx: link.labelKey',
  'components/CommandPalette/ShortcutsHelpModal.tsx: target.labelKey',
  'components/ApprovalRules/ApprovalRulesModal.tsx: nameKey',
  'components/ApprovalRules/ApprovalRulesModal.tsx: ROUNDING_LABEL_KEY[option]',
  'components/ApprovalRules/CustomRulesFieldset.tsx: CUSTOM_RULE_KIND_LABEL_KEY[kind]',
  'components/ApprovalRules/CustomRulesFieldset.tsx: ruleErrors.label',
  'components/ApprovalRules/NumberField.tsx: error',
  'components/Feedback/FeedbackModal.tsx: errorKeyFor(getHttpStatus(err))',
  'components/Feedback/FeedbackModal.tsx: c.key',
  'components/Footer/FooterBottomBar.tsx: label',
  'components/Footer/FooterLinkGroup.tsx: item.label',
  'components/Navbar/AdminMenu.tsx: link.labelKey',
  'components/Navbar/MobileMenu.tsx: item.labelKey',
  'components/Navbar/MobileMenu.tsx: SECTION_LABEL_KEY[group.section]',
  'components/Navbar/MobileMenu.tsx: SECTION_LABEL_KEY.admin',
  'components/Navbar/UserMenu.tsx: SECTION_LABEL_KEY[group.section]',
  'components/Navbar/UserMenu.tsx: item.labelKey',
  'components/Navbar/NavLinks.tsx: item.labelKey',
  'components/Home/FaqSection.tsx: item.question',
  'components/Home/FaqSection.tsx: item.answer',
  "components/Tasks/OnTimePrompt.tsx: isTwoPhase ? QUESTION_KEY[phase] : 'onTime.askSingle'",
  // Comes from the pages (props): only runs inside lazyWithPreload pages.
  'components/Layout/PageTrail.tsx: p.labelKey',
  'components/Layout/PageTrail.tsx: tabKey',
]);

// -------------------------------------------------------------------------
// Dictionaries: read from source code (without executing), in the same spread
// order as each language's index.ts. Unexpected format -> error (the build
// fails instead of generating a wrong dictionary).

function parseFile(file: string): ts.SourceFile {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, kind);
}

function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  while (
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isParenthesizedExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function exportedObject(file: string, name: string): ts.ObjectLiteralExpression {
  const source = parseFile(file);
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== name) continue;
      const init = declaration.initializer && unwrap(declaration.initializer);
      if (init && ts.isObjectLiteralExpression(init)) return init;
    }
  }
  throw new Error(`i18n-split: ${file} does not export the object literal '${name}'.`);
}

function propertyName(name: ts.PropertyName, file: string): string {
  if (ts.isStringLiteralLike(name) || ts.isIdentifier(name) || ts.isNumericLiteral(name)) return name.text;
  throw new Error(`i18n-split: ${file} has a computed key (${name.getText()}).`);
}

function importMap(file: string): Map<string, { path: string; exported: string }> {
  const map = new Map<string, { path: string; exported: string }>();
  for (const statement of parseFile(file).statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    const path = resolveImport(file, statement.moduleSpecifier.text);
    if (!path) continue;
    for (const element of bindings.elements) {
      map.set(element.name.text, { path, exported: (element.propertyName ?? element.name).text });
    }
  }
  return map;
}

function addEntries(target: Map<string, string>, object: ts.ObjectLiteralExpression, file: string): void {
  const imports = importMap(file);
  for (const property of object.properties) {
    if (ts.isSpreadAssignment(property) && ts.isIdentifier(property.expression)) {
      const source = imports.get(property.expression.text);
      if (!source) throw new Error(`i18n-split: ${file} spreads '${property.expression.text}' without an import.`);
      addEntries(target, exportedObject(source.path, source.exported), source.path);
      continue;
    }
    if (ts.isPropertyAssignment(property)) {
      const key = propertyName(property.name, file);
      const value = unwrap(property.initializer);
      if (!ts.isStringLiteralLike(value)) {
        throw new Error(`i18n-split: ${file} has a value that is not literal text in '${key}'.`);
      }
      // As in JS spread: the last definition wins (and moves to the end).
      target.delete(key);
      target.set(key, value.text);
      continue;
    }
    throw new Error(`i18n-split: ${file} has an entry outside the format 'key: "text"'.`);
  }
}

export function listLanguages(): string[] {
  return readdirSync(MESSAGES_DIR).filter((entry) => statSync(join(MESSAGES_DIR, entry)).isDirectory());
}

export function readDictionary(lang: string): Map<string, string> {
  const index = join(MESSAGES_DIR, lang, 'index.ts');
  const entries = new Map<string, string>();
  addEntries(entries, exportedObject(index, lang), index);
  return entries;
}

// -------------------------------------------------------------------------
// Startup code: import graph from main.tsx.

function resolveImport(from: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = resolve(dirname(from), specifier);
  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = base + suffix;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function isInside(file: string, dir: string): boolean {
  return file.startsWith(dir + sep) || file.startsWith(`${dir}/`);
}

function srcPath(file: string): string {
  return relative(SRC_DIR, file).split(sep).join('/');
}

function isTranslateCall(node: ts.CallExpression): boolean {
  const callee = node.expression;
  if (ts.isIdentifier(callee)) return TRANSLATE_FUNCTIONS.has(callee.text);
  return ts.isPropertyAccessExpression(callee) && callee.name.text === 't';
}

// Key the literal itself already covers: text, template with prefix, ternary
// or ?? / || between covered keys, or 'prefix.' + something.
function isCoveredKeyExpression(node: ts.Expression): boolean {
  const expr = unwrap(node);
  if (ts.isStringLiteralLike(expr)) return true;
  if (ts.isTemplateExpression(expr)) return expr.head.text !== '';
  if (ts.isConditionalExpression(expr)) {
    return isCoveredKeyExpression(expr.whenTrue) && isCoveredKeyExpression(expr.whenFalse);
  }
  if (ts.isBinaryExpression(expr)) {
    const op = expr.operatorToken.kind;
    if (op === ts.SyntaxKind.PlusToken) return ts.isStringLiteralLike(unwrap(expr.left));
    if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken) {
      return isCoveredKeyExpression(expr.left) && isCoveredKeyExpression(expr.right);
    }
  }
  return false;
}

export interface CoreZoneScan {
  files: string[];
  strings: Set<string>;
  prefixes: Set<string>;
  indirectCalls: string[];
}

export function scanCoreZone(entry: string = ENTRY_FILE): CoreZoneScan {
  const seen = new Set<string>();
  const stack = [entry];
  const strings = new Set<string>();
  const prefixes = new Set<string>();
  const indirectCalls: string[] = [];

  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = parseFile(file);
    const follow = (specifier: string) => {
      const target = resolveImport(file, specifier);
      // The dictionaries themselves are not startup code.
      if (target && !isInside(target, MESSAGES_DIR) && !isInside(target, SPLIT_DIR)) stack.push(target);
    };
    const visit = (node: ts.Node, gated: boolean): void => {
      if (ts.isImportDeclaration(node)) {
        if (!node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) follow(node.moduleSpecifier.text);
        return;
      }
      if (ts.isExportDeclaration(node)) {
        if (!node.isTypeOnly && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
          follow(node.moduleSpecifier.text);
        }
        return;
      }
      if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const [specifier] = node.arguments;
          if (!gated && specifier && ts.isStringLiteralLike(specifier)) follow(specifier.text);
          return;
        }
        if (ts.isIdentifier(node.expression) && GATED_LOADERS.has(node.expression.text)) {
          node.arguments.forEach((arg) => visit(arg, true));
          return;
        }
        const [key] = node.arguments;
        if (isTranslateCall(node) && key && !isCoveredKeyExpression(key)) {
          indirectCalls.push(`${srcPath(file)}: ${key.getText(source).replace(/\s+/g, ' ')}`);
        }
      }
      if (ts.isStringLiteralLike(node)) strings.add(node.text);
      if (ts.isTemplateExpression(node) && node.head.text !== '') prefixes.add(node.head.text);
      ts.forEachChild(node, (child) => visit(child, gated));
    };
    visit(source, false);
  }

  return { files: [...seen].map(srcPath).sort(), strings, prefixes, indirectCalls };
}

function keysWithPrefix(sortedKeys: string[], prefix: string): string[] {
  let low = 0;
  let high = sortedKeys.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sortedKeys[mid] < prefix) low = mid + 1;
    else high = mid;
  }
  const out: string[] = [];
  for (let i = low; i < sortedKeys.length && sortedKeys[i].startsWith(prefix); i++) out.push(sortedKeys[i]);
  return out;
}

export function computeCoreKeys(allKeys: Iterable<string>, scan: CoreZoneScan): Set<string> {
  const keySet = new Set(allKeys);
  const sorted = [...keySet].sort();
  const core = new Set<string>();
  for (const literal of scan.strings) {
    if (keySet.has(literal)) core.add(literal);
    else if (literal.includes('.')) keysWithPrefix(sorted, literal).forEach((key) => core.add(key));
  }
  for (const prefix of scan.prefixes) keysWithPrefix(sorted, prefix).forEach((key) => core.add(key));
  return core;
}

export function unreviewedIndirectCalls(scan: CoreZoneScan): string[] {
  return [...new Set(scan.indirectCalls)].filter((call) => !REVIEWED_INDIRECT_CALLS.has(call)).sort();
}

export function staleReviewedCalls(scan: CoreZoneScan): string[] {
  const present = new Set(scan.indirectCalls);
  return [...REVIEWED_INDIRECT_CALLS].filter((call) => !present.has(call)).sort();
}

export function splitDictionary(
  dictionary: Map<string, string>,
  coreKeys: Set<string>,
  part: SplitPart,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of dictionary) {
    if (coreKeys.has(key) === (part === 'core')) out[key] = value;
  }
  return out;
}

// -------------------------------------------------------------------------
// Build plugin: swaps the content of src/i18n/split/<lang>.<part>.ts for the
// right part of the dictionary. Build only: in dev everything stays in the core (HMR of
// texts keeps working as before).
export function i18nSplitPlugin(): Plugin {
  let coreKeys: Set<string> | null = null;
  const dictionaries = new Map<string, Map<string, string>>();
  return {
    name: 'pmaxing-i18n-split',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      dictionaries.clear();
      const scan = scanCoreZone();
      coreKeys = computeCoreKeys(readDictionary('en').keys(), scan);
      const unreviewed = unreviewedIndirectCalls(scan);
      if (unreviewed.length > 0) {
        this.warn(
          `t(variavel) por rever no codigo de arranque (ver scripts/i18n-split.ts):\n${unreviewed.join('\n')}`,
        );
      }
    },
    load(id) {
      const match = SPLIT_MODULE_ID.exec(id.split('?')[0]);
      if (!match || !coreKeys) return null;
      const [, lang, part] = match;
      let dictionary = dictionaries.get(lang);
      if (!dictionary) {
        dictionary = readDictionary(lang);
        dictionaries.set(lang, dictionary);
      }
      const entries = splitDictionary(dictionary, coreKeys, part as SplitPart);
      return `export const dict = ${JSON.stringify(entries)};\n`;
    },
  };
}
