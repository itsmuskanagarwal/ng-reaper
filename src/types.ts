/**
 * Shared domain model for ng-reaper.
 *
 * The analyzer builds a {@link SymbolGraph} of every top-level declaration in an
 * Angular workspace, connects them with reference edges (TypeScript references,
 * template usage, DI, NgRx), marks entry points, and runs a reachability pass.
 * Unreached nodes are classified into confidence tiers.
 */

/** What kind of declaration a graph node represents. */
export type SymbolKind =
  | 'component'
  | 'directive'
  | 'pipe'
  | 'injectable'
  | 'ngmodule'
  | 'class'
  | 'function'
  | 'variable'
  | 'interface'
  | 'type-alias'
  | 'enum'
  | 'ngrx-action'
  | 'ngrx-selector'
  | 'ngrx-effect'
  | 'ngrx-reducer'
  /** Synthetic node representing a module's top-level (side-effect) code. */
  | 'module';

/** Confidence tier for a dead-code finding. */
export type Confidence = 'SAFE' | 'LIKELY' | 'SUSPECT';

/** Why an edge exists between two nodes. */
export type EdgeReason =
  | 'ts-reference'
  | 'template-selector'
  | 'template-pipe'
  | 'ngmodule-metadata'
  | 'component-imports'
  | 'lazy-route-import'
  | 'ngrx-usage'
  | 'module-toplevel';

/** Angular decorator metadata extracted from a declaration. */
export interface AngularMeta {
  decorator: 'Component' | 'Directive' | 'Pipe' | 'Injectable' | 'NgModule';
  selector?: string;
  pipeName?: string;
  standalone?: boolean;
  providedIn?: string;
  templateUrl?: string;
  /** Inline template source, when present. */
  template?: string;
}

/** A node in the symbol graph. */
export interface SymbolNode {
  /** Stable id: `<workspace-relative-path>#<name>` (or `#<module>` for module nodes). */
  id: string;
  name: string;
  kind: SymbolKind;
  /** Workspace-relative file path (POSIX separators). */
  filePath: string;
  /** 1-based start line of the declaration. */
  line: number;
  /** 1-based end line of the declaration. */
  endLine: number;
  /** Size of the declaration text in bytes. */
  bytes: number;
  /** True when the declaration has an `export` modifier. */
  exported: boolean;
  /** True when re-exported from a public entry point (public-api.ts / index.ts of a library). */
  publicApi: boolean;
  /** True when the declaration lives in a test file (*.spec.ts / *.test.ts). */
  inTestFile: boolean;
  angular?: AngularMeta;
}

/** A directed reference edge: `from` uses `to`. */
export interface SymbolEdge {
  from: string;
  to: string;
  reason: EdgeReason;
  /** Workspace-relative location of the reference, `path:line`. */
  at?: string;
}

/** A single dead-code finding in the final report. */
export interface Finding {
  symbol: SymbolNode;
  confidence: Confidence;
  /** Human-readable reasons behind the classification. */
  reasons: string[];
  /** Estimated lines of code removed if deleted. */
  loc: number;
  /** Estimated bytes removed if deleted. */
  bytes: number;
}

/** Totals shown at the top of every report. */
export interface AnalysisTotals {
  filesScanned: number;
  symbolsScanned: number;
  deadSymbols: number;
  safe: number;
  likely: number;
  suspect: number;
  estimatedLoc: number;
  estimatedKb: number;
  durationMs: number;
}

/** Full analyzer output. */
export interface AnalysisResult {
  toolVersion: string;
  analyzedAt: string;
  workspaceRoot: string;
  projects: string[];
  totals: AnalysisTotals;
  findings: Finding[];
  /** Entry-point node ids used for the reachability pass. */
  entryPoints: string[];
}

/** Resolved ng-reaper configuration (defaults + .ngreaperrc + CLI flags). */
export interface ReaperConfig {
  /** Workspace root being analyzed. */
  root: string;
  /** Analyze only this project (Angular/Nx workspace project name). */
  project?: string;
  /** Glob patterns of files to ignore entirely. */
  ignore: string[];
  /**
   * Extra entry points. Either file globs (`src/plugins/**`) or symbol specs
   * (`src/app/lookup.ts#DynamicHost`). Everything reachable from these is kept.
   */
  entryPoints: string[];
  /** Treat references from *.spec.ts / *.test.ts files as real usage. Default false. */
  treatTestsAsUsage: boolean;
  /** Report format. */
  report: 'terminal' | 'json' | 'markdown' | 'html';
  /** Write report to this file instead of stdout. */
  output?: string;
  /** Baseline file path for --ci mode. */
  baselineFile: string;
}

export const CONFIG_DEFAULTS: Omit<ReaperConfig, 'root'> = {
  ignore: [],
  entryPoints: [],
  treatTestsAsUsage: false,
  report: 'terminal',
  baselineFile: '.ngreaper-baseline.json',
};

/** Baseline file format for --ci mode (mirrors ESLint's baseline concept). */
export interface Baseline {
  version: 1;
  createdAt: string;
  /** Known dead symbol ids that are tolerated. */
  symbols: string[];
}
