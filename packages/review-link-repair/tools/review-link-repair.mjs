import { InputError, requireArray, requireRecord, requireText } from '../src/common.mjs';

function normalizeRepoRelativePath(raw, label) {
  const text = requireText(raw, label, 1024);
  if (text.includes('\0')) {
    throw new InputError(label + ' must not contain null bytes.');
  }
  const trimmed = text.trim();
  if (!trimmed) {
    throw new InputError(label + ' must be a non-empty relative path.');
  }
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[A-Za-z]:/.test(trimmed)) {
    throw new InputError(label + ' must be relative to the repository root.');
  }
  const parts = trimmed.replace(/\\/g, '/').split('/');
  const stack = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length === 0) {
        throw new InputError(label + ' must stay within the repository root.');
      }
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  const displayPath = stack.length === 0 ? '.' : stack.join('/');
  return { displayPath, pathKey: displayPath.toLowerCase() };
}

function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function buildLineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function offsetToLineColumn(lineStarts, offset) {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lineStarts[mid] <= offset) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  const lineIndex = high;
  return {
    line: lineIndex + 1,
    column: offset - lineStarts[lineIndex] + 1,
  };
}

function findExactOccurrences(fileText, excerptText, displayPath) {
  const lineStarts = buildLineStarts(fileText);
  const candidates = [];
  let searchFrom = 0;

  while (searchFrom <= fileText.length - excerptText.length) {
    const idx = fileText.indexOf(excerptText, searchFrom);
    if (idx === -1) break;
    const startPos = offsetToLineColumn(lineStarts, idx);
    const endOffset = excerptText.length > 0 ? idx + excerptText.length - 1 : idx;
    const endPos = offsetToLineColumn(lineStarts, endOffset);
    candidates.push({
      path: displayPath,
      line: startPos.line,
      endLine: endPos.line,
      column: startPos.column,
    });
    searchFrom = idx + 1;
  }

  return candidates;
}

export function analyze(input) {
  const root = requireRecord(input, 'input');
  const rawAnchors = requireArray(root.anchors, 'anchors');
  const rawFiles = requireArray(root.files, 'files');

  const exactFileMap = new Map();
  const caseInsensitiveFileMap = new Map();

  for (let i = 0; i < rawFiles.length; i += 1) {
    const file = requireRecord(rawFiles[i], `files[${i}]`);
    const pathNorm = normalizeRepoRelativePath(file.path, `files[${i}].path`);
    if (exactFileMap.has(pathNorm.displayPath)) {
      throw new InputError(`Duplicate file path in files: ${pathNorm.displayPath}.`);
    }
    const rawText = requireText(file.text, `files[${i}].text`, 1_048_576);
    const entry = {
      path: pathNorm.displayPath,
      pathKey: pathNorm.pathKey,
      text: normalizeNewlines(rawText),
    };
    exactFileMap.set(pathNorm.displayPath, entry);
    let bucket = caseInsensitiveFileMap.get(pathNorm.pathKey);
    if (!bucket) {
      bucket = [];
      caseInsensitiveFileMap.set(pathNorm.pathKey, bucket);
    }
    bucket.push(entry);
  }

  const results = [];
  let unchangedCount = 0;
  let repairedCount = 0;
  let ambiguousCount = 0;
  let notFoundCount = 0;
  let missingFileCount = 0;
  let missingEvidenceCount = 0;

  for (let i = 0; i < rawAnchors.length; i += 1) {
    const rawAnchor = requireRecord(rawAnchors[i], `anchors[${i}]`);
    const pathNorm = normalizeRepoRelativePath(rawAnchor.path, `anchors[${i}].path`);

    let oldLine = null;
    if (rawAnchor.oldLine !== null && rawAnchor.oldLine !== undefined) {
      if (
        typeof rawAnchor.oldLine !== 'number' ||
        !Number.isInteger(rawAnchor.oldLine) ||
        rawAnchor.oldLine < 1
      ) {
        throw new InputError(`anchors[${i}].oldLine must be a positive integer or null.`);
      }
      oldLine = rawAnchor.oldLine;
    }

    let excerpt = null;
    if (rawAnchor.excerpt !== null && rawAnchor.excerpt !== undefined) {
      const rawExcerpt = requireText(rawAnchor.excerpt, `anchors[${i}].excerpt`, 65_536);
      const normalized = normalizeNewlines(rawExcerpt);
      excerpt = normalized.length > 0 ? normalized : null;
    }

    const sourceAnchor = {
      path: pathNorm.displayPath,
      oldLine,
      excerpt,
    };

    if (excerpt === null) {
      missingEvidenceCount += 1;
      results.push({
        index: i,
        sourceAnchor,
        status: 'missing-excerpt',
        moved: false,
        newLine: null,
        candidates: [],
      });
      continue;
    }

    const exactFile = exactFileMap.get(pathNorm.displayPath);
    let targetFile = exactFile ?? null;
    let fileResolutionAmbiguous = false;

    if (!targetFile) {
      const ciMatches = caseInsensitiveFileMap.get(pathNorm.pathKey) ?? [];
      if (ciMatches.length === 1) {
        targetFile = ciMatches[0];
      } else if (ciMatches.length > 1) {
        fileResolutionAmbiguous = true;
      }
    }

    if (fileResolutionAmbiguous) {
      const ciMatches = caseInsensitiveFileMap.get(pathNorm.pathKey) ?? [];
      const candidates = ciMatches.flatMap(fileEntry =>
        findExactOccurrences(fileEntry.text, excerpt, fileEntry.path)
      );
      ambiguousCount += 1;
      results.push({
        index: i,
        sourceAnchor,
        status: 'ambiguous',
        moved: false,
        newLine: null,
        candidates,
      });
      continue;
    }

    if (!targetFile) {
      missingFileCount += 1;
      results.push({
        index: i,
        sourceAnchor,
        status: 'missing-file',
        moved: false,
        newLine: null,
        candidates: [],
      });
      continue;
    }

    const candidates = findExactOccurrences(targetFile.text, excerpt, targetFile.path);
    if (candidates.length === 0) {
      notFoundCount += 1;
      results.push({
        index: i,
        sourceAnchor,
        status: 'not-found',
        moved: false,
        newLine: null,
        candidates: [],
      });
      continue;
    }

    if (candidates.length > 1) {
      ambiguousCount += 1;
      results.push({
        index: i,
        sourceAnchor,
        status: 'ambiguous',
        moved: false,
        newLine: null,
        candidates,
      });
      continue;
    }

    const uniqueMatch = candidates[0];
    if (oldLine === null) {
      repairedCount += 1;
      results.push({
        index: i,
        sourceAnchor,
        status: 'repaired',
        moved: true,
        newLine: uniqueMatch.line,
        candidates,
      });
    } else if (uniqueMatch.line === oldLine && uniqueMatch.path === pathNorm.displayPath) {
      unchangedCount += 1;
      results.push({
        index: i,
        sourceAnchor,
        status: 'unchanged',
        moved: false,
        newLine: uniqueMatch.line,
        candidates,
      });
    } else {
      repairedCount += 1;
      results.push({
        index: i,
        sourceAnchor,
        status: 'repaired',
        moved: true,
        newLine: uniqueMatch.line,
        candidates,
      });
    }
  }

  const summary =
    `Checked ${rawAnchors.length} review anchor(s) across ${rawFiles.length} file(s): ` +
    `${repairedCount} repaired, ${unchangedCount} unchanged, ${ambiguousCount} ambiguous, ` +
    `${notFoundCount} not-found, ${missingFileCount} missing-file, ${missingEvidenceCount} missing-excerpt.`;

  return {
    summary,
    counts: {
      anchors: rawAnchors.length,
      files: rawFiles.length,
      repaired: repairedCount,
      unchanged: unchangedCount,
      ambiguous: ambiguousCount,
      notFound: notFoundCount,
      missingFile: missingFileCount,
      missingExcerpt: missingEvidenceCount,
    },
    repairs: results,
  };
}
