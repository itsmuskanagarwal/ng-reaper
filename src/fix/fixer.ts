import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { Project as MorphProject, SyntaxKind, type SourceFile } from 'ts-morph';
import type { Analysis } from '../analyzer.js';
import { loadProject } from '../loader/project-loader.js';
import type { Finding } from '../types.js';
import { log } from '../util/logger.js';
import { assertCleanGitTree } from './git-guard.js';

export interface FixOptions {
  batchSize: number;
  allowDirty: boolean;
  dryRun: boolean;
}

export interface FixResult {
  deleted: Finding[];
  reverted: Finding[];
  skipped: Finding[];
}

/**
 * Delete SAFE-tier findings, in batches, with a typecheck gate after every
 * batch and automatic revert on regression.
 *
 * Safety design (the analyzer shipped a full version before this fixer):
 * - only SAFE findings are ever touched; LIKELY/SUSPECT are never auto-fixed
 * - refuses to run on a dirty/absent git tree (see git-guard)
 * - typecheck diagnostics are counted before any change; a batch that
 *   *increases* the count is restored from an in-memory snapshot
 */
export function applyFixes(analysis: Analysis, options: FixOptions): FixResult {
  const root = analysis.result.workspaceRoot;
  const safeFindings = analysis.result.findings.filter((f) => f.confidence === 'SAFE');
  const result: FixResult = { deleted: [], reverted: [], skipped: [] };

  if (safeFindings.length === 0) {
    log.info('Nothing to fix: no SAFE findings.');
    return result;
  }

  if (options.dryRun) {
    log.info(`[dry-run] Would delete ${safeFindings.length} SAFE symbol(s):`);
    for (const finding of safeFindings) {
      log.info(`  - ${finding.symbol.name} (${finding.symbol.filePath}:${finding.symbol.line})`);
    }
    return { ...result, skipped: safeFindings };
  }

  assertCleanGitTree(root, options.allowDirty);
  log.warn('Deleting SAFE-tier dead code. Your last line of defense is git — commit before --fix.');

  const baselineErrors = countDiagnostics(analysis);
  log.debug(`Typecheck baseline: ${baselineErrors} pre-existing diagnostic(s).`);

  const batches = chunk(safeFindings, Math.max(1, options.batchSize));
  for (const [index, batch] of batches.entries()) {
    log.info(`Batch ${index + 1}/${batches.length}: deleting ${batch.length} symbol(s)…`);
    const snapshot = snapshotFiles(root, batch, analysis.ctx.metadataRefs);

    const applied = deleteBatch(root, batch, analysis.ctx.metadataRefs);
    result.skipped.push(...batch.filter((f) => !applied.includes(f)));

    const errorsAfter = countDiagnostics(analysis);
    if (errorsAfter > baselineErrors) {
      log.warn(
        `Batch ${index + 1} introduced ${errorsAfter - baselineErrors} new typecheck error(s); reverting batch.`,
      );
      restoreFiles(snapshot);
      result.reverted.push(...applied);
    } else {
      result.deleted.push(...applied);
    }
  }

  log.info(
    `--fix done: ${result.deleted.length} deleted, ${result.reverted.length} reverted, ${result.skipped.length} skipped.`,
  );
  if (result.deleted.length > 0) {
    log.info('Review the diff, run your tests, then re-run ng-reaper: cascading dead code');
    log.info('(code only used by what was just deleted) becomes SAFE on the next run.');
  }
  return result;
}

/** Delete one batch via ts-morph; returns the findings actually applied. */
function deleteBatch(
  root: string,
  batch: Finding[],
  metadataRefs: Map<string, Set<string>>,
): Finding[] {
  const project = new MorphProject({
    skipAddingFilesFromTsConfig: true,
    compilerOptions: { allowJs: false },
  });
  const applied: Finding[] = [];
  const byFile = new Map<string, Finding[]>();
  for (const finding of batch) {
    const abs = path.resolve(root, finding.symbol.filePath);
    const list = byFile.get(abs);
    if (list) list.push(finding);
    else byFile.set(abs, [finding]);
  }

  for (const [filePath, findings] of byFile) {
    if (!fs.existsSync(filePath)) {
      log.warn(`File disappeared, skipping: ${filePath}`);
      continue;
    }
    const sourceFile = project.addSourceFileAtPath(filePath);
    for (const finding of findings) {
      if (removeDeclaration(sourceFile, finding)) applied.push(finding);
      else
        log.warn(`Could not locate ${finding.symbol.name} in ${finding.symbol.filePath}; skipped.`);
    }
    cleanupFile(sourceFile);
  }

  // Deleted components may still be listed in NgModule declarations/exports or
  // standalone imports arrays elsewhere; remove those entries too, or the
  // typecheck gate would (correctly) revert the whole batch.
  const metadataFiles = new Map<string, Set<string>>(); // abs file -> names to strip
  for (const finding of applied) {
    for (const relFile of metadataRefs.get(finding.symbol.id) ?? []) {
      const abs = path.resolve(root, relFile);
      const names = metadataFiles.get(abs);
      if (names) names.add(finding.symbol.name);
      else metadataFiles.set(abs, new Set([finding.symbol.name]));
    }
  }
  for (const [filePath, names] of metadataFiles) {
    if (!fs.existsSync(filePath)) continue;
    const sourceFile = project.getSourceFile(filePath) ?? project.addSourceFileAtPath(filePath);
    stripMetadataArrayEntries(sourceFile, names);
    cleanupFile(sourceFile);
  }
  return applied;
}

/** Remove `Name` entries from decorator metadata array literals. */
function stripMetadataArrayEntries(sourceFile: SourceFile, names: Set<string>): void {
  for (const cls of sourceFile.getClasses()) {
    for (const decorator of cls.getDecorators()) {
      const arg = decorator.getArguments()[0];
      if (!arg || !arg.isKind(SyntaxKind.ObjectLiteralExpression)) continue;
      for (const property of arg.getProperties()) {
        if (!property.isKind(SyntaxKind.PropertyAssignment)) continue;
        const initializer = property.getInitializer();
        if (!initializer?.isKind(SyntaxKind.ArrayLiteralExpression)) continue;
        for (const element of [...initializer.getElements()].reverse()) {
          if (element.isKind(SyntaxKind.Identifier) && names.has(element.getText())) {
            initializer.removeElement(element);
          }
        }
      }
    }
  }
}

function cleanupFile(sourceFile: SourceFile): void {
  try {
    sourceFile.fixUnusedIdentifiers();
  } catch {
    // Cosmetic cleanup only; deletion correctness is guarded by the typecheck gate.
  }
  sourceFile.saveSync();
}

function removeDeclaration(sourceFile: SourceFile, finding: Finding): boolean {
  const name = finding.symbol.name;
  const removable =
    sourceFile.getClass(name) ??
    sourceFile.getFunction(name) ??
    sourceFile.getInterface(name) ??
    sourceFile.getTypeAlias(name) ??
    sourceFile.getEnum(name);
  if (removable) {
    removable.remove();
    return true;
  }
  const variable = sourceFile.getVariableDeclaration(name);
  if (variable) {
    const statement = variable.getVariableStatement();
    if (statement && statement.getDeclarations().length === 1) statement.remove();
    else variable.remove();
    return true;
  }
  return false;
}

/**
 * Count typecheck diagnostics across the analyzed projects using fresh
 * programs (files changed on disk). Pre-existing errors (e.g. uninstalled
 * node_modules in fixtures) are tolerated: only an INCREASE fails a batch.
 */
function countDiagnostics(analysis: Analysis): number {
  let count = 0;
  for (const loaded of analysis.projects) {
    const fresh = loadProject(loaded.project);
    const ownFiles = new Set(fresh.sourceFiles.map((sf) => sf.fileName));
    for (const diagnostic of ts.getPreEmitDiagnostics(fresh.program)) {
      if (diagnostic.file && ownFiles.has(diagnostic.file.fileName)) count += 1;
    }
  }
  return count;
}

function snapshotFiles(
  root: string,
  batch: Finding[],
  metadataRefs: Map<string, Set<string>>,
): Map<string, string> {
  const snapshot = new Map<string, string>();
  const record = (abs: string): void => {
    if (!snapshot.has(abs) && fs.existsSync(abs)) {
      snapshot.set(abs, fs.readFileSync(abs, 'utf8'));
    }
  };
  for (const finding of batch) {
    record(path.resolve(root, finding.symbol.filePath));
    for (const relFile of metadataRefs.get(finding.symbol.id) ?? []) {
      record(path.resolve(root, relFile));
    }
  }
  return snapshot;
}

function restoreFiles(snapshot: Map<string, string>): void {
  for (const [filePath, content] of snapshot) fs.writeFileSync(filePath, content);
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}
