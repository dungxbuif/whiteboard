# MCP add-elements integration with active GitLab main

Status: in_progress. This work note links the approved [MCP add-elements design](../../work/tickets/WB-MCP-ADD-ELEMENTS/DETAIL_DESIGN.md) on `feature/wb-mcp-add-elements` with the active GitLab `main` release baseline.

## Reason and decision

The feature branch descends from the older `master`; GitLab `main` has seven later commits, including the tag-only Whiteboard pipeline and `prod-0.0.3` release record. Integrate the approved feature into a separate branch based on `gitlab/main`, retaining all existing release rules. No production tag, default-branch merge, deployment, or new delivery route is part of this integration.

Small task exemption: yes. Reason: merge and conflict resolution only combine two already-reviewed lines of work; any new product API, schema, security, runtime, dependency, or standards change discovered during integration requires a separate approved design. Impact checked: API=no new, DB=no new, Security=no new, Runtime=no new, Standards=no.

## Affected surfaces

- Internal: context, backlog, validation matrix, release and CI documentation where both branches overlap.
- Public: agent/MCP instructions and `llms.txt` from the approved feature; preserve the active `main` release instructions.
- Product/API/schema: only the already-approved `add_elements` tool and migration `000030` from the feature branch.
- CI: preserve `.gitlab-ci.yml`, Mac build runner and VM100 ops promotion contract from active `main`.

## Verification plan

1. Merge the feature branch into this isolated integration branch and review conflicts/file inventory.
2. Run targeted backend, collaboration and MCP checks, frontend build and GitLab CI script checks. Use disposable PostgreSQL for migration and integration tests where required.
3. Inspect the final diff against GitLab `main` for accidental release/CI changes, reconcile this note with commands and results, then push only the integration branch for review.

No new ADR is expected because this merge introduces no new decision. UAT of the already-approved tool is covered by its linked browser and multi-agent verification; this integration needs regression proof against the newer base.

## Results so far

- `git merge --no-ff feature/wb-mcp-add-elements` produced only two documentation conflicts: the `updated` metadata in backlog and validation, plus adjacent release and MCP rows in the validation matrix. Both branches' rows were retained; metadata now reads 2026-12-05.
- `git diff --cached -- .gitlab-ci.yml scripts/ci src/collab/Dockerfile src/mcp/Dockerfile` is empty. `sh -n` passed for the three existing CI scripts. The feature adds no release path or change to the Mac build/VM100 promotion scripts.
- `npm ci --no-audit --no-fund` installed 637 packages without changing the lockfile. `npm run build --workspace @collab/contracts`, `@collab/diagram-kit`, `./collab`, `./mcp`, and `./frontend` all passed. An initial frontend/MCP build before the two shared packages existed failed on unresolved workspace packages; rebuilding after those prerequisites passed.
- `go test ./... -count=1` passed all backend packages with a disposable PostgreSQL 16 database at `127.0.0.1:55485`, including repository, usecase and HTTP tests.
- `npm test --workspace ./collab` passed 211 tests and hit four recovery fixture guards because they require exactly `127.0.0.1:55439/devtool_a1_test`. On a second isolated PostgreSQL 16 database at that exact endpoint, with `pg_trgm` and `pgcrypto` installed, `npx vitest run tests/recovery.integration.test.ts` passed 8/8. The first recovery attempt lacked those extensions and failed its migration setup; no product defect was indicated. Together these runs cover the 215 tests in the full suite.
- `npm test --workspace ./mcp` passed 45/45 on the disposable database. `git diff --cached --check` passed. The older verification note refers to `whiteboard_backlog_audit.py`, but that script is absent from the active `main` and integration branch, so it was not used as a gate here.

- `ACCESS_TEST_DATABASE_URL=... COLLAB_TEST_DATABASE_URL=... npx playwright test --config playwright.collab.config.ts multi-agent.spec.ts --workers=1` passed **7/7 in 3.8 minutes** on the integrated branch. This covers separately keyed agents, saved frame order and browser navigators, conflict retries, export isolation, nested frame movement, nine native types, bindings and strokes across reloads.
- The focused `assets.spec.ts --grep 'two MCP agents reuse a granted image asset' --workers=1` passed **1/1 in 32.8 seconds** on the integrated branch, covering the tenth native type with an already authorized asset. It does not add agent asset upload.

## Reconciliation and remaining gate

The merge changed the already-approved MCP tool, audit constraint, shared writer and agent guides on top of the active GitLab release baseline. Internal backlog, validation and context retain both the GitOps release record and the MCP candidate state. Public human and agent-readable MCP Markdown describes the valid bound-text ordering constraint. The release scripts and pipeline were not changed. No ERD or new ADR is needed: migration `000030` only extends an existing audit check constraint, and the MCP decision is already recorded in ADR 0011.

These are local checks. A protected `prod-<semver>` source tag, owner-supplied external agent, production-origin canary and the separate bound-text, dependency and command-boundary decisions remain open. The integrated branch is for review; no default branch, production tag or VM100 service was changed.

## Draft merge request review gate

- Review the `add_elements` public tool/schema resources, migration `000030`, Go/adapter audit and frame-order writer diff against the approved design.
- Keep this MR draft until the accepted text-before-container reload failure is resolved and regression-tested. The current public guide documents the temporary ordering constraint.
- Decide and verify the separate dependency and direct-command boundary work before a production release. The scratch dependency lockfile is not included here.
- Run the owner-provided external agent and production-origin canary against the exact protected-tag release candidate. A local browser suite does not substitute for these checks.
- Promote only through the established `main` → protected `prod-<semver>` tag → Mac build runner → `homelab-ops/main` digest → VM100 deploy contract. This branch creates no release tag.
