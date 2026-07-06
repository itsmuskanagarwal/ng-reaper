import fs from 'node:fs';
import {
  buildReferenceEdges,
  createBuildContext,
  registerDeclarations,
  type BuildContext,
} from './graph/builder.js';
import { collectEntryPoints } from './graph/entry-points.js';
import { loadProject, type LoadedProject } from './loader/project-loader.js';
import { discoverWorkspace, selectProjects } from './loader/workspace.js';
import { classify } from './rules/classifier.js';
import { analyzeTemplates } from './template/template-analyzer.js';
import type { AnalysisResult, Finding, ReaperConfig, SymbolEdge } from './types.js';
import { log } from './util/logger.js';

export interface Analysis {
  result: AnalysisResult;
  /** Internal artifacts for `explain` and the fixer. */
  ctx: BuildContext;
  reached: Set<string>;
  parents: Map<string, SymbolEdge>;
  entryIds: string[];
  projects: LoadedProject[];
}

/** Run the full pipeline: load → graph → templates → reach → classify. */
export function analyze(config: ReaperConfig): Analysis {
  const startedAt = Date.now();

  const workspace = discoverWorkspace(config.root);
  const selected = selectProjects(workspace, config.project);
  log.info(
    `Analyzing ${selected.length} project(s) in ${workspace.kind} workspace at ${config.root}…`,
  );

  const loaded = selected.map(loadProject);
  const ctx = createBuildContext(config.root);

  // Pass 1 for every project first: cross-project edges need all nodes present.
  for (const project of loaded) registerDeclarations(project, ctx);
  for (const project of loaded) buildReferenceEdges(project, ctx);
  analyzeTemplates(ctx);

  const entryIds = collectEntryPoints(
    ctx,
    loaded.map((l) => l.project),
    config,
  );
  const { reached, parents } = ctx.graph.reach(entryIds);
  const findings = classify(ctx.graph, reached, ctx.patterns, ctx.metadataRefs, config);

  const result = buildResult(
    config,
    ctx,
    findings,
    entryIds,
    selected.map((p) => p.name),
    startedAt,
  );
  return { result, ctx, reached, parents, entryIds, projects: loaded };
}

function buildResult(
  config: ReaperConfig,
  ctx: BuildContext,
  findings: Finding[],
  entryPoints: string[],
  projects: string[],
  startedAt: number,
): AnalysisResult {
  const symbolsScanned = ctx.graph.allNodes().filter((n) => n.kind !== 'module').length;
  const byTier = (tier: string): number => findings.filter((f) => f.confidence === tier).length;
  const estimatedLoc = findings.reduce((sum, f) => sum + f.loc, 0);
  const estimatedKb = Math.round((findings.reduce((sum, f) => sum + f.bytes, 0) / 1024) * 10) / 10;

  return {
    toolVersion: toolVersion(),
    analyzedAt: new Date().toISOString(),
    workspaceRoot: config.root,
    projects,
    totals: {
      filesScanned: ctx.filesScanned,
      symbolsScanned,
      deadSymbols: findings.length,
      safe: byTier('SAFE'),
      likely: byTier('LIKELY'),
      suspect: byTier('SUSPECT'),
      estimatedLoc,
      estimatedKb,
      durationMs: Date.now() - startedAt,
    },
    findings,
    entryPoints,
  };
}

let cachedVersion: string | undefined;

export function toolVersion(): string {
  if (!cachedVersion) {
    try {
      const packageJson = JSON.parse(
        fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
      ) as { version?: string };
      cachedVersion = packageJson.version ?? '0.0.0';
    } catch {
      cachedVersion = '0.0.0';
    }
  }
  return cachedVersion;
}
