import { buildReviewComments } from '../github/reviewPoster';
import { parseHunks } from '../github/hunkParser';
import { ChangedSorobanFile, Finding, SorobanReviewConfig } from '../types';
import { DEFAULT_CONFIG } from '../config';

function makeFile(path: string, patch: string): ChangedSorobanFile {
  return {
    path,
    content: '',
    hunks: parseHunks(patch),
    matchReasons: ['test'],
  };
}

describe('buildReviewComments', () => {
  const config: SorobanReviewConfig = { ...DEFAULT_CONFIG, minSeverity: 'low' };

  it('builds a comment anchored to the exact finding line when commentable', () => {
    const patch = ['@@ -1,3 +1,3 @@', ' fn f() {', '+    let x = 1;', ' }'].join('\n');
    const file = makeFile('src/lib.rs', patch);
    const findings: Finding[] = [
      {
        path: 'src/lib.rs',
        line: 2,
        severity: 'high',
        category: 'unchecked-arithmetic',
        title: 'Unchecked add',
        explanation: 'explanation',
      },
    ];
    const map = new Map([['src/lib.rs', findings]]);
    const comments = buildReviewComments(map, [file], config);
    expect(comments).toHaveLength(1);
    expect(comments[0].line).toBe(2);
    expect(comments[0].path).toBe('src/lib.rs');
    expect(comments[0].body).toContain('Unchecked add');
  });

  it('snaps a finding line to the nearest commentable line when out of hunk range', () => {
    const patch = ['@@ -10,2 +10,2 @@', ' a', '+b'].join('\n');
    const file = makeFile('src/lib.rs', patch);
    const findings: Finding[] = [
      {
        path: 'src/lib.rs',
        line: 999,
        severity: 'medium',
        category: 'other',
        title: 'Far away finding',
        explanation: '',
      },
    ];
    const map = new Map([['src/lib.rs', findings]]);
    const comments = buildReviewComments(map, [file], config);
    expect(comments).toHaveLength(1);
    expect(comments[0].line).toBe(11); // nearest of {10, 11}
  });

  it('drops findings below min_severity', () => {
    const patch = ['@@ -1,1 +1,1 @@', '+x'].join('\n');
    const file = makeFile('src/lib.rs', patch);
    const findings: Finding[] = [
      {
        path: 'src/lib.rs',
        line: 1,
        severity: 'info',
        category: 'other',
        title: 'Trivial',
        explanation: '',
      },
    ];
    const strictConfig: SorobanReviewConfig = { ...config, minSeverity: 'high' };
    const map = new Map([['src/lib.rs', findings]]);
    const comments = buildReviewComments(map, [file], strictConfig);
    expect(comments).toHaveLength(0);
  });

  it('produces a multi-line comment when endLine is set and anchorable', () => {
    const patch = ['@@ -1,4 +1,4 @@', '+a', '+b', '+c', ' d'].join('\n');
    const file = makeFile('src/lib.rs', patch);
    const findings: Finding[] = [
      {
        path: 'src/lib.rs',
        line: 1,
        endLine: 3,
        severity: 'critical',
        category: 'reentrancy',
        title: 'Multi-line reentrancy',
        explanation: '',
      },
    ];
    const map = new Map([['src/lib.rs', findings]]);
    const comments = buildReviewComments(map, [file], config);
    expect(comments[0].start_line).toBe(1);
    expect(comments[0].line).toBe(3);
  });
});
