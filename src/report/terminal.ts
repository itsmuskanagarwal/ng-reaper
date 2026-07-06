import pc from 'picocolors';
import type { AnalysisResult, Confidence } from '../types.js';

const TIER_COLOR: Record<Confidence, (s: string) => string> = {
  SAFE: pc.green,
  LIKELY: pc.yellow,
  SUSPECT: pc.magenta,
};

/** Pretty terminal report: totals up top, findings sorted by confidence then size. */
export function renderTerminal(result: AnalysisResult): string {
  const { totals } = result;
  const lines: string[] = [];

  lines.push('');
  lines.push(pc.bold(`  ng-reaper v${result.toolVersion} — dead code report`));
  lines.push(pc.dim(`  ${result.workspaceRoot} · projects: ${result.projects.join(', ')}`));
  lines.push('');
  lines.push(
    `  ${pc.bold(String(totals.symbolsScanned))} symbols scanned in ${pc.bold(String(totals.filesScanned))} files (${totals.durationMs} ms)`,
  );
  if (totals.deadSymbols === 0) {
    lines.push('');
    lines.push(pc.green(pc.bold('  ✔ No dead code found. Ship it.')));
    lines.push('');
    return lines.join('\n');
  }
  lines.push(
    `  ${pc.bold(pc.red(String(totals.deadSymbols)))} dead symbols — ` +
      `${TIER_COLOR.SAFE(`${totals.safe} SAFE`)} · ` +
      `${TIER_COLOR.LIKELY(`${totals.likely} LIKELY`)} · ` +
      `${TIER_COLOR.SUSPECT(`${totals.suspect} SUSPECT`)}`,
  );
  lines.push(
    `  estimated savings: ${pc.bold(`${totals.estimatedLoc} LOC`)} / ~${pc.bold(`${totals.estimatedKb} KB`)} of source`,
  );
  lines.push('');

  const rows = result.findings.map((f) => ({
    tier: f.confidence,
    name: f.symbol.name,
    kind: f.symbol.kind,
    loc: String(f.loc),
    where: `${f.symbol.filePath}:${f.symbol.line}`,
  }));
  const width = {
    tier: Math.max(7, ...rows.map((r) => r.tier.length)),
    name: Math.max(6, ...rows.map((r) => r.name.length)),
    kind: Math.max(4, ...rows.map((r) => r.kind.length)),
    loc: Math.max(3, ...rows.map((r) => r.loc.length)),
  };

  const header = `  ${pad('TIER', width.tier)}  ${pad('SYMBOL', width.name)}  ${pad('KIND', width.kind)}  ${pad('LOC', width.loc)}  LOCATION`;
  lines.push(pc.bold(header));
  lines.push(pc.dim(`  ${'─'.repeat(header.length)}`));
  for (const row of rows) {
    const color = TIER_COLOR[row.tier];
    lines.push(
      `  ${color(pad(row.tier, width.tier))}  ${pc.bold(pad(row.name, width.name))}  ${pc.dim(pad(row.kind, width.kind))}  ${pad(row.loc, width.loc)}  ${pc.cyan(row.where)}`,
    );
  }

  lines.push('');
  if (totals.safe > 0) {
    lines.push(
      pc.dim(
        `  ${totals.safe} SAFE finding(s) can be deleted with: ng-reaper --fix  (commit first!)`,
      ),
    );
  }
  lines.push(pc.dim('  Why is something flagged? ng-reaper explain <symbol>'));
  lines.push('');
  return lines.join('\n');
}

function pad(text: string, width: number): string {
  return text.padEnd(width);
}
