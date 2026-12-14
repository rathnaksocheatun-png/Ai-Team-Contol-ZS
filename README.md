# AI Team Control Center

Standalone starter for coordinating ChatGPT, Claude, Gemini, and DeepSeek against a manually selected GitHub repository.

## Safety model
- Manual `workflow_dispatch` only; no push, pull-request, schedule, or deployment triggers.
- The workflow is a scaffold and does not call any AI API yet.
- No merge or deployment automation.
- The intended production design requires a trusted backend for OAuth tokens and AI provider secrets. Never put secrets in browser JavaScript.
- Each run must select its target repository explicitly.
- The whole task plan is approved once before execution; merge and deployment remain manual.

## Current status
Phase 1 starter only. GitHub OAuth multi-account storage, provider API adapters, durable cancellation, task queue, PR creation, and tests still need implementation and review.

## Setup
1. Create a new empty GitHub repository named `ai-team-control-center`.
2. Upload the contents of this folder to its default branch.
3. In GitHub, open **Actions** and enable workflows if prompted.
4. Run **AI Team - Manual Task** using `workflow_dispatch`.
5. Do not add provider API keys until the backend security model is implemented and reviewed.

This starter intentionally does not deploy anything.
