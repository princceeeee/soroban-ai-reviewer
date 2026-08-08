import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DEFAULT_CONFIG, loadConfig } from '../config';

function writeTempConfig(content: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soroban-review-'));
  const file = path.join(dir, '.soroban-review.yml');
  fs.writeFileSync(file, content);
  return file;
}

describe('loadConfig', () => {
  it('returns defaults when the file does not exist', () => {
    const config = loadConfig('/nonexistent/.soroban-review.yml');
    expect(config).toEqual(DEFAULT_CONFIG);
  });

  it('merges partial user config over defaults', () => {
    const file = writeTempConfig(`
      provider: openai
      min_severity: high
    `);
    const config = loadConfig(file);
    expect(config.provider).toBe('openai');
    expect(config.minSeverity).toBe('high');
    // untouched defaults should remain
    expect(config.maxFiles).toBe(DEFAULT_CONFIG.maxFiles);
    expect(config.ignorePatterns).toEqual(DEFAULT_CONFIG.ignorePatterns);
  });

  it('parses ignore/include globs and categories', () => {
    const file = writeTempConfig(`
      ignore:
        - "**/vendor/**"
      include:
        - "contracts/**"
      categories:
        - reentrancy
        - missing-auth
    `);
    const config = loadConfig(file);
    expect(config.ignorePatterns).toEqual(['**/vendor/**']);
    expect(config.includePatterns).toEqual(['contracts/**']);
    expect(config.categories).toEqual(['reentrancy', 'missing-auth']);
  });

  it('throws on an invalid provider', () => {
    const file = writeTempConfig('provider: cohere');
    expect(() => loadConfig(file)).toThrow(/provider/);
  });

  it('throws on an invalid severity', () => {
    const file = writeTempConfig('min_severity: extreme');
    expect(() => loadConfig(file)).toThrow(/min_severity/);
  });

  it('throws on a non-list ignore field', () => {
    const file = writeTempConfig('ignore: "**/vendor/**"');
    expect(() => loadConfig(file)).toThrow(/ignore/);
  });

  it('throws on a non-positive max_files', () => {
    const file = writeTempConfig('max_files: 0');
    expect(() => loadConfig(file)).toThrow(/max_files/);
  });
});
