#!/usr/bin/env node
// Single entry point: `maintainer-kit <tool> [args...]` runs the matching package's own CLI.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// entry: path inside packages/<tool>; sub: the tool's CLI expects its own name as the first argument;
// python: run with Python 3 instead of Node; build: run "npm run build" first.
const tools = {
  "conflictkit": {"entry":"bin/conflictkit.js","about":"Non-destructive git merge conflict context packer and resolution verifier for AI agents and developers"},
  "siftqueue": {"entry":"bin/siftqueue.js","about":"Local SQLite-backed batch queue for triaging, cloning, and tracking GitHub issue fixes"},
  "forksync": {"entry":"bin/forksync.js","about":"Zero-dependency GitHub fork auditor, safe upstream sync runner, and merged local branch pruner"},
  "oss-radar": {"entry":"bin/oss-radar.js","about":"Strictly read-only GitHub PR and issue triage digest and github-work-register.md preview generator"},
  "handoffpack": {"entry":"bin/handoffpack.js","about":"Generate structured Git repo handoff prompts and verify post-handoff state across Codex, Antigravity, and Claude"},
  "reprokit": {"entry":"bin/reprokit.js","about":"Zero-dependency GitHub issue reproduction scaffolder and before/after fix proof recorder"},
  "patchretire": {"entry":"bin/patchretire.js","about":"Assess whether an exact upstream revision covers a local patch"},
  "merge-credit-proof": {"entry":"cli.mjs","sub":true,"about":"Check recorded merge disposition and author or co-author credit on a replacement PR"},
  "release-membership": {"entry":"cli.mjs","sub":true,"about":"Check exact commit ancestry or explicit backport evidence against a release tag"},
  "review-origin-note": {"entry":"cli.mjs","sub":true,"about":"Report account role and explicit authorship signals separately for supplied review comments"},
  "review-link-repair": {"entry":"cli.mjs","sub":true,"about":"Find exact bounded excerpt locations and preserve source anchor; report duplicates as ambiguous"},
  "review-finding-merge": {"entry":"cli.mjs","sub":true,"about":"Merge exact normalized behavior keys on one revision and preserve all attributed evidence and dissent"},
  "review-coverage-map": {"entry":"cli.mjs","sub":true,"about":"List scoped behavioral coverage and missing evidence without inferring coverage from extra reviewers"},
};

function usage() {
  const width = Math.max(...Object.keys(tools).map((name) => name.length));
  console.log('Usage: maintainer-kit <tool> [args...]\n       maintainer-kit <tool> --help\n\nTools:');
  for (const [name, tool] of Object.entries(tools)) console.log(`  ${name.padEnd(width)}  ${tool.about}`);
}

const [name, ...args] = process.argv.slice(2);
if (!name || name === '--help' || name === '-h' || name === '--list') {
  usage();
  process.exit(name ? 0 : 1);
}

const tool = tools[name];
if (!tool) {
  console.error(`Unknown tool: ${name}\n`);
  usage();
  process.exit(1);
}

const packageDir = join(root, 'packages', name);
const entry = join(packageDir, tool.entry);
if (!existsSync(entry)) {
  console.error(tool.build
    ? `${name} is not built yet. Run "npm run build" in ${root} first.`
    : `Missing entry point: ${entry}`);
  process.exit(1);
}

const command = tool.python ? (process.platform === 'win32' ? 'python' : 'python3') : process.execPath;
// A bare --help goes to the CLI without the tool name, because those CLIs print usage only at the top level.
const helpOnly = args.length === 1 && (args[0] === '--help' || args[0] === '-h');
const result = spawnSync(command, [entry, ...(tool.sub && !helpOnly ? [name] : []), ...args], {
  cwd: process.cwd(),
  stdio: 'inherit',
});
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
