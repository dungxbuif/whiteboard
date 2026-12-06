---
artifact_type: architecture_doc
id: ARCH-MASTER
status: active
owner: shared
human_fields: [approved_boundaries, architectural_constraints, tradeoff_approval]
ai_fields: [overview, modules, diagrams, flows, dependencies, risks]
shared_fields: [status, linked_decisions]
---

# Architecture: Whiteboard collaboration

## Implementation and deployment status

This document describes the collaboration-v2 foundation. Enterprise parity is
deployed on VM100 from `325f9fd` with the backend, collaboration runtime,
feature worker, MCP adapter, and frontend healthy. Authenticated enterprise
browser/provider UAT remains pending. Dashboard management (workspace rename,
folder rename/move, scene move/duplicate, and durable projection) is a locally
verified release candidate, not yet deployed. See the [release checklist](../operations/RELEASE_CHECKLIST.md),
[management verification](../work/verification/dashboard-management-2026-10-21.md),
and [enterprise rollout record](../releases/2026-10-21-enterprise-parity-vm100.md).

The tenant is a workspace. There is no separate organization hierarchy. Dashboard components reuse the original reference layout, colors and light/dark tokens. The scene retains native Excalidraw styling.

## Services and trust boundaries

Agent feature activity candidate: Go authorizes the independent `activity:read` scope and current owner/scene target/policy before reading the PostgreSQL feature-event feed. The repository receives the key creator's ID only as a visibility subject; the operation principal stays an agent. MCP validates the bounded safe projection and opaque cursor. This feed is distinct from Node's committed canvas command history. Local two-agent/two-browser proof is in the [activity verification](../work/verification/2026-12-06-agent-feature-activity.md).

Agent raster import candidate: the MCP adapter validates bounded metadata and obtains a 60-second signed PUT through Go. The agent uploads directly to object storage, then Go finalizes verified bytes under current key and scene authority. The durable Node writer atomically registers ready asset references with native image elements; Go's command bridge accepts bounded `files` only for `add_elements`. This is locally verified and awaits protected production promotion.

| Component | Responsibility | Authority and storage |
| --- | --- | --- |
| React/Vite frontend | Workspace management, native canvas, recovery UI | No database/service keys; short-lived scoped room credentials |
| Go API | Password login, workspace/scene permissions, invitations, metadata, asset capabilities, agent keys | Authoritative current PostgreSQL roles/grants; workspace-lock-first transactions |
| Feature worker | Enterprise metadata jobs | PostgreSQL lease/queue state; separate health check and release gate |
| Node collaboration runtime | Authenticated WebSocket content, awareness, follow and voice signaling | One active runtime owner; durable Yjs log/receipts/snapshots in PostgreSQL |
| Node MCP adapter | HTTP/stdio agent tools, diagram compilation and export | Scoped agent bearer through Go; bounded adapter audit and renderer resources |

| S3-compatible store | Image bytes | Short-lived scene-authorized upload/view URLs |
| Shared Coturn | WebRTC media relay | Short-lived API-issued credentials; shared server remains outside this stack |
| Optional AI provider | Chat/image-to-diagram through an OpenAI-compatible API | Server-side configured key; native diagram presets do not require a provider |

The local version-history MCP candidate routes `list_scene_versions` through Go under independent `version:read`, then through the existing version service. Go rechecks the key's scene target, current access and history policy; the adapter returns only bounded checkpoint metadata and records the tool in its audit journal.

The local `set_canvas_settings` MCP tool uses the existing scene-write bridge and signed collab command path. The Node writer patches only the five already durable app-state keys in the Yjs scene, preserving omitted values and the existing sequence/receipt boundary. Go binds the tool name to the command operation and records agent identity; no separate browser or SQL writer is added.

The local `reorder_elements` MCP tool follows that same signed scene-write path. It requires the complete canonical element ID permutation, including tombstones, then rewrites only the Yjs `order` array after checking uniqueness and contiguous container/bound-text blocks. `presentationOrder`, element fields and frame references remain separate. For larger scenes, `move_element` uses one target ID and optional sibling anchor; the authoritative writer moves a container and its bound text or a frame and its descendants as a block. The worker validates the resulting scene within a fixed 512 MiB heap and six-second deadline; signed mutation decisions have a 15-second maximum lifetime so a 30,000-element scene can finish validation and durable commit. Exact ACL, payload, scene and sequence checks still apply.

The local `diff_scene_version` tool adds current durable projection comparison. It requires both `version:read` and `scene:read`, uses the existing read-only collab grant through a verified short-lived agent room identity, and rechecks authority after the projection. Its dedicated internal `version-diff-projection` read permits current scenes above the ordinary 500-element/256-KiB projection limit up to 25 MiB; `get_scene` keeps its existing limit. A bounded, sequence-fenced page carries the four semantic diff categories without releasing checkpoint content or image bytes. Checkpoint metadata edits and restore remain separate contracts.

The local `get_scene_version` candidate uses owner-scoped authority to fetch immutable checkpoint JSON through a bounded Go route. The MCP response contains a five-minute artifact grant; the adapter rechecks the version hash and key authority on download. The separate `get_scene_version_asset` tool grants only an exact verified ready image pin from that checkpoint. `create_scene_version` uses independent scene-targetable `version:manage`, the existing signed `version:create` writer and immutable version row with `creator_kind=agent`; it returns metadata only and does not advance scene content sequence. `update_scene_version` uses the same scope and the existing revisioned metadata feature mutation with agent-attributed events; it cannot edit checkpoint content or scene sequence. `restore_scene_version` uses independent scene-targetable `version:restore` and the signed writer. Go checks the current key, owner, scene and history policy; Node rechecks them inside the scene transaction before accepting even a receipt replay. The writer preserves a pinned pre-restore checkpoint, emits an agent-attributed version event and advances the durable scene sequence once.

The human history reader matches each signed image URL's asset ID and MIME to the checkpoint's file metadata. New uploads use a staging key and publish a verified private final key before the writer accepts the image. `version_assets` pins the ready row; the local historical MCP tool checks that exact pin and bytes. Migration `000058` records each private copy candidate before object I/O, then retires abandoned candidates and expired staging keys for bounded cleanup without touching a published final key. Existing legacy pins lack verified immutable bytes and remain unavailable to the MCP image tool until backfill. [Asset design](../work/tickets/WB-MCP-VERSION-ASSETS/DETAIL_DESIGN.md).

Public nginx routes `/api` to Go, `/collab` to Node WebSocket and `/mcp` to the MCP adapter. Private authority and mutation endpoints share an internal Docker network with no host ports; nginx rejects `/internal`. Data collaboration uses the custom socket, not RelayHub or WebRTC data channels. Legacy Socket.IO has been removed from the Go server, frontend dependencies and nginx routing.

```mermaid
flowchart LR
  B[Browser] -->|login, metadata, scoped credentials| G[Go API]
  B -->|Yjs, awareness, signaling| C[Collaboration runtime]
  A[Agent / MCP client] --> M[MCP adapter]
  M -->|scoped bearer| G
  G -->|private mutation grant| C
  C -->|private current-authority decision| G
  G --> D[(PostgreSQL)]
  C --> D
  B -->|signed upload / view| S[(S3-compatible objects)]
  B -->|WebRTC media| T[Shared Coturn]
```

## Authorization and transaction ordering

Go computes owner/editor/viewer membership and optional per-scene editor/viewer overrides. An override requires current membership. Owners alone manage access, invitations, public links and agent keys; owner membership cannot be removed or demoted. Client UI gating is supplementary to server checks.

Account JWTs, public scene sessions, room JWTs, mutation grants and service credentials have separate purposes. Public edit links create scene-only guest principals, not users or workspace memberships. Public credentials never replace the account login token. Invite acceptance is email-bound, single-use and expires after seven days; new-account registration atomically creates a personal workspace and invited membership.

Permission mutations lock the workspace, advance its decimal ACL version and issue commit-bound PostgreSQL notifications. Node obtains current Go authority before acquiring its database lock, then rechecks ACL/grant expiry while locked. It never calls Go while holding the workspace lock. Dedicated secrets separate login, room signing, internal authority, mutation grants and internal commands. See [authority contract](mutation-authority.md), [access decision](../decisions/0009-collaboration-access.md) and [public links](public-links.md).

## Durable content and single writer

Legacy scenes start with `writer_mode=v1`. Promotion validates and seeds a native Yjs document, retaining the original JSON/version. Failure leaves v1 intact. Once promoted, Go rejects whole-scene content PATCH with `COLLAB_REQUIRED`; browser and agent edits use the same durable Node writer. Disabling `COLLAB_V2_ENABLED` only stops new promotions.

Native element IDs, tombstones, files, app state and presentation order are represented by the shared document contract. The runtime validates untrusted candidate updates in resource-bounded workers. Update size is at most1MiB, materialized content25MiB and retained Yjs history64MiB. Per-principal document writes are limited to120/minute. Bounded reusable validators and serialized/coalesced room fanout passed the unchanged 50-client acceptance workload; exact protocol behavior is documented in [collaboration protocol](collaboration-protocol.md).

A successful transaction appends the update, permanent idempotency receipt and mutation audit and advances the sequence before ACK or publication. Request IDs bind exact principal and payload bytes. Lost-response retries return the existing receipt rather than duplicating mutation. Snapshots occur after100updates or five seconds with bounded, single-flight compaction.

Exclusive process ownership, shared transaction/exclusive handoff barriers and exact database-backend identity prevent a replaced owner publishing. LISTEN/ownership loss removes readiness and disconnects clients. Trash retains history; ordinary scene deletion must not be used as a reset mechanism.

## Browser persistence and native canvas

IndexedDB queues are isolated by principal/workspace/scene/document identity. The client persists before sending, retains immutable sent request IDs/bytes and removes entries only after durable acknowledgement. Offline content, pending Blob bytes and recovery exports remain separate from credentials. Revoke, downgrade or epoch mismatch retains recovery and prevents unauthorized replay.

The adapter applies field-level native changes; local undo excludes remote and agent edits. Image references enter the shared scene only after upload. Upload lifecycle/revision guards prevent stale callbacks from deleting another draft's recovery. Concurrent remote fields, local pending movement and reopen recovery now retain the newest compatible native image state. See [browser architecture](BROWSER_COLLABORATION.md).

Legacy HTTP fallback requires an explicit disabled/promotion-required result plus fresh v1 verification. Generic network failures and already-promoted scenes never activate a second writer. Legacy recovery is namespaced separately and cannot be automatically replayed into a new Yjs identity.

## Agents and native diagrams

Workspace owners issue hash-only stored agent keys with independent operation scopes and optional scene targets. No implicit scope or permission-management capability is granted. Go records authoritative operation audit; MCP writes a bounded fsynced adapter-observed journal. Stdio observations are client-controlled and are not authoritative server audit.

The diagram package exposes19typed native presets with deterministic layout and restricted Mermaid support. Agents mutate the same live scene with explicit expected sequence and stable request bytes. Stale revisions are conflicts, never automatic overwrite. Numeric activity cursors preserve bigint ordering.

The unreleased native-figure candidate adds four typed layouts to that same package and browser renderer. It adds no new service, database table, credential or export path. [Design](../work/tickets/WB-NATIVE-FIGURES/DETAIL_DESIGN.md).

The embedded figure assistant asks the server-side AI provider for typed `preset`/`data`, loads the same diagram-kit compiler in the editor on demand, and applies only after a signed-in editor confirms. External MCP remains a separate scoped agent transport that writes through the same collaboration scene path. Its present catalog does not control every dashboard action; see the [app-wide MCP gap](../work/tickets/WB-MCP-APP-WIDE/DETAIL_DESIGN.md).

SVG, PNG and Excalidraw JSON export use the current authorized durable projection. The local frame-screenshot candidate selects one live frame and recursive descendants before asset retrieval, uses the pinned Excalidraw `exportingFrame` path for exact SVG crop, and rasterizes that SVG for PNG. Native rendering uses pinned fonts/licenses and isolated Chromium processes, with parent-owned startup/termination and temporary-directory cleanup. Authenticated cached artifacts recheck current export permission. See [MCP guide](../user/agents.md), [catalog](../user/diagram-catalog.md) and the public Markdown surfaces under `src/frontend/public/docs/`.

## Deployment and recovery

Migrations 7–13 shipped together for collaboration v2 from production v1
version 6. The later enterprise deployment applied its forward migrations and
reported a successful migration job. Migration `000029` for dashboard
duplication remains a release-candidate gate; do not infer its production
application from earlier successful jobs. Prior images and private backups are
retained. Production uses one active collaboration runtime; scaling replicas
requires a different ownership design.

Image rollback alone cannot recover promoted scenes. The bounded recovery procedure verifies an archive and creates a replacement scene with a new scene/document identity, retaining the original quarantined history. It refuses assets/images or scene-specific overrides until an operator maps them safely. Existing queued edits stay bound to their original scene. See [recovery runbook](../operations/collaboration-recovery.md).

The TypeScript7 workspace has one root lockfile. Build shared contracts and diagram package before dependents. Exact versions, remaining advisories and verified platforms belong in [dependency evidence](../work/verification/collaboration-dependencies.md). Package/container success does not replace full Go/browser/S3/MCP/voice acceptance.
