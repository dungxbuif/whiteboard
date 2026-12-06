---
artifact_type: detail_design
id: WB-MCP-SHARE-UNICODE
status: verified
date: 2026-12-06
---

# Task B: share-link Unicode password validation

Owner authorization: bounded fix and focused tests/docs in this chat; no push or
deploy. Isolated branch `codex/share-link-unicode` starts at `ddaab44`.
Trace: [share-link design](../../tickets/WB-MCP-SHARE-LINKS/DETAIL_DESIGN.md),
[backlog](../../BACKLOG.md), [validation](../../VALIDATION_MATRIX.md),
[public links](../../../architecture/public-links.md),
[human guide](../../../user/agents.md),
[release notes](../../../releases/CHANGELOG.md).

## Investigation and intended behavior (before implementation)

The reviewed failure came from Go validator string `min/max` counting Unicode
code points while MCP and bcrypt use UTF-8 bytes. `ééé` is three code points but
six bytes and must work. This branch already contains the earlier fix: the
anonymous agent DTO has no password validation tags and delegates byte limits
to the usecase; its existing six-byte PostgreSQL regression is present. Do not
claim this old failure is newly reproduced or undo that fix.

Make the agent boundary explicit with a dedicated request DTO and decoder.
Use go-playground validation on the password's byte slice, not the string, for
the existing optional 6–72-byte contract. Keep omitted/empty Go passwords as
unprotected links; MCP's optional password, when supplied, remains 6–72 bytes.
Do not trim, normalize, truncate or rewrite Unicode. Validate request ID/access
through DTO tags, retain strict 4 KiB JSON decoding, and leave expiry/current
authority/receipt enforcement in the existing usecase. The human DTO remains
unchanged. No new API, scope, schema, lock/hash, audit or runtime behavior.

Files owned: share-link portions of `agent_handler.go`, new share-link DTO and
handler tests, a separate PostgreSQL share-link regression test, MCP share-tool
tests and share-link documentation. Do not edit usecases, audit or version files.
The alternative of reusing `domain.CreateShareLink` is rejected because its
string validator would reintroduce the Unicode discrepancy.

## Verification plan

- Focused DTO tests: omitted/empty password, ASCII/Unicode 5/6/72/73-byte bounds,
  astral characters, unchanged combining sequences, invalid IDs/access,
  unknown/trailing JSON and oversized bodies.
- Exact HTTP adapter tests with disposable loopback servers: list GET plus
  cursor/limit and empty body; create POST and exact JSON including Unicode,
  comment flag and expiry; absent optional fields; revoke POST with empty body.
  Reject invalid UTF-8 byte lengths before any Go request.
- Disposable loopback PostgreSQL: authenticated real Go route creates and
  exchanges Unicode passwords, rejects byte-boundary violations without rows,
  and runs existing `TestAgentShare*` regression tests. Test schemas/container
  are removed afterward.
- Reconcile human/agent-readable share docs and record exact commands/results.
  Browser UAT is not required: no frontend changes; HTTP contract is exercised.
  Requirements, ERD and ADR need no change because the established byte
  contract and authority/data model are preserved.

## Evidence and reconciliation

Implementation: the named DTO validates required request ID and view/edit access
using the existing strict decoder. Its password check validates `[]byte` with
`min=6,max=72`; the explicit empty guard preserves the unprotected-link case.
No changes were made to usecases, locks/hashing, audit, MCP implementation,
human DTO or version-history files.

Verification in this isolated worktree (all shell commands prefixed with RTK):

- `rtk go test ./internal/delivery/http/handler -run '^TestDecodeAgentShareLink' -count=1`:
  pass, 24 tests including subtests. Initial tests failed to compile before the
  new DTO/decoder existed. During implementation, the empty-byte-slice case
  exposed validator's non-nil slice `omitempty` behavior; an explicit empty
  string guard fixed that while preserving existing optional-password behavior.
- `rtk go test ./internal/delivery/http/handler -count=1`: pass, 125 tests.
- `rtk proxy ../node_modules/.bin/vitest run src/share-tools.test.ts --maxWorkers=1`
  from `src/mcp`: pass, 14 tests using disposable loopback HTTP servers.
- `rtk proxy env ACCESS_TEST_DATABASE_URL=postgres://postgres:wbtest@127.0.0.1:63125/whiteboard_test go test ./internal/repository/postgres -run '^TestAgentShare' -count=1`
  from `src/backend`: pass, eight top-level tests, including seven new Unicode
  byte-boundary HTTP subcases, real public-session password exchange, existing
  retry/revoke/authority/audit tests and migration-down guards.
- Fixture: `postgres:16-alpine`, container `wb-share-unicode-task-b`, random
  loopback port, `whiteboard_test` database with `pg_trgm` in `public`. Each test
  used a separate disposable schema. Post-test schema count was zero; container
  removal is recorded below.
- Mutation proof: temporarily replaced `Var([]byte(input.Password), ...)` with
  string validation, ran `TestDecodeAgentShareLinkUTF8ByteContract`, and restored
  the file in a `finally` block. Five cases failed as expected: short-code-point
  valid Unicode inputs and the invalid 73-byte Unicode input. This demonstrates
  the tests detect the original bug; it is not a claim the starting branch
  still contained that bug.

Docs review: human guide and public agent Markdown explain byte bounds and no
normalization; public-links architecture records the dedicated agent DTO.
Backlog, context, validation and unreleased notes receive only share-link entries.
Requirements/API routes/schema/ERD/ADR/runtime need no changes: this enforces the
existing contract. Browser UAT is not required for this HTTP-only change.
No production or owner acceptance is claimed. No push or deploy is authorized.

Cleanup: `rtk proxy docker rm -f wb-share-unicode-task-b` passed after tests;
the disposable container was removed. The final restored byte validator passed
the focused 24-test DTO check again. The temporary dependency symlink is removed
before commit; no dependency or lockfile changes are included.
