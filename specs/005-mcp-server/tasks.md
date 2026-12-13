# Tasks: Read-only MCP server

**Feature**: 005-mcp-server | **Spec**: ./spec.md | **Plan**: ./plan.md

## Phase 1: Foundational

- [x] T001 Pin `@modelcontextprotocol/sdk` and `zod` in `package.json`; add
      `npm run mcp`.
- [x] T002 Export `sanitizeField` from `scripts/lib/sanitize.js`.
- [x] T003 Add `scripts/lib/mcp-data.js`: bounded HTTPS and `--data-dir`
      loading, re-sanitize, re-aggregate, slug check.
- [x] T004 Add `scripts/lib/issue-form.js`: read field ids, labels, types,
      options and the title from an issue form.

## Phase 2: User Stories 1–2 — Read tools (P1)

- [x] T010 Add `scripts/lib/mcp-tools.js`: `listProducts`, `searchItems`,
      `getItem`, `getBestSettings`, `getStats`.
- [x] T011 Add `scripts/mcp-server.js`: SDK tool registration with read-only
      annotations, prefixed errors, `--data-dir`, `--help`, stdio transport.

## Phase 3: User Story 3 — Review draft (P2)

- [x] T020 Add `scripts/lib/review-draft.js` and the `draft_review` tool.

## Phase 4: Tests and docs

- [x] T030 Tests: hostile data, fetch limits, search and filters, item lookup,
      best settings and tea `not_supported`, stats, form parsing for both
      products, draft mapping, in-memory client and stdio round trip.
- [x] T031 Document setup and the tools, with Copilot CLI and VS Code examples,
      in `README.md` and `.github/copilot-instructions.md`.
