# ☠️ ng-reaper

> Find provably dead code in your Angular app — components, templates, services, pipes, NgRx — and delete the safe parts automatically.

```
  ng-reaper v1.0.0 — dead code report
  /work/enterprise-hr-app · projects: web

  4,812 symbols scanned in 1,204 files (2,381 ms)
  147 dead symbols — 61 SAFE · 74 LIKELY · 12 SUSPECT
  estimated savings: 9,412 LOC / ~312.4 KB of source

  TIER     SYMBOL                    KIND        LOC   LOCATION
  ─────────────────────────────────────────────────────────────────────────────
  SAFE     LegacyPayrollComponent    component   412   src/app/payroll/legacy-payroll.component.ts:12
  SAFE     OldExportService          injectable  238   src/app/shared/old-export.service.ts:9
  SAFE     currencyLegacy            pipe         41   src/app/shared/currency-legacy.pipe.ts:6
  LIKELY   AuditLogService           injectable  180   src/app/audit/audit-log.service.ts:11
  SUSPECT  BannerComponent           component    64   src/app/banners/banner.component.ts:14
  ...

  61 SAFE finding(s) can be deleted with: ng-reaper --fix  (commit first!)
  Why is something flagged? ng-reaper explain <symbol>
```

## Why another dead-code tool?

Generic TypeScript tools (knip, ts-prune) are great — for TypeScript. They do not parse Angular templates or understand DI and decorators, so they:

- **miss template-only usage** — they cannot follow `<app-widget>` in an HTML file to `WidgetComponent`, and flag live components as unused;
- **can't see Angular's registration-vs-usage distinction** — a component listed in `declarations: []` is *registered*, not *used*; generic tools count that reference and never flag it.

ng-reaper is the Angular-specific layer: it parses every template with `@angular/compiler`, follows selectors and pipe names back to their classes, traces lazy routes through `loadComponent`/`loadChildren`, understands `providedIn`, and knows NgRx factory calls. Run knip for your utils; run ng-reaper for your Angular graph.

Everything runs **fully offline** — no server, no telemetry, no code leaves your machine. It's a code-scanning tool; that's not negotiable.

## Run it on your app in 60 seconds

```bash
cd your-angular-workspace
npx ng-reaper
```

That's it. No config needed. If your workspace layout is unusual, ng-reaper tells you exactly what it couldn't find and which flag fixes it.

```bash
ng-reaper --report html --output report.html   # shareable report
ng-reaper --report json | jq '.totals'          # scriptable output
ng-reaper --project admin-app                   # one project of a monorepo
ng-reaper explain UserBadgeComponent            # WHY is this dead (or alive)?
```

## Confidence tiers

Every finding lands in one of three deterministic tiers — no scores, no ML, every classification is explainable via `ng-reaper explain`:

| Tier | Meaning | Auto-fixable |
| --- | --- | --- |
| `SAFE` | No references anywhere: not in TS, not in any template, not in routes, not in NgRx wiring, no dynamic-access pattern matches it. | ✅ `--fix` |
| `LIKELY` | Unreached, but something *could* still point at it: referenced only by other dead code, only by tests, exported from a library's public API, or `providedIn: 'root'`. | ❌ review first |
| `SUSPECT` | Unreached, but its name or selector appears in a string literal elsewhere (dynamic component creation, registry lookups, TestBed templates). | ❌ investigate |

## Deleting dead code: `--fix`

```bash
git commit -am "checkpoint"   # seriously — commit first
npx ng-reaper --fix
```

The fixer is deliberately paranoid, because the one unrecoverable failure mode of a tool like this is deleting live code:

1. Only `SAFE` findings are ever touched. `LIKELY`/`SUSPECT` are never auto-fixed.
2. It **refuses to run** on a dirty (or absent) git tree, so `git checkout .` can always undo it. Override with `--allow-dirty` at your own risk.
3. Deletions happen in batches; after each batch the project is re-typechecked and a batch that introduces **any** new error is automatically reverted.
4. Angular metadata is cleaned up too: deleting `DeadCardComponent` also removes it from `declarations: []` and its now-unused imports.
5. `--dry-run` prints the exact deletion plan without touching anything.

Code that was only used *by* deleted code becomes `SAFE` on the next run — re-run until clean.

## Adopting in CI

Legacy app with 400 findings? Don't fix them all before adopting — baseline them:

```bash
npx ng-reaper --ci --update-baseline   # tolerate today's dead code
git add .ngreaper-baseline.json
```

From then on, `npx ng-reaper --ci` exits `1` only when **new** dead code appears — like ESLint's baseline, it ratchets down instead of blocking adoption.

```yaml
# .github/workflows/dead-code.yml
- run: npx ng-reaper --ci
```

## Configuration (`.ngreaperrc`)

Optional. Plain JSON, unknown keys fail loudly:

```json
{
  "ignore": ["**/generated/**", "src/app/experiments/**"],
  "entryPoints": ["src/plugin-hosts/**", "src/app/registry.ts#DYNAMIC_COMPONENTS"],
  "treatTestsAsUsage": false,
  "report": "terminal"
}
```

- `ignore` — globs treated as *alive* (never reported, and everything they use is kept). Conservative by design.
- `entryPoints` — extra reachability roots: file globs or `path#Symbol` specs. Use for plugin systems and dynamically created components.
- `treatTestsAsUsage` — count spec-file references as real usage (default `false`; test-only symbols are reported `LIKELY`).

All options are also available as CLI flags (`--ignore`, `--entry`, …); flags win over the file.

## What gets analyzed

- Components, directives, pipes (template selector + pipe-name matching, including `*structural` shorthand and `@if`/`@for`/`@switch` control flow)
- Services / `@Injectable`s (DI via constructor params and `inject()`)
- NgModules, standalone components, lazy routes (`loadComponent` / `loadChildren`)
- NgRx artifacts: `createAction`, `createSelector`, `createEffect`, `createReducer`, `createFeature`
- Plain TS: functions, classes, interfaces, type aliases, enums, top-level consts

Workspace flavors: Angular CLI (`angular.json`), Nx (`project.json`), and bare `tsconfig.json` roots. Multi-project workspaces are analyzed whole (cross-project references included) or per-project via `--project`.

### Version support

| | Status |
| --- | --- |
| Angular 15–19 syntax (NgModule and standalone, old and new control flow) | ✅ tested via fixture corpus |
| Node.js | ≥ 20 |
| Dependencies of *your* app installed | not required — analysis is syntactic + project-graph based |

## Honest limitations

Static analysis cannot prove dynamic behavior. ng-reaper prefers **missing dead code over false-positively deleting live code**, so:

- Anything reachable via reflection/string registries that we can't see gets kept or flagged `SUSPECT`, never `SAFE`.
- `providedIn: 'root'` services with zero references are `LIKELY`, not `SAFE` (they can be injected by tokens we can't trace).
- Class *members* are out of scope for v1 (symbol-level analysis only).
- Template references we can't resolve are logged, and the affected component's edges are computed best-effort.

If ng-reaper flags something that is actually alive, that's the most important bug class for this tool: [file a false-positive report](.github/ISSUE_TEMPLATE/false_positive.yml) — confirmed FPs become permanent regression fixtures.

## Commands and flags

| Command | Purpose |
| --- | --- |
| `ng-reaper [dir]` | analyze and report |
| `ng-reaper explain <symbol> [dir]` | print the reachability trace for one symbol |
| `--report terminal\|json\|markdown\|html` | report format |
| `--output <file>` | write report to a file |
| `--project <name>` | single project in a multi-project workspace |
| `--entry <spec...>` / `--ignore <glob...>` | extra entry points / ignored files |
| `--fix` / `--dry-run` / `--allow-dirty` / `--fix-batch-size <n>` | fixer controls |
| `--ci` / `--update-baseline` / `--baseline <file>` | CI gate |
| `--treat-tests-as-usage` | spec references count as usage |
| `--verbose` | debug logging |

Exit codes: `0` ok · `1` new dead code in `--ci` mode · `2` usage or internal error.

## Development

```bash
npm install
npm run build      # tsc → dist/
npm test           # vitest: fixture corpus + unit + e2e (runs the built CLI)
npm run lint       # eslint
node scripts/benchmark.mjs 2000   # synthetic perf run
```

Docs: [ARCHITECTURE](docs/ARCHITECTURE.md) · [BENCHMARKS](docs/BENCHMARKS.md) · [False-positive guide](docs/false-positive-guide.md) · [What to do with the report](docs/what-to-do-with-the-report.md) · [Adopting in CI](docs/adopting-in-ci.md) · [AI usage](docs/AI-USAGE.md) · [CONTRIBUTING](CONTRIBUTING.md)

## Origin

At an enterprise HR SaaS we removed roughly half of a legacy Angular frontend's dead code with the method that became this tool: build the full symbol graph *including templates*, walk from the real entry points, and only trust deletions a compiler can verify. ng-reaper is that method, productized.

## License

MIT © Muskan Agarwal
