import pc from 'picocolors';
import type { Analysis } from '../analyzer.js';
import { ReaperError } from '../util/logger.js';

/**
 * `ng-reaper explain <symbol>` — print WHY a symbol is considered alive
 * (the reachability trace from an entry point) or dead (what we looked for
 * and did not find). This is the #1 skeptic-converter and support deflector.
 */
export function explainSymbol(analysis: Analysis, query: string): string {
  const { ctx, reached, parents } = analysis;
  const matches = ctx.graph
    .allNodes()
    .filter(
      (n) =>
        n.kind !== 'module' && (n.id === query || n.name === query || n.id.endsWith(`#${query}`)),
    );

  if (matches.length === 0) {
    throw new ReaperError(
      `No symbol named "${query}" found.`,
      'Use the exact name (HeroComponent) or the id from the JSON report (src/app/hero.ts#HeroComponent).',
    );
  }

  const lines: string[] = [];
  for (const node of matches) {
    lines.push(pc.bold(`${node.name} (${node.kind}) — ${node.filePath}:${node.line}`));

    if (reached.has(node.id)) {
      lines.push(pc.green('ALIVE — reachable from an entry point:'));
      const trace: string[] = [];
      let currentId: string | undefined = node.id;
      let guard = 0;
      while (currentId && guard++ < 100) {
        const viaEdge = parents.get(currentId);
        const current = ctx.graph.getNode(currentId);
        trace.unshift(
          `  ${current?.name ?? currentId}${viaEdge ? pc.dim(`  ← ${viaEdge.reason}${viaEdge.at ? ` at ${viaEdge.at}` : ''}`) : pc.dim('  (entry point)')}`,
        );
        currentId = viaEdge?.from;
      }
      lines.push(...trace);
    } else {
      lines.push(pc.red('DEAD — no path from any entry point.'));
      const finding = analysis.result.findings.find((f) => f.symbol.id === node.id);
      if (finding) {
        lines.push(`Confidence: ${finding.confidence}`);
        for (const reason of finding.reasons) lines.push(`  • ${reason}`);
      }
      const incoming = ctx.graph.edgesTo(node.id);
      if (incoming.length > 0) {
        lines.push('Incoming references (all from unreachable code or tests):');
        for (const edge of incoming.slice(0, 10)) {
          const from = ctx.graph.getNode(edge.from);
          lines.push(
            `  • ${from?.name ?? edge.from} (${edge.reason}${edge.at ? `, ${edge.at}` : ''})`,
          );
        }
      } else {
        lines.push(
          'Checked: TS references, template selectors/pipes, lazy routes, NgRx usage, string literals.',
        );
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}
