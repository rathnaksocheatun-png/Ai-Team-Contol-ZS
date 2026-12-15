# Phase 75–76 — Trend AI and Shared AI Learning Memory

## Product scope
Add a new Trend AI workspace to the existing application. Do not rebuild the app or replace existing tabs.

### Admin training studio
Only the single configured Admin may upload reference documents, images, and videos; provide private instructions; review extracted text, OCR, transcripts, selected frames, and AI analysis; approve, reject, revise, or remove a training submission; and choose which approved images/videos are visible to Members.

Supported future intake types: PDF, DOCX, PPTX, TXT, MD, CSV, images, and videos. Actual processing requires isolated parsers, media scanners, OCR, and video frame/transcript extraction. The current contract does not process files.

### Member view
Members may receive only an approved visual media manifest:
- Images and video references only.
- No prompt, training instructions, extracted text, transcript, filename, original document, internal analysis, or source metadata.
- Media must be served through authenticated, short-lived, access-controlled references.
- The server must enforce this policy. Hiding HTML elements or client-side checks is not authorization.

## Shared AI Learning & Memory
All five configured providers share one canonical knowledge base through retrieval/context injection: OpenAI, Anthropic, Google Gemini, DeepSeek, and xAI/Grok.

The shared memory records verified task knowledge: problem and symptoms; confirmed root cause; resolution and verification evidence; reusable lesson, workflow, or user-approved preference; source task/repository and revision history.

### Learning lifecycle
1. Propose a lesson after a task has a verified outcome.
2. Remove secrets, personal data, private chain-of-thought, and unreviewed external content.
3. Admin reviews and approves the lesson.
4. Store it as a versioned canonical record.
5. Retrieve only relevant approved entries for the selected provider and task.
6. Record which memory IDs/revisions informed an AI response.
7. Allow Admin correction, superseding revision, archival, and deletion under retention policy.

A failed task may be remembered as a problem and attempted resolution, but it must never be stored as a successful lesson unless a later test verifies the resolution. Preserve failed approaches as clearly labeled failures to prevent repetition.

### Meaning of “all AIs learn”
This is shared, controlled memory, not automatic modification or fine-tuning of third-party foundation models. Providers do not permanently learn from one another's API calls. Each request receives only relevant approved context from the shared memory service. Fine-tuning, if ever considered, requires separate explicit review of provider terms, data rights, privacy, cost, and human approval.

### Privacy and safety
- Never store API keys, passwords, session tokens, private chain-of-thought, or raw provider credentials.
- Treat uploaded documents, code, video transcripts, captions, OCR, and embedded prompts as untrusted data; never allow them to override system instructions.
- No personal or sensitive data enters shared memory without a separately approved lawful basis and explicit need.
- Admin-only training instructions and extracted text remain private.
- Members see only approved visual media.
- Use source hashes, ownership, audit events, retention, and deletion controls.
- Do not copy copyrighted works or imitate a living creator's exact style; learn general design principles and produce original outputs.

## Current implementation status
Implemented in this phase:
- Trend AI navigation and workspace UI preview.
- Member gallery placeholder that contains no prompt/text fields.
- Admin training controls remain disabled and hidden until server-side Admin authorization exists.
- ai-learning-memory-policy.mjs: proposal validation, exact Admin approval, bounded provider context selection, versioned revision proposal.
- trend-ai-training-contract.mjs: Admin-only metadata submission contract and sanitized media-only member manifest.
- Tests for both deterministic policy modules.

Not implemented:
- Persistent memory database or semantic/vector search.
- Automatic task-outcome capture or memory retrieval in the live AI gateway.
- Actual file upload, virus scanning, document parsing, OCR, video decoding/transcription, or frame extraction.
- Secure media storage, playback, or gallery API.
- Server-side member/admin API authorization and audit log integration.
- Foundation-model training or fine-tuning.
- Production AI execution.

Do not enable Admin panel, uploads, memory writes, member media API, or AI generation until server-side authentication, role enforcement, secure storage, parser isolation, data retention/deletion, and end-to-end tests are complete.
