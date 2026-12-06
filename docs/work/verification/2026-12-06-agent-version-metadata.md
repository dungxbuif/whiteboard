# Agent checkpoint metadata edit — local proof (2026-12-06)

## Contract

`update_scene_version` is MCP tool 78. It changes a saved checkpoint label and/or pin at an exact metadata revision through a scene-targeted `version:manage` key. The current key creator must remain owner, the key must cover the scene, and history must remain enabled. It returns metadata only; checkpoint content and scene content sequence are unchanged. Restore remains separate.

## Verification

Commands used for the main integration gates (disposable loopback databases):

```sh
cd src/backend
ACCESS_TEST_DATABASE_URL='postgres://wb:wb_metadata_test@127.0.0.1:55473/wb_metadata_test?sslmode=disable' go test ./...
go vet ./...
ACCESS_TEST_DATABASE_URL='postgres://wb:wb_metadata_test@127.0.0.1:55473/wb_metadata_test?sslmode=disable' go test -race ./internal/usecase ./internal/repository/postgres -run 'TestAgentVersionMetadata|TestVersionMetadata' -count=1

cd ../mcp
ACCESS_TEST_DATABASE_URL='postgres://wb:wb_metadata_test@127.0.0.1:55473/wb_metadata_test?sslmode=disable' COLLAB_TEST_DATABASE_URL='postgres://wb:wb_metadata_collab_test@127.0.0.1:55474/wb_metadata_collab_test?sslmode=disable' npx vitest run --silent

cd ../frontend
ACCESS_TEST_DATABASE_URL='postgres://wb:wb_metadata_test@127.0.0.1:55473/wb_metadata_test?sslmode=disable' npx playwright test --config playwright.collab.config.ts e2e/real-stack/multi-agent.spec.ts -g 'two agents capture checkpoints'
```

- Backend: `go test ./...` and `go vet ./...` passed against disposable PostgreSQL; focused `go test -race ./internal/usecase ./internal/repository/postgres -run 'TestAgentVersionMetadata|TestVersionMetadata' -count=1` passed. Tests cover exact retry, changed-payload request reuse, stale/concurrent revision, scope/target/owner-role/policy/revocation denial, agent-attributed event, audit rollback and guarded migration down.
- MCP: focused schema/HTTP/stdio discovery passed for 78 tools. Targeted real MCP→Go→PostgreSQL test passed with two independent keys editing the same checkpoint sequentially, stale revision denial, exact retry, full-key denial, Go operation audit and `workspace_events.actor_kind=agent`. Full MCP suite: 18 files, 153 tests passed. The initial full run had two fixture setup failures because the disposable access DB lacked `pg_trgm` in `public`; after installing that test extension, the same suite passed without a product-code change.
- Browser: `npx playwright test --config playwright.collab.config.ts e2e/real-stack/multi-agent.spec.ts -g 'two agents capture checkpoints'` passed 1/1 against disposable PostgreSQL/S3 after independent review strengthened the assertions. Owner and editor saw the first edit's label and `Pin` control after unpinning, then the second agent's label and `Unpin` control after repinning and reload. The version revision reached `3`, two distinct Go audit principals were present, and scene sequence stayed constant.
- Frontend and MCP production builds passed. `git diff --check` passed.

## Limits

This is a feature-branch candidate, not a production release. Owner-supplied external-agent acceptance and the protected production canary remain. The tool cannot restore a checkpoint or ingest images. The separate legacy historical-image backfill is still open.
