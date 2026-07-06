# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/) and the project adheres to semver.

## [1.0.0] - 2026-07-06

Initial release.

### Added

- Analyzer: symbol graph over components, directives, pipes, injectables, NgModules, NgRx artifacts (`createAction`/`createSelector`/`createEffect`/`createReducer`/`createFeature`), and plain TS declarations; reference edges via the TypeScript checker.
- Angular template analysis via `@angular/compiler`: element/attribute selector matching (including structural-directive shorthand), pipe usage in bound expressions and `@if`/`@for`/`@switch` control flow; inline and external templates.
- Angular-aware semantics: NgModule `declarations`/`exports` and standalone `imports` are registration, not usage; barrels are transparent; lazy routes (`loadComponent`/`loadChildren`) traced through dynamic imports.
- Entry points: application mains from `angular.json` (both `main` and `browser` builder keys), library public APIs, configurable extras; Angular CLI, Nx, and bare-tsconfig workspace discovery; `--project` selection.
- Confidence tiers SAFE / LIKELY / SUSPECT with deterministic, explainable rules; `ng-reaper explain <symbol>` reachability traces.
- Reporters: terminal (default), JSON, Markdown, self-contained HTML with filtering/sorting; totals with estimated LOC/KB savings; file:line on every row.
- `--fix`: SAFE-tier deletion via ts-morph with clean-git-tree guard, batched typecheck verification, automatic revert, and Angular metadata array cleanup; `--dry-run`.
- `--ci` with ESLint-style baseline file (`--update-baseline`, `--baseline`).
- Config file `.ngreaperrc` (`ignore`, `entryPoints`, `treatTestsAsUsage`, `report`, …) with strict validation.
- Fixture-driven test corpus, unit tests, CLI e2e tests; synthetic benchmark script and measured [BENCHMARKS](docs/BENCHMARKS.md).
- CI (lint/typecheck/test matrix across Node 20/22 × @angular/compiler 17/18/19), release workflow with npm provenance, nightly OSS-corpus drift detection.
