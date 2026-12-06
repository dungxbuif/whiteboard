# Agent checkpoint restore implementation plan

Spec: [version-history restore contract](../../work/tickets/WB-MCP-VERSION-HISTORY/DETAIL_DESIGN.md#agent-restore-contract--2026-12-06).

- [x] Add independent `version:restore` to Go key validation, scene targeting,
  feature policy, mutation capability and operation audit. Expose an agent-only
  restore route that delegates to the existing VersionService. Add a guarded
  audit migration and focused PostgreSQL/HTTP tests.
- [x] Permit only an agent `version:restore` decision in the Node writer and
  recheck current policy, key, owner and scene target before a receipt replay.
  Add focused post-grant denial and exact-replay tests.
- [x] Add strict MCP `restore_scene_version` schema, route call, audit mapping
  and discovery/denial tests. Keep result bounded to receipt metadata.
- [x] Run two-agent/two-browser real-stack restore proof with a recovery
  checkpoint, stale conflict, exact retry, audit and export/reload. Run full
  suites/builds, reconcile internal/public/AI docs, review, commit and push the
  feature branch. Production follows the frozen owner-tag/ops contract.
