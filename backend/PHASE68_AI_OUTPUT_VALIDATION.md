# Phase 68 — AI Output Validation System

Status: deterministic response-envelope validation is integrated into the provider gateway. It is not a semantic truth checker and does not authorize tools, GitHub writes, merges, or deployments.

## Validation boundary

Every successful provider adapter response passes through `validateAIProviderOutput` before the gateway returns it to its caller.

Checks:
- response is a plain object-like envelope (arrays/null rejected);
- provider ID and model exactly match the selected profile;
- content is non-empty text, within a bounded size, and contains no disallowed control characters;
- a long server-resolved credential is not echoed in the response;
- usage metadata is null or contains only non-negative safe integer token counters;
- JSON parses only when the caller explicitly sets `outputFormat: "json"`.

Invalid results throw `AIProviderOutputValidationError` with a stable machine-readable `code` and category `invalid_output`. The gateway does not silently repair, retry, or pass through invalid output.

## What this does not prove

A structurally valid response may still be inaccurate, incomplete, unsafe, out of scope, or based on fabricated evidence. This validator does not prove:
- factual correctness or citation authenticity;
- that generated code is safe or preserves all project features;
- that an AI followed the role or prompt injection rules;
- that tests passed or a task is complete;
- that an operation is approved.

Those claims require independent source inspection, deterministic tests, diff/scope review, output-specific validators, and separate human approvals. AI self-attestation is not evidence.

## Existing project preservation

The mandatory Existing Project First policy remains in all provider system prompts and roles. For code changes, the later review stage must compare the actual diff against the approved scope, flag deletions and unrelated file changes, and run relevant regression tests. A text response alone cannot prove that an existing App, Website, or Bot was preserved.

## Safety and rollout

- Invalid provider output is blocked at the gateway boundary.
- No automatic second-provider review is added here; it could expose user data to another provider and would not constitute proof.
- No tool permissions, GitHub write permissions, worker enablement, merge, or deployment behavior is changed.
- Production worker remains disabled pending separate execution, authorization, persistence, and end-to-end security review.
