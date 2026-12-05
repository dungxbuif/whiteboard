# Phone presentation remote intake — 2026-12-05

Owner goal: reproduce the currently advertised Excalidraw+ QR-based mobile presentation control in Whiteboard. This is an intake and approach decision, not an approved implementation design.

## Source and current behavior

- [Official Excalidraw+ presentation guide](https://plus.excalidraw.com/use-cases/presentations) describes scanning a QR code and using a phone to control slides during a live presentation. The [November 2026 changelog](https://plus.excalidraw.com/changelog) calls it a quick presentation remote. Neither source specifies a compatible wire protocol; functional behavior must be implemented independently.
- Whiteboard's `src/collab/src/presentation.ts` stores one active session per scene, with `hostConnectionId`, revision, current `frameId`, pending/admitted audiences and view lock. `setFrame` requires the exact host connection and expected revision. The host's disconnection ends the session.
- `src/collab/src/rooms.ts` checks signed-in editor identity and `presentation:host` on host controls. A public audience can react or leave, but cannot set the frame. `src/frontend/src/collab/live-presentation.ts` sends `presentation_set_frame` only when its own socket is the host.
- Go's `src/backend/internal/usecase/presentation_ucase.go` creates short-lived host credentials for signed-in editors. The existing one-time shown invite creates a pending audience, then the host admits that connection; it must never become a remote-control credential.
- [User-facing live-presentation guide](../../user/live-presentation.md) documents the current host transfer to another signed-in editor, invitation and revocation behavior. It has no QR or paired-controller flow.

## Approaches offered to the owner

1. **Paired companion (recommended):** Mac remains the presenting host; a new, session-bound phone controller receives only previous/next slide authority after host-approved QR pairing. It never receives edit, audience-admission, scene export or host-transfer rights. The host can revoke it immediately. This requires a new scoped credential/protocol and a clear policy for phone loss, reconnect, stale QR and simultaneous commands.
2. **Host transfer:** The phone signs in as an editor and the Mac transfers existing host authority to that socket. This reuses the current transfer mechanism but changes which device is the host; under the current runtime, Mac then becomes an observer and losing the phone connection ends the presentation. It is a poorer fit for a handheld clicker while the Mac remains the display.

The owner was asked asynchronously to select the behavior. No answer is recorded here yet. Do not implement either approach or reuse a public invite as a controller token before specific Rule 6 design approval.

## Acceptance to refine after the choice

- QR pairing is short-lived, one-use and bound to the active scene/session and a host-approved controller; reading the QR alone does not grant scene edit or host authority.
- Phone previous/next commands map to the saved `presentationOrder` and current frame ID. Out-of-order, replayed and stale-revision commands fail safely; no slide changes after host revocation or session end.
- Mac and admitted audience observe the same frame after the phone advances. The phone shows connection/slide state and recovers after a brief network reconnect without duplicating a command.
- Test two phones racing, host/manual slide navigation racing, locked audience follow, deleted/reordered frames, QR reuse, unauthorized audience attempts, host loss and collaboration restart on a disposable real stack. Include physical iOS/Android and production-origin acceptance before a release claim.

## Trace and docs

Related backlog row: `WB-PLUS-PRESENTATION` in [BACKLOG](../BACKLOG.md); parity gap: [Excalidraw+ matrix](2026-12-04-excalidraw-plus-parity.md); future proof row: [VALIDATION_MATRIX](../VALIDATION_MATRIX.md). A chosen implementation must update the presentation protocol and security architecture, API/agent reference if exposed, human [live-presentation guide](../../user/live-presentation.md), AI-readable reference, ADR, release notes and rollback runbook.
