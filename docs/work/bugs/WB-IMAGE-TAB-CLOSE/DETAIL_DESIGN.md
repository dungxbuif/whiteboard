---
artifact_type: detail_design
id: WB-IMAGE-TAB-CLOSE
status: draft
owner: shared
updated: 2026-12-05
approval: pending_specific_design_review
---

# Causally complete image recovery after tab close

## Trace and decision

The [bug record](BUG.md) and [validation row](../../VALIDATION_MATRIX.md) contain five red real-stack runs, a deterministic adapter probe and a red transport regression. The server rejected image writes with unresolved Yjs history: run 4 showed a missing struct client, while run 5 showed `pendingDs` without a missing struct map. Both focused tests reproduce one cached-map mechanism when an unacknowledged image map wins over a lower-client-ID map created during rebase; the transport regression includes queue replacement and a successful ACK before the next invalid image edit. The exact real-stack delete-set target remains unproven and must be attributed before product code changes. Separately, `retryUploads()` can delete its Blob after socket send but before commit ACK. This affects the [browser collaboration architecture](../../../architecture/BROWSER_COLLABORATION.md), [human recovery guide](../../../user/collaboration.md) and [agent-readable recovery reference](../../../../src/frontend/public/docs/browser-collaboration.md). No public API, database schema, asset authorization or storage format change is proposed. The user requested Plus-level offline recovery, but repository `AGENTS.md` Rule 6 requires approval of this user-facing recovery contract before product implementation.

**Proposed:** after admission, rebuild the editor document from the server snapshot and causally rebased safe intents, then atomically switch the adapter to that document before enabling edits. Retain image recovery bytes until a matching scene mutation is ACKed and reflected in authoritative content. Never treat a successful S3 PUT or WebSocket `send()` as confirmation of the scene mutation.

## Alternatives considered

1. Continue merging the durable snapshot into the cached local Y.Doc. The deterministic probe shows this can keep an unacknowledged Y.Map visible through Yjs map-key conflict resolution and generate a missing dependency on the next edit.
2. Rewrite only outgoing updates against the authoritative document. This prevents one invalid frame but leaves the visible adapter attached to the stale map, so later remote fields may not converge in the UI.
3. **Proposed:** stage a fresh, causally complete Y.Doc and switch the adapter after safe-intent replacement. This makes both rendered state and future update origins match the durable causal history.

## Behavior and data flow

- Before admission, the cached snapshot and pending image draft remain available for local recovery display/export. The editor stays noneditable during sync.
- On `sync_chunk`, stage a fresh document containing the server snapshot and interleaved committed updates. For each never-sent pending row with `base`/`desired` intent, reapply its field-level intent on the staged authoritative document in queue order and build a causal replacement update. Do not replay the row's raw Yjs bytes onto the staged editor document. Atomically replace the unsent rows in IndexedDB before making the staged document editable. If a row was sent, lacks intent, changes during replacement, or references a different document generation, fail closed and retain exact recovery bytes.
- Switch the adapter's active document as one operation and notify the canvas/subscribers of its new content. Transport and provider update listeners must detach from the old document and bind to the new one. Reset the transport's observed base to the staged content and clear undo history tied to the prior document. Dispose the old document only after all listeners and recovery snapshots have switched. An edit must never target a map from the old document after `canEdit` becomes true.
- Image draft replay may upload the retained Blob and apply an authorized asset reference on the fresh document. The image workflow waits for its local mutation to be durably queued, then waits for a same-scope server ACK **and** authoritative content containing the intended image/file reference before deleting the draft and Blob. A merged queue batch must still identify the image mutation; the wait must survive request ID replacement, reconnect and late ACK. Revocation, invalid update, generation change, shutdown or timeout leave the Blob and draft exportable. A retry may reuse an uploaded asset grant but may not claim scene success without commit proof.
- Concurrent owner edits, image movement, file metadata and `pendingBaseline` intent must merge at the field level already used by `mergeSceneChanges`. Do not resurrect a deleted image silently. A no-op image apply does not clear bytes unless the authoritative scene already contains the exact image/file reference.

## Scope and risks

Touch `ExcalidrawAdapter`, `CollabTransport`, provider subscriptions/undo, image upload cleanup and focused tests. No new external MCP tool is needed for this bug. The adapter swap is an architecture boundary: all references to `adapter.doc` and update subscriptions must be audited so no listener remains on the old Y.Doc. IndexedDB updates and document swap cannot share a transaction; keep `canEdit=false` until replacement and switch finish, and fail closed if either step fails. The old pending snapshot remains exportable until the new causal snapshot is durable. Avoid clearing recovered Blob data on uncertain writes.

## Verification and docs

1. Keep the five-run real-stack case as a red regression, remove `fixme` only when implementing the approved design. Before implementation, decode the rejected frame's delete set and identify its target client without logging scene content; if it contradicts the cached-map mechanism, revise this design. The fixed-client-ID transport regression is present as `it.fails` and must become an ordinary passing test after the fix. Extend it to cover both client-ID orderings and a late concurrent committed update.
2. Add image lifecycle tests for socket send without ACK, ACK of a merged batch, rejection, revocation, reconnect and tab close. Blob/draft deletion occurs only after the intended image/file reference is committed; stale grants and other images cannot satisfy the wait.
3. Run the focused frontend unit suite, TypeScript/build, real-stack image and shape tab-close cases, two-browser convergence and existing image move/revision-conflict tests. Verify no old-doc update listeners or duplicate pending rows remain. Production-origin interrupted-upload acceptance remains a separate release gate.
4. Reconcile the collaboration architecture, human recovery/image guide and agent-readable recovery reference after verified behavior; update backlog, validation matrix, context and changelog. If no public API changes, say so explicitly. No public docs should claim success before browser acceptance.

## Decision requested

Approve the fresh-document sync boundary and ACK-gated image cleanup. The fifth diagnostic showed an unresolved delete set but did not identify its target client. Attribute that delete set before product code changes; if it contradicts the cached-map mechanism, stop and revise this design. The five-cycle guard is reached, so no additional speculative fix/test loop is authorized without design review.
