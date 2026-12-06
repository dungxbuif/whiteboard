# Agent image upload design

## Intent

An owner-issued, scene-targeted `scene:write` agent key can add a new raster
image to Whiteboard, then refer to its verified asset through an extended native
`add_elements` command. This closes the image-ingestion half of app-wide MCP G02
without changing the durable scene writer or granting an agent a user session.
The owner has delegated design and execution of Whiteboard agent controls.

## Approaches

1. **Use the existing immutable upload lifecycle (chosen):** expose a strict
   single-file grant and finalize pair to an authenticated agent. The client
   PUTs bytes directly to the short-lived constrained object-store URL, then
   finalizes before drawing. This preserves existing staging, byte verification,
   copy candidate, repair, and ready-only image rules. It asks the client to
   perform one HTTPS PUT.
2. **Inline image bytes in one MCP tool:** simpler client flow, but transfers up
   to 10 MiB through MCP/model/tool logs and bypasses the existing constrained
   upload path. Rejected.
3. **Reuse signed-in human asset HTTP routes:** they require a login user
   principal and would misattribute an agent. Rejected.

## Contract

- `request_image_upload({sceneRef,fileId,mimeType,byteSize,sha256,width?,height?})`
  accepts one PNG/JPEG/GIF/WebP file, 1 byte–10 MiB, lowercase 64-character SHA-256,
  valid dimensions when provided, and a file ID of 1–128 characters. It requires
  current `scene:write`, key scene target and edit access. It returns only
  `{assetId,attemptId?,uploadUrl?,headers?,expiresAt,ready}`. `ready:true`
  means identical verified bytes already exist under that scene/file ID; no PUT
  or finalize is needed. No storage key or object-store credentials are returned.
- The client PUTs exactly those bytes with the returned headers before expiry.
  A failed/expired PUT may request a new grant for the same file ID/hash. The
  grant does not change scene content.
- `finalize_image_upload({sceneRef,fileId,assetId,attemptId})` requires the same
  agent key identity that obtained the attempt, current `scene:write`, target
  and edit access. It returns `{assetId,sha256}` only after immutable copy,
  byte/dimension/MIME/hash verification and ready publication. Repeating a
  successful finalize under current authority converges. A revoked or changed
  key cannot finalize, including after bytes were PUT.
- `add_elements` gains optional `files: Record<fileId,AssetReference>` (at most
  10 entries, with each map key equal to `reference.id`) alongside complete
  native `elements`. The same signed command registers each new file reference
  and adds its native `image` element atomically, using the returned asset ID,
  a new request ID and exact scene sequence. The writer refuses an existing
  file ID, unrelated file entry, unready/wrong-scene asset, wrong MIME or
  mismatched ID. Existing calls without `files` retain their behavior. This
  scene mutation retains ordinary collab receipt and two-browser sync.
  An uploaded asset alone never appears on the canvas. No arbitrary remote URL
  fetch, MIME conversion, SVG parsing or whole-scene import is included.

## Authority and failure behavior

The Go agent-only endpoints are `POST /api/v1/agent/workspaces/{workspaceId}/scenes/{sceneId}/image-uploads`
and `POST .../image-uploads/finalize`. `AgentService` audits each operation as
`request_image_upload` and `finalize_image_upload` with `scene:write`. The
existing capability service rechecks current access under workspace lock at
grant and before/after object copy; it accepts an agent's non-expiring key as
the parent credential while capping the upload grant at its existing 60-second
lifetime. The asset attempt records `principal_type=agent` and the exact
`agent:<key UUID>` principal ID. The object-store URL is a bearer capability
until expiry, so revocation stops finalize/publication; staged bytes follow
the existing abandoned-candidate cleanup path.

MCP validates inputs before Go, returns only bounded metadata and the short
upload URL/required headers, and journals tool name/scope/outcome without URL,
bytes, hash or key. Go operation audit records the same two tool names. The
current key issuer remains the workspace owner; no new scope or key UI control
is needed.

## Verification and documentation

Test one agent upload → PUT → finalize → native image insertion while two
browser principals converge, then JSON/PNG export, reload and history capture.
Test wrong key, foreign scene/workspace, missing write scope, revoked key before
grant/finalize, conflicting file ID/hash, malformed/oversized/non-raster bytes,
expired grant, exact finalize replay and loss of edit access. Check one ready
asset and no partial scene mutation after rejection; check Go/adapter audit
contains no signed URL or bytes. Run Go, MCP, collab and frontend relevant
suites. Update architecture/API, operations, human agent guide, served MCP
Markdown, `llms.txt`, backlog, validation matrix and changelog. This is a
feature-branch candidate; production follows the owner-tag/ops contract.

# Integration finding

The agent command bridge decodes the one-command mutation with `DisallowUnknownFields`. It must accept a bounded `files` map for `add_elements` only, preserving the exact base64 mutation sent to the collab writer. Without this, image upload can finalize but native image insertion returns `INVALID_INPUT`.
