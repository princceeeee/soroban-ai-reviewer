import { FindingCategory } from '../types';

const CHECKLIST_BY_CATEGORY: Record<Exclude<FindingCategory, 'other'>, string> = {
  reentrancy: `REENTRANCY
- External calls (env.invoke_contract, token client transfers, cross-contract calls) made
  before this contract's own state (storage) is updated for the same invocation (check-effects-interactions violation).
- Callback-style patterns (e.g. approve-then-call, transfer-then-notify) where a callee could
  re-enter a public/contractimpl function and observe stale storage.
- Missing re-entrancy guards around functions that both mutate storage and call out to
  another contract or token.`,
  'missing-auth': `MISSING AUTHORIZATION CHECKS
- Public #[contractimpl] functions that mutate storage, transfer value, or change
  ownership/admin state without calling require_auth() or require_auth_for_args() on the
  relevant Address.
- Admin-only or privileged functions (set_admin, upgrade, pause, mint, withdraw, set_fee, etc.)
  reachable without verifying the caller against a stored admin/owner address.
- Authorization checks that verify the wrong address (e.g. checking env.current_contract_address()
  instead of a passed-in caller, or checking an address that was never validated against storage).`,
  'unchecked-arithmetic': `UNCHECKED ARITHMETIC
- Plain +, -, *, / on i128/u128/i64/u64/u32 balance, amount, or supply values without
  checked_add/checked_sub/checked_mul or equivalent overflow/underflow handling.
- Subtraction of balances/amounts that could underflow if the check ordering is wrong
  (e.g. subtracting before validating sufficient balance).
- Division where the divisor could be zero (fee calculations, share/ratio math).
- Casts that narrow an integer type (as i32, as u32) that could silently truncate a
  larger balance/amount value.`,
  'storage-inefficiency': `STORAGE COST INEFFICIENCIES
- Reading or writing large/composite values from persistent storage inside a loop, when
  they could be read/written once outside the loop.
- Using persistent storage for values that are only needed within a single invocation
  (should use instance or temporary storage instead) or vice versa (state that should
  persist beyond the current ledger's TTL living in temporary storage).
- Storing redundant or derivable data instead of computing it, inflating storage
  entry size/rent (extend_ttl / bump costs).
- Missing or clearly wrong TTL extension (extend_ttl, bump) for storage entries that
  need to survive but are never refreshed, risking unexpected archival/eviction.`,
  'panic-condition': `PANIC CONDITIONS
- unwrap(), expect(), or panic!() reachable on attacker-influenced input (e.g. unwrap on a
  Map::get for a key that may not exist, unwrap on a user-supplied Option/Result).
- Array/vector indexing ([i]) with an index derived from input, without a prior bounds check.
- Integer arithmetic that panics on overflow in debug/overflow-checked builds without an
  explicit checked/saturating alternative, where a panic would halt a multi-step operation
  in an inconsistent state.`,
};

export function buildChecklist(categories: FindingCategory[]): string {
  const sections = categories
    .filter((c): c is Exclude<FindingCategory, 'other'> => c !== 'other')
    .map((c) => CHECKLIST_BY_CATEGORY[c])
    .filter(Boolean);
  return sections.join('\n\n');
}

export const SYSTEM_PROMPT = `You are a senior smart-contract security auditor specializing in Stellar Soroban
contracts written in Rust. You review pull request diffs for Soroban smart contracts
and report only concrete, well-founded findings -- not generic Rust style advice.

Ground rules:
- Only report issues that are actually reachable given the code shown. If you are
  not sure a pattern is exploitable, lower its severity instead of omitting context.
- Every finding MUST reference an exact line number from the NEW (post-change) version
  of the file, matching the line numbers shown in the numbered source below.
- Do not invent line numbers. If you cannot pin an issue to a specific line, attach it
  to the most relevant line (e.g. the function signature) and say so in the explanation.
- Do not repeat the same finding for multiple near-identical lines; pick the clearest one.
- Prefer fewer, high-confidence findings over many speculative ones.
- Respond with ONLY a JSON object (no markdown fences, no prose before or after) matching
  this shape:

{
  "summary": "one or two sentence overall risk assessment of this file's diff",
  "findings": [
    {
      "line": 42,
      "endLine": 45,
      "severity": "critical" | "high" | "medium" | "low" | "info",
      "category": "reentrancy" | "missing-auth" | "unchecked-arithmetic" | "storage-inefficiency" | "panic-condition",
      "title": "short imperative summary, e.g. 'Missing require_auth on withdraw'",
      "explanation": "why this is a real problem in this specific code, 2-4 sentences",
      "suggestion": "concrete fix, e.g. exact function call or pattern to add"
    }
  ]
}

If there are no genuine findings, return {"summary": "...", "findings": []}.`;

export function buildUserPrompt(args: {
  path: string;
  fullContent: string;
  diffText: string;
  checklist: string;
}): string {
  const numbered = args.fullContent
    .split('\n')
    .map((line, idx) => `${idx + 1}\t${line}`)
    .join('\n');

  return `File under review: ${args.path}

SECURITY CHECKLIST TO APPLY:
${args.checklist}

--- FULL FILE (NEW VERSION, LINE-NUMBERED) ---
${numbered}
--- END FULL FILE ---

--- DIFF FOR THIS FILE (context; line numbers on the right are NEW-file line numbers) ---
${args.diffText}
--- END DIFF ---

Focus your findings on code that changed in the diff above, but you may use the full
file for context (e.g. to check whether a require_auth call happens elsewhere in the
same function, or whether storage state used by a modified line is defined elsewhere).
Only flag pre-existing (unchanged) code if the diff directly makes it newly reachable
or newly dangerous.`;
}
