# Version history

An owner can give an agent the independent `version:read` scope to list checkpoint metadata, download immutable checkpoint JSON and fetch an image from an exact verified `ready` pin through MCP. A separate `version:manage` scope permits `create_scene_version` to capture one manual checkpoint at an exact durable sequence and `update_scene_version` to relabel or pin it at an exact metadata revision; it does not imply history read or restore. To compare a checkpoint with the current durable scene, grant **both** `version:read` and `scene:read`, then call `diff_scene_version` with the current sequence and follow its bounded pages. A scene-targeted key acts only on its selected scenes; workspace history policy and current access still apply. These tools are local release candidates and are not yet production features.

To let an agent restore, issue a separate `version:restore` key for the selected
scene. The agent calls `restore_scene_version` with a checkpoint ID, UUID request
ID and the current decimal scene sequence. It receives a durable receipt and
the ID of a pinned **Before restore** recovery checkpoint. Repeat the exact
request if the response is uncertain; after a sequence conflict, inspect the
current scene and make a deliberate new request. The key must still belong to a
current owner, target the scene and have enabled history. This tool is a local
candidate awaiting production release. See [agent setup](agents.md).

Version history saves a durable scene copy at one exact collaboration sequence.
Editors can create named checkpoints and pin important entries. Viewers can
inspect history when member history is enabled. Public-link guests cannot.
When workspace version history is disabled, neither manual nor automatic
checkpoints are created.

A conflict means somebody edited after the history panel loaded. The restore
dialog waits for the latest collaboration sequence before allowing another
confirmation, then uses a new request ID. If a network or server interruption
makes the outcome uncertain, retrying reuses the same request ID and expected
sequence so it returns the original result instead of restoring twice. Other
conflicts, such as a reused request ID or incompatible version, are shown as
final rejections and do not wait for collaboration state.

Referenced image records are pinned with the checkpoint. Missing, deleted or foreign
scene images make the whole create fail. A scene larger than 25 MiB cannot be
versioned. Opening a version mints fresh image URLs only when the selected image's
asset ID and MIME still match the checkpoint. If an old file ID now belongs to a
different asset, the version read fails instead of showing the wrong image.
Legacy pinned records alone do not freeze object bytes, so historical image delivery
through MCP is available only for verified `ready` pins created after immutable upload promotion. Stored URLs and credentials are never part of
the checkpoint. Automatic checkpoints wait five dirty minutes and occur at most once
per minute; retention later limits them to 100 per scene. Manual and pinned
versions remain until an explicit policy removes them.

Open **Version history** from the canvas controls to filter checkpoints, compare
element and canvas-setting changes, label or pin entries, and restore a prior
version. Restore always creates a pinned **Before restore** checkpoint first.
It keeps the same live document identity and writes one ordinary durable update,
so collaborators receive it through the normal room stream.

Restore requires the exact current collaboration sequence. If the scene changed,
review the latest diff and confirm again. The app advances that sequence when a
collaborator's durable update arrives. Local and canvas undo histories clear only
after the restore acknowledgement. Durable queued edits are retained; an offline
device can replay them later as newer edits. Image metadata needed by a later
tombstoned element is retained. Each never-sent offline transaction records its
own before/after intent, including element order, canvas settings and file
removals. Reconnect first waits for those local writes to finish, then atomically
replaces the creation-ordered safe rows with one causal update based on the fresh
restore sync. Editing and reverting an image offline therefore replays in the
same order instead of depending on CRDT client-ID or IndexedDB key order.
Already-sent or older pending rows that lack semantic intent are kept for recovery
and stop automatic transmission after a restore; export recovery before resolving
them.
Coordinate with offline collaborators before restoring an important scene.
