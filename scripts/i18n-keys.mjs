/** Lists every fixed interface text in the source, by reading the syntax tree. Used by the translation test. */
import ts from 'typescript';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const PROPS = new Set(['label', 'hint', 'none', 'add', 'about', 'yes']);
const walkDir = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walkDir(p) : /\.tsx?$/.test(n) ? [p] : []; });
export function keys(root) {
  const out = new Map(); const add = (s, f) => { if (/[A-Za-z]/.test(s) && !out.has(s)) out.set(s, f); };
  for (const file of walkDir(root)) {
    if (/i18n\/ur\.ts$|recovery\.tsx$/.test(file)) continue; const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const strings = (n) => { if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) { add(n.text, file); return; } if (ts.isConditionalExpression(n)) { strings(n.whenTrue); strings(n.whenFalse); return; } if (ts.isBinaryExpression(n)) { if (['??', '||'].includes(n.operatorToken.getText())) { strings(n.left); strings(n.right); } return; } if (ts.isParenthesizedExpression(n)) return strings(n.expression); if (ts.isElementAccessExpression(n)) { if (ts.isObjectLiteralExpression(n.expression) || ts.isAsExpression(n.expression) || ts.isParenthesizedExpression(n.expression)) strings(n.expression); return; } if (ts.isAsExpression(n) || ts.isNonNullExpression(n)) return strings(n.expression); if (ts.isObjectLiteralExpression(n)) for (const p of n.properties) if (ts.isPropertyAssignment(p)) strings(p.initializer); };
    const visit = (n) => {
      if (ts.isCallExpression(n) && ((ts.isIdentifier(n.expression) && /^(t|tt|c)$/.test(n.expression.text)) ) && n.arguments[0]) strings(n.arguments[0]);
      if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && PROPS.has(n.name.text)) strings(n.initializer);
      if (ts.isJsxAttribute(n) && /^(label|l)$/.test(n.name.getText()) && n.initializer && ts.isStringLiteral(n.initializer)) add(n.initializer.text, file);
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && /^(ERR|REJECT|STATUS|STAGE|SELECTION|PSTATUS|ZKIND|ROLE|REVSTATUS|CLIPKIND|SOURCE|TYPE_LABEL|FOLDERS|CATEGORIES|KIND|TXN|FLAG|APPROVAL|COLORS|L|TABS)$/.test(n.name.text) && n.initializer) { const all = (x) => { if (ts.isStringLiteral(x) && !ts.isPropertyAssignment(x.parent)?.name && !(ts.isPropertyAssignment(x.parent) && x.parent.name === x)) { if (/^[A-Z{]|^\{/.test(x.text)) add(x.text, file); } ts.forEachChild(x, all); }; all(n.initializer); }
      if (/shell\.tsx$/.test(file) && ts.isStringLiteral(n) && /^[A-Z][a-z]/.test(n.text) && !/^(Alt|Files|Enter|Escape|Arrow)/.test(n.text)) add(n.text, file);
      if (/src\/ui\/|i18n\/errors\.ts$|calc\.ts$|build\.ts$/.test(file) && ts.isStringLiteral(n) && /^[A-Z][a-z]+(?: |$|,|\.)/.test(n.text) && !ts.isImportDeclaration(n.parent) && !ts.isLiteralTypeNode(n.parent)) add(n.text, file);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}
if (process.argv[1] === new URL(import.meta.url).pathname) for (const [k] of keys(new URL('../src', import.meta.url).pathname)) console.log(k);
