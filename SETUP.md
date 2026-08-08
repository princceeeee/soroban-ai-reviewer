# SETUP.md — Issues to file

This file lists well-scoped GitHub issues for `soroban-ai-reviewer`, meant to
be copy-pasted individually into GitHub Issues. Each has a clear scope,
pointers to the relevant code, and acceptance criteria so a new contributor
can pick one up without needing a design discussion first.

---

## Issue 1: Add detection for unbounded/unauthorized upgrade (`update_current_contract_wasm`)

**Labels:** `good first issue`, `detection`

**Description**

Soroban contracts can upgrade their own WASM via
`env.deployer().update_current_contract_wasm(new_wasm_hash)`. A contract that
exposes this without an admin/auth check allows anyone to replace the
contract's logic entirely — one of the most severe possible Soroban bugs,
and currently not called out as its own checklist category (it would
currently only be caught, if at all, under the generic `missing-auth`
category).

**Scope**

- Add a new `contract-upgrade` entry to `CHECKLIST_BY_CATEGORY` in
  `src/llm/prompt.ts` describing the pattern: public functions calling
  `update_current_contract_wasm` (or invoking a deployer for self-upgrade)
  without a preceding `require_auth()` against a stored admin address.
- Add `'contract-upgrade'` to the `FindingCategory` union in `src/types.ts`,
  to `VALID_CATEGORIES` in `src/config.ts` and
  `src/llm/parseFindings.ts`, and to `DEFAULT_CONFIG.categories`.
- Add the category to the example `.soroban-review.yml`.
- Add a `CATEGORY_LABEL` entry in `src/github/reviewPoster.ts` so inline
  comments render a readable label instead of the raw category string.

**Acceptance criteria**

- [ ] `npm run typecheck && npm run lint && npm test` pass.
- [ ] A new test in `src/__tests__/` (e.g. `parseFindings.test.ts` or a new
      file) confirms `'contract-upgrade'` round-trips through
      `parseLlmJson` without being downgraded to `'other'`.
- [ ] README's "What it checks" table has a new row for this category.
- [ ] `dist/` rebuilt and committed (`npm run build`).

---

## Issue 2: Add config option for per-category severity overrides

**Labels:** `good first issue`, `config`

**Description**

Today, `min_severity` and `fail_on_severity` in `.soroban-review.yml` are
global. A repo might want `missing-auth` findings to always block the PR
(`fail_on_severity: low` for that category) while treating
`storage-inefficiency` more leniently (`fail_on_severity: high`).

**Scope**

- Add an optional `category_overrides` map to `.soroban-review.yml`, e.g.:
  ```yaml
  category_overrides:
    missing-auth:
      fail_on_severity: low
    storage-inefficiency:
      min_severity: high
  ```
- Extend `SorobanReviewConfig` in `src/types.ts` with an optional
  `categoryOverrides?: Partial<Record<FindingCategory, { minSeverity?: Severity; failOnSeverity?: Severity }>>`.
- Parse and validate it in `src/config.ts` (reuse the existing
  severity-validation helper rather than duplicating it).
- Use it in `src/github/reviewPoster.ts`'s `severityAtLeast` call sites: a
  finding's effective threshold is its category override if present,
  otherwise the global default.

**Acceptance criteria**

- [ ] Tests in `src/__tests__/config.test.ts` cover: no overrides (falls
      back to global), a partial override (only `min_severity` set for one
      category), and an invalid override (bad severity string throws with a
      message naming the category).
- [ ] Tests in `src/__tests__/reviewPoster.test.ts` cover a finding that
      would be dropped by the global `min_severity` but kept because of a
      category override, and vice versa.
- [ ] `.soroban-review.yml` example file documents the new key with a
      comment.
- [ ] `npm run typecheck && npm run lint && npm test` pass; `dist/` rebuilt.

---

## Issue 3: Write test fixtures for reentrancy detection accuracy

**Labels:** `good first issue`, `testing`, `help wanted`

**Description**

The action's detection quality currently has no automated regression
coverage against real Soroban code samples — only unit tests for the
plumbing (config, diff parsing, comment building). We need a small corpus of
realistic Rust snippets with known expected outcomes, so future prompt
changes can be checked against real true/false positives instead of just
"does it still compile."

**Scope**

- Create `fixtures/reentrancy/` with 4-6 small, self-contained Soroban
  contract snippets (as `.rs` files or embedded strings in a test file):
  at least 2 that SHOULD trigger a reentrancy finding (e.g. a token transfer
  followed by a storage write for the same balance) and at least 2 that
  should NOT (e.g. storage updated before the external call — correct
  check-effects-interactions ordering).
- Add a test harness (new file, e.g.
  `src/__tests__/fixtures/reentrancy.test.ts`) that can run these fixtures
  through `provider.review()` against a real provider when an API key is
  present in the environment (`ANTHROPIC_API_KEY`), and is skipped
  (`describe.skip` or `test.skip`) in ordinary CI runs where no key is
  configured, since this project intentionally does not spend API credits
  in every CI run.
- Document in `CONTRIBUTING.md` how to run this suite locally with a real
  key.

**Acceptance criteria**

- [ ] Fixtures live under `fixtures/reentrancy/` with a short comment atop
      each explaining what pattern it represents and the expected outcome.
- [ ] The new test file is skipped gracefully (not failing) when no API key
      env var is set, verified by running `npm test` with no key configured.
- [ ] `CONTRIBUTING.md` has a new "Running fixture-based accuracy tests"
      section.
- [ ] This pattern (fixtures + opt-in test file) is reusable for the other
      four checklist categories in follow-up issues.

---

## Issue 4: Skip re-reviewing files unchanged since the last successful review

**Labels:** `enhancement`, `performance`

**Description**

On a PR with several `synchronize` events (repeated pushes), the action
currently re-sends every matched file to the LLM on every run, even files
untouched since the previous run. This wastes API spend and time on large,
active PRs.

**Scope**

- In `src/github/diff.ts` (or a new module), compare the current run's
  per-file diff hunks (or a hash of `content`) against a marker left by the
  previous run. The simplest storage mechanism: encode a
  `path -> content hash` map into the HTML marker/body of the action's own
  prior review comment (already uniquely identified by the `<!-- soroban-ai-reviewer -->`
  marker in `src/github/reviewPoster.ts`), and read it back via
  `octokit.rest.pulls.listReviews` at the start of the run.
- Files whose hash is unchanged should be skipped for LLM review; their
  prior findings are simply not re-posted (GitHub reviews are immutable, so
  old inline comments remain visible from the earlier review — this only
  avoids duplicate NEW comments and duplicate API spend).
- Add a `core.info` log line reporting how many files were skipped as
  unchanged.

**Acceptance criteria**

- [ ] New unit tests cover: no prior review (nothing skipped), a prior
      review with a matching hash (file skipped), and a prior review with a
      stale/mismatched hash (file re-reviewed).
- [ ] Behavior is opt-out via a new `.soroban-review.yml` boolean,
      `skip_unchanged_files` (default `true`), for repos that want every run
      to be a full fresh review regardless.
- [ ] `npm run typecheck && npm run lint && npm test` pass; `dist/` rebuilt.
- [ ] README's config table documents the new option.

---

## Issue 5: Add a `dry_run` input that logs findings without posting a review

**Labels:** `good first issue`, `enhancement`

**Description**

Repo maintainers evaluating this action for the first time (or tuning
`.soroban-review.yml` thresholds) currently have no way to see what it would
post without actually posting a review to a real PR. A `dry_run` mode would
let them iterate on config safely.

**Scope**

- Add a `dry_run` action input (`action.yml`) and read it in `src/main.ts`.
- When `dry_run: true`, skip the call to `postReview` in
  `src/github/reviewPoster.ts` entirely; instead, `core.info`-log a
  formatted summary of every finding (file, line, severity, category,
  title) and still set the `findings_count` output, but leave `review_event`
  unset and never call `core.setFailed` based on `fail_on_severity`.
- Update `.github/workflows/example-usage.yml` with a commented-out example
  of setting `dry_run: true`.

**Acceptance criteria**

- [ ] `src/main.ts` has a test-covered code path (extract the
      dry-run-vs-post branch into a small testable function if `main.ts`
      itself remains hard to unit test directly) confirming `postReview` is
      not called when `dry_run` is true.
- [ ] Manually verified against a real PR: with `dry_run: true`, Action logs
      show findings but no review appears on the PR.
- [ ] README documents the input in the Inputs table.
- [ ] `npm run typecheck && npm run lint && npm test` pass; `dist/` rebuilt.

---

## Issue 6: Add retry with backoff for transient LLM API errors

**Labels:** `good first issue`, `reliability`

**Description**

`src/llm/anthropicProvider.ts` and `src/llm/openaiProvider.ts` currently
throw immediately on any non-2xx response, including transient `429`
(rate limit) and `5xx` errors that would usually succeed on retry. A single
flaky response currently causes that one file's review to silently fail
(caught and logged as a warning in `src/main.ts`) instead of the finding
actually being produced.

**Scope**

- Add a small shared retry helper (e.g. `src/llm/retry.ts`) implementing
  exponential backoff with jitter, retrying only on `429` and `5xx` status
  codes (not `4xx` auth/validation errors, which won't succeed on retry).
- Use it inside both `createAnthropicProvider` and `createOpenAiProvider`
  around the `fetch` call.
- Make max retries and base delay configurable via optional parameters with
  sensible defaults (e.g. 3 retries, 500ms base) — no new
  `.soroban-review.yml` key is required for v1 of this issue.

**Acceptance criteria**

- [ ] New unit tests (mocking `global.fetch`) confirm: a `429` followed by a
      `200` succeeds and returns the parsed result; a `400` does NOT retry
      and throws immediately; exhausting all retries on repeated `500`s
      still throws a clear error.
- [ ] `npm run typecheck && npm run lint && npm test` pass; `dist/` rebuilt.

---

## Issue 7: Support Gemini as a third LLM provider

**Labels:** `enhancement`, `help wanted`

**Description**

`provider` currently supports `anthropic` and `openai` only. Some
maintainers may already have Google AI Studio / Vertex API credits and want
to use Gemini instead.

**Scope**

- Add `src/llm/geminiProvider.ts` implementing the `LlmProvider` interface
  (same shape as `anthropicProvider.ts`/`openaiProvider.ts`), calling the
  Gemini `generateContent` REST endpoint with response schema/JSON mode.
- Add `'gemini'` to the provider union in `src/types.ts` and
  `src/config.ts`'s validation.
- Wire it into `createProvider` in `src/llm/provider.ts`, requiring a new
  `gemini_api_key` input (`action.yml`, `src/main.ts`).
- Document the new provider value in README and `.soroban-review.yml`.

**Acceptance criteria**

- [ ] `src/__tests__/` includes a test for `createProvider` selecting the
      Gemini implementation when `provider: gemini` and throwing a clear
      error when `gemini_api_key` is missing (mirroring the existing
      Anthropic/OpenAI error-message tests, if present — add them for all
      three providers as part of this issue if not already covered).
- [ ] README's "Usage" and Inputs section mention the new provider and its
      required secret.
- [ ] `npm run typecheck && npm run lint && npm test` pass; `dist/` rebuilt.

---

## Issue 8: Add a Cargo.toml-based signal to the Soroban detection heuristics

**Labels:** `good first issue`, `detection`

**Description**

`src/detector/sorobanPatterns.ts` currently decides "is this Soroban
contract code?" purely from a single file's own content (attribute macros,
`soroban_sdk` imports). This can miss files that are clearly part of a
Soroban contract crate (e.g. a `storage.rs` or `types.rs` helper module with
no macros or direct `soroban_sdk` import of its own, relying on re-exports
from a sibling `lib.rs`) but are still crate-local files that should be
reviewed.

**Scope**

- In `src/github/diff.ts`, when a candidate `.rs` file does NOT match on its
  own content, check whether its crate's `Cargo.toml` (nearest ancestor
  directory containing one) declares a `soroban-sdk` dependency; if so,
  treat the file as a weaker-confidence match (add a `matchReasons` entry
  like `"sibling Cargo.toml declares soroban-sdk"`).
- Fetch the `Cargo.toml` content via the same `fetchFileContent` helper
  already used for source files; cache per-crate-directory within a single
  run to avoid redundant API calls when multiple files share a crate.
- This should be gated behind a new `.soroban-review.yml` boolean,
  `use_cargo_toml_signal` (default `true`), so repos with unusual monorepo
  layouts can disable it if it causes false positives (e.g. matching
  non-contract helper crates that merely depend on `soroban-sdk`
  transitively for shared types).

**Acceptance criteria**

- [ ] New tests in `src/__tests__/` (extending the existing diff-fetching
      tests, mocking Octokit) cover: a file with no direct match but a
      sibling `Cargo.toml` with `soroban-sdk` (included), a file with
      neither signal (excluded), and `use_cargo_toml_signal: false`
      (Cargo.toml is never fetched/considered even when it would match).
- [ ] Cargo.toml content is fetched at most once per unique directory per
      run, verified by asserting the mocked `getContent` call count in
      tests.
- [ ] README's "How file selection works" section documents this
      additional signal and the opt-out config key.
- [ ] `npm run typecheck && npm run lint && npm test` pass; `dist/` rebuilt.

---

## Filing these

Copy each section above (title through its acceptance criteria) into a new
GitHub Issue in this repo, using the title as the issue title and the labels
as GitHub labels. Keep the checkbox lists as literal GitHub task lists (`- [ ]`)
so progress is trackable directly on the issue.
