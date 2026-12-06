# Reuse workspace library items

Open **Libraries** from a workspace or from the floating canvas panels. Search
the workspace catalog, preview an item, then insert it into a scene you can edit.
Inserted shapes and images receive new IDs, so changing the scene never changes
the published library item.

Editors can browse, export, and insert existing workspace items. The **Import**
button appears only for workspace owners in both the dashboard and canvas.

Workspace owners can import `.excalidrawlib` version 2 files and publish new
immutable revisions. Imports support up to 500 items and 25 MiB. Unsupported
elements, missing image data, unsafe links, and invalid bindings are rejected
before anything is stored. Personal Excalidraw library changes are not published
automatically.

Export downloads the selected immutable revision. If your membership or scene
edit access is revoked, browse/insert/export stops immediately. A failed or
uncertain insert can be retried safely with the same request ID.

## Reviewed official catalog (feature branch)

The current feature branch adds a panel and API for owners to install three reviewed
items from Excalidraw's public **Network elements** library: Switch, Firewall
and Router. The catalog also lists Edge and Load Balancer, with reasons they
cannot be installed safely. Installation saves a normal workspace library
revision with original author, source revision and content hashes. It does not
fetch a URL supplied by the caller or update automatically when the upstream
library changes. Use a new request ID for a different item; retry the same
request ID only for the exact same install.

The feature-branch **Libraries** panel now shows the five catalog entries,
source author and revision. An owner can install a supported item there;
editors can browse the catalog and insert installed items. Dashboard insertion
reads the current durable scene sequence just before writing. If the response
is lost after insertion, clicking the same item again reuses the original
request ID and sequence, so the receipt is replayed without making a second
copy. If another edit lands first, retry after the explicit conflict. Scoped agents can list catalog
metadata, install a reviewed item, and list workspace library metadata through
MCP; see the [agent guide](./agents.md#pinned-library-catalog-local-candidate).
Agents with independent `library:insert` can also insert an existing item into
a targeted editable scene with the exact current sequence. Production release
is still in progress.
