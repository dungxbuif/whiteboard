# Three-agent collaboration acceptance — 2026-12-05

Owner goal: multiple independent agents and people collaborate reliably on Whiteboard. Existing two-agent/two-browser evidence covers a single conflict pair. This focused test adds a third independently keyed agent against the current MCP contract and durable writer.

Small task exemption: yes. Reason: test-only coverage of existing `get_scene`, `generate_diagram` and `patch_elements` behavior, with no product implementation or contract change. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no.

## Expected proof

1. Start a disposable real stack, three agent keys/SDK clients and two separately authenticated browsers in one scene. Seed one native rectangle through the existing agent tool.
2. All three agents read the same sequence and submit distinct field patches concurrently. Exactly one write advances the durable sequence; the other two return `CONFLICT` and create no mutation receipt.
3. Each loser reads the fresh sequence, retries with a new request ID and succeeds in a deterministic order. Final authoritative projection includes all three independent field values, and both browser stores converge before and after reload.
4. Each accepted call has a Go audit row attributed to its own key and a matching collab mutation receipt. Each rejected call has a failure audit and no mutation receipt. No product source change is required to satisfy the test.

Evidence fields to record after execution: exact test command, pass/fail, final sequence, mutation/audit count, browser convergence and any failure cause. This extends the local multi-agent evidence; it does not prove the owner-supplied external agent or current production origin.

## Execution result

`ACCESS_TEST_DATABASE_URL=postgres://test:test@127.0.0.1:62859/whiteboard_test rtk proxy npx playwright test --config playwright.collab.config.ts e2e/real-stack/multi-agent.spec.ts -g 'three keyed agents' --workers=1` from `src/frontend`: **pass, 1/1, 33.3 seconds** on a disposable loopback PostgreSQL 16 container; the harness created and removed its own isolated schema and object-store stack. The test asserts one winner and two `CONFLICT` results from the same sequence; the final sequence is seed sequence +3, corresponding to three accepted patches. It checks all three fields in the authoritative projection, two browser stores before and after reload, three key-attributed success audit rows and mutation receipts, two failure audit rows and zero receipts for losing request IDs. No secret/key or scene content was printed in test output.

Attempt log: the first command without `ACCESS_TEST_DATABASE_URL` stopped before product exercise because the default PostgreSQL role `test` was absent. The first configured run reached the product assertions but read the browser store immediately after reload before it hydrated, causing `activeScene` to be null. The test now waits for its existing `Saved` status before reading that store; the next run passed. No product source change was made. External-agent and current production behavior remain open.
