# AI usage in this project

This project was built with AI assistance (Claude). This document states what the AI did, what a human owns, and what that means for you as a user or contributor.

## What AI was used for

- Drafting the implementation from a written architecture spec: loader, graph builder, template analysis, classifier, reporters, fixer, CLI.
- Generating the fixture corpus and test suite skeletons.
- Drafting documentation (this file included).
- Research assistance on under-documented APIs (`@angular/compiler`'s template AST shapes were additionally verified by running `parseTemplate` against the fixtures and inspecting real output, not trusted from model memory).

## What a human owns

- The architecture decisions and their trade-offs (registration-vs-usage, barrel transparency, tree-shakable consts, SUSPECT-wins) — documented in [ARCHITECTURE.md](ARCHITECTURE.md).
- The safety posture of `--fix` (SAFE-only, git guard, typecheck gate with auto-revert).
- Review of every rule that decides whether code is deleted.

## What this means in practice

- **Nothing here trusts an LLM at analysis time.** ng-reaper is deterministic static analysis; it runs fully offline, and its output is reproducible. AI was a development tool, not a runtime dependency.
- Every behavioral claim is enforced by tests: the fixture corpus pins exact findings per scenario, and e2e tests exercise the built CLI including `--fix` and `--ci`.
- If you find code that looks wrong, treat it as wrong: file an issue. False positives especially — they become permanent regression fixtures regardless of who (or what) wrote the original rule.
