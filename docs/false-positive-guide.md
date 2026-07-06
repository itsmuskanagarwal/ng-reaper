# Why is X flagged? (false-positive guide)

Start with the tool itself — it can almost always answer this:

```bash
npx ng-reaper explain YourSymbol
```

`explain` prints either the reachability trace (why something is ALIVE) or exactly which checks found nothing (why it's DEAD), plus the classification reasons.

## Common cases and what to do

**"It's created dynamically (ViewContainerRef.createComponent, component registries)."**
If the class name or selector appears in a string near the creation site, ng-reaper already demotes it to `SUSPECT`, never `SAFE`. If your registry is indirect enough that even that misses, declare the registry as an entry point:

```json
{ "entryPoints": ["src/app/registry.ts#DYNAMIC_COMPONENTS"] }
```

**"It's a `providedIn: 'root'` service used via an injection token / Injector.get."**
Reported `LIKELY`, not `SAFE` — this is by design; review before deleting.

**"It's only used in tests."**
Reported `LIKELY` with the reason "referenced only from test files". If you consider tests real usage, set `treatTestsAsUsage: true`.

**"It's part of my library's public API."**
Symbols exported through `public-api.ts`/`index.ts` of a library project are entry points and should not be flagged at all. If yours is, your public entry file probably isn't where ng-reaper looks — check that `projectType` is `library` in `angular.json` and the entry file sits at the source root, or file a bug with your layout.

**"It's referenced in a file you're ignoring."**
Files matched by `ignore` are treated as *alive*, and everything they reference is kept — so this shouldn't happen. If it does, that's a bug; report it.

**"The template that uses it failed to parse."**
ng-reaper warns (`template of X has parse errors; analyzing best-effort`) and continues. Check the warnings with `--verbose`.

**"It's used by a script/tool outside the app graph (Storybook stories, migration scripts)."**
Add those roots: `{ "entryPoints": ["**/*.stories.ts", "tools/**"] }`.

## Still looks wrong?

Then it's the most valuable bug you can file for this project. Use the [false-positive template](../.github/ISSUE_TEMPLATE/false_positive.yml) and include a minimal repro (ideally shaped like a `fixtures/<case>/` directory — component files + the usage ng-reaper missed). Confirmed false positives become permanent fixtures in the regression corpus, and reporters are invited to submit their case as the fixture PR (`good-first-fixture`).
