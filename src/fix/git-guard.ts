import { execFileSync } from 'node:child_process';
import { ReaperError } from '../util/logger.js';

/**
 * --fix modifies source files. The one unrecoverable failure mode of this tool
 * is deleting live code with no way back, so we refuse to run on a dirty (or
 * absent) git tree unless the user explicitly opts out with --allow-dirty.
 */
export function assertCleanGitTree(root: string, allowDirty: boolean): void {
  if (allowDirty) return;

  let insideRepo: boolean;
  try {
    insideRepo =
      execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
        cwd: root,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .toString()
        .trim() === 'true';
  } catch {
    insideRepo = false;
  }
  if (!insideRepo) {
    throw new ReaperError(
      '--fix refused: this directory is not a git repository, so deletions could not be reverted.',
      'Initialize git and commit first, or pass --allow-dirty if you accept the risk.',
    );
  }

  const status = execFileSync('git', ['status', '--porcelain'], { cwd: root }).toString().trim();
  if (status.length > 0) {
    throw new ReaperError(
      '--fix refused: uncommitted changes detected. Commit or stash before running --fix.',
      'This guarantees `git checkout .` can always undo what the fixer did. Override with --allow-dirty.',
    );
  }
}
