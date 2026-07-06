# Contributing

## The fixture funnel (start here)

The easiest and most valuable first PR is a **fixture**: a miniature Angular workspace under `fixtures/<case>/` plus an `expected.json` pinning exactly what ng-reaper must report. Look for issues labeled `good-first-fixture` — most come from false-positive reports whose authors are invited to contribute their own case.

Anatomy of a fixture:

```
fixtures/my-case/
├── angular.json          # or just tsconfig.json for bare workspaces
├── tsconfig.json
├── src/…                 # the smallest app that shows the behavior
└── expected.json         # { "findings": [{ "id", "confidence", "kind" }] }
```

The test runner (`test/fixtures.test.ts`) discovers fixtures automatically — add the directory and run `npm test`. Fixtures don't need `node_modules`; imports from `@angular/*` may be unresolved by design.

## Development

```bash
npm install
npm run build        # tsc → dist/
npm test             # fixture corpus + unit + e2e (e2e builds and runs the real CLI)
npm run lint
npm run format
node scripts/benchmark.mjs 2000
```

## Ground rules

- **Correctness over completeness.** A rule that might delete live code is wrong even if it finds more dead code. When in doubt, classify SUSPECT.
- Every analyzer/classifier/fixer change ships with a fixture. Every confirmed false positive becomes a fixture *before* it is fixed.
- For each new rule, state in the PR what Angular pattern would FOOL it (dynamic creation, selector strings, template refs) and whether the code handles it or classifies it SUSPECT.
- Conventional commits (`feat:`, `fix:`, `docs:`, `perf:`, `test:`, `chore:`).
- Angular-specific scope only: general-TypeScript analysis features belong in knip/ts-prune; the sharp Angular edge is the point of this tool.

## Releases

Tag `vX.Y.Z` on main → the release workflow lints, tests, builds, and publishes to npm with provenance. Semver applies from 1.0.0: report shape (`AnalysisResult`), baseline format, and exit codes are public API.
