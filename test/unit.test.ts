import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseTemplate } from '@angular/compiler';
import { analyze } from '../src/analyzer.js';
import { compareToBaseline, readBaseline, writeBaseline } from '../src/ci/baseline.js';
import { loadConfig } from '../src/config.js';
import { explainSymbol } from '../src/explain/explain.js';
import { discoverWorkspace, selectProjects } from '../src/loader/workspace.js';
import { renderHtml } from '../src/report/html.js';
import { renderMarkdown } from '../src/report/markdown.js';
import { renderTerminal } from '../src/report/terminal.js';
import { collectTemplateUsage } from '../src/template/template-analyzer.js';
import { ReaperError } from '../src/util/logger.js';
import { analyzeFixture } from './helpers.js';

let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ng-reaper-test-'));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('config', () => {
  it('applies defaults when no config file exists', () => {
    const config = loadConfig(tempDir);
    expect(config.ignore).toEqual([]);
    expect(config.report).toBe('terminal');
    expect(config.treatTestsAsUsage).toBe(false);
    expect(config.baselineFile).toBe('.ngreaper-baseline.json');
  });

  it('reads .ngreaperrc and lets CLI overrides win', () => {
    fs.writeFileSync(
      path.join(tempDir, '.ngreaperrc'),
      JSON.stringify({ ignore: ['**/legacy/**'], report: 'json' }),
    );
    const config = loadConfig(tempDir, { report: 'markdown' });
    expect(config.ignore).toEqual(['**/legacy/**']);
    expect(config.report).toBe('markdown');
  });

  it('rejects unknown keys with a helpful error', () => {
    fs.writeFileSync(path.join(tempDir, '.ngreaperrc'), JSON.stringify({ ignroe: [] }));
    expect(() => loadConfig(tempDir)).toThrowError(/Unknown option "ignroe"/);
  });

  it('rejects malformed JSON', () => {
    fs.writeFileSync(path.join(tempDir, '.ngreaperrc'), '{ oops');
    expect(() => loadConfig(tempDir)).toThrowError(ReaperError);
  });

  it('rejects wrong shapes', () => {
    fs.writeFileSync(path.join(tempDir, '.ngreaperrc'), JSON.stringify({ ignore: 'nope' }));
    expect(() => loadConfig(tempDir)).toThrowError(/array of strings/);
  });
});

describe('workspace discovery', () => {
  it('fails with a self-diagnosing message when nothing is found', () => {
    try {
      discoverWorkspace(tempDir);
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ReaperError);
      expect((error as ReaperError).message).toMatch(/angular\.json/);
      expect((error as ReaperError).hint).toMatch(/--project/);
    }
  });

  it('falls back to a bare tsconfig workspace', () => {
    fs.writeFileSync(path.join(tempDir, 'tsconfig.json'), '{}');
    fs.mkdirSync(path.join(tempDir, 'src'));
    fs.writeFileSync(path.join(tempDir, 'src', 'main.ts'), 'export {};');
    const workspace = discoverWorkspace(tempDir);
    expect(workspace.kind).toBe('bare-tsconfig');
    expect(workspace.projects).toHaveLength(1);
    expect(workspace.projects[0]!.mainFile).toContain('main.ts');
  });

  it('rejects unknown --project names, listing available ones in the hint', () => {
    fs.writeFileSync(path.join(tempDir, 'tsconfig.json'), '{}');
    const workspace = discoverWorkspace(tempDir);
    try {
      selectProjects(workspace, 'nope');
      expect.unreachable('should have thrown');
    } catch (error) {
      expect((error as ReaperError).message).toMatch(/not found in workspace/);
      expect((error as ReaperError).hint).toMatch(/Available projects/);
    }
  });
});

describe('baseline', () => {
  it('round-trips and diffs correctly', () => {
    const analysis = analyzeFixture('standalone-app');
    writeBaseline(tempDir, 'base.json', analysis.result);
    const baseline = readBaseline(tempDir, 'base.json');
    expect(baseline?.symbols.length).toBe(analysis.result.findings.length);

    const diff = compareToBaseline(analysis.result, baseline!);
    expect(diff.newFindings).toEqual([]);
    expect(diff.fixedFindings).toEqual([]);

    const shrunk = { ...baseline!, symbols: baseline!.symbols.slice(1) };
    const diff2 = compareToBaseline(analysis.result, shrunk);
    expect(diff2.newFindings).toHaveLength(1);
  });

  it('returns undefined for a missing baseline and throws on corrupt ones', () => {
    expect(readBaseline(tempDir, 'missing.json')).toBeUndefined();
    fs.writeFileSync(path.join(tempDir, 'bad.json'), '{"version":99}');
    expect(() => readBaseline(tempDir, 'bad.json')).toThrowError(/unsupported format/);
  });
});

describe('template usage collection', () => {
  it('collects element selectors, structural directives, and pipes (incl. control flow)', () => {
    const parsed = parseTemplate(
      `<app-card *ngIf="on" [data]="rows | orderBy"></app-card>
       @if (user | isAdmin) { <admin-panel appTrack /> }
       <p>{{ name | shout }}</p>`,
      'test.html',
    );
    const usage = collectTemplateUsage(parsed.nodes);
    const tags = usage.elements.map((e) => e.tagName).filter(Boolean);
    expect(tags).toContain('app-card');
    expect(tags).toContain('admin-panel');
    const pipeNames = usage.pipes.map((p) => p.name);
    expect(pipeNames).toEqual(expect.arrayContaining(['orderBy', 'isAdmin', 'shout']));
  });
});

describe('reporters', () => {
  const result = analyzeFixture('standalone-app').result;

  it('terminal report shows totals, tiers, and file:line', () => {
    const text = renderTerminal(result);
    expect(text).toContain('symbols scanned');
    expect(text).toContain('SAFE');
    expect(text).toContain('src/app/dead.component.ts:');
    expect(text).toContain('estimated savings');
  });

  it('markdown report is a stable table', () => {
    const stable = {
      ...result,
      analyzedAt: '<t>',
      toolVersion: '<v>',
      workspaceRoot: '<root>',
      totals: { ...result.totals, durationMs: 0 },
    };
    expect(renderMarkdown(stable)).toMatchSnapshot();
  });

  it('html report embeds findings and escapes content', () => {
    const html = renderHtml(result);
    expect(html).toContain('<title>ng-reaper report');
    expect(html).toContain('DeadComponent');
    expect(html).not.toContain('<script src');
  });
});

describe('explain', () => {
  const analysis = analyzeFixture('standalone-app');

  it('prints an ALIVE trace back to the entry point', () => {
    const text = explainSymbol(analysis, 'UsedWidgetComponent');
    expect(text).toContain('ALIVE');
    expect(text).toContain('entry point');
    expect(text).toContain('template-selector');
  });

  it('prints DEAD reasons for dead symbols', () => {
    const text = explainSymbol(analysis, 'DeadComponent');
    expect(text).toContain('DEAD');
    expect(text).toContain('SAFE');
  });

  it('supports full symbol ids and errors on unknown names', () => {
    const text = explainSymbol(analysis, 'src/app/dead.service.ts#DeadService');
    expect(text).toContain('DEAD');
    expect(() => explainSymbol(analysis, 'NotARealSymbol')).toThrowError(/No symbol named/);
  });
});

describe('ignore globs', () => {
  it('treats ignored files as alive and reports nothing from them', () => {
    const analysis = analyzeFixture('standalone-app');
    expect(analysis.result.findings.some((f) => f.symbol.filePath.includes('lazy'))).toBe(true);

    const config = loadConfig(analysis.result.workspaceRoot, { ignore: ['**/lazy/**'] });
    const filtered = analyze(config);
    expect(filtered.result.findings.some((f) => f.symbol.filePath.includes('lazy'))).toBe(false);
  });
});
