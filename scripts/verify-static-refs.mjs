// Static undefined-identifier & broken-import gate for all browser modules under src/.
// Uses Rollup's native ESTree parser (zero new dependencies) to catch ReferenceErrors
// like unimported functions (e.g. calling isSolid without importing it) before deploy.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAst } from 'rollup/parseAst';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

const GLOBALS = new Set([
  // ECMAScript builtins
  'globalThis', 'undefined', 'NaN', 'Infinity', 'arguments',
  'Object', 'Function', 'Boolean', 'Symbol', 'Error', 'EvalError', 'RangeError',
  'ReferenceError', 'SyntaxError', 'TypeError', 'URIError', 'AggregateError',
  'Number', 'BigInt', 'Math', 'Date', 'String', 'RegExp', 'Array',
  'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array',
  'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
  'Map', 'Set', 'WeakMap', 'WeakSet', 'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'Atomics',
  'JSON', 'Promise', 'Reflect', 'Proxy', 'Intl', 'FinalizationRegistry', 'WeakRef',
  'isFinite', 'isNaN', 'parseFloat', 'parseInt', 'decodeURI', 'decodeURIComponent',
  'encodeURI', 'encodeURIComponent', 'eval', 'escape', 'unescape',
  // Browser / DOM / WebGL / Audio / Timer globals
  'window', 'self', 'document', 'navigator', 'location', 'history', 'screen', 'console',
  'performance', 'crypto', 'localStorage', 'sessionStorage', 'caches', 'indexedDB',
  'innerWidth', 'innerHeight', 'outerWidth', 'outerHeight', 'devicePixelRatio', 'matchMedia',
  'getComputedStyle', 'scrollTo', 'scrollBy', 'focus', 'blur', 'open', 'close', 'alert', 'confirm', 'prompt',
  'addEventListener', 'removeEventListener', 'dispatchEvent', 'postMessage',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'requestAnimationFrame', 'cancelAnimationFrame', 'queueMicrotask', 'structuredClone',
  'atob', 'btoa', 'fetch', 'Headers', 'Request', 'Response', 'AbortController', 'AbortSignal',
  'URL', 'URLSearchParams', 'WebSocket', 'EventSource', 'FormData', 'Blob', 'File', 'FileReader',
  'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'PointerEvent', 'TouchEvent',
  'Audio', 'AudioContext', 'webkitAudioContext', 'OfflineAudioContext', 'MediaRecorder',
  'Image', 'ImageData', 'OffscreenCanvas', 'Path2D', 'DOMMatrix', 'createImageBitmap',
  'HTMLElement', 'HTMLCanvasElement', 'CanvasRenderingContext2D', 'Element', 'Node', 'Document', 'Window',
  'WebGLRenderingContext', 'WebGL2RenderingContext', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver',
  'TextEncoder', 'TextDecoder', 'DOMParser', 'Worker', 'CSS', 'SpeechSynthesisUtterance',
  'Notification', 'Clipboard', 'ClipboardItem', 'BroadcastChannel', 'MessageChannel',
  // Vite compile-time define constants (vite.config.js)
  '__APP_VERSION__',
]);

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

function collectPatternNames(node, set) {
  if (!node) return;
  switch (node.type) {
    case 'Identifier': set.add(node.name); break;
    case 'RestElement': collectPatternNames(node.argument, set); break;
    case 'AssignmentPattern': collectPatternNames(node.left, set); break;
    case 'ArrayPattern':
      for (const el of node.elements) if (el) collectPatternNames(el, set);
      break;
    case 'ObjectPattern':
      for (const prop of node.properties) {
        collectPatternNames(prop.type === 'RestElement' ? prop.argument : prop.value, set);
      }
      break;
  }
}

function hoistVars(node, funcScope) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
    if (node.type === 'FunctionDeclaration' && node.id) funcScope.add(node.id.name);
    return;
  }
  if (node.type === 'VariableDeclaration' && node.kind === 'var') {
    for (const d of node.declarations) collectPatternNames(d.id, funcScope);
  }
  for (const key of Object.keys(node)) {
    if (key === 'type' || key === 'start' || key === 'end') continue;
    const val = node[key];
    if (Array.isArray(val)) for (const item of val) hoistVars(item, funcScope);
    else if (val && typeof val === 'object' && val.type) hoistVars(val, funcScope);
  }
}

function predeclareBlock(stmts, blockScope) {
  for (const st of stmts || []) {
    if (!st) continue;
    const target = (st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration') ? st.declaration : st;
    if (!target) continue;
    if (target.type === 'VariableDeclaration' && target.kind !== 'var') {
      for (const d of target.declarations) collectPatternNames(d.id, blockScope);
    } else if (target.type === 'FunctionDeclaration' && target.id) {
      blockScope.add(target.id.name);
    } else if (target.type === 'ClassDeclaration' && target.id) {
      blockScope.add(target.id.name);
    } else if (st.type === 'ImportDeclaration') {
      for (const sp of st.specifiers) if (sp.local) blockScope.add(sp.local.name);
    }
  }
}

function lineAt(src, pos) {
  let line = 1;
  for (let i = 0; i < pos && i < src.length; i++) if (src.charCodeAt(i) === 10) line++;
  return line;
}

function checkUndefinedRefs(file, src, ast) {
  const issues = [];
  const rootScope = new Set(GLOBALS);
  hoistVars(ast, rootScope);
  predeclareBlock(ast.body, rootScope);

  function isDefined(name, scopes) {
    for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].has(name)) return true;
    return false;
  }

  function visit(node, scopes) {
    if (!node || typeof node !== 'object') return;
    switch (node.type) {
      case 'Identifier':
        if (!isDefined(node.name, scopes)) {
          issues.push(`${relative(ROOT, file)}:${lineAt(src, node.start)} undefined identifier '${node.name}'`);
        }
        return;
      case 'Literal':
      case 'ThisExpression':
      case 'Super':
      case 'DebuggerStatement':
      case 'EmptyStatement':
      case 'MetaProperty':
      case 'ImportDeclaration':
      case 'ExportAllDeclaration':
        return;
      case 'UnaryExpression':
        if (node.operator === 'typeof' && node.argument?.type === 'Identifier') return;
        visit(node.argument, scopes);
        return;
      case 'MemberExpression':
        visit(node.object, scopes);
        if (node.computed) visit(node.property, scopes);
        return;
      case 'Property':
        if (node.computed) visit(node.key, scopes);
        visit(node.value, scopes);
        return;
      case 'MethodDefinition':
      case 'PropertyDefinition':
        if (node.computed) visit(node.key, scopes);
        visit(node.value, scopes);
        return;
      case 'LabeledStatement':
        visit(node.body, scopes);
        return;
      case 'BreakStatement':
      case 'ContinueStatement':
        return;
      case 'ExportNamedDeclaration':
        if (node.declaration) visit(node.declaration, scopes);
        else if (!node.source) {
          for (const sp of node.specifiers || []) visit(sp.local, scopes);
        }
        return;
      case 'ExportDefaultDeclaration':
        visit(node.declaration, scopes);
        return;
      case 'VariableDeclarator':
        visitPatternDefaults(node.id, scopes);
        if (node.init) visit(node.init, scopes);
        return;
      case 'AssignmentExpression':
        if (node.left.type === 'ObjectPattern' || node.left.type === 'ArrayPattern') {
          visitAssignmentPattern(node.left, scopes);
        } else {
          visit(node.left, scopes);
        }
        visit(node.right, scopes);
        return;
      case 'BlockStatement': {
        const sc = new Set();
        predeclareBlock(node.body, sc);
        const next = [...scopes, sc];
        for (const st of node.body) visit(st, next);
        return;
      }
      case 'SwitchStatement': {
        visit(node.discriminant, scopes);
        const sc = new Set();
        for (const c of node.cases) predeclareBlock(c.consequent, sc);
        const next = [...scopes, sc];
        for (const c of node.cases) {
          if (c.test) visit(c.test, next);
          for (const st of c.consequent) visit(st, next);
        }
        return;
      }
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement': {
        const sc = new Set();
        const init = node.init || node.left;
        if (init?.type === 'VariableDeclaration' && init.kind !== 'var') {
          for (const d of init.declarations) collectPatternNames(d.id, sc);
        }
        const next = [...scopes, sc];
        if (node.type === 'ForStatement') {
          if (node.init) visit(node.init, next);
          if (node.test) visit(node.test, next);
          if (node.update) visit(node.update, next);
        } else {
          if (node.left.type === 'VariableDeclaration') visit(node.left, next);
          else if (node.left.type === 'ObjectPattern' || node.left.type === 'ArrayPattern') visitAssignmentPattern(node.left, next);
          else visit(node.left, next);
          visit(node.right, next);
        }
        visit(node.body, next);
        return;
      }
      case 'CatchClause': {
        const sc = new Set();
        if (node.param) collectPatternNames(node.param, sc);
        const next = [...scopes, sc];
        if (node.param) visitPatternDefaults(node.param, next);
        visit(node.body, next);
        return;
      }
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression': {
        const sc = new Set();
        if (node.id && node.type === 'FunctionExpression') sc.add(node.id.name);
        for (const p of node.params) collectPatternNames(p, sc);
        if (node.body?.type === 'BlockStatement') {
          hoistVars(node.body, sc);
          predeclareBlock(node.body.body, sc);
        }
        const next = [...scopes, sc];
        for (const p of node.params) visitPatternDefaults(p, next);
        if (node.body?.type === 'BlockStatement') {
          for (const st of node.body.body) visit(st, next);
        } else {
          visit(node.body, next);
        }
        return;
      }
      case 'ClassDeclaration':
      case 'ClassExpression': {
        if (node.superClass) visit(node.superClass, scopes);
        const sc = new Set();
        if (node.id) sc.add(node.id.name);
        const next = [...scopes, sc];
        visit(node.body, next);
        return;
      }
      default:
        for (const key of Object.keys(node)) {
          if (key === 'type' || key === 'start' || key === 'end') continue;
          const val = node[key];
          if (Array.isArray(val)) for (const item of val) visit(item, scopes);
          else if (val && typeof val === 'object' && val.type) visit(val, scopes);
        }
    }
  }

  function visitPatternDefaults(pat, scopes) {
    if (!pat) return;
    switch (pat.type) {
      case 'AssignmentPattern':
        visitPatternDefaults(pat.left, scopes);
        visit(pat.right, scopes);
        break;
      case 'ArrayPattern':
        for (const el of pat.elements) visitPatternDefaults(el, scopes);
        break;
      case 'ObjectPattern':
        for (const prop of pat.properties) {
          if (prop.type === 'RestElement') visitPatternDefaults(prop.argument, scopes);
          else {
            if (prop.computed) visit(prop.key, scopes);
            visitPatternDefaults(prop.value, scopes);
          }
        }
        break;
      case 'RestElement':
        visitPatternDefaults(pat.argument, scopes);
        break;
    }
  }

  function visitAssignmentPattern(pat, scopes) {
    if (!pat) return;
    switch (pat.type) {
      case 'Identifier':
      case 'MemberExpression':
        visit(pat, scopes);
        break;
      case 'AssignmentPattern':
        visitAssignmentPattern(pat.left, scopes);
        visit(pat.right, scopes);
        break;
      case 'ArrayPattern':
        for (const el of pat.elements) visitAssignmentPattern(el, scopes);
        break;
      case 'ObjectPattern':
        for (const prop of pat.properties) {
          if (prop.type === 'RestElement') visitAssignmentPattern(prop.argument, scopes);
          else {
            if (prop.computed) visit(prop.key, scopes);
            visitAssignmentPattern(prop.value, scopes);
          }
        }
        break;
      case 'RestElement':
        visitAssignmentPattern(pat.argument, scopes);
        break;
    }
  }

  for (const st of ast.body) visit(st, [rootScope]);
  return issues;
}

function collectExports(ast) {
  const names = new Set();
  const reexports = [];
  for (const st of ast.body) {
    if (st.type === 'ExportDefaultDeclaration') {
      names.add('default');
    } else if (st.type === 'ExportAllDeclaration') {
      if (st.exported) names.add(st.exported.name);
      else reexports.push(st.source.value);
    } else if (st.type === 'ExportNamedDeclaration') {
      if (st.declaration) {
        const d = st.declaration;
        if (d.type === 'VariableDeclaration') {
          for (const v of d.declarations) collectPatternNames(v.id, names);
        } else if (d.id) {
          names.add(d.id.name);
        }
      }
      for (const sp of st.specifiers || []) names.add(sp.exported.name);
    }
  }
  return { names, reexports };
}

const files = walkFiles(SRC);
const parsed = new Map();
const exportsMap = new Map();
const issues = [];

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  let ast;
  try {
    ast = parseAst(src);
  } catch (err) {
    issues.push(`${relative(ROOT, file)}: parse error: ${err.message}`);
    continue;
  }
  parsed.set(file, { src, ast });
  exportsMap.set(file, collectExports(ast));
}

function hasExport(file, name, seen = new Set()) {
  if (seen.has(file)) return false;
  seen.add(file);
  const info = exportsMap.get(file);
  if (!info) return false;
  if (info.names.has(name)) return true;
  for (const rel of info.reexports) {
    if (!rel.startsWith('.')) return true;
    const target = resolve(dirname(file), rel);
    if (hasExport(target, name, seen)) return true;
  }
  return false;
}

for (const [file, { src, ast }] of parsed) {
  issues.push(...checkUndefinedRefs(file, src, ast));
  for (const st of ast.body) {
    if (st.type !== 'ImportDeclaration' && st.type !== 'ExportNamedDeclaration' && st.type !== 'ExportAllDeclaration') continue;
    const mod = st.source?.value;
    if (!mod || !mod.startsWith('.')) continue;
    const target = resolve(dirname(file), mod);
    if (!existsSync(target)) {
      issues.push(`${relative(ROOT, file)}:${lineAt(src, st.start)} missing relative module '${mod}'`);
      continue;
    }
    if (!target.endsWith('.js')) continue;
    for (const sp of st.specifiers || []) {
      if (sp.type === 'ImportSpecifier') {
        const wanted = sp.imported.name;
        if (!hasExport(target, wanted)) {
          issues.push(`${relative(ROOT, file)}:${lineAt(src, sp.start)} '${mod}' does not export '${wanted}'`);
        }
      } else if (sp.type === 'ImportDefaultSpecifier') {
        if (!hasExport(target, 'default')) {
          issues.push(`${relative(ROOT, file)}:${lineAt(src, sp.start)} '${mod}' has no default export`);
        }
      } else if (sp.type === 'ExportSpecifier') {
        const wanted = sp.local.name;
        if (!hasExport(target, wanted)) {
          issues.push(`${relative(ROOT, file)}:${lineAt(src, sp.start)} '${mod}' does not export '${wanted}'`);
        }
      }
    }
  }
}

// Built-in self-test: prove an unimported call (like isSolid in mesher.js) is caught!
const selfCheck = checkUndefinedRefs(join(SRC, '__selftest__.js'), 'export function f(){ return isSolid(1); }', parseAst('export function f(){ return isSolid(1); }'));
if (selfCheck.length !== 1 || !selfCheck[0].includes('isSolid')) {
  console.error('verify-static-refs: self-test failed to detect undefined identifier');
  process.exit(1);
}

if (issues.length) {
  console.error(`verify-static-refs: FAILED (${issues.length} issue${issues.length === 1 ? '' : 's'}):`);
  for (const msg of issues) console.error('  ' + msg);
  process.exit(1);
}
console.log(`verify-static-refs: PASS (${files.length} src modules checked — 0 undefined identifiers, 0 broken imports).`);
