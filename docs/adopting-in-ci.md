# Adopting ng-reaper in CI

The baseline model (borrowed from ESLint) means you can gate *new* dead code today without cleaning up ten years of it first.

## Setup (once)

```bash
npx ng-reaper --ci --update-baseline
git add .ngreaper-baseline.json
git commit -m "chore: adopt ng-reaper baseline"
```

The baseline is a sorted list of tolerated symbol ids — plain JSON, reviewable in PRs, merge-conflict friendly.

## The gate

```yaml
# .github/workflows/dead-code.yml
name: dead-code
on: [pull_request]
jobs:
  ng-reaper:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npx ng-reaper --ci
```

Exit codes: `0` = no new dead code · `1` = new dead code (the log lists exactly which symbols, with file:line and reasons) · `2` = configuration/internal error. Only `1` should ever be "fix your PR"; treat `2` as a pipeline bug.

## Ratcheting down

When someone deletes dead code, `--ci` reports how many baseline entries are no longer dead and suggests `--update-baseline`. Re-running it shrinks the baseline — the metric only moves one way. Some teams re-baseline weekly via a scheduled job that opens a PR; the diff of `.ngreaper-baseline.json` doubles as a cleanup changelog.

## Tips

- Run the gate on PRs, not pushes to main — the failure message is actionable for the PR author.
- Keep `--report json --output dead-code.json` as an artifact step if you want dashboards; the JSON schema is the tool's public `AnalysisResult` type.
- In monorepos, one baseline per workspace root is simplest; per-project gating works with `--project <name> --baseline .ngreaper-<name>.json`.
