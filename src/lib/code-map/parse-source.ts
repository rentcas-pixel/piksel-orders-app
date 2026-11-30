import ts from 'typescript';
import { redactEvidence } from './redact';
import type { MapFunction, MapImport } from './types';

export interface ParsedSource {
  functions: MapFunction[];
  functionOverflow: number;
  imports: MapImport[];
  tables: Array<{ name: string; line: number }>;
  parseStatus: 'parsed' | 'partial' | 'skipped';
  parseNote?: string;
}

const IGNORE_FROM_ROOT = new Set([
  'Array',
  'Buffer',
  'Uint8Array',
  'Int8Array',
  'String',
  'Object',
  'JSON',
  'path',
  'url',
  'Path',
]);

function lineOf(source: ts.SourceFile, pos: number): number {
  return source.getLineAndCharacterOfPosition(pos).line + 1;
}

function textOf(source: ts.SourceFile, node: ts.Node): string {
  return redactEvidence(node.getText(source));
}

export function parseSource(relPath: string, text: string): ParsedSource {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.sql')) return parseSql(text);
  if (lower.endsWith('.html') || lower.endsWith('.css')) return parseHtml(text);
  if (lower.endsWith('.min.js') || lower.endsWith('.bundle.js')) {
    return {
      functions: [],
      functionOverflow: 0,
      imports: [],
      tables: [],
      parseStatus: 'skipped',
      parseNote: 'Trečios šalies suglaudintas failas. Importai neanalizuoti.',
    };
  }
  return parseProgram(relPath, text);
}

function parseProgram(relPath: string, text: string): ParsedSource {
  const kind = relPath.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : relPath.endsWith('.jsx')
      ? ts.ScriptKind.JSX
      : relPath.endsWith('.ts')
        ? ts.ScriptKind.TS
        : ts.ScriptKind.JS;
  const source = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, kind);
  const functions: MapFunction[] = [];
  const imports: MapImport[] = [];
  const tables: Array<{ name: string; line: number }> = [];
  let overflow = 0;

  const pushFn = (name: string, pos: number, exported: boolean) => {
    if (functions.length >= 40) {
      overflow += 1;
      return;
    }
    functions.push({ name, line: lineOf(source, pos), exported });
  };

  const addImport = (spec: string, kind: MapImport['kind'], confidence: MapImport['confidence'], pos: number, raw: string) => {
    imports.push({
      to: '',
      spec,
      kind,
      confidence,
      external: false,
      line: lineOf(source, pos),
      evidence: redactEvidence(raw),
    });
  };

  const visit = (node: ts.Node, exportedParent = false) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : '';
      if (spec) addImport(spec, 'import', 'static', node.getStart(source), textOf(source, node));
      else if (ts.isExportDeclaration(node) && !node.moduleSpecifier) {
        /* vietinis re-export */
      } else {
        addImport('', 'import', 'unknown', node.getStart(source), 'Dinaminis arba nepažodinis importas');
      }
    }

    if (ts.isCallExpression(node)) {
      const called = node.expression;
      if (ts.isIdentifier(called) && called.text === 'require') {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteral(arg)) addImport(arg.text, 'require', 'static', node.getStart(source), textOf(source, node));
        else addImport('', 'require', 'unknown', node.getStart(source), 'require su nežinoma reikšme');
      }
      if (
        ts.isPropertyAccessExpression(called) &&
        ts.isIdentifier(called.expression) &&
        called.expression.text === 'require' &&
        called.name.text === 'resolve'
      ) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteral(arg)) addImport(arg.text, 'require', 'static', node.getStart(source), textOf(source, node));
        else addImport('', 'require', 'unknown', node.getStart(source), 'require.resolve su nežinoma reikšme');
      }
      if (called.kind === ts.SyntaxKind.ImportKeyword) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteral(arg)) addImport(arg.text, 'import', 'static', node.getStart(source), textOf(source, node));
        else addImport('', 'import', 'unknown', node.getStart(source), 'Dinaminis import()');
      }
      if (ts.isPropertyAccessExpression(called) && called.name.text === 'from') {
        const root = rootName(called.expression);
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteral(arg) && !IGNORE_FROM_ROOT.has(root) && /^[a-z][a-z0-9_]{1,63}$/i.test(arg.text)) {
          tables.push({ name: arg.text, line: lineOf(source, arg.getStart(source)) });
        }
      }
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const value = node.text;
      if (value.startsWith('/api/') || value.includes("'/api/") || value.includes('"/api/')) {
        const match = value.match(/\/api\/[A-Za-z0-9_\-./[\]]+/);
        if (match) addImport(match[0], 'api', 'static', node.getStart(source), match[0]);
      }
    }

    if (ts.isFunctionDeclaration(node) && node.name) {
      pushFn(node.name.text, node.name.getStart(source), exportedParent || hasExport(node));
    }
    if (ts.isVariableStatement(node)) {
      const exported = hasExport(node);
      for (const decl of node.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
        if (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer)) {
          pushFn(decl.name.text, decl.name.getStart(source), exported);
        }
      }
    }
    if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name) && node.parent && ts.isClassDeclaration(node.parent)) {
      pushFn(`${node.parent.name?.text ?? 'class'}.${node.name.text}`, node.name.getStart(source), hasExport(node.parent));
    }

    ts.forEachChild(node, (child) => visit(child, exportedParent));
  };

  visit(source);
  const diag =
    (source as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ?? [];
  return {
    functions,
    functionOverflow: overflow,
    imports,
    tables,
    parseStatus: diag.length ? 'partial' : 'parsed',
    parseNote: diag.length ? 'Sintaksė perskaityta dalinai. Dalis ryšių gali būti praleista.' : undefined,
  };
}

function hasExport(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return Boolean(modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword));
}

function rootName(node: ts.Node): string {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return rootName(node.expression);
  return '';
}

function parseSql(text: string): ParsedSource {
  const tables: Array<{ name: string; line: number }> = [];
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    const create = line.match(/create\s+table\s+(?:if\s+not\s+exists\s+)?["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/i);
    if (create) tables.push({ name: create[1], line: index + 1 });
    const ref = line.match(/references\s+["']?([a-zA-Z_][a-zA-Z0-9_]*)["']?/i);
    if (ref) tables.push({ name: ref[1], line: index + 1 });
  });
  return {
    functions: [],
    functionOverflow: 0,
    imports: [],
    tables,
    parseStatus: 'parsed',
    parseNote: 'SQL: rasti lentelių vardai. Ryšiai tarp lentelių nėra svetimi raktai, kol nerastas REFERENCES.',
  };
}

function parseHtml(text: string): ParsedSource {
  const imports: MapImport[] = [];
  const re = /<script[^>]*\ssrc=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  const lines = text.split('\n');
  while ((match = re.exec(text))) {
    const before = text.slice(0, match.index);
    const line = before.split('\n').length;
    imports.push({
      to: '',
      spec: match[1],
      kind: 'script',
      confidence: 'static',
      external: false,
      line,
      evidence: redactEvidence(lines[line - 1] ?? match[0]),
    });
  }
  return {
    functions: [],
    functionOverflow: 0,
    imports,
    tables: [],
    parseStatus: imports.length ? 'partial' : 'skipped',
    parseNote: imports.length
      ? 'HTML: susieti tik <script src>. Kitas kodas neanalizuotas.'
      : 'HTML arba CSS. Importai neanalizuoti.',
  };
}
