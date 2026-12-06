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

The current feature branch adds an API for owners to install three reviewed
items from Excalidraw's public **Network elements** library: Switch, Firewall
and Router. The catalog also lists Edge and Load Balancer, with reasons they
cannot be installed safely. Installation saves a normal workspace library
revision with original author, source revision and content hashes. It does not
fetch a URL supplied by the caller or update automatically when the upstream
library changes. Use a new request ID for a different item; retry the same
request ID only for the exact same install.

The dashboard catalog browser, agent library tools and production release are
still in progress. The current UI continues to support local `.excalidrawlib`
imports and insertion of existing workspace items.
