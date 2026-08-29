import { LlmProvider, LlmReviewResult } from '../types';
import { SYSTEM_PROMPT, buildUserPrompt } from './prompt';
import { parseLlmJson } from './parseFindings';
import { fetchWithRetry, RetryOptions } from './retry';

const DEFAULT_MODEL = 'gpt-4o';
const API_URL = 'https://api.openai.com/v1/chat/completions';

export interface OpenAiProviderOptions extends RetryOptions {
  apiKey: string;
  model?: string;
  log?: (msg: string) => void;
}

export function createOpenAiProvider(opts: OpenAiProviderOptions): LlmProvider {
  const model = opts.model || DEFAULT_MODEL;
  const log = opts.log ?? (() => {});

  return {
    name: 'openai',
    async review({ path, diffText, fullContent, checklist }): Promise<LlmReviewResult> {
      const userPrompt = buildUserPrompt({ path, diffText, fullContent, checklist });

      const res = await fetchWithRetry(
        API_URL,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${opts.apiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: userPrompt },
            ],
          }),
        },
        opts,
      );

      if (!res.ok) {
        const body = await res.text().catch(() => '<unreadable body>');
        throw new Error(`OpenAI API error ${res.status} for ${path}: ${body.slice(0, 500)}`);
      }

      const data = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };

      const text = data.choices?.[0]?.message?.content ?? '';

      if (!text) {
        log(`OpenAI returned no content for ${path}`);
        return { findings: [] };
      }

      const { result, warnings } = parseLlmJson(path, text);
      warnings.forEach(log);
      return result;
    },
  };
}
