import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fetchPrReadOnly, fetchIssueReadOnly, buildDigest } from './github-readonly.js';
import { formatMarkdownDigest } from './register-diff.js';

export const VERSION = '0.1.0';

const HELP = `oss-radar v${VERSION}
Strictly read-only GitHub PR and issue triage digest generator.

Usage:
  oss-radar [options]

Options:
  --config <path>       Path to oss-radar.config.json
  --fixture <path>      Load offline JSON fixture instead of calling gh CLI
  --format <type>       Output format: markdown (default) or json
  --out <file>          Write digest preview to file instead of stdout
  --timestamp <iso>     Explicit deterministic ISO-8601 timestamp
  -v, --version         Show version
  -h, --help            Show help
`;

function requireValue(argv, index, flag) {
  const value = argv[index];
  if (!value || value.startsWith('-')) throw new Error('Missing value for ' + flag + '.');
  return value;
}

export function parseArgs(argv) {
  const opts = {
    configPath: 'oss-radar.config.example.json',
    fixturePath: null,
    format: 'markdown',
    outPath: null,
    timestamp: null,
    help: false,
    version: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '-v' || arg === '--version') opts.version = true;
    else if (arg === '--config') { opts.configPath = requireValue(argv, ++i, arg); }
    else if (arg === '--fixture') { opts.fixturePath = requireValue(argv, ++i, arg); }
    else if (arg === '--format') {
      opts.format = argv[++i];
      if (!['markdown', 'json'].includes(opts.format)) throw new Error('Invalid --format value.');
    } else if (arg === '--out') { opts.outPath = requireValue(argv, ++i, arg); }
    else if (arg === '--timestamp') { opts.timestamp = requireValue(argv, ++i, arg); }
    else throw new Error('Unknown argument. Use --help.');
  }
  return opts;
}

export function runCli(argv, io = { stdout: process.stdout, stderr: process.stderr }) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    io.stderr.write(`oss-radar error: ${err.message}\n`);
    return 2;
  }

  if (opts.help) { io.stdout.write(HELP); return 0; }
  if (opts.version) { io.stdout.write(`${VERSION}\n`); return 0; }

  let prs = [];
  let issues = [];

  try {
    if (opts.fixturePath) {
      const fixture = JSON.parse(readFileSync(resolve(opts.fixturePath), 'utf8'));
      if (!fixture || typeof fixture !== 'object' ||
          (!Array.isArray(fixture.prs) && !Array.isArray(fixture.issues)) ||
          (Object.hasOwn(fixture, 'prs') && !Array.isArray(fixture.prs)) ||
          (Object.hasOwn(fixture, 'issues') && !Array.isArray(fixture.issues))) {
        throw new Error('Fixture must contain a prs or issues array.');
      }
      prs = fixture.prs ?? [];
      issues = fixture.issues ?? [];
      if ([...prs, ...issues].some((item) => !item || typeof item.repo !== 'string' || !Number.isSafeInteger(item.number) || item.number < 1)) {
        throw new Error('Fixture entries require a repository and positive item number.');
      }
    } else {
      const cfg = JSON.parse(readFileSync(resolve(opts.configPath), 'utf8'));
      for (const item of cfg.watchedPrs || []) {
        prs.push(fetchPrReadOnly(item.repo, item.number));
      }
      for (const group of cfg.watchedIssues || []) {
        for (const num of group.numbers || []) {
          issues.push(fetchIssueReadOnly(group.repo, num));
        }
      }
    }
  } catch {
    io.stderr.write(opts.fixturePath
      ? 'oss-radar error: could not load a valid offline fixture.\n'
      : 'oss-radar error: could not load the watchlist or query GitHub.\n');
    return 2;
  }

  const digest = buildDigest({ prs, issues, timestamp: opts.timestamp });
  const rendered = opts.format === 'json'
    ? `${JSON.stringify(digest, null, 2)}\n`
    : formatMarkdownDigest(digest);

  if (opts.outPath) {
    writeFileSync(resolve(opts.outPath), rendered, 'utf8');
    io.stdout.write(`Wrote read-only OSS digest to ${resolve(opts.outPath)}\n`);
  } else {
    io.stdout.write(rendered);
  }
  return 0;
}
