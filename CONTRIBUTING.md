# Contributing to soroban-ai-reviewer

Thanks for considering a contribution! This project is an early-stage,
real-but-small linter/reviewer for Soroban contract PRs, and there's a lot of
useful, well-scoped work available — see [SETUP.md](SETUP.md) for a list of
concrete issues with acceptance criteria if you're looking for where to
start.

## Getting set up

```bash
git clone https://github.com/coolhillblack/soroban-ai-reviewer
cd soroban-ai-reviewer
npm install
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # jest
npm run build       # bundles dist/index.js via @vercel/ncc
```

Node 20+ is required (matches the `node20` Actions runtime this project
targets).

## Project layout

```
src/
  main.ts                    Action entrypoint: wires everything together
  config.ts                  .soroban-review.yml loading/validation
  types.ts                   Shared domain types
  detector/
    sorobanPatterns.ts       Heuristics for "is this file Soroban contract code?"
  github/
    client.ts                Octokit + pull_request event context
    diff.ts                  Fetches changed files, filters, attaches content+hunks
    hunkParser.ts             Parses GitHub's per-file unified diff patches
    reviewPoster.ts           Turns findings into GitHub inline review comments
  llm/
    provider.ts               Provider factory (reads config, picks implementation)
    anthropicProvider.ts       Anthropic Messages API implementation
    openaiProvider.ts          OpenAI Chat Completions API implementation
    prompt.ts                  System prompt + Soroban security checklist text
    parseFindings.ts           Validates/parses the LLM's JSON response
  __tests__/                  Jest tests (see below)
```

## Making a change

1. Open an issue first (or claim one from [SETUP.md](SETUP.md)) so we don't
   duplicate work.
2. Write or update tests alongside any behavior change — `npm test` must
   pass, and coverage on the file you touched shouldn't drop.
3. `npm run lint` and `npm run typecheck` must pass with no errors.
4. If your change touches `src/`, run `npm run build` and commit the
   resulting `dist/` changes in the same PR — CI checks that `dist/` matches
   what `npm run build` produces from `src/`, and will fail the PR
   otherwise.
5. Open a PR against `main`. Once merged and tagged, downstream repos
   pinning `@v1` (a moving major-version tag) pick up the change
   automatically; repos pinning an exact SHA or version do not, by design.

## Adding a new detection category

The checklist categories are intentionally centralized so adding one touches
a small, predictable set of files:

1. Add the category to the `FindingCategory` union in `src/types.ts`.
2. Add its checklist text to `CHECKLIST_BY_CATEGORY` in `src/llm/prompt.ts`.
3. Add it to `VALID_CATEGORIES` in `src/config.ts` and
   `src/llm/parseFindings.ts`.
4. Add it to `DEFAULT_CONFIG.categories` in `src/config.ts` if it should run
   by default, and to the example `.soroban-review.yml`.
3. Add a test fixture demonstrating a true positive (and, ideally, a
   near-miss that should NOT trigger) — see
   [SETUP.md](SETUP.md) issue "Write test fixtures for reentrancy detection"
   for the pattern to follow with other categories.

## Adding a new LLM provider

Implement the `LlmProvider` interface (`src/types.ts`) the same way
`src/llm/anthropicProvider.ts` and `src/llm/openaiProvider.ts` do, wire it
into `createProvider` in `src/llm/provider.ts`, extend the `provider` union
in `src/types.ts`/`src/config.ts`, and document the new `provider:` value in
the README and `.soroban-review.yml`.

## Reporting bugs / false positives

Please include: the Soroban contract snippet (redacted if needed) that
triggered the false positive or was missed, the `.soroban-review.yml` in use
(if non-default), and which provider/model. False positives and false
negatives against real Soroban patterns are the most valuable bug reports
this project can get.

## Code of conduct

Be respectful, assume good faith, and keep discussion focused on the code.
