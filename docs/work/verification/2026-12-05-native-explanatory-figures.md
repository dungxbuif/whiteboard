# Native explanatory figures: local verification

Ticket: [WB-NATIVE-FIGURES](../tickets/WB-NATIVE-FIGURES/DETAIL_DESIGN.md). Research: [source note](../research/2026-12-05-native-explanatory-figures.md). Branch: `feature/wb-native-figures`, based on `feature/wb-mcp-main-integration`; no source tag or production deployment.

Implementation and initial documentation commit: `889bab5`. The branch is stacked on the MCP main-integration candidate for review.

## Commands and results (2026-12-05)

| Command | Result | Scope |
| --- | --- | --- |
| `rtk npm ci` in `src` | pass | Existing lockfile only; no dependency update |
| `rtk npm run build --workspace @collab/contracts` | pass | Shared scene contract |
| `rtk npm run build --workspace @collab/diagram-kit` | pass | New preset types/catalog/layout |
| `rtk npm run build --workspace @whiteboard/mcp` | pass | MCP adapter and pinned Excalidraw browser bundle |
| `rtk npm run build --workspace @collab/runtime` | pass | Durable writer used by live test |
| `rtk npm test --workspace @collab/diagram-kit` | pass, 49/49 | Discovery, typed validation, deterministic native output, numeric geometry |
| `rtk proxy env ACCESS_TEST_DATABASE_URL=… COLLAB_TEST_DATABASE_URL=… npm exec -- vitest run tests/render.integration.test.ts tests/scene-tools.integration.test.ts` in `src/mcp` | pass, 18/18 | Browser normalization for four figures, `generate_diagram` dry-run, live Go/Node/PostgreSQL command and durable readback of threshold figure |

The live test used a disposable loopback PostgreSQL 16 Docker container at port 55491 with database `whiteboard_test`; it did not use production data. An initial run without the test URL failed because the local server had no default `test` role. After starting the disposable database, the first live run failed at a pre-existing flowchart write because the isolated worktree's collab runtime had not been built; building it and rerunning passed. Neither failure reached the newly added figure assertion. The final focused run passed.

## Observed and pending

`list_diagram_types` now returns 23 entries and schema resources for the four new presets. Invalid ranges, rising funnel stages, wrong matrix size, and dangling causal links fail validation. Four examples normalize in the pinned browser into native, image-free elements with containing shapes before bound text. A scoped live MCP write of the threshold figure returned the next durable sequence; a subsequent `get_scene` included all its IDs in order. Existing collaboration tests also cover the socket path generally, but this focused figure test did not open a fresh editor browser on that written scene. Fresh editor reload, owner UAT and production canary remain pending. The bound-text writer defect tracked separately is not declared fixed by this work.

Four example scenes were also rendered to PNG with the pinned browser and inspected visually. The first review found a limit label crossing the threshold line, reversed matrix sample axes, and a funnel whose box widths hid the 320→72 drop. Those were corrected. The final review showed the label clear of the line, matrix quadrants matching their axes, and filled trapezoid funnel stages with width proportional to 1000→320→72 and leader labels outside narrow shapes. The images are local verification artifacts under `/tmp/wb-figure-*.png`, not a production export claim.

Docs review: human `docs/user/diagram-catalog.md` and mirrored public page, agent-readable `src/frontend/public/docs/{diagram-catalog,mcp}.md`, MCP operations, requirement, architecture, backlog, validation matrix, context and changelog were reconciled. No ERD, migration, deployment config, dependency, authentication, or ADR change applies.
