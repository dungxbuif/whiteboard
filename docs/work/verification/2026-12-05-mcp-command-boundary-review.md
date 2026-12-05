# Focused source review: agent command boundary — 2026-12-05

Scope: the `add_elements` release candidate through `f844414`, the public agent command route, Go grant/audit and Node durable writer. The initial finding was a **focused source review with one isolated Node check**, not a full Whiteboard security audit or a production penetration test. A later disposable loopback Go/Node/database attempt is recorded below; it did not establish successful direct-route behavior. No production identity was exercised. Earlier local tests and image smoke are separate evidence.

## Trace

1. `src/mcp/src/scene-tools.ts`: the MCP `add_elements` schema accepts 1–100 complete native elements and submits one `op:add` command. `src/mcp/src/mutation-client.ts` caps the encoded command at 1 MiB.
2. `src/backend/internal/delivery/http/handler/agent_handler.go`: authenticated agent `POST /api/v1/agent/workspaces/{workspaceId}/scenes/{sceneId}/commands` accepts a public JSON body containing `tool` and `mutationBase64`, up to 1.5 MiB HTTP body.
3. `src/backend/internal/usecase/agent_bridge.go`: Go accepts either `generate_diagram` or `add_elements` for `op:add`, verifies the path scene matches the encoded scene, caps decoded bytes at 1 MiB, and passes the caller-supplied tool name to `RunAuditedRemoteOperation`. It does not count nested `elements` or establish that a `generate_diagram` claim came from the typed compiler.
4. `src/backend/internal/usecase/capability_ucase.go` and `src/backend/internal/repository/postgres/agent_repo.go`: grant issuance still requires a live, scene-targeted `scene:write` key and current edit permission. `src/collab/src/persistence.ts` binds the signed grant to scene, action, request ID, payload hash and expected sequence; the writer rechecks authority and validates the resulting native scene. `src/collab/src/commands.ts` limits command count, not add-element count. The final scene is limited to 25 MiB by `src/packages/collab-contracts/src/index.ts`.

## Source-grounded gap and limits

The public Go route can accept an otherwise valid `op:add` with 101 native elements under the 1 MiB command cap, even though the MCP `add_elements` tool advertises a 100-element maximum. The same public caller can choose `tool=generate_diagram` for an arbitrary native add or `tool=add_elements` for typed output, so the Go audit tool label is **client-asserted at this route**. Identity, scope, target and durable action remain enforced; the review does not show cross-scene access, unauthenticated writes or a way to erase the audit event. The consequences depend on whether operations rely on the Go `tool` column as proof of which MCP tool ran. The current architecture calls Go operation audit authoritative, so this distinction should be settled before production `add_elements` acceptance.

### Isolated Node boundary check

The previously built Linux/amd64 collab runtime image was run with `--network none`, a read-only root filesystem, a 16 MiB scratch tmpfs, an empty environment except safe `HOME`/`TMPDIR`/`PATH`, one CPU, 256 MiB memory, 64 processes, a 1 MiB file-size limit and a 15-second timeout. A dummy 101-rectangle `op:add` command occupied **40,378 bytes**. `commandUpdate` plus `validateCandidate` returned **101 accepted elements**, exit 0. No database or socket was started. The exact command:

```sh
rtk proxy docker run --rm --platform linux/amd64 --network none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m --cpus=1 --memory=256m --pids-limit=64 --ulimit fsize=1048576:1048576 --entrypoint /usr/bin/env whiteboard-collab-wb-mcp-rc:3038f69 -i HOME=/tmp TMPDIR=/tmp PATH=/usr/local/bin:/usr/bin:/bin /usr/bin/timeout 15s /usr/local/bin/node --input-type=module -e 'import {createSceneDoc,validateCandidate} from "/app/collab/dist/document.js"; import {commandUpdate} from "/app/collab/dist/commands.js"; const rect=id=>({id,type:"rectangle",x:0,y:0,width:10,height:10,angle:0,strokeColor:"#111111",backgroundColor:"transparent",fillStyle:"solid",strokeWidth:1,strokeStyle:"solid",roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false}); const source=createSceneDoc({elements:[],appState:{},files:{}}); const mutation={workspaceId:"11111111-1111-4111-8111-111111111111",sceneId:"22222222-2222-4222-8222-222222222222",requestId:"dummy-101",expectedSequence:"0",commands:[{op:"add",elements:Array.from({length:101},(_,i)=>rect("test-"+i))}]}; const bytes=Buffer.byteLength(JSON.stringify(mutation)); const accepted=await validateCandidate(source,commandUpdate(source,mutation)); console.log("accepted elements",accepted.content.elements.length,"command bytes",bytes); if(accepted.content.elements.length!==101||bytes>1048576)process.exitCode=1; source.destroy();'
```

This confirms the Node writer has no 100-element batch gate. The complete public Go-to-Node path and caller-claimed audit label remain source-traced, not dynamically reproduced here. No severity is assigned. The audit policy and operational impact need an owner decision. Do not use production agent keys or a live service to probe this. A bounded, dummy-key, isolated-loopback Go/Node test can establish the full behavior after the [design decision](../tickets/WB-MCP-COMMAND-BOUNDARY/DETAIL_DESIGN.md).

## Disposition

Track under [WB-MCP-COMMAND-BOUNDARY](../tickets/WB-MCP-COMMAND-BOUNDARY/DETAIL_DESIGN.md). Preserve the current 1 MiB, scope, hash, sequence and final-scene checks. Decide whether the 100-element cap is a tool-only ergonomic limit or an authoritative command limit, and whether Go tool labels must be server-attested or explicitly documented as caller-claimed. Any change to the public route, audit meaning or security boundary needs repository `AGENTS.md` Rule 6 review. The existing owner-origin [canary plan](2026-12-05-add-elements-external-agent-canary.md) does not substitute for this decision.

## Direct-route verification plan — 2026-12-05

Small task exemption: yes. Reason: a test-only real-stack proof of the current public agent command contract, using disposable loopback services, scene, keys and PostgreSQL schema. Impact checked: API=no, DB=no, Security=no, Runtime=no, Standards=no. No product route, audit policy or limit changes are authorized by this test.

Add a focused real-stack spec that sends an actual agent-key HTTP command through Go to Node. Create 101 small native rectangles in one `op:add` under the caller-selected `generate_diagram` label, then inspect the durable projection and `agent_operation_audit`/`collab_mutation_audit` rows. Repeat with `add_elements` on a separate scene to distinguish the two labels. Check a read-only key is denied and writes no mutation. Run only against a disposable `_test` loopback database, then reconcile the source-review conclusion, backlog and validation matrix with observed results. This proof does not settle what the future limit or audit policy should be.

### Direct-route attempt and stop condition

The proposed real-stack spec ran five times against disposable PostgreSQL 16 on `127.0.0.1:55485`, with a fresh scene, two actual agent keys, Go, Node and a browser when noted. It was removed from the review branch because it never proved the promised boundary and would leave a failing CI test.

1. A 101-rectangle `op:add` labeled `generate_diagram`: read-only key returned 403; write key returned 503 `UNAVAILABLE` and no mutation.
2. Same input with sanitized stack logs attached: same 503. The logs contained ordinary application startup and absent SSO rows, no underlying collaboration exception.
3. Same input with audit/receipt diagnostics: Go audit recorded `denied` then `failure` under `generate_diagram`; `collab_mutation_audit` contained no row.
4. One rectangle instead of 101: write key returned 400 `INVALID_UPDATE`, so the 101 response cannot be attributed to a count limit from this evidence. A direct `commandUpdate`/`validateCandidate` call with the same one-rectangle shape accepted it, which points to an unresolved difference in the complete route or fixture.
5. Restored 101 rectangles after opening and closing a signed-in browser on the scene: still 503 with no mutation. A never-opened scene alone does not explain the result.

Each browser run used the current branch's real-stack harness and request body, not production credentials. The public Go handler deliberately returns a generic collaboration error, so the exact Node-side failure is not visible in the response; no root cause is claimed. The attempted second `add_elements` label was never reached. The five-cycle debugging stop condition in `docs/standards/DEBUGGING.md` applies. The next review step is a bounded test fixture that captures the private Go→Node response or a test-only collaboration error hook, then a new red/green cycle after owner review of the boundary design. **Current direct-route 101-element acceptance and audit-label behavior remain unverified dynamically.** The earlier isolated Node result and source trace remain valid at their narrower scopes.
