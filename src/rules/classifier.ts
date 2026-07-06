import picomatch from 'picomatch';
import type { SymbolGraph } from '../graph/graph.js';
import type { Confidence, Finding, ReaperConfig, SymbolNode } from '../types.js';
import type { DynamicPatternIndex } from './dynamic-patterns.js';

/**
 * Deterministic confidence rules (no heuristic scoring, no ML — every tier is
 * explainable and reproducible):
 *
 * SAFE    unreached, zero non-test references, not part of a library's public
 *         API, not `providedIn: 'root'`, and no dynamic-access pattern matches
 *         its name or selector. The --fix tier.
 * LIKELY  unreached, but something *could* still point at it: referenced only
 *         by other dead code, referenced only from tests, exported from a
 *         public entry, or a root-provided injectable.
 * SUSPECT unreached, and a string literal elsewhere matches its name or
 *         selector, or dynamic component-creation APIs could reach it.
 */
export function classify(
  graph: SymbolGraph,
  reached: Set<string>,
  patterns: DynamicPatternIndex,
  metadataRefs: Map<string, Set<string>>,
  config: ReaperConfig,
): Finding[] {
  const isIgnored = config.ignore.length > 0 ? picomatch(config.ignore) : () => false;
  const findings: Finding[] = [];

  for (const node of graph.allNodes()) {
    if (node.kind === 'module') continue;
    if (reached.has(node.id)) continue;
    if (node.inTestFile) continue; // test helpers are out of scope by design
    if (isIgnored(node.filePath)) continue;

    findings.push(classifyNode(node, graph, patterns, metadataRefs, config));
  }

  const order: Record<Confidence, number> = { SAFE: 0, LIKELY: 1, SUSPECT: 2 };
  findings.sort(
    (a, b) =>
      order[a.confidence] - order[b.confidence] ||
      b.loc - a.loc ||
      a.symbol.id.localeCompare(b.symbol.id),
  );
  return findings;
}

function classifyNode(
  node: SymbolNode,
  graph: SymbolGraph,
  patterns: DynamicPatternIndex,
  metadataRefs: Map<string, Set<string>>,
  config: ReaperConfig,
): Finding {
  const reasons: string[] = [];
  let confidence: Confidence = 'SAFE';

  const metadataFiles = metadataRefs.get(node.id);
  if (metadataFiles && metadataFiles.size > 0) {
    reasons.push(
      `registered in Angular metadata (${[...metadataFiles][0]}) but never used in a template or route`,
    );
  }

  const incoming = graph.edgesTo(node.id);
  const fromTest: typeof incoming = [];
  const fromDead: typeof incoming = [];
  for (const edge of incoming) {
    const from = graph.getNode(edge.from);
    if (from?.inTestFile) fromTest.push(edge);
    else fromDead.push(edge);
  }

  if (incoming.length === 0) {
    reasons.push('no references found anywhere in the workspace');
  }
  if (fromDead.length > 0) {
    confidence = 'LIKELY';
    reasons.push(
      `only referenced by other dead code (${fromDead.length} reference(s), e.g. ${fromDead[0]!.at ?? fromDead[0]!.from})`,
    );
  }
  if (fromTest.length > 0 && !config.treatTestsAsUsage) {
    confidence = 'LIKELY';
    reasons.push(`referenced only from test files (${fromTest.length} reference(s))`);
  }
  if (node.publicApi) {
    confidence = 'LIKELY';
    reasons.push('exported from a library public entry point (may be consumed externally)');
  }
  if (node.angular?.providedIn && ['root', 'platform', 'any'].includes(node.angular.providedIn)) {
    confidence = 'LIKELY';
    reasons.push(
      `@Injectable({ providedIn: '${node.angular.providedIn}' }) — could be injected via Injector.get or tokens`,
    );
  }

  // Dynamic-pattern rules always win: never let string-accessible code be SAFE.
  // Symbol names in test-file strings are describe/it titles — excluded;
  // selectors in test-file strings (TestBed templates) are real signals — included.
  const nameHits = patterns.matches(node.name, node.filePath, { includeTestFiles: false });
  if (nameHits.length > 0) {
    confidence = 'SUSPECT';
    const hit = nameHits[0]!;
    reasons.push(`name "${node.name}" appears in a string at ${hit.filePath}:${hit.line}`);
  }
  const selectorHits = patterns.matches(node.angular?.selector, node.filePath);
  if (selectorHits.length > 0) {
    confidence = 'SUSPECT';
    const hit = selectorHits[0]!;
    reasons.push(
      `selector "${node.angular?.selector}" appears in a string at ${hit.filePath}:${hit.line}`,
    );
  }

  const loc = node.endLine - node.line + 1;
  return { symbol: node, confidence, reasons, loc, bytes: node.bytes };
}
