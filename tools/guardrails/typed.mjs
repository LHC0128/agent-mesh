/**
 * Type-aware view for guardrail rules: a ts.Program (with TypeChecker) over the scanned files.
 *
 * Built lazily and cached per scan context, so syntax-only rules pay nothing. Files are served
 * from the context's own text (self-test fixtures never touch disk); everything else (lib.d.ts,
 * @types/node) comes from the real file system. Workspace packages resolve to their src entry, so
 * type-aware rules never depend on a fresh dist build.
 */
import path from 'node:path';
import ts from 'typescript';

const SCOPES = {
  src: {
    files: (ctx) => ctx.srcFiles || [],
    options: {
      target: ts.ScriptTarget.ES2023,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      lib: ['lib.es2023.d.ts'],
      types: ['node'],
    },
  },
  ui: {
    files: (ctx) => ctx.uiSrcFiles || [],
    options: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      types: ['node'],
    },
  },
};

const cache = new WeakMap();

function normalize(abs) {
  return path.resolve(abs).toLowerCase();
}

function build(ctx, scope) {
  const root = ctx.root || process.cwd();
  const files = SCOPES[scope].files(ctx);
  const byPath = new Map();
  for (const file of files) byPath.set(normalize(path.resolve(root, file.rel)), file);
  const options = Object.assign(
    {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      allowJs: false,
      baseUrl: root,
      paths: { '@agent-mesh/*': ['packages/*/src/index.ts'] },
    },
    SCOPES[scope].options,
  );
  const host = ts.createCompilerHost(options, true);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getCurrentDirectory = () => root;
  host.fileExists = (name) => byPath.has(normalize(name)) || fileExists(name);
  host.readFile = (name) => {
    const own = byPath.get(normalize(name));
    return own ? own.text : readFile(name);
  };
  host.getSourceFile = (name, languageVersion, onError, shouldCreate) => {
    const own = byPath.get(normalize(name));
    if (own) return ts.createSourceFile(name, own.text, languageVersion, true, ts.ScriptKind.TS);
    return getSourceFile(name, languageVersion, onError, shouldCreate);
  };
  const rootNames = files.map((file) => path.resolve(root, file.rel));
  const program = ts.createProgram({ rootNames, options, host });
  const checker = program.getTypeChecker();
  const sfByRel = new Map();
  for (const file of files) {
    const sf = program.getSourceFile(path.resolve(root, file.rel));
    if (sf) sfByRel.set(file.rel, sf);
  }
  return {
    program,
    checker,
    /** The program's SourceFile for a scanned file (nodes from it carry type information). */
    sourceFile(file) {
      return sfByRel.get(file.rel) || null;
    },
  };
}

/** Type-aware view of `scope` ('src' = packages/<pkg>/src, 'ui' = packages/<pkg>/ui/src). */
export function typedView(ctx, scope) {
  if (!SCOPES[scope]) throw new Error('unknown typed scope: ' + scope);
  let perCtx = cache.get(ctx);
  if (!perCtx) {
    perCtx = new Map();
    cache.set(ctx, perCtx);
  }
  if (!perCtx.has(scope)) perCtx.set(scope, build(ctx, scope));
  return perCtx.get(scope);
}

/** True when `type` is a Promise / thenable, or a union with a thenable member (e.g. `p?.then()`). */
export function isThenable(checker, type) {
  if (type.isUnion()) return type.types.some((member) => isThenable(checker, member));
  const then = checker.getPropertyOfType(checker.getApparentType(type), 'then');
  if (!then || !then.valueDeclaration && !(then.declarations && then.declarations.length)) return false;
  const decl = then.valueDeclaration || then.declarations[0];
  const thenType = checker.getTypeOfSymbolAtLocation(then, decl);
  return thenType.getCallSignatures().length > 0;
}
