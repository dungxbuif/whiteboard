# Devtool production GitOps adoption

Status: verified and complete. The owner authorized standardizing and releasing Devtool through the Homelab tag-only contract.

## Identity and baseline

GitLab project `homelab/devtool` (12) owns the Whiteboard deployment at `https://whiteboard.dungxbuif.com`. VM100 runs five healthy local Compose containers: `whiteboard-backend`, `whiteboard-feature-worker`, `whiteboard-collab`, `whiteboard-mcp`, and `whiteboard-frontend`. The legacy recovery unit starts that Compose project after Docker. PostgreSQL on `pg-net` reports clean schema 29 and populated users, workspaces, and scenes. Backend asset storage is RustFS on `s3-net`. The local `whiteboard_mcp-audit` volume is mounted by MCP. The Pi5 route uses the frontend alias `whiteboard-frontend` on `edge-http-net`.

GitLab pipeline 8 ran no jobs. Untagged build, test, code-quality, and Go intelligence jobs waited for an eligible runner, then timed out. Runner 9 accepts only `ci-build`. The previous GitLab instance also recorded a clean-checkout collaboration build failure because the runtime build did not compile its `@collab/diagram-kit` dependency.

## Detail design

- Preserve the protected `master` while making `main` the protected default. The owner pushes exactly one protected source tag, `prod-<semver>`, at the exact current main commit. Its build runner publishes independently pinned Linux/amd64 backend, collaboration, MCP, and frontend images. The feature worker shares the backend image.
- Promotion uses a Devtool-specific ops project token with repository write scope. The bot updates only Devtool's desired state in `homelab-ops/main` and creates its protected receipt atomically.
- VM100 is the only deployer. First adoption quiesces all legacy writers before enabling new ones. Preserve the legacy containers and specifications for rollback. Pin the new tasks to VM100 so the existing local audit volume remains in place. Preserve PostgreSQL, RustFS, the route name, and the public API. Bind internal authority ports exclusively to dedicated overlay addresses. Acknowledge clean schema 29 before deployment. A future migration must be explicitly authorized and checked for compatibility with rollback.
- Keep runtime credentials in 1Password and protected production scope. Separate backend, collaboration, and worker credentials, and keep their values out of artifacts.
- Rehearse in isolated storage and networks. Capture the previously effective config and verify backups and isolated restores of PostgreSQL, RustFS objects, and the MCP audit volume before stopping any legacy writer. Verify exact image digests, task health, application routes, and durable data before recording a release. For a failed adoption, remove candidate services, restore legacy startup configuration and container set, and prove public and data checks. Subsequent failed updates restore the prior effective Swarm specifications.
- Reconcile [deployment](../../operations/DEPLOYMENT.md), [release checklist](../../operations/RELEASE_CHECKLIST.md), [validation matrix](../VALIDATION_MATRIX.md), and release notes. Existing user routes and agent-facing contracts are preserved.

## Verification

- Reproduce the clean-checkout workspace order failure, then verify workspace build and tests.
- Build each Linux/amd64 image from the release commit and verify in an isolated PostgreSQL, RustFS-compatible object store, and audit volume.
- Validate CI rules, exact-main provenance, protected tag permissions, allowed images and runner assignment, and rollback behavior before creating the source tag.
- Record pipelines, tag-to-commit mappings, exact live digests, replica health, app/data checks, recovery checks, and artifact URL after delivery.

The current dashboard text is “Select workspace”. Its frontend unit test still
expects the previous capitalization (“Select Workspace”). Align the stale
assertion with the shipped text while preserving the current UI.

The preflight RustFS read exposed a stale application credential. The current
Whiteboard database has no scene asset rows, and the central backup reader
can access the existing bucket. Enroll a dedicated Whiteboard Swarm identity
for the application's `whiteboard/workspaces/*` object keys. Verify scoped
list and object lifecycle permissions and denial outside the scope. Store the
identity canonically in 1Password and update the backend-only runtime bundle.
The original Compose environment remains available for rollback. The central
backup reader is used only by the isolated object-backup and restore gate.

Preflight restored PostgreSQL schema 29 and existing users, workspaces and
scenes into an isolated database. It restored and verified the current
RustFS listing (zero objects) and MCP audit bytes. The immutable Linux/amd64
images ran all five Swarm roles on isolated networks and storage, proved
the migration, password login, existing workspace read, route denials, and
Chromium SVG output. Go integration, 210 collaboration tests, 237 frontend
tests, 43 MCP tests, 22 contract tests, and 43 diagram-kit tests passed.
GitLab CI lint accepted both pipelines. The old protected master is kept and
the new main branch is protected and produces no branch pipeline.

The dedicated RustFS identity passed scoped list, write, read, byte equality
and delete with cleanup. RustFS denied listing another prefix and another
bucket. The HTTPS route passed signed writes and CORS presigned reads. The
new backend uses this origin for browser capabilities while the backup reader
uses the private RustFS endpoint.

Update the sample's S3 key names to the actual Go backend variables so a
self-hosted setup can configure the same browser-reachable asset origin.

## First tag build failure

Source pipeline [113](https://gitlab.dungxbuif.com/homelab/devtool/-/pipelines/113)
passed exact-main validation. Its rootless DinD pulled the build images, but
nested Linux/amd64 build job
[339](https://gitlab.dungxbuif.com/homelab/devtool/-/jobs/339) could not
resolve the Alpine package repository from the build namespace. The live
Compose stack stayed healthy and GitLab created no ops receipt.

The Devtool DinD service uses the lab Pi5 DNS resolver with a public fallback.
A disposable instance of the same DinD image resolved and installed Alpine
packages from its nested Linux/amd64 build namespace with this configuration.
Keep the failed tag in Git history and use the next patch tag for this fix.

## Second tag ops validation failure

[Source pipeline 114](https://gitlab.dungxbuif.com/homelab/devtool/-/pipelines/114)
passed its exact-current-main guard, all four amd64 image builds and smoke tests,
and promotion. It wrote ops receipt `devtool-prod-0.0.2` at `ca9644b3`.
[Ops validation job 344](https://gitlab.dungxbuif.com/homelab/homelab-ops/-/jobs/344)
reached the protected VM100 runner and failed its Git command to read the source
tag. The protected scoped token resolved the expected annotated tag and peeled
SHA in an isolated access check. Use independent Git credential resolution
through a temporary askpass helper on the ops runner. Deployment and verify
were skipped and the legacy Whiteboard route remained healthy.

## Verified production delivery

Source `prod-0.0.3` passed [app pipeline 116](https://gitlab.dungxbuif.com/homelab/devtool/-/pipelines/116).
The corresponding receipt `devtool-prod-0.0.3` passed validate, deploy and
verify in [ops pipeline 117](https://gitlab.dungxbuif.com/homelab/homelab-ops/-/pipelines/117). All five VM100 tasks ran the
pinned digests and passed readiness. The original Compose containers were
retained stopped and the legacy recovery unit was disabled. Independent
public probes verified SPA and health, WebSocket upgrade, API and MCP
credential challenges, and the private-route boundary. The ops artifact
records the clean schema, populated database, asset access and restore hashes.
[Release notes](../../releases/2026-11-19-whiteboard-gitops.md) · [Receipt](https://gitlab.dungxbuif.com/homelab/homelab-ops/-/jobs/352/artifacts/file/release-receipts/devtool.json)
