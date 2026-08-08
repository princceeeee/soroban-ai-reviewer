import { parseLlmJson } from '../llm/parseFindings';

describe('parseLlmJson', () => {
  it('parses a well-formed response', () => {
    const raw = JSON.stringify({
      summary: 'One auth issue found.',
      findings: [
        {
          line: 42,
          severity: 'high',
          category: 'missing-auth',
          title: 'Missing require_auth on withdraw',
          explanation: 'The withdraw function moves funds without checking the caller.',
          suggestion: 'Call from.require_auth() before transferring.',
        },
      ],
    });
    const { result, warnings } = parseLlmJson('src/lib.rs', raw);
    expect(warnings).toEqual([]);
    expect(result.summary).toBe('One auth issue found.');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      path: 'src/lib.rs',
      line: 42,
      severity: 'high',
      category: 'missing-auth',
    });
  });

  it('strips markdown code fences before parsing', () => {
    const raw = '```json\n{"summary":"ok","findings":[]}\n```';
    const { result, warnings } = parseLlmJson('src/lib.rs', raw);
    expect(warnings).toEqual([]);
    expect(result.findings).toEqual([]);
  });

  it('returns empty findings and a warning on invalid JSON', () => {
    const { result, warnings } = parseLlmJson('src/lib.rs', 'not json at all {');
    expect(result.findings).toEqual([]);
    expect(warnings.length).toBe(1);
  });

  it('drops findings missing a line number', () => {
    const raw = JSON.stringify({ findings: [{ title: 'x', severity: 'low' }] });
    const { result, warnings } = parseLlmJson('src/lib.rs', raw);
    expect(result.findings).toEqual([]);
    expect(warnings[0]).toMatch(/line number/);
  });

  it('drops findings missing a title', () => {
    const raw = JSON.stringify({ findings: [{ line: 5, severity: 'low' }] });
    const { result, warnings } = parseLlmJson('src/lib.rs', raw);
    expect(result.findings).toEqual([]);
    expect(warnings[0]).toMatch(/title/);
  });

  it('defaults invalid severity to medium with a warning', () => {
    const raw = JSON.stringify({ findings: [{ line: 5, title: 'x', severity: 'apocalyptic' }] });
    const { result, warnings } = parseLlmJson('src/lib.rs', raw);
    expect(result.findings[0].severity).toBe('medium');
    expect(warnings[0]).toMatch(/invalid severity/);
  });

  it('defaults invalid category to other', () => {
    const raw = JSON.stringify({ findings: [{ line: 5, title: 'x', category: 'nonsense' }] });
    const { result } = parseLlmJson('src/lib.rs', raw);
    expect(result.findings[0].category).toBe('other');
  });

  it('ignores endLine values less than line', () => {
    const raw = JSON.stringify({ findings: [{ line: 10, endLine: 5, title: 'x' }] });
    const { result } = parseLlmJson('src/lib.rs', raw);
    expect(result.findings[0].endLine).toBeUndefined();
  });
});
