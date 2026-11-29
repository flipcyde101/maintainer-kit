# maintainer-kit

Local CLI tools for open-source contributors and maintainers: merge conflicts, fork sync, handoffs, repro evidence, merge credit and review findings. 13 tools behind one command; everything runs locally on Node 24.

```bash
git clone https://github.com/flipcyde101/maintainer-kit.git
cd maintainer-kit
npm install
node bin/maintainer-kit.mjs --list
```

Run any tool as `node bin/maintainer-kit.mjs <tool> [args]`, or `npm link` once to get a global `maintainer-kit` command. Each tool also supports `--help`.

## Tools

| Tool | What it does | Try it |
|---|---|---|
| **conflictkit** | Non-destructive git merge conflict context packer and resolution verifier for AI agents and developers | `maintainer-kit conflictkit --help` |
| **siftqueue** | Local SQLite-backed batch queue for triaging, cloning, and tracking GitHub issue fixes | `maintainer-kit siftqueue --help` |
| **forksync** | Zero-dependency GitHub fork auditor, safe upstream sync runner, and merged local branch pruner | `maintainer-kit forksync --help` |
| **oss-radar** | Strictly read-only GitHub PR and issue triage digest and github-work-register.md preview generator | `maintainer-kit oss-radar --help` |
| **handoffpack** | Generate structured Git repo handoff prompts and verify post-handoff state across Codex, Antigravity, and Claude | `maintainer-kit handoffpack --help` |
| **reprokit** | Zero-dependency GitHub issue reproduction scaffolder and before/after fix proof recorder | `maintainer-kit reprokit --help` |
| **patchretire** | Assess whether an exact upstream revision covers a local patch | `maintainer-kit patchretire --input packages/patchretire/fixtures/demo.json` |
| **merge-credit-proof** | Check recorded merge disposition and author or co-author credit on a replacement PR | `maintainer-kit merge-credit-proof --input packages/merge-credit-proof/examples/merge-credit-proof.json --json` |
| **release-membership** | Check exact commit ancestry or explicit backport evidence against a release tag | `maintainer-kit release-membership --input packages/release-membership/examples/release-membership.json --json` |
| **review-origin-note** | Report account role and explicit authorship signals separately for supplied review comments | `maintainer-kit review-origin-note --input packages/review-origin-note/examples/review-origin-note.json --json` |
| **review-link-repair** | Find exact bounded excerpt locations and preserve source anchor; report duplicates as ambiguous | `maintainer-kit review-link-repair --input packages/review-link-repair/examples/review-link-repair.json --json` |
| **review-finding-merge** | Merge exact normalized behavior keys on one revision and preserve all attributed evidence and dissent | `maintainer-kit review-finding-merge --input packages/review-finding-merge/examples/review-finding-merge.json --json` |
| **review-coverage-map** | List scoped behavioral coverage and missing evidence without inferring coverage from extra reviewers | `maintainer-kit review-coverage-map --input packages/review-coverage-map/examples/review-coverage-map.json --json` |

Every command in the "Try it" column was run from the repository root before publishing. Fixture-based tools read a JSON file and usually exit `0` pass, `1` fail, `2` unknown or inconclusive, and `3` or higher for invalid input or internal errors, so they drop into CI.

## Related tools

These have their own repositories:

- [prpulse](https://github.com/flipcyde101/prpulse): Sync and classify the PRs you authored, find the ones needing action, and prepare a brief
- [prguard](https://github.com/flipcyde101/prguard): Pre-push guard for open-source PRs: inspect the exact reviewed diff and run known project checks

## Layout and tests

Each tool lives in `packages/<tool>` with its own README and tests. `npm test` runs all of them (104 tests). CI runs the build and tests on Ubuntu and Windows.

The tools were developed in separate repositories, which keep their full history. `SOURCES.json` lists the exact commit each package was imported from.

## License

MIT
