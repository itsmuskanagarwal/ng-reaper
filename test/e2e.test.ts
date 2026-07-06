import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURES_DIR, REPO_ROOT, copyFixtureToTemp } from './helpers.js';

const CLI = path.join(REPO_ROOT, 'dist', 'cli.js');
let tempRoot: string;

function runCli(
  args: string[],
  cwd = REPO_ROOT,
): { status: number; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
  return { status: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
}

beforeAll(() => {
  // e2e runs the BUILT CLI, exactly what npm users get.
  execFileSync(
    process.execPath,
    [path.join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.build.json'],
    {
      cwd: REPO_ROOT,
    },
  );
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ng-reaper-e2e-'));
});

afterAll(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('CLI e2e', () => {
  it('analyzes a workspace and emits a valid JSON report', () => {
    const { status, stdout } = runCli([
      path.join(FIXTURES_DIR, 'standalone-app'),
      '--report',
      'json',
    ]);
    expect(status).toBe(0);
    const report = JSON.parse(stdout);
    expect(report.totals.deadSymbols).toBe(7);
    expect(report.findings[0].symbol.filePath).toMatch(/\.ts$/);
    expect(report.toolVersion).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('prints a terminal report with totals and the fix hint', () => {
    const { status, stdout } = runCli([path.join(FIXTURES_DIR, 'standalone-app')]);
    expect(status).toBe(0);
    expect(stdout).toContain('symbols scanned');
    expect(stdout).toContain('dead symbols');
    expect(stdout).toContain('ng-reaper explain');
  });

  it('writes markdown and html reports to files', () => {
    const mdPath = path.join(tempRoot, 'report.md');
    const htmlPath = path.join(tempRoot, 'report.html');
    expect(
      runCli([path.join(FIXTURES_DIR, 'ngmodule-app'), '--report', 'markdown', '--output', mdPath])
        .status,
    ).toBe(0);
    expect(
      runCli([path.join(FIXTURES_DIR, 'ngmodule-app'), '--report', 'html', '--output', htmlPath])
        .status,
    ).toBe(0);
    expect(fs.readFileSync(mdPath, 'utf8')).toContain('| SAFE |');
    expect(fs.readFileSync(htmlPath, 'utf8')).toContain('DeadCardComponent');
  });

  it('explain prints a reachability trace', () => {
    const { status, stdout } = runCli([
      'explain',
      'LazyComponent',
      path.join(FIXTURES_DIR, 'standalone-app'),
    ]);
    expect(status).toBe(0);
    expect(stdout).toContain('ALIVE');
    expect(stdout).toContain('lazy-route-import');
  });

  it('fails self-diagnosingly on a non-workspace directory (exit 2)', () => {
    const emptyDir = fs.mkdtempSync(path.join(tempRoot, 'empty-'));
    const { status, stderr } = runCli(['.'], emptyDir);
    expect(status).toBe(2);
    expect(stderr).toContain('angular.json');
    expect(stderr).toContain('hint');
  });

  it('rejects unknown report formats (exit 2)', () => {
    const { status, stderr } = runCli([
      path.join(FIXTURES_DIR, 'standalone-app'),
      '--report',
      'xml',
    ]);
    expect(status).toBe(2);
    expect(stderr).toContain('terminal, json, markdown, html');
  });

  describe('--ci baseline workflow', () => {
    it('walks the full adopt → pass → regress cycle', () => {
      const appDir = copyFixtureToTemp('standalone-app', tempRoot);

      // 1. No baseline yet: hard error with instructions.
      const first = runCli(['.', '--ci'], appDir);
      expect(first.status).toBe(2);
      expect(first.stderr).toContain('--update-baseline');

      // 2. Adopt: write the baseline.
      expect(runCli(['.', '--ci', '--update-baseline'], appDir).status).toBe(0);
      expect(fs.existsSync(path.join(appDir, '.ngreaper-baseline.json'))).toBe(true);

      // 3. Same tree: passes.
      const pass = runCli(['.', '--ci'], appDir);
      expect(pass.status).toBe(0);
      expect(pass.stderr).toContain('CI check passed');

      // 4. New dead code appears: fails with exactly the new symbol.
      fs.writeFileSync(
        path.join(appDir, 'src/app/regression.service.ts'),
        `import { Injectable } from '@angular/core';\n@Injectable()\nexport class RegressionService {}\n`,
      );
      const fail = runCli(['.', '--ci'], appDir);
      expect(fail.status).toBe(1);
      expect(fail.stderr).toContain('regression.service.ts#RegressionService');
    });
  });
});
