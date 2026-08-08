import { LlmProvider, SorobanReviewConfig } from '../types';
import { createAnthropicProvider } from './anthropicProvider';
import { createOpenAiProvider } from './openaiProvider';

export interface ProviderSecrets {
  anthropicApiKey?: string;
  openaiApiKey?: string;
}

/**
 * Builds the configured LLM provider. Throws a clear, actionable error if
 * the corresponding API key secret wasn't supplied to the action.
 */
export function createProvider(
  config: SorobanReviewConfig,
  secrets: ProviderSecrets,
  log: (msg: string) => void
): LlmProvider {
  if (config.provider === 'anthropic') {
    if (!secrets.anthropicApiKey) {
      throw new Error(
        'provider is "anthropic" but no anthropic_api_key input was provided. ' +
          'Add it as a secret and pass it via the `anthropic_api_key` input.'
      );
    }
    return createAnthropicProvider({ apiKey: secrets.anthropicApiKey, model: config.model, log });
  }

  if (config.provider === 'openai') {
    if (!secrets.openaiApiKey) {
      throw new Error(
        'provider is "openai" but no openai_api_key input was provided. ' +
          'Add it as a secret and pass it via the `openai_api_key` input.'
      );
    }
    return createOpenAiProvider({ apiKey: secrets.openaiApiKey, model: config.model, log });
  }

  throw new Error(`Unknown provider "${config.provider}" in .soroban-review.yml`);
}
