# Relative native element move: local verification

Date: 2026-12-06. Branch: `feature/wb-app-wide-mcp`. Status: local candidate, not a production release.

## Contract and observed result

`move_element` is the 76th local MCP tool. It sends one `element-move` command through the signed Go bridge to the authoritative Node scene writer. The payload names one live element and `front`/`back`, or `before`/`after` with a live sibling anchor. Bound text travels with its container; a frame travels with descendants. The writer preserves unrelated relative order and does not change element fields or presentation order. Go migration `000062` adds the auditable tool and prevents rollback after its audit rows exist.

The 30,000-rectangle PostgreSQL scene test first failed: the 256 MiB candidate validation worker exhausted its heap. With a 512 MiB old-generation limit and six-second worker deadline, validation finished but the five-second signed decision expired before durable commit. A 15-second signed decision lifetime in Go and Node then allowed the full mutation to commit. The Go and MCP command transports permit up to 20 seconds while read requests retain shorter timeouts. The worker pool remains limited to two workers and a finite queue; exact ACL, scene, action, payload hash and sequence checks still run. The 30,000-element test completed in 9.46 seconds including fixture setup and durable reload; its command path assertion was under 10 seconds. The serialized command was under 1 KiB. The unit test confirmed the Yjs order update for a one-element move was under 100 KiB. These are local measurements, not a production latency guarantee. A concurrent lock-wait measurement for this large move remains open.

Independent review found and prompted fixes for the shorter Go/MCP transport timeouts, repeated ancestor traversal in nested frames, and a deleted bound-text anchor that was being resolved to its live container. The writer now memoizes each root and rejects the deleted anchor. Architecture docs were reconciled to the new resource and decision limits.

## Checks run

| Check | Result |
| --- | --- |
| Go `go test ./... -count=1` on disposable PostgreSQL | Passed all packages; focused `TestAgentElementMove*` covers authority, scene binding, audit, migration up/down guard. |
| Collab `npm test` with dedicated recovery PostgreSQL fixture | 34 files, 280 tests passed; includes six relative move writer cases and a durable 30,000-element case. The large case rejects full projection, locates a target through bounded search, commits and verifies the new order through search and reload. |
| MCP `npm test` with disposable PostgreSQL | 17 files, 151 tests passed; real MCP→Go→Node path covers two distinct keyed agents, exact replay, payload reuse, stale sequence, denied scope and Go/adapter audit. A separate targeted rerun also passed the full MCP→Go→Node command on a 30,000-element scene: `get_scene` refused the oversized projection, bounded search located the first ID, `move_element` committed and replayed, and bounded search saw the new first ID. |
| Frontend `npm run build` | Passed. |
| Playwright real stack, `two agents reorder native draw layers` | Passed. Owner and editor browsers saw blue→red→blue pixel changes as full order then relative move committed; both survived reload. |

The disposable PostgreSQL first stopped because Docker had no room to write WAL. Pruning unused Docker build cache restored the database; no application data volumes were removed. The dedicated test databases are not production databases.

## Remaining acceptance

The owner agent's own MCP use, large-scene contention/lock timing, and production health after the protected source-tag/ops pipeline remain open. The broader app-wide MCP goal also retains checkpoint mutations, agent image import, live presentation control, administration, plugin compatibility gates and embedded-agent work; see [backlog](../BACKLOG.md).
