/**
 * Heuristics for deciding whether a changed .rs file is (or touches) a
 * Soroban smart contract, as opposed to being unrelated Rust code (build
 * scripts, unrelated workspace crates, plain data structs, etc).
 *
 * We deliberately use several independent signals and OR them together:
 * a real contract almost always trips at least one, and requiring only
 * `#[contract]` would miss files that only touch `#[contractimpl]` blocks
 * or storage helpers without redeclaring the type.
 */

export interface MatchResult {
  matched: boolean;
  reasons: string[];
}

const SOROBAN_ATTRIBUTE_PATTERNS: { pattern: RegExp; reason: string }[] = [
  { pattern: /#\[contract\]/, reason: 'contains #[contract]' },
  { pattern: /#\[contractimpl\]/, reason: 'contains #[contractimpl]' },
  { pattern: /#\[contracttype\]/, reason: 'contains #[contracttype]' },
  { pattern: /#\[contracterror\]/, reason: 'contains #[contracterror]' },
  { pattern: /#\[contractclient\]/, reason: 'contains #[contractclient]' },
  { pattern: /#\[contractargs\]/, reason: 'contains #[contractargs]' },
];

const SOROBAN_IMPORT_PATTERNS: { pattern: RegExp; reason: string }[] = [
  { pattern: /use\s+soroban_sdk::/, reason: 'imports soroban_sdk' },
  { pattern: /extern crate soroban_sdk/, reason: 'extern crate soroban_sdk' },
];

// Files that are almost certainly not the contract logic itself, even if
// they happen to import soroban_sdk transitively (e.g. generated bindings).
const PATH_DENYLIST: RegExp[] = [/(^|\/)target\//, /\bbindings\.rs$/, /\.generated\.rs$/];

/**
 * Inspects a single file's contents (and path) and decides whether it
 * should be treated as Soroban contract code for review purposes.
 */
export function matchesSorobanContract(path: string, content: string): MatchResult {
  const reasons: string[] = [];

  if (!path.endsWith('.rs')) {
    return { matched: false, reasons: [] };
  }

  if (PATH_DENYLIST.some((re) => re.test(path))) {
    return { matched: false, reasons: [] };
  }

  for (const { pattern, reason } of SOROBAN_ATTRIBUTE_PATTERNS) {
    if (pattern.test(content)) {
      reasons.push(reason);
    }
  }

  for (const { pattern, reason } of SOROBAN_IMPORT_PATTERNS) {
    if (pattern.test(content)) {
      reasons.push(reason);
    }
  }

  // Cargo.toml colocated in the same crate declaring soroban-sdk is a weaker
  // signal we don't have file content for here, so it's intentionally left
  // to the caller (diff.ts) which has access to sibling files if needed.

  return { matched: reasons.length > 0, reasons };
}
