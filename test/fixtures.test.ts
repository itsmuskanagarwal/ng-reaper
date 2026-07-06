import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIXTURES_DIR, actualFindings, analyzeFixture, readExpected } from './helpers.js';

/**
 * Fixture corpus: every fixture is a miniature Angular workspace with an
 * expected.json describing exactly which symbols must be reported at which
 * confidence. Every confirmed false positive from the wild becomes a fixture
 * here before it is fixed.
 */
const fixtureNames = fs
  .readdirSync(FIXTURES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

describe.each(fixtureNames)('fixture: %s', (name) => {
  const analysis = analyzeFixture(name);

  it('reports exactly the expected findings', () => {
    expect(actualFindings(analysis)).toEqual(readExpected(name));
  });

  it('produces sane totals', () => {
    const { totals } = analysis.result;
    expect(totals.filesScanned).toBeGreaterThan(0);
    expect(totals.symbolsScanned).toBeGreaterThan(0);
    expect(totals.deadSymbols).toBe(analysis.result.findings.length);
    expect(totals.safe + totals.likely + totals.suspect).toBe(totals.deadSymbols);
    expect(totals.estimatedLoc).toBeGreaterThanOrEqual(totals.deadSymbols);
  });

  it('reports file:line for every finding', () => {
    for (const finding of analysis.result.findings) {
      expect(finding.symbol.filePath).toMatch(/\.ts$/);
      expect(finding.symbol.line).toBeGreaterThan(0);
      expect(finding.reasons.length).toBeGreaterThan(0);
    }
  });
});
