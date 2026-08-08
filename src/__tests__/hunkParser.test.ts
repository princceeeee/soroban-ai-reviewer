import { nearestCommentableLine, parseHunks } from '../github/hunkParser';

describe('parseHunks', () => {
  it('returns an empty array for undefined patch', () => {
    expect(parseHunks(undefined)).toEqual([]);
  });

  it('parses a single hunk with additions and context lines', () => {
    const patch = [
      '@@ -10,3 +10,4 @@ impl Contract {',
      '     pub fn withdraw(env: Env, amount: i128) {',
      '+        let bal = get_balance(&env);',
      '         transfer(&env, amount);',
      '     }',
    ].join('\n');

    const hunks = parseHunks(patch);
    expect(hunks).toHaveLength(1);
    expect(hunks[0].newStart).toBe(10);
    expect(hunks[0].newLines).toBe(4);
    // line 10: context "pub fn withdraw..."
    // line 11: added "let bal..."
    // line 12: context "transfer..."
    // line 13: context "}"
    expect([...hunks[0].commentableLines].sort((a, b) => a - b)).toEqual([10, 11, 12, 13]);
  });

  it('excludes removed lines from commentable lines', () => {
    const patch = [
      '@@ -1,4 +1,3 @@',
      ' fn f() {',
      '-    let x = 1;',
      '-    let y = 2;',
      '+    let z = 3;',
      ' }',
    ].join('\n');
    const hunks = parseHunks(patch);
    // new file: line1 "fn f()", line2 "let z=3", line3 "}"
    expect([...hunks[0].commentableLines].sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it('parses multiple hunks in one patch', () => {
    const patch = [
      '@@ -1,2 +1,2 @@',
      ' fn a() {}',
      '+// added',
      '@@ -20,2 +21,2 @@',
      ' fn b() {}',
      '+// added 2',
    ].join('\n');
    const hunks = parseHunks(patch);
    expect(hunks).toHaveLength(2);
    expect(hunks[1].newStart).toBe(21);
  });

  it('handles "no newline at end of file" marker lines', () => {
    const patch = ['@@ -1,1 +1,1 @@', '-foo', '+bar', '\\ No newline at end of file'].join('\n');
    const hunks = parseHunks(patch);
    expect(hunks).toHaveLength(1);
    expect([...hunks[0].commentableLines]).toEqual([1]);
  });
});

describe('nearestCommentableLine', () => {
  it('returns the exact line if commentable', () => {
    const patch = ['@@ -1,3 +1,3 @@', ' a', '+b', ' c'].join('\n');
    const hunks = parseHunks(patch);
    expect(nearestCommentableLine(hunks, 2)).toBe(2);
  });

  it('returns the nearest commentable line when the exact line is not in the diff', () => {
    const patch = ['@@ -10,2 +10,2 @@', ' a', '+b'].join('\n');
    const hunks = parseHunks(patch);
    // commentable lines are 10, 11; asking for 50 should return 11 (closest)
    expect(nearestCommentableLine(hunks, 50)).toBe(11);
  });

  it('returns undefined when there are no hunks', () => {
    expect(nearestCommentableLine([], 5)).toBeUndefined();
  });
});
