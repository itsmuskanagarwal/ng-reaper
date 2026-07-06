/**
 * ng-reaper public API.
 *
 * Most users want the CLI (`npx ng-reaper`), but the analyzer is usable as a
 * library — e.g. to build custom reporters or editor integrations.
 */
export { analyze, toolVersion, type Analysis } from './analyzer.js';
export { loadConfig, type ConfigOverrides } from './config.js';
export { explainSymbol } from './explain/explain.js';
export { applyFixes, type FixOptions, type FixResult } from './fix/fixer.js';
export { renderMarkdown } from './report/markdown.js';
export { renderHtml } from './report/html.js';
export { renderTerminal } from './report/terminal.js';
export { compareToBaseline, readBaseline, writeBaseline } from './ci/baseline.js';
export type {
  AnalysisResult,
  AnalysisTotals,
  Baseline,
  Confidence,
  Finding,
  ReaperConfig,
  SymbolEdge,
  SymbolKind,
  SymbolNode,
} from './types.js';
