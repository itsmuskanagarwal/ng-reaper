import fs from 'node:fs';
import path from 'node:path';
import { ReaperError, log } from '../util/logger.js';

export interface WorkspaceProject {
  name: string;
  /** Absolute project root. */
  root: string;
  /** Absolute source root (defaults to `<root>/src` when present, else root). */
  sourceRoot: string;
  projectType: 'application' | 'library';
  /** Absolute path to the app entry file (main.ts), when known. */
  mainFile?: string;
  /** Absolute path to the tsconfig used to create the program. */
  tsconfigPath: string;
}

export interface Workspace {
  root: string;
  kind: 'angular-cli' | 'nx' | 'bare-tsconfig';
  projects: WorkspaceProject[];
}

/**
 * Discover projects in a workspace. Supports:
 * - Angular CLI (`angular.json`)
 * - Nx (`project.json` per project, with or without `nx.json`)
 * - bare TypeScript roots (`tsconfig.json` only) as a single synthetic project
 */
export function discoverWorkspace(root: string): Workspace {
  const angularJsonPath = path.join(root, 'angular.json');
  if (fs.existsSync(angularJsonPath)) {
    return { root, kind: 'angular-cli', projects: readAngularJson(root, angularJsonPath) };
  }

  const nxProjects = findNxProjects(root);
  if (nxProjects.length > 0) {
    return { root, kind: 'nx', projects: nxProjects };
  }

  const tsconfigPath = path.join(root, 'tsconfig.json');
  if (fs.existsSync(tsconfigPath)) {
    log.debug('No angular.json or project.json found; falling back to bare tsconfig.json');
    return {
      root,
      kind: 'bare-tsconfig',
      projects: [
        {
          name: path.basename(root),
          root,
          sourceRoot: fs.existsSync(path.join(root, 'src')) ? path.join(root, 'src') : root,
          projectType: 'application',
          mainFile: findDefaultMain(root),
          tsconfigPath,
        },
      ],
    };
  }

  throw new ReaperError(
    `Could not find angular.json, project.json, or tsconfig.json under ${root}.`,
    'Run ng-reaper from your Angular workspace root, or point it there with: ng-reaper <path> (use --project <name> to pick a project in a multi-project workspace).',
  );
}

interface AngularJsonProject {
  root?: string;
  sourceRoot?: string;
  projectType?: string;
  architect?: Record<string, { options?: Record<string, unknown> }>;
  targets?: Record<string, { options?: Record<string, unknown> }>;
}

function readAngularJson(root: string, angularJsonPath: string): WorkspaceProject[] {
  let parsed: { projects?: Record<string, AngularJsonProject | string> };
  try {
    parsed = JSON.parse(fs.readFileSync(angularJsonPath, 'utf8'));
  } catch (error) {
    throw new ReaperError(
      `Could not parse angular.json: ${(error as Error).message}`,
      'Fix the JSON syntax, or analyze a sub-project directly: ng-reaper <project-dir>.',
    );
  }
  const projects = parsed.projects ?? {};
  const result: WorkspaceProject[] = [];
  for (const [name, value] of Object.entries(projects)) {
    if (typeof value === 'string') {
      // angular.json can reference a directory containing project.json (Nx style).
      const projectJson = path.join(root, value, 'project.json');
      if (fs.existsSync(projectJson)) {
        const project = readProjectJson(root, projectJson, name);
        if (project) result.push(project);
      }
      continue;
    }
    const project = toProject(root, name, value);
    if (project) result.push(project);
  }
  if (result.length === 0) {
    throw new ReaperError(
      'angular.json contains no analyzable projects.',
      'Expected a "projects" map with at least one application or library.',
    );
  }
  return result;
}

function toProject(
  workspaceRoot: string,
  name: string,
  config: AngularJsonProject,
): WorkspaceProject | undefined {
  const projectRoot = path.resolve(workspaceRoot, config.root ?? '.');
  if (!fs.existsSync(projectRoot)) {
    log.warn(`Project "${name}" points at missing directory ${projectRoot}; skipping.`);
    return undefined;
  }
  const sourceRoot = config.sourceRoot
    ? path.resolve(workspaceRoot, config.sourceRoot)
    : fs.existsSync(path.join(projectRoot, 'src'))
      ? path.join(projectRoot, 'src')
      : projectRoot;
  const targets = config.architect ?? config.targets ?? {};
  const buildOptions = targets['build']?.options ?? {};
  // Angular <17 uses "main"; the application builder (17+) uses "browser".
  const mainOption = (buildOptions['browser'] ?? buildOptions['main']) as string | undefined;
  const mainFile = mainOption
    ? path.resolve(workspaceRoot, mainOption)
    : findDefaultMain(projectRoot);
  const tsconfigOption = buildOptions['tsConfig'] as string | undefined;
  const tsconfigPath = tsconfigOption
    ? path.resolve(workspaceRoot, tsconfigOption)
    : findTsconfig(projectRoot);
  if (!tsconfigPath) {
    log.warn(`Project "${name}" has no tsconfig; skipping.`);
    return undefined;
  }
  return {
    name,
    root: projectRoot,
    sourceRoot,
    projectType: config.projectType === 'library' ? 'library' : 'application',
    mainFile,
    tsconfigPath,
  };
}

/** Scan for Nx project.json files (shallow: apps/*, libs/*, packages/*, or any first/second-level dir). */
function findNxProjects(root: string): WorkspaceProject[] {
  const results: WorkspaceProject[] = [];
  const candidateDirs: string[] = [root];
  for (const container of ['apps', 'libs', 'packages', 'projects']) {
    const containerPath = path.join(root, container);
    if (!fs.existsSync(containerPath)) continue;
    for (const entry of fs.readdirSync(containerPath, { withFileTypes: true })) {
      if (entry.isDirectory()) candidateDirs.push(path.join(containerPath, entry.name));
    }
  }
  for (const dir of candidateDirs) {
    const projectJson = path.join(dir, 'project.json');
    if (fs.existsSync(projectJson)) {
      const project = readProjectJson(root, projectJson);
      if (project) results.push(project);
    }
  }
  return results;
}

function readProjectJson(
  workspaceRoot: string,
  projectJsonPath: string,
  fallbackName?: string,
): WorkspaceProject | undefined {
  let parsed: AngularJsonProject & { name?: string };
  try {
    parsed = JSON.parse(fs.readFileSync(projectJsonPath, 'utf8'));
  } catch (error) {
    log.warn(`Could not parse ${projectJsonPath}: ${(error as Error).message}; skipping.`);
    return undefined;
  }
  const projectDir = path.dirname(projectJsonPath);
  return toProject(workspaceRoot, parsed.name ?? fallbackName ?? path.basename(projectDir), {
    ...parsed,
    root: parsed.root ?? path.relative(workspaceRoot, projectDir),
  });
}

function findTsconfig(projectRoot: string): string | undefined {
  for (const name of ['tsconfig.app.json', 'tsconfig.lib.json', 'tsconfig.json']) {
    const candidate = path.join(projectRoot, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

function findDefaultMain(projectRoot: string): string | undefined {
  for (const candidate of ['src/main.ts', 'main.ts']) {
    const full = path.join(projectRoot, candidate);
    if (fs.existsSync(full)) return full;
  }
  return undefined;
}

/** Select projects to analyze: `--project` filter or all. */
export function selectProjects(workspace: Workspace, projectName?: string): WorkspaceProject[] {
  if (!projectName) return workspace.projects;
  const match = workspace.projects.find((p) => p.name === projectName);
  if (!match) {
    throw new ReaperError(
      `Project "${projectName}" not found in workspace.`,
      `Available projects: ${workspace.projects.map((p) => p.name).join(', ')}.`,
    );
  }
  return [match];
}
