import { matchesSorobanContract } from '../detector/sorobanPatterns';

describe('matchesSorobanContract', () => {
  it('matches a file with #[contract]', () => {
    const content = `
      #[contract]
      pub struct TokenContract;
    `;
    const result = matchesSorobanContract('src/lib.rs', content);
    expect(result.matched).toBe(true);
    expect(result.reasons).toContain('contains #[contract]');
  });

  it('matches a file with #[contractimpl] only', () => {
    const content = `
      #[contractimpl]
      impl TokenContract {
        pub fn init(env: Env) {}
      }
    `;
    const result = matchesSorobanContract('src/impl.rs', content);
    expect(result.matched).toBe(true);
    expect(result.reasons).toContain('contains #[contractimpl]');
  });

  it('matches a file that only imports soroban_sdk', () => {
    const content = `use soroban_sdk::{contracttype, Env};`;
    const result = matchesSorobanContract('src/storage.rs', content);
    expect(result.matched).toBe(true);
    expect(result.reasons.some((r) => r.includes('soroban_sdk'))).toBe(true);
  });

  it('does not match unrelated Rust files', () => {
    const content = `
      pub fn add(a: i32, b: i32) -> i32 {
        a + b
      }
    `;
    const result = matchesSorobanContract('src/math.rs', content);
    expect(result.matched).toBe(false);
  });

  it('does not match non-.rs files even with matching text', () => {
    const content = `#[contract]`;
    const result = matchesSorobanContract('README.md', content);
    expect(result.matched).toBe(false);
  });

  it('excludes generated bindings files', () => {
    const content = `use soroban_sdk::contractimport;`;
    const result = matchesSorobanContract('src/bindings.rs', content);
    expect(result.matched).toBe(false);
  });

  it('excludes files under target/', () => {
    const content = `#[contract]`;
    const result = matchesSorobanContract('target/debug/build/foo/contract.rs', content);
    expect(result.matched).toBe(false);
  });

  it('collects multiple match reasons', () => {
    const content = `
      use soroban_sdk::{contract, contractimpl, Env};
      #[contract]
      pub struct C;
      #[contractimpl]
      impl C {}
    `;
    const result = matchesSorobanContract('src/lib.rs', content);
    expect(result.matched).toBe(true);
    expect(result.reasons.length).toBeGreaterThanOrEqual(3);
  });
});
