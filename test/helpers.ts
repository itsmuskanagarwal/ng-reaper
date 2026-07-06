import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, type Analysis } from '../src/analyzer.js';
import { loadConfig } from '../src/config.js';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FIXTURES_DIR = path.join(REPO_ROOT, 'fixtures');

export interface ExpectedFinding {
  id: string;
  confidence: string;
  kind: string;
}

export function analyzeFixture(name: string): Analysis {
  const root = path.join(FIXTURES_DIR, name);
  return analyze(loadConfig(root));
}

export function readExpected(name: string): ExpectedFinding[] {
  const raw = JSON.parse(
    fs.readFileSync(path.join(FIXTURES_DIR, name, 'expected.json'), 'utf8'),
  ) as { findings: ExpectedFinding[] };
  return [...raw.findings].sort((a, b) => a.id.localeCompare(b.id));
}

export function actualFindings(analysis: Analysis): ExpectedFinding[] {
  return analysis.result.findings
    .map((f) => ({ id: f.symbol.id, confidence: f.confidence, kind: f.symbol.kind }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Recursive copy of a fixture into a temp dir (for tests that mutate files). */
export function copyFixtureToTemp(name: string, tempRoot: string): string {
  const source = path.join(FIXTURES_DIR, name);
  const target = path.join(tempRoot, name);
  fs.cpSync(source, target, { recursive: true });
  return target;
}
