import * as core from '@actions/core';
import { loadConfig } from './config';
import { getChangedSorobanFiles } from './github/diff';
import { getOctokit, getPullRequestContext } from './github/client';
import { postReview } from './github/reviewPoster';
import { createProvider } from './llm/provider';
import { buildChecklist } from './llm/prompt';
import { Finding } from './types';

async function run(): Promise<void> {
  try {
    const githubToken = core.getInput('github_token', { required: true });
    const configPath = core.getInput('config_path') || '.soroban-review.yml';
    const anthropicApiKey = core.getInput('anthropic_api_key') || undefined;
    const openaiApiKey = core.getInput('openai_api_key') || undefined;
    const providerOverride = core.getInput('provider') || undefined;
    const modelOverride = core.getInput('model') || undefined;

    const config = loadConfig(configPath);
    if (providerOverride === 'anthropic' || providerOverride === 'openai') {
      config.provider = providerOverride;
    }
    if (modelOverride) {
      config.model = modelOverride;
    }

    core.info(
      `soroban-ai-reviewer: provider=${config.provider} model=${config.model ?? '(default)'} ` +
        `min_severity=${config.minSeverity} fail_on_severity=${config.failOnSeverity}`
    );

    const octokit = getOctokit(githubToken);
    const ctx = getPullRequestContext();

    const { files, skippedForLimit } = await getChangedSorobanFiles(octokit, ctx, config);

    if (files.length === 0) {
      core.info('No changed files matched Soroban contract heuristics. Nothing to review.');
      return;
    }

    core.info(
      `Reviewing ${files.length} Soroban contract file(s): ${files.map((f) => f.path).join(', ')}`
    );

    const provider = createProvider(config, { anthropicApiKey, openaiApiKey }, core.warning);
    const checklist = buildChecklist(config.categories);

    const findingsByFile = new Map<string, Finding[]>();
    const fileSummaries = new Map<string, string | undefined>();

    for (const file of files) {
      core.info(`  -> analyzing ${file.path} (${file.matchReasons.join(', ')})`);
      const diffText = file.hunks.map((h) => h.content).join('\n');
      try {
        const result = await provider.review({
          path: file.path,
          diffText,
          fullContent: file.content,
          checklist,
        });
        findingsByFile.set(file.path, result.findings);
        fileSummaries.set(file.path, result.summary);
        core.info(`     ${result.findings.length} finding(s)`);
      } catch (err) {
        core.warning(`Failed to review ${file.path}: ${(err as Error).message}`);
        findingsByFile.set(file.path, []);
      }
    }

    const result = await postReview({
      octokit,
      ctx,
      config,
      findingsByFile,
      fileSummaries,
      files,
      skippedForLimit,
    });

    core.info(
      `Posted review with ${result.postedComments} inline comment(s), event=${result.event}` +
        (result.reviewUrl ? ` (${result.reviewUrl})` : '')
    );

    core.setOutput('findings_count', String([...findingsByFile.values()].flat().length));
    core.setOutput('review_event', result.event);
    if (result.reviewUrl) core.setOutput('review_url', result.reviewUrl);

    if (result.event === 'REQUEST_CHANGES') {
      core.setFailed(
        `soroban-ai-reviewer found finding(s) at or above the fail_on_severity threshold (${config.failOnSeverity}).`
      );
    }
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error));
  }
}

run();
