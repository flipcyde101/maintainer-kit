#!/usr/bin/env node
// Shared CLI for the GitHub Work toolkit. Dependency-free, Node 24 ESM.
// Loads catalog.json, then imports only the one requested tools/<slug>.mjs.
// Reads one explicit local JSON file. Never runs commands or touches the network.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const OUTPUT_SCHEMA = 'github-work-toolkit-cli/1';
export const MAX_INPUT_BYTES = 1024 * 1024;
const EXPECTED_TOOLS = 1;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HERE = path.dirname(fileURLToPath(import.meta.url));

export const USAGE = [
  'Usage:',
  '  node cli.mjs <slug> --input FILE --json',
  '  node cli.mjs --list',
  '  node cli.mjs --help',
  '',
  'Options:',
  '  --input FILE   Saved JSON input (regular file, at most 1 MiB, no symlinks).',
  '  --json         Required for tool runs; output is versioned JSON.',
  '  --list         Print the tool ids from catalog.json, one per line.',
  '  --help, -h     Show this help.',
  '',
  'Exit codes: 0 output written, 2 usage or input error, 3 tool not available,',
  '1 internal error. Negative or unknown findings are normal output (exit 0).',
  ''
].join('\n');

class UsageError extends Error {}
class UnavailableError extends Error {}

function parseArgs(argv) {
  const out = { help: false, list: false, json: false, input: undefined, slug: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (typeof a !== 'string') throw new UsageError('arguments must be strings');
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--list') out.list = true;
    else if (a === '--json') {
      if (out.json) throw new UsageError('--json given twice');
      out.json = true;
    } else if (a === '--input' || a.startsWith('--input=')) {
      if (out.input !== undefined) throw new UsageError('--input given twice');
      let v;
      if (a === '--input') {
        v = argv[++i];
        if (v === undefined) throw new UsageError('--input needs a file path');
      } else v = a.slice('--input='.length);
      if (v === '' || v.startsWith('--')) throw new UsageError('--input needs a file path');
      out.input = v;
    } else if (a.startsWith('-')) {
      throw new UsageError(`unknown option: ${a}`);
    } else {
      if (out.slug !== undefined) throw new UsageError('only one tool slug is allowed');
      out.slug = a;
    }
  }
  return out;
}

function loadCatalog(catalogPath, expectedCount) {
  let text;
  try {
    text = fs.readFileSync(catalogPath, 'utf8');
  } catch (e) {
    throw new Error(`cannot read catalog.json: ${e.code || e.message}`);
  }
  let data;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    throw new Error('catalog.json is not valid JSON');
  }
  if (!Array.isArray(data) || data.length !== expectedCount) {
    throw new Error(`catalog.json must be an array of ${expectedCount} objects`);
  }
  const ids = new Set();
  const ranks = new Set();
  for (const entry of data) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('catalog.json entries must be objects');
    }
    for (const k of ['bottleneck', 'overlap', 'contract']) {
      if (typeof entry[k] !== 'string') throw new Error(`catalog entry missing string ${k}`);
    }
    if (typeof entry.id !== 'string' || !SLUG_RE.test(entry.id)) {
      throw new Error('catalog entry has an invalid id');
    }
    if (!Number.isInteger(entry.rank)) throw new Error(`catalog entry ${entry.id} has an invalid rank`);
    if (ids.has(entry.id)) throw new Error(`catalog has a duplicate id: ${entry.id}`);
    if (ranks.has(entry.rank)) throw new Error(`catalog has a duplicate rank: ${entry.rank}`);
    ids.add(entry.id);
    ranks.add(entry.rank);
  }
  return data.map((e) => e.id);
}

function readBoundedJson(file) {
  const resolved = path.resolve(file);
  let st;
  try {
    st = fs.lstatSync(resolved);
  } catch (e) {
    throw new UsageError(`cannot read input file: ${e.code || 'error'}`);
  }
  if (st.isSymbolicLink()) throw new UsageError('input must not be a symlink or reparse point');
  if (!st.isFile()) throw new UsageError('input must be a regular file');
  if (st.size > MAX_INPUT_BYTES) throw new UsageError(`input exceeds ${MAX_INPUT_BYTES} bytes`);
  let buf;
  let fd;
  try {
    fd = fs.openSync(resolved, 'r');
    const fst = fs.fstatSync(fd);
    if (!fst.isFile()) throw new UsageError('input must be a regular file');
    buf = Buffer.alloc(MAX_INPUT_BYTES + 1);
    let n = 0;
    for (;;) {
      const r = fs.readSync(fd, buf, n, buf.length - n, null);
      if (r === 0) break;
      n += r;
      if (n > MAX_INPUT_BYTES) throw new UsageError(`input exceeds ${MAX_INPUT_BYTES} bytes`);
    }
    buf = buf.subarray(0, n);
  } catch (e) {
    if (e instanceof UsageError) throw e;
    throw new UsageError(`cannot read input file: ${e.code || 'error'}`);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  let text = buf.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  try {
    return JSON.parse(text);
  } catch {
    throw new UsageError('input is not valid JSON');
  }
}

async function loadAnalyze(toolsDir, slug) {
  const file = path.join(toolsDir, `${slug}.mjs`);
  let st;
  try {
    st = fs.lstatSync(file);
  } catch {
    throw new UnavailableError(`tool not available: tools/${slug}.mjs does not exist`);
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new UnavailableError(`tool not available: tools/${slug}.mjs is not a regular file`);
  }
  let mod;
  try {
    mod = await import(pathToFileURL(file).href);
  } catch (e) {
    throw new UnavailableError(`tool failed to load: ${slug} (${e && e.name ? e.name : 'error'})`);
  }
  if (typeof mod.analyze !== 'function') {
    throw new UnavailableError(`tool ${slug} does not export analyze(input)`);
  }
  return mod.analyze;
}

/**
 * Run the CLI. Returns { code, stdout, stderr } and never touches process state.
 * opts (for tests): catalogPath, toolsDir, expectedCount.
 */
export async function run(argv, opts = {}) {
  const catalogPath = opts.catalogPath ?? path.join(HERE, 'catalog.json');
  const toolsDir = opts.toolsDir ?? path.join(HERE, 'tools');
  const expectedCount = opts.expectedCount ?? EXPECTED_TOOLS;
  try {
    const args = parseArgs(argv);
    if (args.help) {
      if (args.list || args.slug !== undefined || args.input !== undefined) {
        throw new UsageError('--help cannot be combined with other arguments');
      }
      return { code: 0, stdout: USAGE, stderr: '' };
    }
    if (args.list) {
      if (args.slug !== undefined || args.input !== undefined || args.json) {
        throw new UsageError('--list cannot be combined with other arguments');
      }
      const ids = loadCatalog(catalogPath, expectedCount);
      return { code: 0, stdout: ids.join('\n') + '\n', stderr: '' };
    }
    if (args.slug === undefined) throw new UsageError('missing tool slug');
    if (args.input === undefined) throw new UsageError('missing --input FILE');
    if (!args.json) throw new UsageError('missing --json');
    const ids = loadCatalog(catalogPath, expectedCount);
    if (!SLUG_RE.test(args.slug) || !ids.includes(args.slug)) {
      throw new UsageError(`unknown tool: ${String(args.slug).slice(0, 80)} (see --list)`);
    }
    const input = readBoundedJson(args.input);
    const analyze = await loadAnalyze(toolsDir, args.slug);
    let result;
    try {
      result = analyze(input);
      if (result && typeof result.then === 'function') result = await result;
    } catch (e) {
      if (e instanceof TypeError) throw new UsageError(`invalid input for ${args.slug}: ${e.message}`);
      throw e;
    }
    if (result === null || typeof result !== 'object' || Array.isArray(result) || typeof result.summary !== 'string') {
      throw new Error(`tool ${args.slug} returned a result without a string summary`);
    }
    const body = { schema: OUTPUT_SCHEMA, tool: args.slug, result };
    return { code: 0, stdout: JSON.stringify(body, null, 2) + '\n', stderr: '' };
  } catch (e) {
    if (e instanceof UsageError) {
      return { code: 2, stdout: '', stderr: `error: ${e.message}\n\n${USAGE}` };
    }
    if (e instanceof UnavailableError) {
      return { code: 3, stdout: '', stderr: `error: ${e.message}\n` };
    }
    return { code: 1, stdout: '', stderr: `internal error: ${e && e.message ? e.message : 'unknown'}\n` };
  }
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const r = await run(process.argv.slice(2));
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  process.exitCode = r.code;
}
