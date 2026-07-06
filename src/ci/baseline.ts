import fs from 'node:fs';
import path from 'node:path';
import type { AnalysisResult, Baseline } from '../types.js';
import { ReaperError } from '../util/logger.js';

/**
 * CI baseline (modeled on ESLint's): existing dead code is tolerated, NEW dead
 * code fails the build. Adopt ng-reaper on a legacy app without a big-bang
 * cleanup, and ratchet down over time.
 */
export function readBaseline(root: string, baselineFile: string): Baseline | undefined {
  const filePath = path.resolve(root, baselineFile);
  if (!fs.existsSync(filePath)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new ReaperError(
      `Could not parse baseline ${baselineFile}: ${(error as Error).message}`,
      'Regenerate it with: ng-reaper --ci --update-baseline',
    );
  }
  const baseline = parsed as Baseline;
  if (baseline.version !== 1 || !Array.isArray(baseline.symbols)) {
    throw new ReaperError(
      `Baseline ${baselineFile} has an unsupported format.`,
      'Regenerate it with: ng-reaper --ci --update-baseline',
    );
  }
  return baseline;
}

export function writeBaseline(root: string, baselineFile: string, result: AnalysisResult): string {
  const baseline: Baseline = {
    version: 1,
    createdAt: new Date().toISOString(),
    symbols: result.findings.map((f) => f.symbol.id).sort(),
  };
  const filePath = path.resolve(root, baselineFile);
  fs.writeFileSync(filePath, `${JSON.stringify(baseline, null, 2)}\n`);
  return filePath;
}

export interface CiComparison {
  newFindings: string[];
  fixedFindings: string[];
}

export function compareToBaseline(result: AnalysisResult, baseline: Baseline): CiComparison {
  const current = new Set(result.findings.map((f) => f.symbol.id));
  const known = new Set(baseline.symbols);
  return {
    newFindings: [...current].filter((id) => !known.has(id)).sort(),
    fixedFindings: [...known].filter((id) => !current.has(id)).sort(),
  };
}
