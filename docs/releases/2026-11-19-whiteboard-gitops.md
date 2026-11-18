# Whiteboard production release `prod-0.0.3`

Whiteboard moved to five single-replica Swarm services on VM100 on 2026-11-19.
The public service remains at `https://whiteboard.dungxbuif.com`. The Devtool
source tag points to `8138b57eaecebb9d3830416805a2f0831cd7a47d`. App validate, build and
promotion passed on the Mac runner. The generated `devtool-prod-0.0.3`
receipt points to the ops promotion commit `8f697bb9db5d143691ce381fc2eca09637552a89`. The protected
VM100 job validated, deployed and verified the release.
[App pipeline](https://gitlab.dungxbuif.com/homelab/devtool/-/pipelines/116) · [Ops pipeline](https://gitlab.dungxbuif.com/homelab/homelab-ops/-/pipelines/117) · [Verification artifact](https://gitlab.dungxbuif.com/homelab/homelab-ops/-/jobs/352/artifacts/file/release-receipts/devtool.json)

| Service | Live registry digest | Replicas |
| --- | --- | --- |
| `devtool-backend` | `sha256:6b0a76d25a618248a475add665e7b92a3a4193decdc465652fbf1ee61a7d6410` | 1/1 healthy |
| `devtool-feature-worker` | `sha256:6b0a76d25a618248a475add665e7b92a3a4193decdc465652fbf1ee61a7d6410` | 1/1 healthy |
| `devtool-collab` | `sha256:2857db5f8a100d4e426e5731a8318fed5ee6c9a18a8ec0308c7ff4db1b0ca305` | 1/1 healthy |
| `devtool-mcp` | `sha256:c4ecd95fb61467c8db3fb585c9db1a143ef30bf84baa658c0aa3b7e89c9fe4c7` | 1/1 healthy |
| `devtool-frontend` | `sha256:db5a1e798118b9038487a307b866dd1fe8461069ae103e66a8d357eae76ca0e5` | 1/1 healthy |

The release confirmed PostgreSQL schema 29 clean and read persisted users,
workspaces and scenes. VM100 rehearsed login, workspace access, routes and
Chromium SVG export on isolated Swarm services before touching production.
The running MCP task rendered a real SVG. The release captured and verified
isolated restorations of the database, RustFS listing and MCP audit bytes,
with the original effective Compose configuration at the private VM100
backup path `/opt/apps/whiteboard/backups/gitops-8138b57eae-1795043342653744587`. The RustFS bucket was empty at backup.

The SPA and health route returned HTTP 200. Public collaboration upgraded
to WebSocket, the protected API and MCP challenged unauthenticated requests,
and the private route stayed inaccessible. Browser-style presigned HTTPS
asset PUT and GET passed CORS and byte verification with the scoped
Whiteboard storage identity.

The existing Compose containers are stopped and retained for recovery.
Swarm owns automatic startup. The deployment job keeps a model for exact
previous-spec rollback and preserves the data stores during runtime recovery.
[Operations guide](../operations/DEPLOYMENT.md#homelab-production-releases) · [Preflight and failure records](../work/verification/2026-11-19-production-gitops.md)
