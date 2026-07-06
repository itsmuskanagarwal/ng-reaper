import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analyze } from '../src/analyzer.js';
import { loadConfig } from '../src/config.js';
import { applyFixes } from '../src/fix/fixer.js';
import { ReaperError } from '../src/util/logger.js';
import { copyFixtureToTemp } from './helpers.js';

let tempRoot: string;

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.email=test@test', '-c', 'user.name=test', ...args], {
    cwd,
    stdio: 'ignore',
  });
}

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ng-reaper-fix-'));
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

describe('--fix (fixer)', () => {
  it('deletes SAFE symbols, cleans NgModule metadata, and leaves live code intact', () => {
    const appDir = copyFixtureToTemp('ngmodule-app', tempRoot);
    git(appDir, 'init');
    git(appDir, 'add', '.');
    git(appDir, 'commit', '-m', 'baseline');

    const analysis = analyze(loadConfig(appDir));
    expect(analysis.result.totals.safe).toBe(2);

    const fixResult = applyFixes(analysis, { batchSize: 20, allowDirty: false, dryRun: false });
    expect(fixResult.deleted.map((f) => f.symbol.name).sort()).toEqual([
      'DeadCardComponent',
      'DeadDirective',
    ]);
    expect(fixResult.reverted).toEqual([]);

    const deadCard = fs.readFileSync(path.join(appDir, 'src/app/dead-card.component.ts'), 'utf8');
    expect(deadCard).not.toContain('DeadCardComponent');

    const appModule = fs.readFileSync(path.join(appDir, 'src/app/app.module.ts'), 'utf8');
    expect(appModule).not.toContain('DeadCardComponent');
    expect(appModule).not.toContain('DeadDirective');
    expect(appModule).toContain('UsedListComponent');
    expect(appModule).toContain('HighlightDirective');

    // Re-analysis of the fixed tree must be clean.
    const after = analyze(loadConfig(appDir));
    expect(after.result.findings).toEqual([]);
  });

  it('refuses to run on a dirty git tree', () => {
    const appDir = copyFixtureToTemp('ngmodule-app', tempRoot);
    git(appDir, 'init');
    git(appDir, 'add', '.');
    git(appDir, 'commit', '-m', 'baseline');
    fs.appendFileSync(path.join(appDir, 'src/main.ts'), '\n// dirty\n');

    const analysis = analyze(loadConfig(appDir));
    expect(() =>
      applyFixes(analysis, { batchSize: 20, allowDirty: false, dryRun: false }),
    ).toThrowError(ReaperError);
  });

  it('refuses outside a git repository', () => {
    const appDir = copyFixtureToTemp('ngmodule-app', tempRoot);
    const analysis = analyze(loadConfig(appDir));
    expect(() =>
      applyFixes(analysis, { batchSize: 20, allowDirty: false, dryRun: false }),
    ).toThrowError(/not a git repository/);
  });

  it('--dry-run changes nothing', () => {
    const appDir = copyFixtureToTemp('ngmodule-app', tempRoot);
    const before = fs.readFileSync(path.join(appDir, 'src/app/dead-card.component.ts'), 'utf8');
    const analysis = analyze(loadConfig(appDir));
    const result = applyFixes(analysis, { batchSize: 20, allowDirty: true, dryRun: true });
    expect(result.deleted).toEqual([]);
    expect(fs.readFileSync(path.join(appDir, 'src/app/dead-card.component.ts'), 'utf8')).toBe(
      before,
    );
  });

  it('never touches LIKELY or SUSPECT findings', () => {
    const appDir = copyFixtureToTemp('suspect-dynamic', tempRoot);
    git(appDir, 'init');
    git(appDir, 'add', '.');
    git(appDir, 'commit', '-m', 'baseline');

    const analysis = analyze(loadConfig(appDir));
    const suspects = analysis.result.findings.filter((f) => f.confidence === 'SUSPECT');
    expect(suspects.length).toBe(2);

    applyFixes(analysis, { batchSize: 20, allowDirty: false, dryRun: false });
    const banner = fs.readFileSync(path.join(appDir, 'src/app/banner.component.ts'), 'utf8');
    expect(banner).toContain('BannerComponent'); // SUSPECT survived
    const trulyDead = fs.readFileSync(path.join(appDir, 'src/app/truly-dead.component.ts'), 'utf8');
    expect(trulyDead).not.toContain('TrulyDeadComponent'); // SAFE deleted
  });
});
