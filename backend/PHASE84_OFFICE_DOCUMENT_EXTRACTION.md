# Phase 84 — DOCX and PPTX Extraction Contract

## Implemented
- Adds a bounded normalized extraction contract for structured results from a separately isolated OOXML parser.
- Supports DOCX section paragraphs and table cells.
- Supports PPTX slide paragraphs and table cells.
- Preserves run-concatenated text, section/slide order, unit number, block index, and table row/column provenance.
- Flags unsupported charts, images, diagrams, and other objects instead of silently dropping them.
- Converts extracted records to the existing Admin-review evidence shape; all output remains untrusted and pending review.

## Limits
- Up to 500 sections/slides, 500 blocks per unit, 500 runs per block.
- 20,000 characters per text run and 2 million aggregate text characters.
- Tables bounded to 200 rows and 50 columns with rectangular shape.

## Important limitations
- This is not a DOCX/PPTX ZIP or XML parser and does not read uploaded bytes.
- It does not extract notes, chart values, images, SmartArt, comments, hyperlinks, fields, formulas, or animation metadata.
- Such objects must be preserved or explicitly reported by a future isolated parser; this contract never authorizes dropping them.
- The existing PPTX package inspector is only a bounded package preflight and is not connected to this contract.
- No upload route, storage, parser process, AI analysis, persistence, or UI activation is added.
