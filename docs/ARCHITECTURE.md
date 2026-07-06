# Architecture

ng-reaper answers one question: **which declarations in this Angular workspace can provably never execute?** Everything is organized around a symbol graph and a reachability pass over it.

```
angular.json / project.json / tsconfig.json
        │
        ▼
┌──────────────┐   ts.createProgram per project
│    loader/   │──────────────────────────────────┐
└──────────────┘                                  ▼
┌──────────────┐  pass 1: declarations → nodes   ┌─────────────────────┐
│    graph/    │  pass 2: references  → edges    │     SymbolGraph     │
└──────────────┘                                 │  nodes: declarations │
┌──────────────┐  selectors, pipes, control flow │  edges: references   │
│   template/  │────────────────────────────────▶│  + module nodes      │
└──────────────┘                                 └─────────┬───────────┘
┌──────────────┐  entry markers: main.ts, routes,          │ BFS
│ entry-points │  public APIs, config entries              ▼
└──────────────┘                                 reached / unreached
┌──────────────┐  deterministic rules                      │
│    rules/    │  SAFE · LIKELY · SUSPECT                  ▼
└──────────────┘                                 ┌─────────────────────┐
┌──────────────┐                                 │      findings       │
│   report/    │  terminal · json · md · html ◀──┤  + explain traces   │
│    fix/      │  batched deletes + revert    ◀──┘
└──────────────┘
```

## The graph model

**Nodes** are top-level declarations: classes (tagged by decorator: component / directive / pipe / injectable / ngmodule), functions, top-level variables (tagged as NgRx artifacts when initialized by `createAction`/`createSelector`/`createEffect`/`createReducer`/`createFeature`), interfaces, type aliases, enums. Node ids are stable, workspace-relative `path#Name` strings — they double as baseline entries and `explain` handles.

Every file also gets a synthetic **module node** representing its top-level (side-effect) code. When a symbol is reached, its module node is reached too: importing a symbol executes its module.

**Edges** are directed "uses" relations with a reason attached:

| Reason | Produced by |
| --- | --- |
| `ts-reference` | identifier resolution through the TypeScript checker (aliases followed through imports/barrels) |
| `template-selector` | `@angular/compiler` template AST: element/attribute selector matched via `SelectorMatcher` |
| `template-pipe` | `BindingPipe` expressions in bound text/attributes/events and `@if`/`@for`/`@switch` expressions |
| `lazy-route-import` | `import('./x').then(m => m.X)` — resolved through the module resolver; unknown property access degrades to "keep every export" (conservative) |
| `module-toplevel` | symbol → its module node |

### Semantic decisions that make this Angular-aware

These are the choices that separate ng-reaper from a generic reference counter — each one is a deliberate trade-off:

1. **Registration is not usage.** Identifiers inside `declarations:`/`exports:` of `@NgModule`, and component/directive/pipe entries in standalone `imports:`, do **not** create usage edges. Otherwise every declared component in an NgModule app is "referenced" and nothing is ever dead — exactly why generic tools are useless on enterprise Angular. These mentions are recorded separately (`metadataRefs`) so `--fix` can clean the arrays up when it deletes a symbol. Module-to-module `imports` edges are kept: composition is real usage.

2. **Barrels are transparent.** `export { A } from './a'` creates no usage edge. If re-exports counted, one `index.ts` barrel would keep an entire directory alive. Actual importers resolve through the alias to the original declaration, so usage still lands on `A` itself. Exception: re-exports from a *library public entry* (`public-api.ts`) mark symbols as public API.

3. **Public API = entry points.** Symbols exported through a library's public entry are reachability roots — alive by definition (external consumers exist), and their internal dependencies stay alive transitively.

4. **Top-level consts are tree-shakable.** References inside a const's initializer are attributed to the const, not the module. This assumes initializers are pure (the same assumption bundlers make) and is what makes unused NgRx artifacts detectable at all — every `createAction` call is a top-level const in an otherwise-alive file.

5. **Imports are not usage.** An unused `import { A }` statement creates no edge; usage must appear in the file body. Matches knip semantics.

6. **Tests don't keep code alive** (by default). Reference edges from `*.spec.ts` are tracked but excluded from reachability; symbols referenced only by tests are reported `LIKELY` with an explicit reason. `treatTestsAsUsage: true` flips this.

## Entry points

Reachability roots, in order of discovery: application `main.ts` (from `angular.json` build options — both `main` and the v17+ `browser` key), library public-API symbols, user-configured `entryPoints` (file globs or `path#Symbol`), and every file matched by `ignore` globs (ignored = assumed alive; conservative). If no entry point can be found, the run fails with a self-diagnosing error rather than reporting the whole workspace as dead.

## Confidence classification

Deterministic rules, evaluated per unreached node (see `rules/classifier.ts`):

- `SAFE` — zero non-test incoming edges, not public API, not `providedIn: 'root'`, and **no dynamic-pattern match**.
- `LIKELY` — referenced only by other dead code (dead clusters), or only by tests, or public API (defense in depth), or root-provided injectable.
- `SUSPECT` — its name or selector appears in a string literal outside its own file. Names in *test* strings are excluded (describe titles are noise); selectors in test strings count (TestBed templates are real signals). Dynamic-creation API usage (`createComponent`, `ViewContainerRef`, …) is indexed per file to enrich reasons.

SUSPECT always wins over SAFE: string-accessible code is never auto-deleted. The design principle throughout: **prefer missing dead code to false-positively deleting live code.**

## The fixer

`--fix` ships one design generation *behind* the analyzer on purpose (accuracy gets validated in the wild first). Its safety stack: SAFE-only → clean-git-tree guard → batched deletion via ts-morph → metadata array cleanup → full re-typecheck per batch comparing diagnostic *counts* (pre-existing errors, e.g. uninstalled deps, are tolerated; any increase reverts the batch from in-memory snapshots).

## Performance

One `ts.Program` per project, one shared graph; declaration registration is a single statement-level walk and reference resolution touches the checker only for identifiers that survive cheap syntactic filters. String indexing is capped to identifier/selector-shaped literals. Measured throughput is ~24k files / 200k TS LOC in ~3.3 s (see [BENCHMARKS.md](BENCHMARKS.md)); memory stays flat because template ASTs are discarded per component.

The two passes (declare-all, then resolve-all) exist so cross-project edges work in monorepos: every node must exist before any edge is drawn.

## Testing strategy

The fixture corpus (`fixtures/<case>/` + `expected.json`) is the product spec: each fixture is a miniature workspace with exact expected findings. Unit tests cover config, baselines, reporters, template collection, and explain; e2e tests run the **built** CLI including the full `--ci` adopt/pass/regress cycle; fixer tests run against git-initialized temp copies and assert live code survives byte-for-byte. Every confirmed false positive from the wild becomes a fixture before it is fixed — bug reports turn into a permanent regression corpus.
