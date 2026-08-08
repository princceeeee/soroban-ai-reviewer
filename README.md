# soroban-ai-reviewer

An AI-powered security reviewer for **Stellar Soroban** smart contract pull
requests, packaged as a GitHub Action. It finds the changed `.rs` files that
are actually Soroban contract code, sends the diff (plus a Soroban-specific
security checklist) to an LLM, and posts the results as **inline PR review
comments** anchored to exact lines — the same review experience you'd get
from a human auditor leaving comments on your diff.

```
Contract PR opened/updated
        │
        ▼
Filter changed .rs files → keep only Soroban contract code
        │  (#[contract], #[contractimpl], #[contracttype], soroban_sdk imports)
        ▼
Build diff hunks + fetch full file content
        │
        ▼
LLM review per file (Anthropic or OpenAI) against a Soroban security checklist
        │
        ▼
GitHub Pull Request Review API → inline comments anchored to line numbers
```

## Why not just use `cargo clippy` / `cargo audit` / a generic AI PR bot?

This is the question any reviewer for this program should be asking, so it's
worth answering directly.

**Generic Rust linters check Rust, not Soroban.** `clippy` and `cargo-audit`
operate at the level of the Rust language and its crate ecosystem: dead code,
unidiomatic patterns, known-vulnerable dependency versions. None of them know
what a Soroban contract *is*. They cannot tell you that a public
`#[contractimpl]` function transfers tokens without calling `require_auth()`,
because "authorization" in Soroban is a runtime/host concept
(`Address::require_auth`) that has nothing to do with Rust's type system or
borrow checker — clippy has no lint category for it, and never will, because
it isn't a Rust-language concern.

**Generic AI PR review bots don't know Soroban's specific failure modes.**
A general-purpose "review my PR" bot will happily comment on naming and
error handling, but it isn't primed with the actual vocabulary of Soroban
contract bugs: the difference between `require_auth()` and
`require_auth_for_args()`, why `checked_add`/`checked_sub` matter more here
than in typical Rust (fixed-width `i128` balances, no automatic overflow
panics in release builds unless explicitly configured), how persistent vs.
instance vs. temporary storage cost and TTL/eviction (`extend_ttl`) trade off
against each other, or what a check-effects-interactions violation looks like
across a cross-contract `env.invoke_contract` call. This action's prompt is
built entirely around those specifics (see
[`src/llm/prompt.ts`](src/llm/prompt.ts)) — it is a Soroban auditor's
checklist, not a generic "find bugs" prompt.

**Soroban has no equivalent of Slither/Mythril yet.** In the EVM/Solidity
world, static analyzers like Slither encode years of accumulated
reentrancy/access-control heuristics as compiler-level static analysis.
Soroban's tooling ecosystem is younger and doesn't have a mature static
analyzer for these patterns yet. An LLM primed with the right checklist is a
practical stopgap: it can reason about intent ("this function moves value —
should it require auth?") in a way pattern-matching static analysis can't,
while a purpose-built Soroban static analyzer matures.

**What this action does NOT replace:** a professional smart-contract audit
before mainnet deployment, `cargo clippy` (still run this — it catches real
Rust-level issues), or your own judgment. It's a fast, always-on first pass
that catches the classes of bugs listed below *before* a human reviewer even
opens the diff.

## What it checks

| Category | Examples |
|---|---|
| **Reentrancy** | Cross-contract/token calls made before this contract's own storage is updated (check-effects-interactions violations); missing reentrancy guards around callback-style flows |
| **Missing authorization** | Public functions that mutate storage, move value, or change admin/owner state without `require_auth()` / `require_auth_for_args()`; auth checks against the wrong address |
| **Unchecked arithmetic** | Plain `+`/`-`/`*`/`/` on balance/amount/supply values instead of `checked_add`/`checked_sub`/`checked_mul`; division by a possibly-zero value; narrowing casts that can truncate |
| **Storage inefficiencies** | Repeated large storage reads/writes inside loops; wrong storage durability (persistent vs. instance vs. temporary); missing/incorrect `extend_ttl` leading to unexpected eviction |
| **Panic conditions** | `unwrap()`/`expect()`/`panic!()` reachable on attacker-influenced input; unchecked indexing; overflow panics that leave multi-step operations in an inconsistent state |

The full checklist text sent to the model lives in
[`src/llm/prompt.ts`](src/llm/prompt.ts) and is configurable per-category via
`.soroban-review.yml`.

## Usage

Add a workflow to the repo you want reviewed (see
[`.github/workflows/example-usage.yml`](.github/workflows/example-usage.yml)
for the full copy-pasteable version):

```yaml
name: Soroban AI Review
on:
  pull_request:
    types: [opened, synchronize, reopened]
permissions:
  contents: read
  pull-requests: write
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: coolhillblack/soroban-ai-reviewer@v1
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
          anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}
```

Then add a `.soroban-review.yml` at the repo root (or don't — sensible
defaults apply; see the fully-commented example shipped at
[`.soroban-review.yml`](.soroban-review.yml) in this repo):

```yaml
provider: anthropic        # or "openai"
min_severity: low          # inline-comment threshold
fail_on_severity: high      # REQUEST_CHANGES threshold
ignore:
  - "**/tests/**"
max_files: 25
```

### Inputs

| Input | Required | Description |
|---|---|---|
| `github_token` | yes | Token used to read the diff and post the review. Usually `secrets.GITHUB_TOKEN`. |
| `anthropic_api_key` | if `provider: anthropic` | Anthropic API key. |
| `openai_api_key` | if `provider: openai` | OpenAI API key. |
| `provider` | no | Overrides `provider` from `.soroban-review.yml`. |
| `model` | no | Overrides `model` from `.soroban-review.yml`. |
| `config_path` | no | Path to config file. Default `.soroban-review.yml`. |

### Outputs

| Output | Description |
|---|---|
| `findings_count` | Total findings across all reviewed files. |
| `review_event` | `COMMENT` or `REQUEST_CHANGES`. |
| `review_url` | URL of the posted GitHub review. |

## How file selection works

Not every `.rs` file in a Soroban repo is contract code (workspaces often mix
contracts, test helpers, and unrelated crates). Rather than reviewing every
Rust file, the action only sends files that match at least one heuristic in
[`src/detector/sorobanPatterns.ts`](src/detector/sorobanPatterns.ts):
`#[contract]`, `#[contractimpl]`, `#[contracttype]`, `#[contracterror]`,
`#[contractclient]`, or a `use soroban_sdk::` import — while excluding
`target/`, generated bindings, and anything matched by `ignore:` globs in
config. This keeps review focused (and LLM spend proportional to actual
contract surface area, not every crate in the workspace).

## How inline comments get anchored to the right line

GitHub's Pull Request Review API only accepts inline comments on lines that
are actually part of the diff. The action parses each file's unified diff
into hunks ([`src/github/hunkParser.ts`](src/github/hunkParser.ts)), tracks
exactly which new-file line numbers are commentable, and snaps every LLM
finding to the nearest valid line if the model's reported line falls outside
the diff (rare, but LLMs occasionally cite a line number 1-2 off). Findings
are posted as a single multi-comment `pulls.createReview` call — not one
comment per API request — so a PR gets one clean review event.

## Local development

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build   # bundles src/ + dependencies into dist/index.js via @vercel/ncc
```

`dist/index.js` is checked into the repo (this is standard practice for
JavaScript/TypeScript GitHub Actions, since Actions runs `dist/index.js`
directly with no build step). CI verifies `dist/` is regenerated and
committed for every PR.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Good-first-issue-sized work items
with acceptance criteria are listed in [SETUP.md](SETUP.md) (to be filed as
GitHub Issues).

## License

[MIT](LICENSE)
