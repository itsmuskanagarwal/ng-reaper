import path from 'node:path';
import ts from 'typescript';
import type { LoadedProject } from '../loader/project-loader.js';
import type { WorkspaceProject } from '../loader/workspace.js';
import { ngrxKindOf } from '../ngrx/ngrx.js';
import { DYNAMIC_API_NAMES, DynamicPatternIndex } from '../rules/dynamic-patterns.js';
import type { SymbolKind, SymbolNode } from '../types.js';
import { log } from '../util/logger.js';
import { isTestFile, moduleNodeId, relPath, symbolId } from '../util/paths.js';
import { extractAngularMeta, kindFromMeta } from './decorators.js';
import { SymbolGraph } from './graph.js';

/** A component whose template must be analyzed in the template pass. */
export interface ComponentTemplateRef {
  id: string;
  /** Absolute path of the component file. */
  absFilePath: string;
  relFilePath: string;
  inlineTemplate?: string;
  templateUrl?: string;
}

/** Shared mutable state across all analyzed projects. */
export interface BuildContext {
  root: string;
  graph: SymbolGraph;
  patterns: DynamicPatternIndex;
  components: ComponentTemplateRef[];
  /** rel path -> ids of exported symbols (for conservative lazy-import edges). */
  exportsByFile: Map<string, string[]>;
  /** rel path -> id of the default-exported symbol. */
  defaultExportByFile: Map<string, string>;
  /**
   * symbol id -> rel files that mention it ONLY in Angular metadata arrays
   * (`declarations`/`exports` of @NgModule, `imports` of standalone
   * components). Such mentions are not usage — a component earns life through
   * template selectors and routes — but the fixer must clean these arrays up
   * when it deletes the symbol.
   */
  metadataRefs: Map<string, Set<string>>;
  processedFiles: Set<string>;
  filesScanned: number;
}

export function createBuildContext(root: string): BuildContext {
  return {
    root,
    graph: new SymbolGraph(),
    patterns: new DynamicPatternIndex(),
    components: [],
    exportsByFile: new Map(),
    defaultExportByFile: new Map(),
    metadataRefs: new Map(),
    processedFiles: new Set(),
    filesScanned: 0,
  };
}

/**
 * Pass 1: register every top-level declaration of every project file as a node.
 * Must run for ALL projects before any pass 2 (cross-project edges).
 */
export function registerDeclarations(loaded: LoadedProject, ctx: BuildContext): void {
  for (const sf of loaded.sourceFiles) {
    const rel = relPath(ctx.root, sf.fileName);
    if (ctx.processedFiles.has(`decl:${rel}`)) continue;
    ctx.processedFiles.add(`decl:${rel}`);
    ctx.filesScanned += 1;
    registerFile(sf, rel, loaded.project, ctx);
  }
}

/** Pass 2: walk references, strings, dynamic imports, export declarations. */
export function buildReferenceEdges(loaded: LoadedProject, ctx: BuildContext): void {
  for (const sf of loaded.sourceFiles) {
    const rel = relPath(ctx.root, sf.fileName);
    if (ctx.processedFiles.has(`refs:${rel}`)) continue;
    ctx.processedFiles.add(`refs:${rel}`);
    walkFileForEdges(sf, rel, loaded, ctx);
  }
}

// ─────────────────────────────────────────────────────────── pass 1: nodes ──

function registerFile(
  sf: ts.SourceFile,
  rel: string,
  project: WorkspaceProject,
  ctx: BuildContext,
): void {
  const moduleId = moduleNodeId(rel);
  const inTest = isTestFile(rel);
  ctx.graph.addNode({
    id: moduleId,
    name: `<module ${rel}>`,
    kind: 'module',
    filePath: rel,
    line: 1,
    endLine: Math.max(1, sf.getLineAndCharacterOfPosition(sf.end).line + 1),
    bytes: 0,
    exported: false,
    publicApi: false,
    inTestFile: inTest,
  });

  const exportedIds: string[] = [];

  const register = (
    name: string,
    kind: SymbolKind,
    node: ts.Node,
    exported: boolean,
    meta?: SymbolNode['angular'],
    isDefaultExport = false,
  ): void => {
    const id = symbolId(rel, name);
    const start = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    const end = sf.getLineAndCharacterOfPosition(node.getEnd());
    ctx.graph.addNode({
      id,
      name,
      kind,
      filePath: rel,
      line: start.line + 1,
      endLine: end.line + 1,
      bytes: node.getWidth(sf),
      exported,
      publicApi: exported && isPublicEntryFile(rel, project, ctx.root),
      inTestFile: inTest,
      angular: meta,
    });
    ctx.graph.linkToModule(id, moduleId);
    if (exported) exportedIds.push(id);
    if (isDefaultExport) ctx.defaultExportByFile.set(rel, id);

    if (meta && (meta.template !== undefined || meta.templateUrl !== undefined)) {
      ctx.components.push({
        id,
        absFilePath: sf.fileName,
        relFilePath: rel,
        inlineTemplate: meta.template,
        templateUrl: meta.templateUrl,
      });
    }
  };

  for (const statement of sf.statements) {
    if (ts.isClassDeclaration(statement) && statement.name) {
      const meta = extractAngularMeta(statement);
      register(
        statement.name.text,
        kindFromMeta(meta),
        statement,
        hasExportModifier(statement),
        meta,
        hasDefaultModifier(statement),
      );
    } else if (ts.isFunctionDeclaration(statement) && statement.name) {
      register(
        statement.name.text,
        'function',
        statement,
        hasExportModifier(statement),
        undefined,
        hasDefaultModifier(statement),
      );
    } else if (ts.isVariableStatement(statement)) {
      const exported = hasExportModifier(statement);
      const single = statement.declarationList.declarations.length === 1;
      for (const declarator of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declarator.name)) continue; // destructuring: skip
        const kind = ngrxKindOf(declarator.initializer) ?? 'variable';
        register(declarator.name.text, kind, single ? statement : declarator, exported);
      }
    } else if (ts.isInterfaceDeclaration(statement)) {
      register(statement.name.text, 'interface', statement, hasExportModifier(statement));
    } else if (ts.isTypeAliasDeclaration(statement)) {
      register(statement.name.text, 'type-alias', statement, hasExportModifier(statement));
    } else if (ts.isEnumDeclaration(statement)) {
      register(statement.name.text, 'enum', statement, hasExportModifier(statement));
    }
  }

  ctx.exportsByFile.set(rel, exportedIds);
}

function hasExportModifier(node: ts.HasModifiers): boolean {
  return (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

function hasDefaultModifier(node: ts.HasModifiers): boolean {
  return (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
}

/**
 * Is this file a public entry point of a *library* (public-api.ts, index.ts at
 * the source root)? Symbols re-exported here form the library's public API and
 * are never SAFE to delete automatically.
 */
function isPublicEntryFile(rel: string, project: WorkspaceProject, root: string): boolean {
  if (project.projectType !== 'library') return false;
  const base = path.posix.basename(rel);
  if (!['public-api.ts', 'public_api.ts', 'index.ts'].includes(base)) return false;
  const sourceRootRel = relPath(root, project.sourceRoot);
  const dir = path.posix.dirname(rel);
  return dir === sourceRootRel || dir === relPath(root, project.root);
}

// ─────────────────────────────────────────────────────────── pass 2: edges ──

function walkFileForEdges(
  sf: ts.SourceFile,
  rel: string,
  loaded: LoadedProject,
  ctx: BuildContext,
): void {
  const { checker } = loaded;
  const moduleId = moduleNodeId(rel);
  /** Stack of enclosing registered declaration ids; bottom is the module node. */
  const enclosing: string[] = [moduleId];
  /**
   * Inside `declarations`/`exports` of @NgModule or `imports` of @Component,
   * mentions of components/directives/pipes are registration, not usage.
   */
  let metadataDepth = 0;

  const lineOf = (node: ts.Node): number =>
    sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

  const addEdge = (
    targetId: string,
    reason: 'ts-reference' | 'lazy-route-import',
    node: ts.Node,
  ): void => {
    if (!ctx.graph.getNode(targetId)) return;
    ctx.graph.addEdge({
      from: enclosing[enclosing.length - 1]!,
      to: targetId,
      reason,
      at: `${rel}:${lineOf(node)}`,
    });
  };

  const resolveIdentifier = (identifier: ts.Identifier): void => {
    let symbol = checker.getSymbolAtLocation(identifier);
    if (!symbol) return;
    if (symbol.flags & ts.SymbolFlags.Alias) {
      try {
        symbol = checker.getAliasedSymbol(symbol);
      } catch {
        return;
      }
    }
    for (const decl of symbol.declarations ?? []) {
      const target = registrableIdOf(decl, ctx.root);
      if (!target) continue;
      const targetNode = ctx.graph.getNode(target);
      const suppressible =
        targetNode &&
        (targetNode.kind === 'component' ||
          targetNode.kind === 'directive' ||
          targetNode.kind === 'pipe');
      if (metadataDepth > 0 && suppressible) {
        const files = ctx.metadataRefs.get(target);
        if (files) files.add(rel);
        else ctx.metadataRefs.set(target, new Set([rel]));
        continue;
      }
      addEdge(target, 'ts-reference', identifier);
    }
  };

  const visit = (node: ts.Node): void => {
    // Imports create no usage edges (an unused import is not usage); exports
    // are handled separately for public-API marking.
    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node)) return;
    if (ts.isExportDeclaration(node)) {
      handleExportDeclaration(node, sf, rel, loaded, ctx);
      return;
    }

    // Dynamic import — the lazy-route pattern.
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      handleDynamicImport(node, sf, rel, loaded, ctx, addEdge);
      // still traverse arguments (template strings etc.)
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      // Only literals outside the declaring file count as dynamic-pattern hits
      // (query-time filter), so recording a component's own selector is fine.
      ctx.patterns.recordString(rel, lineOf(node), node.text, isTestFile(rel));
    }

    if (ts.isIdentifier(node)) {
      if (DYNAMIC_API_NAMES.has(node.text)) ctx.patterns.recordDynamicApi(rel, node.text);
      if (!isDeclarationName(node) && !isSkippableName(node)) resolveIdentifier(node);
      return;
    }

    if (isMetadataRegistrationProperty(node)) {
      metadataDepth += 1;
      ts.forEachChild(node, visit);
      metadataDepth -= 1;
      return;
    }

    const registeredId = enclosingRegisteredId(node, rel);
    if (registeredId) {
      enclosing.push(registeredId);
      ts.forEachChild(node, visit);
      enclosing.pop();
      return;
    }

    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sf, visit);
}

/**
 * Is this a `declarations:`/`exports:` property of @NgModule metadata, or an
 * `imports:` property of @Component/@NgModule metadata? References to
 * components/directives/pipes inside are registration, not usage. (Module
 * targets keep their edges — composition through `imports` is real usage.)
 */
function isMetadataRegistrationProperty(node: ts.Node): boolean {
  if (!ts.isPropertyAssignment(node) || !ts.isIdentifier(node.name)) return false;
  if (!['declarations', 'exports', 'imports'].includes(node.name.text)) return false;
  const objectLiteral = node.parent;
  if (!ts.isObjectLiteralExpression(objectLiteral)) return false;
  const call = objectLiteral.parent;
  if (!ts.isCallExpression(call) || !ts.isDecorator(call.parent)) return false;
  const callee = call.expression;
  return ts.isIdentifier(callee) && ['NgModule', 'Component', 'Directive'].includes(callee.text);
}

/** If this node is a registered top-level declaration, return its id. */
function enclosingRegisteredId(node: ts.Node, rel: string): string | undefined {
  if (
    (ts.isClassDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node)) &&
    node.name &&
    ts.isSourceFile(node.parent)
  ) {
    return symbolId(rel, node.name.text);
  }
  if (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    node.parent &&
    ts.isVariableDeclarationList(node.parent) &&
    node.parent.parent &&
    ts.isVariableStatement(node.parent.parent) &&
    ts.isSourceFile(node.parent.parent.parent)
  ) {
    return symbolId(rel, node.name.text);
  }
  return undefined;
}

/** Is this identifier the *name being declared* rather than a reference? */
function isDeclarationName(identifier: ts.Identifier): boolean {
  const parent = identifier.parent;
  return (
    ((ts.isClassDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isEnumDeclaration(parent) ||
      ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isBindingElement(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent)) &&
      parent.name === identifier) ||
    (ts.isEnumMember(parent) && parent.name === identifier)
  );
}

/** Names that are labels/keys, not references. */
function isSkippableName(identifier: ts.Identifier): boolean {
  const parent = identifier.parent;
  return (
    (ts.isPropertyAssignment(parent) && parent.name === identifier) ||
    (ts.isPropertySignature(parent) && parent.name === identifier) ||
    (ts.isShorthandPropertyAssignment(parent) && false) || // shorthand IS a reference
    ts.isLabeledStatement(parent) ||
    ts.isImportSpecifier(parent) ||
    ts.isExportSpecifier(parent) ||
    ts.isImportClause(parent) ||
    ts.isNamespaceImport(parent)
  );
}

/** Map an arbitrary declaration node to a registered symbol id, if applicable. */
function registrableIdOf(decl: ts.Declaration, root: string): string | undefined {
  const sf = decl.getSourceFile();
  if (sf.isDeclarationFile) return undefined;
  const abs = path.resolve(sf.fileName);
  if (abs.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
  const rel = relPath(root, abs);
  if (rel.startsWith('..')) return undefined;

  if (
    (ts.isClassDeclaration(decl) ||
      ts.isFunctionDeclaration(decl) ||
      ts.isInterfaceDeclaration(decl) ||
      ts.isTypeAliasDeclaration(decl) ||
      ts.isEnumDeclaration(decl)) &&
    decl.name &&
    ts.isSourceFile(decl.parent)
  ) {
    return symbolId(rel, decl.name.text);
  }
  if (ts.isVariableDeclaration(decl) && ts.isIdentifier(decl.name)) {
    const statement = decl.parent?.parent;
    if (statement && ts.isVariableStatement(statement) && ts.isSourceFile(statement.parent)) {
      return symbolId(rel, decl.name.text);
    }
  }
  return undefined;
}

// ─────────────────────────────────────────────── dynamic (lazy) imports ──

function handleDynamicImport(
  call: ts.CallExpression,
  sf: ts.SourceFile,
  rel: string,
  loaded: LoadedProject,
  ctx: BuildContext,
  addEdge: (targetId: string, reason: 'lazy-route-import', node: ts.Node) => void,
): void {
  const arg = call.arguments[0];
  if (!arg || !ts.isStringLiteral(arg)) return;
  const resolved = ts.resolveModuleName(
    arg.text,
    sf.fileName,
    loaded.program.getCompilerOptions(),
    ts.sys,
  ).resolvedModule;
  if (!resolved || resolved.isExternalLibraryImport) return;
  const targetRel = relPath(ctx.root, resolved.resolvedFileName);

  const accessedNames = collectThenPropertyNames(call);
  if (accessedNames.length > 0) {
    for (const name of accessedNames) {
      const id =
        name === 'default' ? ctx.defaultExportByFile.get(targetRel) : symbolId(targetRel, name);
      if (id) addEdge(id, 'lazy-route-import', call);
    }
    return;
  }

  // Could not statically see which export is used: conservatively keep every
  // export of the target file alive (correctness over completeness).
  log.debug(`Conservative lazy import: keeping all exports of ${targetRel} (from ${rel}).`);
  addEdge(moduleNodeId(targetRel), 'lazy-route-import', call);
  for (const id of ctx.exportsByFile.get(targetRel) ?? []) {
    addEdge(id, 'lazy-route-import', call);
  }
}

/**
 * For `import('./x').then(m => m.Foo)` (and `(await import('./x')).Foo`),
 * return the accessed export names.
 */
function collectThenPropertyNames(call: ts.CallExpression): string[] {
  const names: string[] = [];

  // (await import('...')).Foo
  if (
    ts.isAwaitExpression(call.parent) &&
    (ts.isPropertyAccessExpression(call.parent.parent) ||
      ts.isParenthesizedExpression(call.parent.parent))
  ) {
    let expr: ts.Node = call.parent.parent;
    if (ts.isParenthesizedExpression(expr)) expr = expr.parent;
    if (ts.isPropertyAccessExpression(expr)) names.push(expr.name.text);
  }

  // import('...').then(m => m.Foo) / .then(({ Foo }) => Foo)
  const parent = call.parent;
  if (
    ts.isPropertyAccessExpression(parent) &&
    parent.name.text === 'then' &&
    ts.isCallExpression(parent.parent)
  ) {
    const callback = parent.parent.arguments[0];
    if (callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) {
      const param = callback.parameters[0];
      if (param && ts.isIdentifier(param.name)) {
        const paramName = param.name.text;
        const collect = (node: ts.Node): void => {
          if (
            ts.isPropertyAccessExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === paramName
          ) {
            names.push(node.name.text);
          }
          ts.forEachChild(node, collect);
        };
        collect(callback.body);
      } else if (param && ts.isObjectBindingPattern(param.name)) {
        for (const element of param.name.elements) {
          const prop = element.propertyName ?? element.name;
          if (ts.isIdentifier(prop)) names.push(prop.text);
        }
      }
    }
  }
  return names;
}

// ───────────────────────────────────────────────── export declarations ──

/**
 * `export { A } from './a'` / `export * from './a'`: no usage edges (barrels
 * must stay transparent or nothing in a barrel-heavy app is ever dead), but
 * re-exports from a library public entry mark targets as public API.
 */
function handleExportDeclaration(
  node: ts.ExportDeclaration,
  sf: ts.SourceFile,
  rel: string,
  loaded: LoadedProject,
  ctx: BuildContext,
): void {
  if (!isPublicEntryFile(rel, loaded.project, ctx.root)) return;

  const { checker } = loaded;
  if (node.exportClause && ts.isNamedExports(node.exportClause)) {
    for (const specifier of node.exportClause.elements) {
      let symbol = checker.getExportSpecifierLocalTargetSymbol(specifier);
      if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
        try {
          symbol = checker.getAliasedSymbol(symbol);
        } catch {
          continue;
        }
      }
      for (const decl of symbol?.declarations ?? []) {
        const id = registrableIdOf(decl, ctx.root);
        const target = id ? ctx.graph.getNode(id) : undefined;
        if (target) target.publicApi = true;
      }
    }
  } else if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
    // export * from './x'
    const resolved = ts.resolveModuleName(
      node.moduleSpecifier.text,
      sf.fileName,
      loaded.program.getCompilerOptions(),
      ts.sys,
    ).resolvedModule;
    if (!resolved || resolved.isExternalLibraryImport) return;
    const targetRel = relPath(ctx.root, resolved.resolvedFileName);
    for (const id of ctx.exportsByFile.get(targetRel) ?? []) {
      const target = ctx.graph.getNode(id);
      if (target) target.publicApi = true;
    }
  }
}
