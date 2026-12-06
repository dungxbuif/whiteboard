# Agent image upload: local verification

Status: feature-branch candidate; production and owner-supplied external agent acceptance pending.

## Contract

`request_image_upload` accepts exact PNG/JPEG/GIF/WebP metadata under a scene-targeted `scene:write` key and returns a 60-second signed PUT grant, or `ready:true` for identical verified bytes. The client PUTs the original bytes with the supplied headers and calls `finalize_image_upload` with the same key. Go verifies SHA-256, byte count and raster identity before publication. `add_elements` then accepts at most ten `files` references alongside native image elements at an exact scene sequence. The Go command bridge and Node writer reject unrelated or unready references. No inline image bytes enter MCP or the command journal.

## Evidence

- Go worker: full backend suite and `go vet ./...` passed against a disposable PostgreSQL database; agent upload scopes, same-key finalize, revocation and audit migration `000069` covered.
- MCP worker: 294 tests across 22 files and build passed; strict tool schemas, response filtering, audit and `add_elements.files` forwarding covered.
- Collab writer: 292 tests across 34 files passed with the recovery database; focused readiness tests cover ready, staging, wrong file and wrong MIME. Collab build passed.
- Integrated real-stack Playwright `agent-image-upload.spec.ts`: **1 passed**. Two independent agent keys and two browser contexts shared one scene. The test PUT and finalized a PNG, retried finalize, received a ready grant, inserted a native image with file metadata, patched it through the second agent, observed both browsers converge, exported JSON and PNG, captured an agent checkpoint, reloaded, checked DB asset identity and dual audits, rejected altered bytes, then revoked the requesting key after PUT and denied finalize. It uncovered a missing `files` field in the Go command bridge; the bridge was corrected and the complete test passed on rerun.

## Remaining acceptance

Run the owner's actual external agent against the served MCP endpoint, verify the protected production object-store route and migrations, then release through the protected `prod-<semver>` pipeline. The broad app-wide MCP and plugin program remains open.
