import picomatch from 'picomatch';
import type { WorkspaceProject } from '../loader/workspace.js';
import type { ReaperConfig } from '../types.js';
import { ReaperError, log } from '../util/logger.js';
import { moduleNodeId, relPath } from '../util/paths.js';
import type { BuildContext } from './builder.js';

/**
 * Compute the entry-point node ids for the reachability pass:
 *
 * 1. Every application project's main file (bootstrapApplication / AppModule
 *    flows out of it via normal reference edges).
 * 2. Library public entry files (public-api.ts) — the public API is alive by
 *    definition; internal library code still gets flagged.
 * 3. User-configured entry points (`entryPoints` in .ngreaperrc / --entry):
 *    file globs or `path#Symbol` specs.
 * 4. Files matched by `ignore` globs: treated as alive so everything they use
 *    stays alive (conservative by design).
 */
export function collectEntryPoints(
  ctx: BuildContext,
  projects: WorkspaceProject[],
  config: ReaperConfig,
): string[] {
  const entries = new Set<string>();

  for (const project of projects) {
    if (project.projectType === 'application' && project.mainFile) {
      const id = moduleNodeId(relPath(config.root, project.mainFile));
      if (ctx.graph.getNode(id)) entries.add(id);
      else log.warn(`Entry file for project "${project.name}" not in program: ${project.mainFile}`);
    }
  }

  const allNodes = ctx.graph.allNodes();

  // Library public API symbols are alive by definition (external consumers):
  // they are reachability roots, so their internal dependencies stay alive too.
  for (const node of allNodes) {
    if (node.kind !== 'module' && node.publicApi) {
      entries.add(node.id);
    }
  }

  for (const spec of config.entryPoints) {
    if (spec.includes('#')) {
      const id = spec.split('\\').join('/');
      if (ctx.graph.getNode(id)) entries.add(id);
      else log.warn(`Configured entry point not found: ${spec}`);
    } else {
      const isMatch = picomatch(spec);
      let matched = false;
      for (const node of allNodes) {
        if (node.kind === 'module' && isMatch(node.filePath)) {
          entries.add(node.id);
          matched = true;
        }
      }
      if (!matched) log.warn(`Entry-point glob matched no files: ${spec}`);
    }
  }

  if (config.ignore.length > 0) {
    const isIgnored = picomatch(config.ignore);
    for (const node of allNodes) {
      if (node.kind === 'module' && isIgnored(node.filePath)) entries.add(node.id);
    }
  }

  if (entries.size === 0) {
    throw new ReaperError(
      'No entry points found: no application main.ts, no library public-api.ts, no configured entries.',
      'Add "entryPoints": ["src/main.ts"] (or a glob) to .ngreaperrc, or pass --entry <file>.',
    );
  }
  return [...entries];
}
