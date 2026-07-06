import path from 'node:path';

/** Workspace-relative path with POSIX separators (stable across OSes for ids/baselines). */
export function relPath(root: string, filePath: string): string {
  return path.relative(root, filePath).split(path.sep).join('/');
}

export function isTestFile(filePath: string): boolean {
  return /\.(spec|test)\.ts$/.test(filePath) || /(^|\/)testing\//.test(filePath);
}

export function symbolId(relFilePath: string, name: string): string {
  return `${relFilePath}#${name}`;
}

export function moduleNodeId(relFilePath: string): string {
  return `${relFilePath}#<module>`;
}
