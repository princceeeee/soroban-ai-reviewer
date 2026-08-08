/**
 * Shared domain types for soroban-ai-reviewer.
 */

export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';

export const SEVERITY_ORDER: Record<Severity, number> = {
  info: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export type FindingCategory =
  | 'reentrancy'
  | 'missing-auth'
  | 'unchecked-arithmetic'
  | 'storage-inefficiency'
  | 'panic-condition'
  | 'other';

/**
 * A single hunk of a changed file, with old/new line ranges, as produced by
 * the unified diff GitHub gives us for a pull request file.
 */
export interface DiffHunk {
  /** Starting line number in the new file. */
  newStart: number;
  /** Number of lines in the new file this hunk covers. */
  newLines: number;
  /** Raw hunk text (the "@@ ... @@" header plus content lines). */
  content: string;
  /**
   * Map of new-file line number -> whether that line is addressable for a
   * GitHub PR review comment (i.e. it was added or is context, and GitHub's
   * diff view can anchor a comment to it).
   */
  commentableLines: Set<number>;
}

/** A changed file that matched the Soroban contract heuristics. */
export interface ChangedSorobanFile {
  /** Path relative to repo root, e.g. "contracts/token/src/lib.rs". */
  path: string;
  /** Previous path, set only when the file was renamed. */
  previousPath?: string;
  /** Full contents of the file at the PR head commit. */
  content: string;
  /** Unified diff hunks for this file (empty for newly added files -> whole file is one hunk). */
  hunks: DiffHunk[];
  /** Why this file was picked up (which heuristic matched). */
  matchReasons: string[];
}

/** A single issue found by the LLM reviewer, anchored to a line in the new file. */
export interface Finding {
  path: string;
  /** Line number in the new (head) version of the file. */
  line: number;
  /** Optional end line, for multi-line findings. Inclusive. */
  endLine?: number;
  severity: Severity;
  category: FindingCategory;
  title: string;
  explanation: string;
  suggestion?: string;
}

/** Raw shape we ask the LLM to return, before validation. */
export interface RawFinding {
  path?: string;
  line?: number;
  endLine?: number;
  severity?: string;
  category?: string;
  title?: string;
  explanation?: string;
  suggestion?: string;
}

export interface LlmReviewResult {
  findings: Finding[];
  /** Free-text summary of the file's overall risk posture, shown once per file. */
  summary?: string;
}

export interface LlmProvider {
  name: string;
  review(args: {
    path: string;
    diffText: string;
    fullContent: string;
    checklist: string;
  }): Promise<LlmReviewResult>;
}

export interface SorobanReviewConfig {
  provider: 'anthropic' | 'openai';
  model?: string;
  /** Minimum severity that will be posted as a review comment. */
  minSeverity: Severity;
  /** Minimum severity that will cause the overall review to be REQUEST_CHANGES. */
  failOnSeverity: Severity;
  /** Glob patterns (relative to repo root) to exclude from review entirely. */
  ignorePatterns: string[];
  /** Glob patterns that, if provided, restrict review to only matching files (in addition to Soroban heuristics). */
  includePatterns: string[];
  /** Max number of files to send to the LLM in one run (cost/time guard). */
  maxFiles: number;
  /** Max characters of file content sent per file (cost guard); larger files are truncated around changed hunks. */
  maxCharsPerFile: number;
  /** Categories to run; lets users disable specific checks. */
  categories: FindingCategory[];
  /** Post a single summary comment in addition to inline comments. */
  postSummaryComment: boolean;
}
