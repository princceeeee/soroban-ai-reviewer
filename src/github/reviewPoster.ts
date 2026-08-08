import { ChangedSorobanFile, Finding, SEVERITY_ORDER, Severity, SorobanReviewConfig } from '../types';
import { Octokit, PullRequestContext } from './client';
import { nearestCommentableLine } from './hunkParser';

const SEVERITY_EMOJI: Record<Severity, string> = {
  critical: '\u{1F6A8}', // 🚨
  high: '\u{26A0}\u{FE0F}', // ⚠️
  medium: '\u{1F7E1}', // 🟡
  low: '\u{1F535}', // 🔵
  info: '\u{2139}\u{FE0F}', // ℹ️
};

const CATEGORY_LABEL: Record<string, string> = {
  reentrancy: 'Reentrancy',
  'missing-auth': 'Missing Authorization',
  'unchecked-arithmetic': 'Unchecked Arithmetic',
  'storage-inefficiency': 'Storage Inefficiency',
  'panic-condition': 'Panic Condition',
  other: 'Other',
};

const MARKER = '<!-- soroban-ai-reviewer -->';

function severityAtLeast(a: Severity, threshold: Severity): boolean {
  return SEVERITY_ORDER[a] >= SEVERITY_ORDER[threshold];
}

function formatCommentBody(finding: Finding): string {
  const emoji = SEVERITY_EMOJI[finding.severity];
  const label = CATEGORY_LABEL[finding.category] ?? finding.category;
  const lines = [
    `${MARKER}`,
    `${emoji} **${finding.severity.toUpperCase()} \u2013 ${label}: ${finding.title}**`,
    '',
    finding.explanation || '_No further explanation provided._',
  ];
  if (finding.suggestion) {
    lines.push('', `**Suggested fix:** ${finding.suggestion}`);
  }
  return lines.join('\n');
}

export interface ReviewComment {
  path: string;
  line: number;
  start_line?: number;
  side: 'RIGHT';
  body: string;
}

/**
 * Converts findings into GitHub review comment objects, snapping each
 * finding's line to the nearest line that's actually part of the diff
 * (GitHub rejects inline comments anchored to unchanged, non-diff lines).
 * Findings below `config.minSeverity` are dropped entirely.
 */
export function buildReviewComments(
  findingsByFile: Map<string, Finding[]>,
  files: ChangedSorobanFile[],
  config: SorobanReviewConfig
): ReviewComment[] {
  const hunksByPath = new Map(files.map((f) => [f.path, f.hunks]));
  const comments: ReviewComment[] = [];

  for (const [path, findings] of findingsByFile) {
    const hunks = hunksByPath.get(path) ?? [];
    for (const finding of findings) {
      if (!severityAtLeast(finding.severity, config.minSeverity)) continue;

      const anchoredLine = nearestCommentableLine(hunks, finding.line);
      if (anchoredLine === undefined) continue; // no commentable lines at all (shouldn't happen)

      const comment: ReviewComment = {
        path,
        line: anchoredLine,
        side: 'RIGHT',
        body: formatCommentBody(finding),
      };

      if (finding.endLine && finding.endLine > finding.line) {
        const anchoredEnd = nearestCommentableLine(hunks, finding.endLine);
        if (anchoredEnd !== undefined && anchoredEnd > anchoredLine) {
          comment.start_line = anchoredLine;
          comment.line = anchoredEnd;
        }
      }

      comments.push(comment);
    }
  }

  return comments;
}

function buildSummaryBody(
  findingsByFile: Map<string, Finding[]>,
  fileSummaries: Map<string, string | undefined>,
  skippedForLimit: number,
  config: SorobanReviewConfig
): string {
  const allFindings = [...findingsByFile.values()].flat();
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of allFindings) counts[f.severity] += 1;

  const lines = [
    MARKER,
    '## \u{1F916} Soroban AI Reviewer',
    '',
    allFindings.length === 0
      ? 'No issues found against the configured checklist for the changed contract files in this PR.'
      : `Found **${allFindings.length}** issue(s) across **${findingsByFile.size}** file(s):`,
  ];

  if (allFindings.length > 0) {
    lines.push('');
    lines.push(
      (['critical', 'high', 'medium', 'low', 'info'] as Severity[])
        .filter((s) => counts[s] > 0)
        .map((s) => `${SEVERITY_EMOJI[s]} ${counts[s]} ${s}`)
        .join(' \u00b7 ')
    );
  }

  for (const [path, summary] of fileSummaries) {
    if (summary) {
      lines.push('', `**${path}**: ${summary}`);
    }
  }

  if (skippedForLimit > 0) {
    lines.push(
      '',
      `\u26A0\uFE0F ${skippedForLimit} additional changed contract file(s) were skipped due to ` +
        `\`max_files: ${config.maxFiles}\` in \`.soroban-review.yml\`.`
    );
  }

  lines.push('', `_Findings below \`min_severity: ${config.minSeverity}\` are not shown as inline comments._`);

  return lines.join('\n');
}

export interface PostReviewArgs {
  octokit: Octokit;
  ctx: PullRequestContext;
  config: SorobanReviewConfig;
  findingsByFile: Map<string, Finding[]>;
  fileSummaries: Map<string, string | undefined>;
  files: ChangedSorobanFile[];
  skippedForLimit: number;
}

export interface PostReviewResult {
  postedComments: number;
  event: 'COMMENT' | 'REQUEST_CHANGES' | 'APPROVE';
  reviewUrl?: string;
}

/**
 * Dismisses this action's previous review(s) on the PR (identified by the
 * HTML marker in the body) is intentionally NOT done here -- GitHub reviews
 * are immutable once submitted, so re-runs simply add a new review. This
 * keeps history auditable instead of silently deleting prior AI feedback.
 */
export async function postReview(args: PostReviewArgs): Promise<PostReviewResult> {
  const { octokit, ctx, config, findingsByFile, fileSummaries, files, skippedForLimit } = args;

  const comments = buildReviewComments(findingsByFile, files, config);
  const allFindings = [...findingsByFile.values()].flat();

  const hasBlockingFinding = allFindings.some((f) => severityAtLeast(f.severity, config.failOnSeverity));
  const event: PostReviewResult['event'] = hasBlockingFinding ? 'REQUEST_CHANGES' : 'COMMENT';

  const body = config.postSummaryComment
    ? buildSummaryBody(findingsByFile, fileSummaries, skippedForLimit, config)
    : undefined;

  // GitHub caps a single review at 1 comment per (path, line) pair and has a
  // practical payload size limit; chunk defensively at 50 comments/review.
  const CHUNK = 50;
  let postedComments = 0;
  let reviewUrl: string | undefined;

  if (comments.length === 0) {
    const res = await octokit.rest.pulls.createReview({
      owner: ctx.owner,
      repo: ctx.repo,
      pull_number: ctx.pullNumber,
      commit_id: ctx.headSha,
      event,
      body: body ?? 'Soroban AI Reviewer: no issues found.',
    });
    reviewUrl = res.data.html_url;
  } else {
    for (let i = 0; i < comments.length; i += CHUNK) {
      const chunk = comments.slice(i, i + CHUNK);
      const isFirst = i === 0;
      const res = await octokit.rest.pulls.createReview({
        owner: ctx.owner,
        repo: ctx.repo,
        pull_number: ctx.pullNumber,
        commit_id: ctx.headSha,
        event: isFirst ? event : 'COMMENT',
        body: isFirst ? body : undefined,
        comments: chunk,
      });
      postedComments += chunk.length;
      if (isFirst) reviewUrl = res.data.html_url;
    }
  }

  return { postedComments, event, reviewUrl };
}
