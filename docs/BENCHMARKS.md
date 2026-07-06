# Benchmarks

Reproduce with `node scripts/benchmark.mjs <featureCount>` (requires `npm run build` first). The script generates a synthetic Angular workspace — feature slices of one component (external template) + one injected service + one pipe each, ~15% intentionally dead — and times a full analysis through the built CLI.

## Measured (2026-07-06, Linux x64 container, Node 22.22, ng-reaper 1.0.0)

| Workspace | TS files | TS LOC | Analysis time | Findings |
| --- | ---: | ---: | ---: | --- |
| 500 slices | 1,501 | ~12.4k | 1.13 s | 216 dead (72 SAFE / 144 LIKELY) |
| 2,000 slices | 6,001 | ~49.7k | 1.45 s | 858 dead (286 / 572) |
| 8,000 slices | 24,001 | ~198.9k | 3.32 s | 3,429 dead (1,143 / 2,286) |

Observations:

- Scaling is roughly linear in file count; the dominant costs are `ts.createProgram` and checker-based identifier resolution.
- The SAFE/LIKELY split is itself a correctness check: each dead component's service and pipe are referenced *only by that dead component*, so they must come out `LIKELY` ("only referenced by other dead code") — and do.
- Numbers above are synthetic. Real codebases have heavier templates, more cross-file references, and deeper type graphs; expect real 500k-LOC monorepos to land in the tens of seconds, not milliseconds. If your run is dramatically slower, file an issue with the `--verbose` timings.

## Methodology notes

- Timings are the analyzer's own `durationMs` (excludes Node startup; process total is ~350 ms higher).
- Single run per size (variance across runs was <10% when spot-checked); this file favors honest ballparks over false precision.
- No caching layer exists yet; every run is cold. An incremental-program mode is the first planned performance work if real-world usage demands it.
