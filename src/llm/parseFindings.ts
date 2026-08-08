import { Finding, FindingCategory, LlmReviewResult, RawFinding, Severity } from '../types';

const VALID_SEVERITIES: Severity[] = ['info', 'low', 'medium', 'high', 'critical'];
const VALID_CATEGORIES: FindingCategory[] = [
  'reentrancy',
  'missing-auth',
  'unchecked-arithmetic',
  'storage-inefficiency',
  'panic-condition',
  'other',
];

/**
 * Strips markdown code fences some models wrap JSON in despite instructions,
 * then parses and validates into well-typed Findings. Malformed individual
 * findings are dropped (with the reason logged by the caller) rather than
 * failing the whole file's review.
 */
export function parseLlmJson(path: string, raw: string): { result: LlmReviewResult; warnings: string[] } {
  const warnings: string[] = [];
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    warnings.push(`Could not parse JSON response for ${path}: ${(err as Error).message}`);
    return { result: { findings: [] }, warnings };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    warnings.push(`LLM response for ${path} was not a JSON object`);
    return { result: { findings: [] }, warnings };
  }

  const obj = parsed as Record<string, unknown>;
  const rawFindings = Array.isArray(obj.findings) ? (obj.findings as RawFinding[]) : [];
  const summary = typeof obj.summary === 'string' ? obj.summary : undefined;

  const findings: Finding[] = [];
  for (const rf of rawFindings) {
    if (typeof rf.line !== 'number' || !Number.isInteger(rf.line) || rf.line < 1) {
      warnings.push(`Dropped finding in ${path}: missing/invalid line number`);
      continue;
    }
    if (typeof rf.title !== 'string' || rf.title.trim() === '') {
      warnings.push(`Dropped finding in ${path} at line ${rf.line}: missing title`);
      continue;
    }
    const severity = VALID_SEVERITIES.includes(rf.severity as Severity)
      ? (rf.severity as Severity)
      : 'medium';
    if (rf.severity !== undefined && severity !== rf.severity) {
      warnings.push(
        `Finding in ${path} at line ${rf.line} had invalid severity "${rf.severity}", defaulted to "medium"`
      );
    }
    const category = VALID_CATEGORIES.includes(rf.category as FindingCategory)
      ? (rf.category as FindingCategory)
      : 'other';

    findings.push({
      path,
      line: rf.line,
      endLine:
        typeof rf.endLine === 'number' && Number.isInteger(rf.endLine) && rf.endLine >= rf.line
          ? rf.endLine
          : undefined,
      severity,
      category,
      title: rf.title.trim(),
      explanation: typeof rf.explanation === 'string' ? rf.explanation.trim() : '',
      suggestion: typeof rf.suggestion === 'string' ? rf.suggestion.trim() : undefined,
    });
  }

  return { result: { findings, summary }, warnings };
}
