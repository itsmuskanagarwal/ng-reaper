# What to do with the report

You ran `npx ng-reaper` and got 200 findings. Now what?

## 1. Sanity-check a sample first

Pick ~10 findings across tiers and run `ng-reaper explain <symbol>` on each. You're verifying the tool understood *your* app's entry points and dynamic patterns before you trust it at scale. If several explanations look wrong, stop and read the [false-positive guide](false-positive-guide.md) — you probably need an `entryPoints` entry for a plugin system or an unusual bootstrap.

## 2. Delete the SAFE tier

```bash
git switch -c chore/reap-dead-code
git commit -am "checkpoint"
npx ng-reaper --fix
npm test
```

Re-run `--fix` until it finds nothing new: code that was only used by deleted code becomes SAFE on the next pass (dead clusters unwind layer by layer). Review the diff like any other PR — the typecheck gate catches compile breakage, your tests catch the rest.

## 3. Triage LIKELY by reason

The reason string tells you the review path:

- *only referenced by other dead code* → will become SAFE as you delete; usually safe to include in the same PR after a look.
- *referenced only from test files* → delete the tests too, or promote to real usage.
- *providedIn: 'root'* → grep for injection tokens and `Injector.get` before deleting.
- *public entry point* → check downstream consumers before touching.

## 4. Investigate SUSPECT last

Each SUSPECT finding names the exact string and location that triggered it (`selector "app-banner" appears in a string at src/app/registry.ts:12`). Follow it: either it's real dynamic usage (add an `entryPoints` entry so future runs classify it alive) or it's a stale string (delete both).

## 5. Lock it in

```bash
npx ng-reaper --ci --update-baseline
git add .ngreaper-baseline.json
```

Add `npx ng-reaper --ci` to your pipeline ([guide](adopting-in-ci.md)) and the cleanup never regresses.
