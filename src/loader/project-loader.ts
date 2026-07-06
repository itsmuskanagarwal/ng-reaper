import path from 'node:path';
import ts from 'typescript';
import { ReaperError, log } from '../util/logger.js';
import type { WorkspaceProject } from './workspace.js';

export interface LoadedProject {
  project: WorkspaceProject;
  program: ts.Program;
  checker: ts.TypeChecker;
  /** Project-owned source files (no node_modules, no .d.ts). */
  sourceFiles: ts.SourceFile[];
}

/**
 * Create a ts.Program for a project from its tsconfig.
 *
 * We deliberately do NOT require the project's dependencies to be installed:
 * reference resolution between project files works even when `@angular/core`
 * imports are unresolved, which keeps `npx ng-reaper` zero-setup.
 */
export function loadProject(project: WorkspaceProject): LoadedProject {
  const parsed = parseTsconfig(project.tsconfigPath);

  // Some tsconfig.app.json files list only main.ts in "files" and rely on the
  // compiler following imports. That is fine for reachability, but we also want
  // to *see* files that nothing imports (they are the dead ones!), so widen the
  // program to every .ts file under the source root.
  const extraFiles = ts.sys
    .readDirectory(project.sourceRoot, ['.ts'], ['**/node_modules/**'], ['**/*.ts'])
    .filter((f) => !f.endsWith('.d.ts'));
  const rootNames = [...new Set([...parsed.fileNames, ...extraFiles])];

  const program = ts.createProgram({
    rootNames,
    options: { ...parsed.options, noEmit: true, skipLibCheck: true },
  });

  const projectRoot = path.resolve(project.root);
  const sourceFiles = program.getSourceFiles().filter((sf) => {
    if (sf.isDeclarationFile) return false;
    const filePath = path.resolve(sf.fileName);
    if (filePath.includes(`${path.sep}node_modules${path.sep}`)) return false;
    return filePath.startsWith(projectRoot + path.sep) || path.dirname(filePath) === projectRoot;
  });

  if (sourceFiles.length === 0) {
    throw new ReaperError(
      `No TypeScript source files found for project "${project.name}" (root: ${project.root}).`,
      'Check the "sourceRoot" in angular.json, or pass --project to select a different project.',
    );
  }

  log.debug(`Loaded ${sourceFiles.length} source files for project "${project.name}".`);
  return { project, program, checker: program.getTypeChecker(), sourceFiles };
}

function parseTsconfig(tsconfigPath: string): ts.ParsedCommandLine {
  const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  if (configFile.error) {
    throw new ReaperError(
      `Could not read ${tsconfigPath}: ${ts.flattenDiagnosticMessageText(configFile.error.messageText, ' ')}`,
      'Fix the tsconfig syntax, or pass a different project with --project.',
    );
  }
  const parsed = ts.parseJsonConfigFileContent(
    configFile.config,
    ts.sys,
    path.dirname(tsconfigPath),
  );
  // Unresolvable "extends", bad paths etc. are fatal; missing files are not.
  const fatal = parsed.errors.filter((e) => e.code !== 18003 /* no inputs found */);
  if (fatal.length > 0) {
    log.warn(
      `tsconfig reported ${fatal.length} issue(s); continuing best-effort. First: ${ts.flattenDiagnosticMessageText(fatal[0]!.messageText, ' ')}`,
    );
  }
  return parsed;
}
