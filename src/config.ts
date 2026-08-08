import * as fs from 'fs';
import * as yaml from 'js-yaml';
import { FindingCategory, Severity, SorobanReviewConfig } from './types';

const VALID_SEVERITIES: Severity[] = ['info', 'low', 'medium', 'high', 'critical'];
const VALID_CATEGORIES: FindingCategory[] = [
  'reentrancy',
  'missing-auth',
  'unchecked-arithmetic',
  'storage-inefficiency',
  'panic-condition',
  'other',
];

export const DEFAULT_CONFIG: SorobanReviewConfig = {
  provider: 'anthropic',
  model: undefined,
  minSeverity: 'low',
  failOnSeverity: 'high',
  ignorePatterns: ['**/tests/**', '**/*_test.rs', '**/target/**'],
  includePatterns: [],
  maxFiles: 25,
  maxCharsPerFile: 20000,
  categories: [...VALID_CATEGORIES].filter((c) => c !== 'other'),
  postSummaryComment: true,
};

function isSeverity(value: unknown): value is Severity {
  return typeof value === 'string' && (VALID_SEVERITIES as string[]).includes(value);
}

function isCategory(value: unknown): value is FindingCategory {
  return typeof value === 'string' && (VALID_CATEGORIES as string[]).includes(value);
}

/**
 * Loads and validates .soroban-review.yml from the given path, merging over
 * DEFAULT_CONFIG. Returns DEFAULT_CONFIG unchanged if the file doesn't exist.
 * Throws a descriptive error on malformed values so misconfiguration fails
 * loudly in CI rather than silently reviewing nothing.
 */
export function loadConfig(configPath: string): SorobanReviewConfig {
  if (!fs.existsSync(configPath)) {
    return { ...DEFAULT_CONFIG };
  }

  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = (yaml.load(raw) ?? {}) as Record<string, unknown>;

  const config: SorobanReviewConfig = { ...DEFAULT_CONFIG };

  if (parsed.provider !== undefined) {
    if (parsed.provider !== 'anthropic' && parsed.provider !== 'openai') {
      throw new Error(
        `.soroban-review.yml: "provider" must be "anthropic" or "openai", got ${JSON.stringify(parsed.provider)}`
      );
    }
    config.provider = parsed.provider;
  }

  if (parsed.model !== undefined) {
    if (typeof parsed.model !== 'string') {
      throw new Error('.soroban-review.yml: "model" must be a string');
    }
    config.model = parsed.model;
  }

  if (parsed.min_severity !== undefined) {
    if (!isSeverity(parsed.min_severity)) {
      throw new Error(
        `.soroban-review.yml: "min_severity" must be one of ${VALID_SEVERITIES.join(', ')}`
      );
    }
    config.minSeverity = parsed.min_severity;
  }

  if (parsed.fail_on_severity !== undefined) {
    if (!isSeverity(parsed.fail_on_severity)) {
      throw new Error(
        `.soroban-review.yml: "fail_on_severity" must be one of ${VALID_SEVERITIES.join(', ')}`
      );
    }
    config.failOnSeverity = parsed.fail_on_severity;
  }

  if (parsed.ignore !== undefined) {
    if (!Array.isArray(parsed.ignore) || !parsed.ignore.every((p) => typeof p === 'string')) {
      throw new Error('.soroban-review.yml: "ignore" must be a list of glob strings');
    }
    config.ignorePatterns = parsed.ignore as string[];
  }

  if (parsed.include !== undefined) {
    if (!Array.isArray(parsed.include) || !parsed.include.every((p) => typeof p === 'string')) {
      throw new Error('.soroban-review.yml: "include" must be a list of glob strings');
    }
    config.includePatterns = parsed.include as string[];
  }

  if (parsed.max_files !== undefined) {
    if (typeof parsed.max_files !== 'number' || parsed.max_files <= 0) {
      throw new Error('.soroban-review.yml: "max_files" must be a positive number');
    }
    config.maxFiles = parsed.max_files;
  }

  if (parsed.max_chars_per_file !== undefined) {
    if (typeof parsed.max_chars_per_file !== 'number' || parsed.max_chars_per_file <= 0) {
      throw new Error('.soroban-review.yml: "max_chars_per_file" must be a positive number');
    }
    config.maxCharsPerFile = parsed.max_chars_per_file;
  }

  if (parsed.categories !== undefined) {
    if (!Array.isArray(parsed.categories) || !parsed.categories.every(isCategory)) {
      throw new Error(
        `.soroban-review.yml: "categories" must be a list from ${VALID_CATEGORIES.join(', ')}`
      );
    }
    config.categories = parsed.categories as FindingCategory[];
  }

  if (parsed.post_summary_comment !== undefined) {
    if (typeof parsed.post_summary_comment !== 'boolean') {
      throw new Error('.soroban-review.yml: "post_summary_comment" must be a boolean');
    }
    config.postSummaryComment = parsed.post_summary_comment;
  }

  return config;
}
