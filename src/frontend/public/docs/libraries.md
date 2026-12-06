# Workspace library API

- `GET /api/v1/workspaces/{workspace}/libraries` lists revisions visible to a
  current member.
- `POST /api/v1/workspaces/{workspace}/libraries/import` imports native library
  v2 JSON. Owner only; maximum 500 items and 25 MiB.
- `PUT /api/v1/workspaces/{workspace}/libraries/{item}` publishes the next
  immutable revision. Owner only and revision preconditioned.
- `GET /api/v1/workspaces/{workspace}/libraries/{item}/revisions/{revision}`
  returns or exports one immutable revision.
- `GET /api/v1/workspaces/{workspace}/libraries/{item}/revisions/{revision}/export`
  downloads native JSON.
- `POST /api/v1/workspaces/{workspace}/scenes/{scene}/library-insertions` inserts
  through the durable collaboration writer using `requestId` and decimal
  `expectedSequence`.

Library reads never grant scene access. Insertion requires current target edit
access and remaps all element, group, file, frame, container and binding IDs.
The UI shows Import only to workspace owners; editors may browse, export and
insert existing items into scenes they can edit. The feature branch exposes
four scoped library tools through MCP, described below.
Personal browser libraries are not uploaded automatically.

## Reviewed official catalog (feature-branch API and MCP)

Scoped MCP agents can call `list_catalog_library_items` and
`list_workspace_libraries` with `library:read`, and
`install_catalog_library_item` with independent `library:manage`. The key
must be workspace-wide, its creator must still be an owner, and libraries
must remain enabled. List responses contain metadata only. Installation
accepts only reviewed catalog and native item IDs plus a UUID request ID;
an exact retry returns the original result. Agent insertion into a targeted
editable scene uses `insert_workspace_library_item` with separate
`library:insert`, `workspaceId`, `sceneId`, `libraryItemId`, `nativeItemId`,
`revision`, exact decimal `expectedSequence` and UUID `requestId`. Keep these
values unchanged on uncertain retry; a stale sequence conflicts.

`GET /api/v1/workspaces/{workspace}/library-catalog?offset=0&limit=50` returns
metadata for the pinned Network elements catalog. The response includes
`catalogId`, `sourceRevision`, `sourceSha256`, `author`, `license`, `noticeUrl`
and `items`. Each item has `nativeItemId`, `compatible` and a reason if it
cannot be installed. This endpoint returns no drawing or asset bytes. It
requires current workspace membership and enabled libraries; limit is 1–50.

An authenticated workspace owner can install a supported item with
`POST /api/v1/workspaces/{workspace}/library-catalog/install`:

```json
{"catalogId":"excalidraw-network-elements","nativeItemId":"73ztXLjcjqqvuzBxSEijT","requestId":"11111111-1111-4111-8111-111111111111"}
```

The response contains the workspace `item`, immutable `provenance` and
`requestId`. An exact retry returns the same item. Reusing a request ID for
different content or installing a duplicate name returns a conflict. Current
owner membership and library policy are checked again before a retry is
returned. The source is bundled and hash pinned; arbitrary URLs and image
backed items are not accepted. Edge reports `INVALID_BINDING`; Load Balancer
reports `DANGLING_REFERENCE`. Switch, Firewall and Router are supported.

The feature-branch Libraries panel shows catalog metadata to members and an
Install button only to owners. Dashboard insertion first calls
`GET /api/v1/workspaces/{workspace}/scenes/{scene}/library-sequence`, returning
`{"sequence":"7"}` under current scene edit authority. It then supplies that
decimal sequence to the existing insertion endpoint. If a response is lost,
the dashboard retries with the original request ID and sequence; an exact
receipt replay does not insert another copy. A concurrent edit causes an
explicit conflict, after which a new attempt reads a fresh sequence. Production
release remains in progress.
