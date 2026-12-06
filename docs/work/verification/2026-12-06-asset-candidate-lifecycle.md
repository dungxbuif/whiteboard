# Immutable asset candidate lifecycle — local verification

## Scope

Migration `000058` records the private final object key before a staged upload is copied. The active candidate, ready asset, ready upload receipt and published candidate commit together. The API sweeper makes abandoned copies unpublishable, waits out the object-operation grace, then retries deletion; expired staging keys are retired before deletion. The sweeper never deletes a final key referenced by a published asset. This is a local feature-branch candidate, not a production release.

## Evidence on disposable services

- `TestAssetCandidateCleanupNeverDeletesPublishedObject` passes on disposable PostgreSQL after migration 58. It simulates a worker dying after the copy, forces an object-delete failure, retries deletion, checks expired staging cleanup, rejects retry against retired staging and preserves the ready final object. The migration down guard rejects data loss.
- `TestSceneAssetUploadAttemptPublication` covers active candidate publication and stale candidate rejection. Public member/guest upload capability tests pass after their fixture applies migration 58.
- `TestImmutableUploadAgainstDisposableS3` passes against disposable SeaweedFS: the upload stages bytes, publishes a distinct final key, records a `published` candidate for that exact S3 key, and a late PUT to the staging URL cannot change final bytes.
- Full backend `go test ./... -count=1` passes with disposable PostgreSQL and SeaweedFS after correcting an unrelated feature-job test fixture that mixed DB `now()` with host time. Five focused runs of that concurrency test pass. After the final candidate-group time budget change, focused candidate/public-upload tests and the usecase/server packages pass.
- `git diff --check` passes.

## Open gates

Run production-origin object-store conformance and crash/finalizer pressure before release. Verify owner-supplied external-agent and browser acceptance with the final image. Legacy unverified version pins need a separate backfill design. Production promotion uses only the protected source-tag and ops pipeline. The [app-wide MCP gap audit](2026-12-06-app-wide-mcp-gap-audit.md) and [plugin integration gap audit](2026-12-06-plugin-integration-gap-audit.md) remain open work, not assertions that all app controls or plugins are integrated.
