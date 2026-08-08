import * as github from '@actions/github';

export type Octokit = ReturnType<typeof github.getOctokit>;

export interface PullRequestContext {
  owner: string;
  repo: string;
  pullNumber: number;
  headSha: string;
  baseSha: string;
}

/**
 * Builds an authenticated Octokit client and resolves the pull_request
 * context from the GitHub Actions event payload. Throws if this action
 * wasn't triggered by a pull_request (or pull_request_target) event, since
 * there's no diff to review otherwise.
 */
export function getOctokit(token: string): Octokit {
  return github.getOctokit(token);
}

export function getPullRequestContext(): PullRequestContext {
  const { context } = github;
  const pr = context.payload.pull_request;

  if (!pr) {
    throw new Error(
      `soroban-ai-reviewer must run on a pull_request or pull_request_target event, got "${context.eventName}"`
    );
  }

  return {
    owner: context.repo.owner,
    repo: context.repo.repo,
    pullNumber: pr.number,
    headSha: pr.head.sha,
    baseSha: pr.base.sha,
  };
}
