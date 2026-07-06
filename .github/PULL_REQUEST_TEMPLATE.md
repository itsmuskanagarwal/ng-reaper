## What & why

<!-- Link the issue this addresses. Every behavior change should trace to an issue. -->

Closes #

## Checklist

- [ ] **Fixture added?** Behavior changes to the analyzer/classifier/fixer require a `fixtures/<case>/` with `expected.json` (or an update to an existing one). If not applicable, say why.
- [ ] **Benchmark impact?** For changes touching the graph builder, template pass, or loader: ran `node scripts/benchmark.mjs 2000` before/after and noted the numbers below. If not applicable, say why.
- [ ] `npm test`, `npm run lint`, `npm run typecheck` pass locally.
- [ ] Docs updated (README / ARCHITECTURE / guides) if behavior or flags changed.
- [ ] Conventional commit message(s).

## Benchmark numbers (if applicable)

| | before | after |
| --- | --- | --- |
| 2000-slice analysis | | |
