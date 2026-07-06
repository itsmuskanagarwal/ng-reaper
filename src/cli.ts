#!/usr/bin/env node
import path from 'node:path';
import { Command } from 'commander';
import pc from 'picocolors';
import { analyze, toolVersion } from './analyzer.js';
import { compareToBaseline, readBaseline, writeBaseline } from './ci/baseline.js';
import { loadConfig, type ConfigOverrides } from './config.js';
import { explainSymbol } from './explain/explain.js';
import { applyFixes } from './fix/fixer.js';
import { emitReport } from './report/index.js';
import type { AnalysisResult, ReaperConfig } from './types.js';
import { ReaperError, log, setLogLevel } from './util/logger.js';

/** Exit codes: 0 ok · 1 new dead code in --ci · 2 usage/internal error. */
const EXIT_CI_FAILURE = 1;
const EXIT_ERROR = 2;

interface CliOptions {
  project?: string;
  report?: ReaperConfig['report'];
  output?: string;
  entry?: string[];
  ignore?: string[];
  treatTestsAsUsage?: boolean;
  fix?: boolean;
  dryRun?: boolean;
  allowDirty?: boolean;
  fixBatchSize?: string;
  ci?: boolean;
  updateBaseline?: boolean;
  baseline?: string;
  verbose?: boolean;
}

const program = new Command();

program
  .name('ng-reaper')
  .description(
    'Find provably dead code in Angular applications — and delete the safe parts automatically.',
  )
  .version(toolVersion(), '-V, --version')
  .argument('[dir]', 'workspace root to analyze', '.')
  .option('-p, --project <name>', 'analyze a single workspace project')
  .option('-r, --report <format>', 'report format: terminal | json | markdown | html')
  .option('-o, --output <file>', 'write the report to a file instead of stdout')
  .option('-e, --entry <spec...>', 'extra entry points (file glob or path#Symbol)')
  .option('-i, --ignore <glob...>', 'ignore files matching these globs (treated as alive)')
  .option('--treat-tests-as-usage', 'count references from spec files as real usage')
  .option('--fix', 'delete SAFE-tier findings (requires a clean git tree)')
  .option('--dry-run', 'with --fix: print what would be deleted, change nothing')
  .option('--allow-dirty', 'with --fix: skip the clean-git-tree guard (dangerous)')
  .option('--fix-batch-size <n>', 'symbols deleted per typecheck-verified batch', '20')
  .option('--ci', 'fail (exit 1) when dead code not in the baseline is found')
  .option('--update-baseline', 'with --ci: write the current findings as the new baseline')
  .option('--baseline <file>', 'baseline file path (default .ngreaper-baseline.json)')
  .option('--verbose', 'debug logging')
  .action((dir: string, options: CliOptions) => {
    run(dir, options);
  });

program
  .command('explain')
  .description('print WHY a symbol is considered dead or alive (the reachability trace)')
  .argument('<symbol>', 'symbol name (HeroComponent) or id (src/app/hero.ts#HeroComponent)')
  .argument('[dir]', 'workspace root to analyze', '.')
  .option('-p, --project <name>', 'analyze a single workspace project')
  .option('--verbose', 'debug logging')
  .action((symbol: string, dir: string, options: CliOptions) => {
    try {
      if (options.verbose) setLogLevel('debug');
      const config = loadConfig(path.resolve(dir), { project: options.project });
      const analysis = analyze(config);
      console.log(explainSymbol(analysis, symbol));
    } catch (error) {
      fail(error);
    }
  });

function run(dir: string, options: CliOptions): void {
  try {
    if (options.verbose) setLogLevel('debug');
    const overrides: ConfigOverrides = {
      project: options.project,
      report: options.report,
      output: options.output,
      entryPoints: options.entry,
      ignore: options.ignore,
      treatTestsAsUsage: options.treatTestsAsUsage,
      baselineFile: options.baseline,
    };
    if (options.report && !['terminal', 'json', 'markdown', 'html'].includes(options.report)) {
      throw new ReaperError(
        `Unknown report format "${options.report}".`,
        'Use one of: terminal, json, markdown, html.',
      );
    }
    const config = loadConfig(path.resolve(dir), overrides);
    const analysis = analyze(config);

    if (options.ci) {
      runCi(analysis.result, config, options);
      return;
    }

    emitReport(analysis.result, config);

    if (options.fix) {
      applyFixes(analysis, {
        batchSize: Number.parseInt(options.fixBatchSize ?? '20', 10) || 20,
        allowDirty: options.allowDirty ?? false,
        dryRun: options.dryRun ?? false,
      });
    }
  } catch (error) {
    fail(error);
  }
}

function runCi(result: AnalysisResult, config: ReaperConfig, options: CliOptions): void {
  if (options.updateBaseline) {
    const filePath = writeBaseline(config.root, config.baselineFile, result);
    log.info(`Baseline written: ${filePath} (${result.findings.length} tolerated finding(s)).`);
    return;
  }

  const baseline = readBaseline(config.root, config.baselineFile);
  if (!baseline) {
    throw new ReaperError(
      `No baseline found at ${config.baselineFile}.`,
      'Create one with: ng-reaper --ci --update-baseline (then commit it).',
    );
  }

  const { newFindings, fixedFindings } = compareToBaseline(result, baseline);
  if (fixedFindings.length > 0) {
    log.info(
      pc.green(
        `${fixedFindings.length} baseline finding(s) no longer dead — consider --update-baseline to ratchet down.`,
      ),
    );
  }
  if (newFindings.length === 0) {
    log.info(pc.green(`CI check passed: no new dead code (baseline: ${baseline.symbols.length}).`));
    return;
  }

  log.error(`${newFindings.length} NEW dead symbol(s) not in the baseline:`);
  for (const id of newFindings) {
    const finding = result.findings.find((f) => f.symbol.id === id);
    log.error(
      `  ✖ ${id}${finding ? ` (${finding.confidence}, ${finding.loc} LOC) — ${finding.reasons[0] ?? ''}` : ''}`,
    );
  }
  log.info('Fix the dead code, or accept it explicitly with: ng-reaper --ci --update-baseline');
  process.exitCode = EXIT_CI_FAILURE;
}

function fail(error: unknown): never {
  if (error instanceof ReaperError) {
    log.error(error.message);
    if (error.hint) log.info(pc.dim(`hint: ${error.hint}`));
  } else {
    log.error(`Unexpected failure: ${(error as Error).stack ?? String(error)}`);
    log.info(
      pc.dim(
        'This looks like a bug — please report it: https://github.com/muskan-agarwal/ng-reaper/issues',
      ),
    );
  }
  process.exit(EXIT_ERROR);
}

program.parse();
