import { DiffHunk } from '../types';

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Parses the `patch` string GitHub returns for a single file in
 * `pulls.listFiles` (a plain unified diff scoped to that file, with no
 * `diff --git` / `---` / `+++` header lines) into a list of hunks.
 *
 * For each hunk we record which new-file line numbers are "commentable" --
 * i.e. present on the right-hand (new) side of the diff, which is what the
 * GitHub Pull Request Review API requires for an inline `line` comment.
 * Pure deletions have no new-file line and are excluded.
 */
export function parseHunks(patch: string | undefined): DiffHunk[] {
  if (!patch) {
    return [];
  }

  const lines = patch.split('\n');
  const hunks: DiffHunk[] = [];

  let i = 0;
  while (i < lines.length) {
    const header = HUNK_HEADER.exec(lines[i]);
    if (!header) {
      i += 1;
      continue;
    }

    const newStart = parseInt(header[3], 10);
    const newLines = header[4] !== undefined ? parseInt(header[4], 10) : 1;
    const contentLines: string[] = [lines[i]];
    const commentableLines = new Set<number>();

    let currentNewLine = newStart;
    i += 1;

    while (i < lines.length && !HUNK_HEADER.test(lines[i])) {
      const line = lines[i];
      contentLines.push(line);

      if (line.startsWith('+')) {
        commentableLines.add(currentNewLine);
        currentNewLine += 1;
      } else if (line.startsWith('-')) {
        // Removed line: consumes an old-file line number only, no new-file line.
      } else {
        // Context line (starts with a space, or is empty/"\ No newline...").
        if (!line.startsWith('\\')) {
          commentableLines.add(currentNewLine);
          currentNewLine += 1;
        }
      }
      i += 1;
    }

    hunks.push({
      newStart,
      newLines,
      content: contentLines.join('\n'),
      commentableLines,
    });
  }

  return hunks;
}

/** Finds the nearest commentable line to `line` across all hunks, searching outward. */
export function nearestCommentableLine(hunks: DiffHunk[], line: number): number | undefined {
  const all = new Set<number>();
  for (const hunk of hunks) {
    for (const l of hunk.commentableLines) all.add(l);
  }
  if (all.size === 0) return undefined;
  if (all.has(line)) return line;

  let best: number | undefined;
  let bestDist = Infinity;
  for (const l of all) {
    const dist = Math.abs(l - line);
    if (dist < bestDist) {
      bestDist = dist;
      best = l;
    }
  }
  return best;
}
