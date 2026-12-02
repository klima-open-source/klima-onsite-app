/**
 * The owner's rule for every word a person can read in the app (progress
 * #101, #103): say what is recorded and why in general terms; never the
 * night, alerts, thefts, monitoring or tracking, nor what makes anything be
 * looked at. The words, and where the app keeps words a person can read —
 * found on disk, never listed by hand, so a new texts module, screen or
 * system string is checked the day it appears.
 */
import fs from 'fs';
import path from 'path';
import ts from 'typescript';

/** Words start and end where no Spanish letter is (JS `\b` stops at «ó», «é»…). */
export const FORBIDDEN = new RegExp(
  [
    'noche',
    'nocturn',
    'madrugada',
    'alerta',
    'alarma',
    '(?<![a-záéíóúüñ])rob(o|os|ó|é|ar|aron|ado|ados|ada|adas)(?![a-záéíóúüñ])',
    '(?<![a-záéíóúüñ])hurt',
    '(?<![a-záéíóúüñ])ladr[oó]n',
    'monitor',
    'rastre',
    'rastro',
    'vigila',
    'seguimiento',
    'revis',
    'sospech',
    'riesgo',
    'auditor',
  ].join('|'),
  'i',
);

/** One word a person may read, and where it was found. */
export interface VisibleString {
  /** The file, relative to the root; for a system string, with its key. */
  origin: string;
  text: string;
}

/**
 * Shared modules the phone imports without showing their words, with the
 * names it may import from them. Anything else imported from one of them
 * makes the guard fail (see the test): then its words are checked too.
 */
export const NOT_SHOWN_BY_THE_PHONE: Readonly<Record<string, readonly string[]>> = {
  // The O&M terms' legal text (TOyM.1), legal's words, shown by the web to technicians. The phone has no
  // terms screen yet (TC.*, TOyM.12): it imports only who must accept them. The day it shows the text,
  // that text meets this rule like any other.
  'web/app/features/terms/text.ts': ['termsRequiredFor'],
};

/** The frozen attendance module: its own words, outside this rule (it is not changed). */
const FROZEN = path.join('src', 'facial');
const SKIPPED_DIRS = new Set(['node_modules', 'Pods', 'build', '.gradle']);

function filesUnder(dir: string, keep: (file: string) => boolean): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return SKIPPED_DIRS.has(entry.name) ? [] : filesUnder(full, keep);
    }
    return keep(full) ? [full] : [];
  });
}

/** Every string literal, template piece and JSX text of a TypeScript file (comments are not words on screen). */
export function stringsOfSource(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    // Module paths are not words.
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      found.push(node.text);
    } else if (ts.isTemplateExpression(node)) {
      found.push(
        node.head.text,
        ...node.templateSpans.map(span => span.literal.text),
      );
    } else if (ts.isJsxText(node) && node.text.trim() !== '') {
      found.push(node.text.trim());
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The app's own sources: every `.ts`/`.tsx` under `src/` but the frozen attendance module. */
export function appSourceFiles(root: string): string[] {
  return filesUnder(
    path.join(root, 'src'),
    file =>
      /\.tsx?$/.test(file) &&
      !file.endsWith('.d.ts') &&
      !path.relative(root, file).startsWith(FROZEN),
  );
}

/** The shared modules of the phone: the files of `tsconfig.shared.json` under `web/app/`. */
export function sharedModuleFiles(root: string): string[] {
  const config = path.join(root, 'tsconfig.shared.json');
  if (!fs.existsSync(config)) return [];
  return [...fs.readFileSync(config, 'utf8').matchAll(/"(web\/app\/[^"]+\.ts)"/g)]
    .map(match => match[1])
    .filter(file => !(file in NOT_SHOWN_BY_THE_PHONE))
    .map(file => path.join(root, file));
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** iOS: what the system shows for the app — its name and every permission's purpose. */
function plistStrings(root: string): VisibleString[] {
  return filesUnder(path.join(root, 'ios'), file =>
    file.endsWith('Info.plist'),
  ).flatMap(file =>
    [
      ...fs
        .readFileSync(file, 'utf8')
        .matchAll(/<key>([A-Za-z]+)<\/key>\s*<string>([^<]*)<\/string>/g),
    ]
      .filter(([, key]) => /UsageDescription$|^CFBundleDisplayName$/.test(key))
      .map(([, key, value]) => ({
        origin: `${path.relative(root, file)} ${key}`,
        text: decodeXml(value),
      })),
  );
}

/** Android: every string resource, and every label a manifest writes out instead of pointing to one. */
function androidStrings(root: string): VisibleString[] {
  const sources = path.join(root, 'android', 'app', 'src');
  const resources = filesUnder(sources, file =>
    /res[\\/]values[^\\/]*[\\/]strings\.xml$/.test(file),
  ).flatMap(file =>
    [
      ...fs
        .readFileSync(file, 'utf8')
        .matchAll(/<string\s+name="([^"]+)"[^>]*>([^<]*)<\/string>/g),
    ].map(([, name, value]) => ({
      origin: `${path.relative(root, file)} ${name}`,
      text: decodeXml(value),
    })),
  );
  const labels = filesUnder(sources, file =>
    file.endsWith('AndroidManifest.xml'),
  ).flatMap(file =>
    [...fs.readFileSync(file, 'utf8').matchAll(/android:label="([^"]*)"/g)]
      .map(([, value]) => value)
      .filter(value => !value.startsWith('@'))
      .map(value => ({
        origin: `${path.relative(root, file)} android:label`,
        text: decodeXml(value),
      })),
  );
  return [...resources, ...labels];
}

/** Every word a person may read in the app, as found under `root`. */
export function visibleStrings(root: string): VisibleString[] {
  const fromSources = [
    ...appSourceFiles(root),
    ...sharedModuleFiles(root),
  ].flatMap(file =>
    stringsOfSource(file).map(text => ({
      origin: path.relative(root, file),
      text,
    })),
  );
  return [...fromSources, ...plistStrings(root), ...androidStrings(root)];
}
