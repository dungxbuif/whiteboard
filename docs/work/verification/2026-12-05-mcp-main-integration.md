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

## Fourteen-tool coverage follow-up — plan before test edit

Small task exemption: yes. Reason: add happy-path assertions to an existing MCP integration test; no product API, database, authorization, runtime, deployment or standards behavior changes. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

The 14-tool discovery test names every tool, but source review found `list_scenes` is only exercised with invalid input, while `list_diagram_types` and `compile_mermaid` are only discovered in the current MCP test suite. Add successful calls for these three through the existing authenticated MCP client: a scoped scene listing against its disposable Go fixture, catalog listing with the documented 19 presets, and an editable Mermaid subset compile with native output. Preserve the current two-key/browser mutation tests. Run the focused MCP test and full MCP suite on a disposable database; record whether this closes invocation coverage without claiming every tool has production or two-agent proof.

Result: with `pg_trgm` and `pgcrypto` installed on disposable PostgreSQL 16 at `127.0.0.1:55485`, `npx vitest run tests/scene-tools.integration.test.ts` passed **5/5**. Both the full-scope and read-only keys listed the fixture scene, discovered 19 diagram types and compiled a supported flowchart through MCP into native text and other non-image elements. `npm test --workspace ./mcp` then passed **45/45**, including production MCP build. The container was removed after the run.

This closes **local successful invocation coverage of all 14 discovered tools** across the MCP suite: `list_workspaces`, `list_scenes`, `get_scene`, `create_scene`, `get_scene_activity`, `list_diagram_types`, `get_diagram_template`, `validate_diagram`, `compile_mermaid`, `generate_diagram`, `add_elements`, `patch_elements`, `delete_elements`, and `export_scene`. The newly added three use the real authenticated MCP transport and disposable Go fixture for scene listing; diagram compilation is read-only. The template and validation calls use a test authentication server, while other data and mutation paths have live Go/Node coverage. This is invocation coverage, not every input branch, every two-agent combination, physical client, or production acceptance.

## Canary runbook alignment — plan before docs edit

Small task exemption: yes. Reason: reconcile existing internal operations and acceptance text with the observed release-candidate defects and the already frozen GitOps release contract; no product API, schema, security, runtime, deployment, dependency or standards change. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

The current canary preconditions name dependency work but omit the bound-text reload failure and direct-command boundary decision. They also call the prior browser suite six cases, while the integrated branch ran seven. Update the canary and MCP operations guide to require resolution/explicit release disposition of these gates, reference the seven-case result, and name the single protected-tag app→ops pipeline as the deployment path. Then run a local link/diff check. Public MCP guides already disclose the text ordering constraint; no user-facing contract changes in this documentation correction.

Result: the canary now requires a bound-text fix and regression proof before promotion, plus reviewed dispositions for dependency and direct-command work. It cites the seven-case browser plus image proof. MCP operations now names the protected source tag, Mac runner, digest promotion and sole `homelab-ops` deployment/migration owner. The relative-link scan covered the three changed Markdown files with **zero missing targets**; `git diff --check` passed. No code, migration or release tag changed.
## Disposable binding-patch browser probe — 2026-12-05

Small task exemption: yes. Reason: test-only diagnosis of an existing bound-text reload defect, using an isolated real-stack database and a temporary Playwright spec; no product API, schema, security, runtime, dependency, deployment or standards behavior changes. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

Plan: create unbound text before its rectangle through the already approved `add_elements` path, then bind them through `patch_elements` in one disposable scene. Verify the patch receives a durable receipt, reload two signed-in browsers, and capture whether both return to `Saved` or report the same fractional-index failure as the earlier `add` reproduction. Remove the temporary spec and test database after recording the result. This closes the browser-evidence gap in the separate draft bound-text design; it does not implement a fix or authorize a release.

Result: the first test variant opened two browsers before the agent writes; both reported `Saved` after the binding patch, so this variant did **not** preserve the bad order as an isolated input. The revised probe kept both browsers closed until after `add_elements` and `patch_elements` committed. `get_scene` then returned durable order `["probe-label","probe-rect"]` at sequence `"2"`. Two independent runs of `npx playwright test --config playwright.collab.config.ts bound-order-probe.spec.ts --workers=1` against disposable PostgreSQL 16 failed the intended `Saved` assertion: run one had one `InvalidFractionalIndexError` and statuses `["Saved","missing"]`; run two had two such errors and statuses `["missing","missing"]`. This directly proves that an accepted **binding patch** can leave a scene that fails to load in fresh browsers. The number of affected browser sessions varies with concurrent startup; the durable bad order and at least one failure reproduced twice. No production endpoint or data was used. The temporary spec, Playwright trace/results and database are removed after recording the outcome.

Public-doc reconciliation: the existing human agent guide and `/docs/mcp.md` already warned about text-before-container in `add_elements`, but they did not warn that `patch_elements` can create the same invalid durable order. Documentation-only small task exemption: yes. Reason: disclose a directly observed unsafe input pattern without changing the accepted contract or runtime. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no. Intended guidance: read the current `get_scene` order before binding text; if the text precedes its target container, do not patch that binding until a reviewed writer fix is available. Verify both human and agent-readable surfaces and keep the design/backlog status failing.

Reconciled result: `docs/user/agents.md`, public `/docs/mcp.md` and `/llms.txt` now state the observed add/patch order constraint. `git diff --check` passed; relative-link scan found zero missing targets in the two changed Markdown documents. No public endpoint response was rechecked after this local-only documentation edit, and the runtime writer is still unfixed.
