---
artifact_type: verification
id: WB-MCP-AGENT-VERSION-RESTORE-2026-12-06
status: verified-local
owner: ai
updated: 2026-12-06
---

# Scoped agent checkpoint restore — local proof

## Contract

`restore_scene_version({sceneRef,versionId,requestId,expectedSequence})` uses
independent `version:restore`. The owner can restrict the key to selected scenes.
Go checks live key/owner/edit/policy, mints a signed `version:restore` decision,
and audits the operation. Node rechecks the live key, owner, scope, scene target
and history policy inside the writer transaction before looking up a prior
receipt. It creates one pinned pre-restore checkpoint, one durable scene update,
one receipt and agent-attributed events. Migration `000068` adds the Go audit
tool and refuses rollback after matching audit rows exist.

## Local evidence

- Backend isolated worker: focused PostgreSQL tests and `go test ./... -count=1`
  passed; integrated `go vet ./...` passed.
- Collab: focused authority/replay tests passed; full suite 283/283 against a
  disposable PostgreSQL `_test` database. Agent replay is denied after key
  revocation, owner demotion, target/scope change or disabled history.
- MCP: TypeScript build and full Vitest suite 174/174 passed in the integrated
  checkout. Frontend build and unit suite 280/280 passed with key UI scope
  selection. `git diff --check` passed.
- One disposable real-stack Playwright case passed: two independent agent keys
  and owner/editor browser sessions; manage-only restore denied, stale sequence
  conflicted, exact restore replay returned the same receipt, and only one
  agent-attributed pinned recovery version, receipt and restore event remained.
  Both browsers converged; JSON and PNG exports reflected restored content;
  a fresh editor reload showed the same elements. Revoked key replay failed.
  Go operation audit and adapter journal were checked without bearer keys.

The browser case used loopback PostgreSQL and a temporary object store. It did
not deploy to VM100. Owner-provided external-agent acceptance and the protected
production source-tag/ops release remain open. The broader app-wide MCP goal
also includes image upload/import, binding-aware transforms, slide composition
and other documented gaps.
