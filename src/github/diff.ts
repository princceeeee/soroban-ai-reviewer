import { minimatch } from 'minimatch';
import { ChangedSorobanFile, SorobanReviewConfig } from '../types';
import { matchesSorobanContract } from '../detector/sorobanPatterns';
import { Octokit, PullRequestContext } from './client';
import { parseHunks } from './hunkParser';

const MAX_LISTFILES_PAGES = 10; // 100/page -> up to 1000 changed files inspected

function matchesAnyGlob(path: string, patterns: string[]): boolean {
  return patterns.some((p) => minimatch(path, p, { dot: true }));
}

async function fetchFileContent(
  octokit: Octokit,
  owner: string,
  repo: string,
  path: string,
  ref: string
): Promise<string | undefined> {
  try {
    const res = await octokit.rest.repos.getContent({ owner, repo, path, ref });
    const data = res.data;
    if (Array.isArray(data) || data.type !== 'file' || !('content' in data)) {
      return undefined;
    }
    return Buffer.from(data.content, 'base64').toString('utf8');
  } catch (err) {
    // File may have been deleted, or content API can 404 for very large files
    // (>1MB uses a different encoding path); either way, skip rather than crash.
    return undefined;
  }
}

function truncateAroundHunks(content: string, hunks: ChangedSorobanFile['hunks'], maxChars: number): string {
  if (content.length <= maxChars) {
    return content;
  }

  // Keep whole lines around each hunk's new-line range, with context padding,
  // rather than a blind character truncation that could cut mid-function.
  const allLines = content.split('\n');
  const keep = new Set<number>();
  const PADDING = 15;

  for (const hunk of hunks) {
    const start = Math.max(1, hunk.newStart - PADDING);
    const end = Math.min(allLines.length, hunk.newStart + hunk.newLines + PADDING);
    for (let l = start; l <= end; l++) keep.add(l);
  }

  const out: string[] = [];
  let prevKept = false;
  for (let lineNo = 1; lineNo <= allLines.length; lineNo++) {
    if (keep.has(lineNo)) {
      out.push(allLines[lineNo - 1]);
      prevKept = true;
    } else if (prevKept) {
      out.push('// ... (truncated for review; unrelated to this change) ...');
      prevKept = false;
    }
  }

  const truncated = out.join('\n');
  // Still enforce a hard ceiling in the pathological case of huge single hunks.
  return truncated.length > maxChars ? truncated.slice(0, maxChars) : truncated;
}

/**
 * Fetches every changed file in the PR, filters down to ones that look like
 * Soroban contract code and aren't excluded by config, then attaches parsed
 * diff hunks and (possibly truncated) full file content for each.
 */
export async function getChangedSorobanFiles(
  octokit: Octokit,
  ctx: PullRequestContext,
  config: SorobanReviewConfig
): Promise<{ files: ChangedSorobanFile[]; skippedForLimit: number }> {
  const allFiles: Array<{
    filename: string;
    previous_filename?: string;
    status: string;
    patch?: string;
  }> = [];

  for (let page = 1; page <= MAX_LISTFILES_PAGES; page++) {
    const res = await octokit.rest.pulls.listFiles({
      owner: ctx.owner,
      repo: ctx.repo,
      pull_number: ctx.pullNumber,
      per_page: 100,
      page,
    });
    allFiles.push(...res.data);
    if (res.data.length < 100) break;
  }

  const candidates = allFiles.filter((f) => f.status !== 'removed' && f.filename.endsWith('.rs'));

  const matched: ChangedSorobanFile[] = [];

  for (const f of candidates) {
    if (matchesAnyGlob(f.filename, config.ignorePatterns)) {
      continue;
    }
    if (config.includePatterns.length > 0 && !matchesAnyGlob(f.filename, config.includePatterns)) {
      continue;
    }

    const content = await fetchFileContent(octokit, ctx.owner, ctx.repo, f.filename, ctx.headSha);
    if (content === undefined) continue;

    const match = matchesSorobanContract(f.filename, content);
    if (!match.matched) continue;

    const hunks = parseHunks(f.patch);
    matched.push({
      path: f.filename,
      previousPath: f.previous_filename,
      content: truncateAroundHunks(content, hunks, config.maxCharsPerFile),
      hunks,
      matchReasons: match.reasons,
    });
  }

  const skippedForLimit = Math.max(0, matched.length - config.maxFiles);
  return { files: matched.slice(0, config.maxFiles), skippedForLimit };
}
