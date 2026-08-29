import { LlmProvider, LlmReviewResult } from '../types';
import { SYSTEM_PROMPT, buildUserPrompt } from './prompt';
import { parseLlmJson } from './parseFindings';
import { fetchWithRetry, RetryOptions } from './retry';

const DEFAULT_MODEL = 'claude-sonnet-4-6';
const API_URL = 'https://api.anthropic.com/v1/messages';

export interface AnthropicProviderOptions extends RetryOptions {
  apiKey: string;
  model?: string;
  log?: (msg: string) => void;
}

export function createAnthropicProvider(opts: AnthropicProviderOptions): LlmProvider {
  const model = opts.model || DEFAULT_MODEL;
  const log = opts.log ?? (() => {});

  return {
    name: 'anthropic',
    async review({ path, diffText, fullContent, checklist }): Promise<LlmReviewResult> {
      const userPrompt = buildUserPrompt({ path, diffText, fullContent, checklist });

      const res = await fetchWithRetry(
        API_URL,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': opts.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: 4096,
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content: userPrompt }],
          }),
        },
        opts,
      );

      if (!res.ok) {
        const body = await res.text().catch(() => '<unreadable body>');
        throw new Error(`Anthropic API error ${res.status} for ${path}: ${body.slice(0, 500)}`);
      }

      const data = (await res.json()) as {
        content?: { type: string; text?: string }[];
      };

      const text = (data.content ?? [])
        .filter((block) => block.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text as string)
        .join('\n');

      if (!text) {
        log(`Anthropic returned no text content for ${path}`);
        return { findings: [] };
      }

      const { result, warnings } = parseLlmJson(path, text);
      warnings.forEach(log);
      return result;
    },
  };
}
