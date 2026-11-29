import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { InputError } from '../src/common.mjs';
import { analyze } from '../tools/review-link-repair.mjs';

const cliPath = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const examplePath = fileURLToPath(new URL('../examples/review-link-repair.json', import.meta.url));

test('acceptance: moved unique excerpt gets a new line and duplicate yields two candidates without auto-selection', () => {
  const fixture = JSON.parse(readFileSync(examplePath, 'utf8'));
  const result = analyze(fixture);

  assert.equal(result.counts.anchors, 2);
  assert.equal(result.counts.repaired, 1);
  assert.equal(result.counts.ambiguous, 1);

  const uniqueRepair = result.repairs[0];
  assert.equal(uniqueRepair.status, 'repaired');
  assert.equal(uniqueRepair.moved, true);
  assert.equal(uniqueRepair.sourceAnchor.oldLine, 2);
  assert.equal(uniqueRepair.newLine, 8);
  assert.equal(uniqueRepair.candidates.length, 1);
  assert.equal(uniqueRepair.candidates[0].line, 8);
  assert.equal(uniqueRepair.candidates[0].endLine, 10);

  const duplicateAnchor = result.repairs[1];
  assert.equal(duplicateAnchor.status, 'ambiguous');
  assert.equal(duplicateAnchor.moved, false);
  assert.equal(duplicateAnchor.newLine, null);
  assert.equal(duplicateAnchor.sourceAnchor.oldLine, 12);
  assert.deepEqual(
    duplicateAnchor.candidates.map(c => c.line),
    [13, 18]
  );
});

test('handles unchanged anchors, CRLF normalization, missing files, missing excerpts, and Windows paths', () => {
  const result = analyze({
    anchors: [
      { path: './src\\app.mjs', oldLine: 2, excerpt: 'const ok = true;' },
      { path: 'src/app.mjs', oldLine: 1, excerpt: 'const missing = true;' },
      { path: 'src/deleted.mjs', oldLine: 4, excerpt: 'export const x = 1;' },
      { path: 'src/app.mjs', oldLine: null, excerpt: '' },
    ],
    files: [
      {
        path: 'src/app.mjs',
        text: "import { x } from './x.mjs';\r\nconst ok = true;\r\nexport { ok };\r\n",
      },
    ],
  });

  assert.equal(result.counts.unchanged, 1);
  assert.equal(result.counts.notFound, 1);
  assert.equal(result.counts.missingFile, 1);
  assert.equal(result.counts.missingExcerpt, 1);
  assert.equal(result.repairs[0].status, 'unchanged');
  assert.equal(result.repairs[0].newLine, 2);
  assert.equal(result.repairs[1].status, 'not-found');
  assert.equal(result.repairs[2].status, 'missing-file');
  assert.equal(result.repairs[3].status, 'missing-excerpt');
});

test('rejects invalid paths, non-integer oldLine, and duplicate file paths with InputError', () => {
  assert.throws(() => analyze(null), InputError);
  assert.throws(
    () =>
      analyze({
        anchors: [{ path: '../outside.mjs', oldLine: 1, excerpt: 'a' }],
        files: [],
      }),
    InputError
  );
  assert.throws(
    () =>
      analyze({
        anchors: [{ path: 'src/a.mjs', oldLine: 0, excerpt: 'a' }],
        files: [{ path: 'src/a.mjs', text: 'a' }],
      }),
    InputError
  );
  assert.throws(
    () =>
      analyze({
        anchors: [],
        files: [
          { path: 'src/a.mjs', text: 'a' },
          { path: './src/a.mjs', text: 'b' },
        ],
      }),
    InputError
  );
});

test('cli end-to-end returns versioned JSON for review-link-repair example', () => {
  const stdout = execFileSync(
    process.execPath,
    [cliPath, 'review-link-repair', '--input', examplePath, '--json'],
    { encoding: 'utf8' }
  );
  const payload = JSON.parse(stdout);
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.tool, 'review-link-repair');
  assert.equal(payload.result.counts.repaired, 1);
  assert.equal(payload.result.counts.ambiguous, 1);
});
