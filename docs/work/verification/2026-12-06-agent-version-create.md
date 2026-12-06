# Agent checkpoint capture — local verification (2026-12-06)

## Contract checked

`create_scene_version` is MCP tool 77. A scene-targeted key needs `version:manage`; creation also requires the current owner edit role and enabled version policy. The agent route calls the existing version service and records the agent as creator. A checkpoint is immutable and does not advance the scene content sequence. `version:read` remains a separate grant. No production deployment was performed.

## Evidence

- Go backend: focused authority, HTTP, repository and migration tests plus `go test ./... -count=1` passed against disposable loopback PostgreSQL. The migration down test refuses reversal when agent-created versions or matching audit records exist.
- Node collaboration: 34 files and 281 tests passed against disposable loopback PostgreSQL. The new case covers an agent-signed `version:create` decision, exact retry, changed-payload rejection, stale sequence, Unicode label length and no room admission.
- MCP: 18 files and 152 tests passed against disposable loopback PostgreSQL. The real path MCP→Go→Node→PostgreSQL uses two distinct agent keys, checks full-key denial, retry, payload conflict, stale sequence, version read and both Go and adapter audit records. The scene content sequence remains unchanged after checkpoint capture.
- Independent review found a Go/Node hash mismatch for labels containing U+2028/U+2029. A real-stack test first failed with `ACCESS_DENIED`; after Node serialized those characters like Go, the same test passed. The focused Node version suite passed 9/9 after the fix.
- Frontend: focused agent-key settings 9/9 passed; production `npm run build` passed. A targeted real-stack Playwright case passed with two agent keys: owner and editor saw both checkpoint labels in History, including after reload, and both creator identities/audit records were checked.
- `git diff --check` passed.

## Remaining acceptance

This is a feature-branch candidate. An owner-supplied external agent and production canary remain pending. Agent checkpoint metadata editing and restore are separate contracts. Restore will require `version:restore` and a recovery checkpoint.
