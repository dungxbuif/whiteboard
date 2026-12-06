import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { AuditJournal, type AdapterAuditEvent } from '../src/audit.js';
import { createMcpHTTP } from '../src/server.js';

const LOOPBACK = '127.0.0.1';
const FIXTURE_START_TIMEOUT = 30_000;
const FIXTURE_STOP_TIMEOUT = 15_000;
const TEST_TIMEOUT = 60_000;

type Fixture = {
  api: string; schema: string;
  ref: { workspaceId: string; sceneId: string };
  keys: Record<string, string>; keyIds: Record<string, string>;
};
type Folder = { id: string; workspaceId: string; parentId: string | null; name: string; isStarred: boolean };
type AuditExpectation = {
  correlation_id: string; key_id: string; principal_id: string;
  workspace_id: string; requested_workspace_id: string; scene_id: string | null;
  tool: string; scope: string; outcome: string; failure_class: string;
};

async function until(check: () => boolean, timeout: number) {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for Go agent fixture');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

// WB-MCP-APP-WIDE: real HTTP MCP -> Go authority -> PostgreSQL. Metadata moves
// do not use the collaboration writer. Seed only the fixture's private schema;
// leave the shared Go fixture, application code and documentation to integration.
it('attributes two independent agents moving one scene through folders/root and fences restricted keys', async () => {
  const databaseURL = process.env.ACCESS_TEST_DATABASE_URL;
  if (!databaseURL) throw new Error('ACCESS_TEST_DATABASE_URL must point to disposable loopback PostgreSQL');
  const database = new URL(databaseURL);
  if (![LOOPBACK, 'localhost'].includes(database.hostname) || !database.pathname.endsWith('_test')) {
    throw new Error('Refusing non-local/non-test PostgreSQL');
  }

  const dir = mkdtempSync(join(tmpdir(), 'wb-app-multiagent-'));
  const ready = join(dir, 'ready.json');
  const auditPath = join(dir, 'audit.jsonl');
  const child = spawn('go', ['test', './internal/repository/postgres', '-run', '^TestAgentLiveFixture$', '-count=1', '-timeout=100s'], {
    cwd: fileURLToPath(new URL('../../backend/', import.meta.url)),
    env: {
      ...process.env, PATH: `${process.env.PATH ?? ''}:/opt/homebrew/bin:/usr/local/go/bin`,
      ACCESS_TEST_DATABASE_URL: databaseURL, D3_FIXTURE_READY: ready,
      D3_COLLAB_URL: `http://${LOOPBACK}:1`,
    },
  });
  let logs = '';
  let spawnError: Error | undefined;
  child.stdout.on('data', chunk => { logs += chunk; });
  child.stderr.on('data', chunk => { logs += chunk; });
  child.on('error', error => { spawnError = error; });
  let pool: Pool | undefined;
  let mcp: ReturnType<typeof createMcpHTTP> | undefined;
  const clients: Client[] = [];
  try {
    await until(() => {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) throw new Error(`Go fixture exited: ${logs}`);
      return existsSync(ready);
    }, FIXTURE_START_TIMEOUT);
    const f = JSON.parse(readFileSync(ready, 'utf8')) as Fixture;
    expect(f.schema).toMatch(/^access_[a-f0-9]+$/);
    pool = new Pool({ connectionString: databaseURL, options: `-c search_path=${f.schema},public`, max: 2 });
    const folderA = randomUUID(), folderB = randomUUID(), unrelatedScene = randomUUID();
    const foreignWorkspace = randomUUID(), foreignFolder = randomUUID();
    const owner = (await pool.query('SELECT owner_id FROM workspaces WHERE id=$1', [f.ref.workspaceId])).rows[0].owner_id;
    const memberId=randomUUID();
    await pool.query('INSERT INTO users(id,email,name) VALUES ($1,$2,$3)',[memberId,`${memberId}@example.test`,'Agent managed member']);
    await pool.query('INSERT INTO workspace_members(workspace_id,user_id,role) VALUES ($1,$2,$3)',[f.ref.workspaceId,memberId,'viewer']);
    await pool.query('INSERT INTO workspaces(id,name,owner_id) VALUES ($1,$2,$3)', [foreignWorkspace, 'Foreign workspace', owner]);
    for (const [id, workspace, name] of [
      [folderA, f.ref.workspaceId, 'Agent folder A'],
      [folderB, f.ref.workspaceId, 'Agent folder B'],
      [foreignFolder, foreignWorkspace, 'Foreign folder'],
    ]) {
      await pool.query('INSERT INTO folders(id,workspace_id,name,path) VALUES ($1,$2,$3,$4)', [id, workspace, name, `/${id.replaceAll('-','')}/`]);
    }
    await pool.query('INSERT INTO scenes(id,workspace_id,folder_id,title,content) VALUES ($1,$2,$3,$4,$5)', [
      unrelatedScene, f.ref.workspaceId, folderB, 'Unrelated % scene',
      JSON.stringify({ elements: [{ id: 'untouched', type: 'rectangle', x: 17 }], appState: {}, files: {} }),
    ]);
    // Use four distinct real, hash-backed fixture credentials. Give the
    // first two only discovery/move scopes and the fourth a single-scene target.
    const moverScopes = ['workspace:settings:manage', 'scene:permissions:manage', 'workspace:invites:manage', 'workspace:members:manage', 'scene:share', 'scene:duplicate', 'scene:export', 'scene:read', 'workspace:read', 'collection:read', 'collection:manage', 'folder:manage', 'comment:read', 'comment:write', 'scene:move', 'scene:manage', 'scene:trash'];
    for (const label of ['full', 'write']) {
      await pool.query('UPDATE agent_keys SET scopes=$1 WHERE id=$2', [JSON.stringify(moverScopes), f.keyIds[label]]);
    }
    await pool.query('UPDATE agent_keys SET scopes=$1 WHERE id=$2', [JSON.stringify(['workspace:read', 'scene:read', 'comment:read']), f.keyIds.read]);
    await pool.query('UPDATE agent_keys SET scopes=$1,scene_ids=$2 WHERE id=$3', [JSON.stringify([...moverScopes, 'scene:read']), JSON.stringify([f.ref.sceneId]), f.keyIds.export]);
    await pool.query('UPDATE workspace_feature_policies SET comments_enabled=TRUE,collections_enabled=TRUE WHERE workspace_id=$1',[f.ref.workspaceId]);
    const sharedCollections=[randomUUID(),randomUUID()].sort();
    const privateCollection=randomUUID();
    for(const [id,name,visibility] of [[sharedCollections[0],'Shared A','workspace'],[sharedCollections[1],'Shared B','workspace'],[privateCollection,'Owner secret','private']])
      await pool.query('INSERT INTO collections(id,workspace_id,creator_id,name,visibility) VALUES ($1,$2,$3,$4,$5)',[id,f.ref.workspaceId,owner,name,visibility]);
    await pool.query('INSERT INTO collection_scenes(workspace_id,collection_id,scene_id,position) VALUES ($1,$2,$3,0)',[f.ref.workspaceId,sharedCollections[0],f.ref.sceneId]);
    expect(new Set(['full','write','read','export'].map(label=>f.keyIds[label])).size).toBe(4);
    expect(new Set(['full','write','read','export'].map(label=>f.keys[label])).size).toBe(4);

    const snapshot = async (sceneId: string) => (await pool!.query('SELECT to_jsonb(s) AS scene FROM scenes s WHERE id=$1', [sceneId])).rows[0].scene;
    const original = await snapshot(f.ref.sceneId);
    const unrelated = await snapshot(unrelatedScene);
    mcp = createMcpHTTP({ apiURL: f.api, allowedOrigins: [], audit: new AuditJournal(auditPath) });
    await new Promise<void>(resolve => mcp!.listen(0, LOOPBACK, resolve));
    const endpoint = new URL(`http://${LOOPBACK}:${(mcp.address() as { port: number }).port}/mcp`);
    const connect = async (label: string) => {
      const client = new Client({ name: `app-wide-${label}`, version: '1' });
      clients.push(client);
      await client.connect(new StreamableHTTPClientTransport(endpoint, { requestInit: { headers: { Authorization: `Bearer ${f.keys[label]}` } } }));
      const discovery = await client.listTools();
      expect(discovery.tools.map(tool => tool.name)).toEqual(expect.arrayContaining(['get_workspace', 'get_workspace_policy', 'duplicate_scene', 'list_folders', 'create_folder', 'rename_folder', 'move_folder', 'set_folder_star', 'list_trashed_folders', 'trash_folder', 'restore_folder', 'move_scene', 'search_scenes', 'rename_scene', 'set_scene_star', 'list_trashed_scenes', 'trash_scene', 'restore_scene', 'list_comment_threads', 'get_comment_thread', 'create_comment_thread', 'reply_comment_thread', 'edit_comment_message', 'delete_comment_message', 'set_comment_thread_resolved']));
      return client;
    };
    const agentA = await connect('full'), agentB = await connect('write');
    const reader = await connect('read'), targeted = await connect('export');
    const expectedAudit: AuditExpectation[] = [];
    const call = async (client: Client, label: string, tool: string, args: Record<string, unknown>, denied?: string) => {
      const result = await client.callTool({ name: tool, arguments: args });
      const text = (result.content as { text: string }[])[0].text;
      expect(result.isError === true, text).toBe(Boolean(denied));
      if (denied) expect(text).toBe(denied);
      const correlation = result._meta?.agentCallId;
      expect(correlation).toMatch(/^[a-f0-9-]{36}$/);
      expectedAudit.push({
        correlation_id: correlation as string, key_id: f.keyIds[label], principal_id: `agent:${f.keyIds[label]}`,
        workspace_id: f.ref.workspaceId, requested_workspace_id: (args.workspaceId as string | undefined) ?? ((args.sceneRef as {workspaceId:string}|undefined)?.workspaceId as string),
        scene_id: (args.sceneId as string | undefined) ?? ((args.sceneRef as {sceneId:string}|undefined)?.sceneId ?? null), tool,
        scope: ['rename_workspace','update_workspace_policy'].includes(tool) ? 'workspace:settings:manage' : ['list_scene_overrides','set_scene_override'].includes(tool) ? 'scene:permissions:manage' : ['list_invites','create_email_invite','revoke_invite'].includes(tool) ? 'workspace:invites:manage' : ['set_member_role','remove_member'].includes(tool) ? 'workspace:members:manage' : ['list_share_links','create_share_link','revoke_share_link'].includes(tool) ? 'scene:share' : ['list_folders','get_workspace','get_workspace_policy','list_workspace_members'].includes(tool) ? 'workspace:read' : ['list_collections','get_collection'].includes(tool) ? 'collection:read' : ['create_collection','update_collection','delete_collection','add_scene_to_collection','remove_scene_from_collection','reorder_collection_scenes'].includes(tool) ? 'collection:manage' : ['create_folder','rename_folder','move_folder','set_folder_star','list_trashed_folders','trash_folder','restore_folder'].includes(tool) ? 'folder:manage' : ['list_comment_threads','get_comment_thread'].includes(tool) ? 'comment:read' : ['create_comment_thread','reply_comment_thread','edit_comment_message','delete_comment_message','set_comment_thread_resolved'].includes(tool) ? 'comment:write' : tool === 'search_scenes' ? 'scene:read' : tool === 'duplicate_scene' ? 'scene:duplicate' : tool === 'move_scene' ? 'scene:move' : ['rename_scene','set_scene_star'].includes(tool) ? 'scene:manage' : 'scene:trash',
        outcome: ['INVALID_INPUT','REQUEST_ID_REUSED','REVISION_CONFLICT'].includes(denied??'') ? 'invalid' : denied ? 'denied' : 'success', failure_class: denied ?? '',
      });
      return denied ? undefined : JSON.parse(text);
    };
    const expectedFolders: Folder[] = [
      { id: folderA, workspaceId: f.ref.workspaceId, parentId: null, name: 'Agent folder A', isStarred: false },
      { id: folderB, workspaceId: f.ref.workspaceId, parentId: null, name: 'Agent folder B', isStarred: false },
    ].sort((a, b) => a.id.localeCompare(b.id));
    const initialPolicyRevision=Number((await pool.query('SELECT revision FROM workspace_feature_policies WHERE workspace_id=$1',[f.ref.workspaceId])).rows[0].revision);
    for (const [client,label] of [[agentA,'full'],[reader,'read']] as const) {
      expect(await call(client,label,'get_workspace',{workspaceId:f.ref.workspaceId})).toMatchObject({id:f.ref.workspaceId});
      const policy=await call(client,label,'get_workspace_policy',{workspaceId:f.ref.workspaceId});
      expect(policy).toMatchObject({workspaceId:f.ref.workspaceId,revision:String(initialPolicyRevision),memberComments:true});
      expect(policy).not.toHaveProperty('providerSecret');
      const roster=await call(client,label,'list_workspace_members',{workspaceId:f.ref.workspaceId,limit:2});
      expect(roster.items.length).toBeGreaterThan(0);
      expect(roster.items.length).toBeLessThanOrEqual(2);
      expect(JSON.stringify(roster)).not.toContain('@');
    }
    expect(await call(agentA,'full','set_member_role',{workspaceId:f.ref.workspaceId,userId:memberId,role:'editor'})).toMatchObject({userId:memberId,role:'editor'});
    expect(await call(agentB,'write','set_member_role',{workspaceId:f.ref.workspaceId,userId:memberId,role:'viewer'})).toMatchObject({userId:memberId,role:'viewer'});
    const changedRoster=await call(reader,'read','list_workspace_members',{workspaceId:f.ref.workspaceId,limit:50});
    expect(changedRoster.items).toEqual(expect.arrayContaining([expect.objectContaining({userId:memberId,role:'viewer'})]));
    const overrideArgs={...f.ref,userId:memberId,role:'editor' as const};
    expect(await call(agentA,'full','set_scene_override',overrideArgs)).toMatchObject({userId:memberId,role:'editor'});
    expect((await call(agentB,'write','list_scene_overrides',{...f.ref,limit:50})).items).toEqual([expect.objectContaining({userId:memberId,role:'editor'})]);
    await call(reader,'read','list_scene_overrides',{...f.ref,limit:50},'ACCESS_DENIED');
    await call(targeted,'export','list_scene_overrides',{...f.ref,limit:50});
    await call(targeted,'export','list_scene_overrides',{workspaceId:f.ref.workspaceId,sceneId:unrelatedScene,limit:50},'NOT_FOUND');
    expect(await call(agentB,'write','set_scene_override',{...f.ref,userId:memberId,role:null})).toMatchObject({userId:memberId,role:null});
    expect((await call(agentA,'full','list_scene_overrides',{...f.ref,limit:50})).items).toEqual([]);
    await call(reader,'read','remove_member',{workspaceId:f.ref.workspaceId,userId:memberId},'ACCESS_DENIED');
    await call(targeted,'export','set_member_role',{workspaceId:f.ref.workspaceId,userId:memberId,role:'editor'},'ACCESS_DENIED');
    await call(agentB,'write','remove_member',{workspaceId:f.ref.workspaceId,userId:owner},'ACCESS_DENIED');
    expect(await call(agentA,'full','remove_member',{workspaceId:f.ref.workspaceId,userId:memberId})).toMatchObject({userId:memberId,removed:true});
    expect((await pool.query('SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',[f.ref.workspaceId,memberId])).rowCount).toBe(0);
    const invite=await call(agentA,'full','create_email_invite',{workspaceId:f.ref.workspaceId,email:' MCP-Invite@Example.Test ',role:'viewer'});
    expect(invite.invitation.email).toBe('mcp-invite@example.test');
    expect(invite.inviteUrl).toMatch(/^https?:\/\//);
    const pendingInvites=await call(agentB,'write','list_invites',{workspaceId:f.ref.workspaceId,limit:1});
    expect(pendingInvites.items).toEqual([expect.objectContaining({id:invite.invitation.id,email:'mcp-invite@example.test'})]);
    expect(JSON.stringify(pendingInvites)).not.toContain(invite.inviteUrl);
    await call(reader,'read','list_invites',{workspaceId:f.ref.workspaceId,limit:1},'ACCESS_DENIED');
    await call(targeted,'export','revoke_invite',{workspaceId:f.ref.workspaceId,inviteId:invite.invitation.id},'ACCESS_DENIED');
    expect(await call(agentB,'write','revoke_invite',{workspaceId:f.ref.workspaceId,inviteId:invite.invitation.id})).toMatchObject({inviteId:invite.invitation.id,revoked:true});
    expect((await call(agentA,'full','list_invites',{workspaceId:f.ref.workspaceId,limit:1})).items).toEqual([]);
    expect((await pool.query('SELECT revoked_at,token_hash FROM workspace_invitations WHERE id=$1',[invite.invitation.id])).rows[0]).toMatchObject({revoked_at:expect.any(Date),token_hash:expect.any(String)});
    await pool.query('UPDATE workspace_feature_policies SET comments_enabled=true WHERE workspace_id=$1',[f.ref.workspaceId]);
    expect(await call(reader,'read','get_workspace_policy',{workspaceId:f.ref.workspaceId})).toMatchObject({revision:String(initialPolicyRevision+1),commentsEnabled:true});
    await call(targeted,'export','get_workspace',{workspaceId:f.ref.workspaceId},'ACCESS_DENIED');
    await call(targeted,'export','get_workspace_policy',{workspaceId:f.ref.workspaceId},'ACCESS_DENIED');
    await call(targeted,'export','list_workspace_members',{workspaceId:f.ref.workspaceId,limit:2},'ACCESS_DENIED');
    await call(reader,'read','get_workspace',{workspaceId:foreignWorkspace},'ACCESS_DENIED');
    await call(reader,'read','get_workspace_policy',{workspaceId:foreignWorkspace},'ACCESS_DENIED');
    expect(await call(agentA,'full','rename_workspace',{workspaceId:f.ref.workspaceId,name:'Agent controlled workspace'})).toMatchObject({id:f.ref.workspaceId,name:'Agent controlled workspace'});
    expect(await call(reader,'read','get_workspace',{workspaceId:f.ref.workspaceId})).toMatchObject({name:'Agent controlled workspace'});
    const settingsRequestId=randomUUID();
    const policyArgs={workspaceId:f.ref.workspaceId,requestId:settingsRequestId,expectedRevision:String(initialPolicyRevision+1),patch:{screenShareEnabled:true}};
    const settings=await call(agentB,'write','update_workspace_policy',policyArgs);
    expect(settings).toMatchObject({revision:String(initialPolicyRevision+2),screenShareEnabled:true});
    expect(await call(agentB,'write','update_workspace_policy',policyArgs)).toEqual(settings);
    await call(agentB,'write','update_workspace_policy',{...policyArgs,patch:{screenShareEnabled:false}},'REQUEST_ID_REUSED');
    await call(agentA,'full','update_workspace_policy',{...policyArgs,requestId:randomUUID()},'REVISION_CONFLICT');
    expect(await call(reader,'read','get_workspace_policy',{workspaceId:f.ref.workspaceId})).toMatchObject({revision:String(initialPolicyRevision+2),screenShareEnabled:true});
    await call(reader,'read','rename_workspace',{workspaceId:f.ref.workspaceId,name:'Denied'},'ACCESS_DENIED');
    await call(reader,'read','update_workspace_policy',{...policyArgs,requestId:randomUUID(),expectedRevision:String(initialPolicyRevision+2)},'ACCESS_DENIED');
    await call(targeted,'export','rename_workspace',{workspaceId:f.ref.workspaceId,name:'Denied'},'ACCESS_DENIED');
    await call(agentA,'full','rename_workspace',{workspaceId:foreignWorkspace,name:'Denied'},'NOT_FOUND');
    for(const [client,label] of [[agentA,'full'],[agentB,'write']] as const) {
      const first=await call(client,label,'list_collections',{workspaceId:f.ref.workspaceId,limit:1});
      expect(first.items.map((item:{id:string})=>item.id)).toEqual([sharedCollections[0]]);
      expect(first.nextCursor).toBe(sharedCollections[0]);
      const second=await call(client,label,'list_collections',{workspaceId:f.ref.workspaceId,limit:1,cursor:first.nextCursor});
      expect(second.items.map((item:{id:string})=>item.id)).toEqual([sharedCollections[1]]);
      const detail=await call(client,label,'get_collection',{workspaceId:f.ref.workspaceId,collectionId:sharedCollections[0]});
      expect(detail).toMatchObject({id:sharedCollections[0],sceneCount:1,scenes:[{id:f.ref.sceneId}]});
      await call(client,label,'get_collection',{workspaceId:f.ref.workspaceId,collectionId:privateCollection},'NOT_FOUND');
    }
    await call(reader,'read','list_collections',{workspaceId:f.ref.workspaceId},'ACCESS_DENIED');
    await call(targeted,'export','list_collections',{workspaceId:f.ref.workspaceId},'ACCESS_DENIED');
    const createCollectionArgs={workspaceId:f.ref.workspaceId,requestId:randomUUID(),name:'Agent shared'};
    const createdCollection=await call(agentA,'full','create_collection',createCollectionArgs);
    expect(createdCollection).toMatchObject({name:'Agent shared',revision:'1',sceneCount:0});
    expect((await call(agentA,'full','create_collection',createCollectionArgs)).id).toBe(createdCollection.id);
    await call(agentA,'full','create_collection',{...createCollectionArgs,name:'Different'},'REQUEST_ID_REUSED');
    await call(reader,'read','create_collection',{workspaceId:f.ref.workspaceId,requestId:randomUUID(),name:'Denied'},'ACCESS_DENIED');
    await call(targeted,'export','create_collection',{workspaceId:f.ref.workspaceId,requestId:randomUUID(),name:'Targeted'},'ACCESS_DENIED');
    await call(agentA,'full','update_collection',{workspaceId:f.ref.workspaceId,collectionId:privateCollection,requestId:randomUUID(),expectedRevision:'1',name:'Exposed'},'NOT_FOUND');
    const updatedCollection=await call(agentB,'write','update_collection',{workspaceId:f.ref.workspaceId,collectionId:createdCollection.id,requestId:randomUUID(),expectedRevision:'1',name:'Agent renamed'});
    expect(updatedCollection).toMatchObject({name:'Agent renamed',revision:'2'});
    await call(agentA,'full','update_collection',{workspaceId:f.ref.workspaceId,collectionId:createdCollection.id,requestId:randomUUID(),expectedRevision:'1',name:'Stale'},'REVISION_CONFLICT');
    const addedCollection=await call(agentA,'full','add_scene_to_collection',{workspaceId:f.ref.workspaceId,collectionId:createdCollection.id,sceneId:f.ref.sceneId,requestId:randomUUID(),expectedRevision:'2'});
    expect(addedCollection).toMatchObject({revision:'3',sceneCount:1});
    const orderedCollection=await call(agentB,'write','reorder_collection_scenes',{workspaceId:f.ref.workspaceId,collectionId:createdCollection.id,requestId:randomUUID(),expectedRevision:'3',sceneIds:[f.ref.sceneId]});
    expect(orderedCollection).toMatchObject({revision:'4'});
    const removedCollection=await call(agentA,'full','remove_scene_from_collection',{workspaceId:f.ref.workspaceId,collectionId:createdCollection.id,sceneId:f.ref.sceneId,requestId:randomUUID(),expectedRevision:'4'});
    expect(removedCollection).toMatchObject({revision:'5',sceneCount:0});
    const deleteCollectionArgs={workspaceId:f.ref.workspaceId,collectionId:createdCollection.id,requestId:randomUUID(),expectedRevision:'5'};
    expect(await call(agentB,'write','delete_collection',deleteCollectionArgs)).toEqual({deleted:true});
    expect(await call(agentB,'write','delete_collection',deleteCollectionArgs)).toEqual({deleted:true});
    expect((await pool.query("SELECT count(*)::int AS n FROM workspace_events WHERE workspace_id=$1 AND actor_kind='agent' AND kind LIKE 'collection.%'",[f.ref.workspaceId])).rows[0].n).toBeGreaterThanOrEqual(6);
    for(const label of ['full','write']) await pool.query('UPDATE agent_keys SET scopes=$1 WHERE id=$2',[JSON.stringify(moverScopes.filter(scope=>scope!=='scene:read')),f.keyIds[label]]);
    for (const [client, label] of [[agentA, 'full'], [agentB, 'write']] as const) {
      const first = await call(client, label, 'list_folders', { workspaceId: f.ref.workspaceId, limit: 1 });
      expect(first.items).toEqual([expectedFolders[0]]);
      expect(first.nextCursor).toBe(expectedFolders[0].id);
      const second = await call(client, label, 'list_folders', { workspaceId: f.ref.workspaceId, limit: 1, cursor: first.nextCursor });
      expect(second.items).toEqual([expectedFolders[1]]);
      expect(second.nextCursor ?? '').toBe('');
    }
    const createdRequest = randomUUID();
    const createArgs = {workspaceId:f.ref.workspaceId,requestId:createdRequest,name:'  Created by agent  ',parentId:folderA};
    const createdFolder=await call(agentA,'full','create_folder',createArgs);
    expect(createdFolder).toMatchObject({name:'Created by agent',parentId:folderA});
    expect((await call(agentA,'full','create_folder',{...createArgs,name:'Created by agent'})).id).toBe(createdFolder.id);
    await call(agentA,'full','create_folder',{...createArgs,name:'Changed'},'REQUEST_ID_REUSED');
    const secondFolder=await call(agentB,'write','create_folder',{workspaceId:f.ref.workspaceId,requestId:randomUUID(),name:'Second agent root',parentId:null});
    expect(secondFolder).toMatchObject({name:'Second agent root',parentId:null});
    expectedFolders.push(createdFolder,secondFolder);
    expectedFolders.sort((a,b)=>a.id.localeCompare(b.id));
    await call(reader,'read','create_folder',{workspaceId:f.ref.workspaceId,requestId:randomUUID(),name:'Denied',parentId:null},'ACCESS_DENIED');
    await call(targeted,'export','create_folder',{workspaceId:f.ref.workspaceId,requestId:randomUUID(),name:'Targeted',parentId:null},'ACCESS_DENIED');
    expect((await pool.query('SELECT count(*)::int AS count FROM folders WHERE workspace_id=$1 AND name=$2',[f.ref.workspaceId,'Created by agent'])).rows[0].count).toBe(1);
    expect((await pool.query('SELECT count(*)::int AS count FROM agent_folder_create_receipts WHERE workspace_id=$1 AND key_id=$2 AND request_id=$3',[f.ref.workspaceId,f.keyIds.full,createdRequest])).rows[0].count).toBe(1);
    const renamedFolder=await call(agentA,'full','rename_folder',{workspaceId:f.ref.workspaceId,folderId:folderA,name:'  Renamed folder  '});
    expect(renamedFolder).toMatchObject({id:folderA,name:'Renamed folder',isStarred:false});
    expect(await call(agentB,'write','set_folder_star',{workspaceId:f.ref.workspaceId,folderId:folderA,isStarred:true})).toMatchObject({id:folderA,isStarred:true});
    expect(await call(agentA,'full','set_folder_star',{workspaceId:f.ref.workspaceId,folderId:folderA,isStarred:true})).toMatchObject({id:folderA,isStarred:true});
    expect(await call(agentB,'write','move_folder',{workspaceId:f.ref.workspaceId,folderId:folderB,parentId:folderA})).toMatchObject({id:folderB,parentId:folderA});
    expect(await call(agentA,'full','move_folder',{workspaceId:f.ref.workspaceId,folderId:folderB,parentId:folderA})).toMatchObject({id:folderB,parentId:folderA});
    await call(agentB,'write','move_folder',{workspaceId:f.ref.workspaceId,folderId:folderA,parentId:folderB},'INVALID_INPUT');
    await call(reader,'read','rename_folder',{workspaceId:f.ref.workspaceId,folderId:folderA,name:'Denied'},'ACCESS_DENIED');
    await call(targeted,'export','set_folder_star',{workspaceId:f.ref.workspaceId,folderId:folderA,isStarred:false},'ACCESS_DENIED');
    const persistedFolders=await pool.query('SELECT id,name,parent_id,is_starred,path FROM folders WHERE workspace_id=$1',[f.ref.workspaceId]);
    expect(persistedFolders.rows.find(row=>row.id===folderA)).toMatchObject({name:'Renamed folder',is_starred:true});
    expect(persistedFolders.rows.find(row=>row.id===folderB)).toMatchObject({parent_id:folderA});
    expect(persistedFolders.rows.find(row=>row.id===folderB).path).toContain(folderA.replaceAll('-',''));
    expectedFolders.find(folder=>folder.id===folderA)!.name='Renamed folder';
    expectedFolders.find(folder=>folder.id===folderA)!.isStarred=true;
    expectedFolders.find(folder=>folder.id===folderB)!.parentId=folderA;
    const searched = await call(reader, 'read', 'search_scenes', { workspaceId: f.ref.workspaceId, query: 'SCENE', limit: 1 });
    expect(searched.items).toHaveLength(1);
    expect(searched.nextCursor).toMatch(/^[a-f0-9-]{36}$/);
    const searchedNext = await call(reader, 'read', 'search_scenes', { workspaceId: f.ref.workspaceId, query: 'scene', limit: 1, cursor: searched.nextCursor });
    expect(searchedNext.items).toHaveLength(1);
    expect(new Set([...searched.items, ...searchedNext.items].map((item: { id: string }) => item.id))).toEqual(new Set([f.ref.sceneId, unrelatedScene]));
    const literal = await call(reader, 'read', 'search_scenes', { workspaceId: f.ref.workspaceId, query: '%', limit: 50 });
    expect(literal.items.map((item: { id: string }) => item.id)).toEqual([unrelatedScene]);
    const scoped = await call(targeted, 'export', 'search_scenes', { workspaceId: f.ref.workspaceId, query: 'scene', limit: 50 });
    expect(scoped.items.map((item: { id: string }) => item.id)).toEqual([f.ref.sceneId]);
    await call(agentA, 'full', 'search_scenes', { workspaceId: f.ref.workspaceId, query: 'scene' }, 'ACCESS_DENIED');
    const assertState = async (folderId: string | null) => {
      const current = await snapshot(f.ref.sceneId);
      expect(current.folder_id).toBe(folderId);
      const { folder_id: _folder, updated_at: _time, updated_by: _actor, ...unchanged } = current;
      const { folder_id: _oldFolder, updated_at: _oldTime, updated_by: _oldActor, ...before } = original;
      expect(unchanged).toEqual(before);
      expect(await snapshot(unrelatedScene)).toEqual(unrelated);
      expect((await pool!.query('SELECT count(*) FROM scenes')).rows[0].count).toBe('2');
    };
    for (const [client, label, folderId] of [
      [agentA, 'full', folderA], [agentB, 'write', folderB],
      [agentA, 'full', null], [agentB, 'write', folderA], [agentB, 'write', null],
      [targeted, 'export', folderB], [agentA, 'full', null],
    ] as const) {
      expect(await call(client, label, 'move_scene', { ...f.ref, folderId })).toEqual({ ...f.ref, folderId });
      await assertState(folderId);
    }
    const beforeDenied = await snapshot(f.ref.sceneId);
    expect((await call(reader, 'read', 'list_folders', { workspaceId: f.ref.workspaceId })).items).toEqual(expectedFolders);
    await call(reader, 'read', 'move_scene', { ...f.ref, folderId: folderB }, 'ACCESS_DENIED');
    await call(targeted, 'export', 'list_folders', { workspaceId: f.ref.workspaceId }, 'ACCESS_DENIED');
    await call(targeted, 'export', 'move_scene', { ...f.ref, sceneId: unrelatedScene, folderId: folderA }, 'NOT_FOUND');
    await call(agentB, 'write', 'move_scene', { ...f.ref, folderId: foreignFolder }, 'NOT_FOUND');
    await call(agentB, 'write', 'list_folders', { workspaceId: foreignWorkspace }, 'ACCESS_DENIED');
    expect(await snapshot(f.ref.sceneId)).toEqual(beforeDenied);
    await assertState(null);
    expect(await call(agentA,'full','trash_folder',{workspaceId:f.ref.workspaceId,folderId:createdFolder.id})).toEqual({id:createdFolder.id,workspaceId:f.ref.workspaceId,trashed:true});
    expect(await call(agentB,'write','trash_folder',{workspaceId:f.ref.workspaceId,folderId:createdFolder.id})).toMatchObject({trashed:true});
    const folderTrashPage=await call(agentB,'write','list_trashed_folders',{workspaceId:f.ref.workspaceId,limit:50});
    expect(folderTrashPage.items).toEqual([expect.objectContaining({id:createdFolder.id,restoreSupported:true})]);
    await call(reader,'read','restore_folder',{workspaceId:f.ref.workspaceId,folderId:createdFolder.id},'ACCESS_DENIED');
    await call(targeted,'export','list_trashed_folders',{workspaceId:f.ref.workspaceId},'ACCESS_DENIED');
    expect(await call(agentB,'write','restore_folder',{workspaceId:f.ref.workspaceId,folderId:createdFolder.id})).toMatchObject({id:createdFolder.id,trashed:false});
    expect(await call(agentA,'full','restore_folder',{workspaceId:f.ref.workspaceId,folderId:createdFolder.id})).toMatchObject({id:createdFolder.id,trashed:false});

    const beforeMetadata = await snapshot(f.ref.sceneId);
    for (const [client,label] of [[agentA,'full'],[agentB,'write']] as const) {
      const renamed = await call(client,label,'rename_scene',{...f.ref,title:'  Renamed by agents  '});
      expect(renamed).toMatchObject({id:f.ref.sceneId,title:'Renamed by agents',isStarred:label==='write'});
      const starred = await call(client,label,'set_scene_star',{...f.ref,isStarred:true});
      expect(starred).toMatchObject({id:f.ref.sceneId,title:'Renamed by agents',isStarred:true});
      expect(starred).not.toHaveProperty('content');
    }
    await call(reader,'read','rename_scene',{...f.ref,title:'Denied'},'ACCESS_DENIED');
    await call(targeted,'export','set_scene_star',{...f.ref,sceneId:unrelatedScene,isStarred:true},'NOT_FOUND');
    const afterMetadata = await snapshot(f.ref.sceneId);
    expect(afterMetadata.title).toBe('Renamed by agents');
    expect(afterMetadata.is_starred).toBe(true);
    expect(afterMetadata.content).toEqual(beforeMetadata.content);
    expect(afterMetadata.content_version).toBe(beforeMetadata.content_version);
    expect(await snapshot(unrelatedScene)).toEqual(unrelated);

    const commentRef=f.ref;
    const createRequest=randomUUID();
    const created=await call(agentA,'full','create_comment_thread',{...commentRef,requestId:createRequest,anchor:{x:10,y:20},body:'Agent review'});
    expect(created).toMatchObject({creatorKind:'agent',creatorName:'Agent',status:'open',revision:'1'});
    expect(created.messages).toHaveLength(1);
    const replay=await call(agentA,'full','create_comment_thread',{...commentRef,requestId:createRequest,anchor:{x:10,y:20},body:'Agent review'});
    expect(replay.id).toBe(created.id);
    await call(agentA,'full','create_comment_thread',{...commentRef,requestId:createRequest,anchor:{x:10,y:20},body:'Changed'},'REQUEST_ID_REUSED');
    const reply=await call(agentB,'write','reply_comment_thread',{...commentRef,threadId:created.id,requestId:randomUUID(),body:'I will revise'});
    expect(reply).toMatchObject({authorKind:'agent',revision:'1'});
    await call(agentA,'full','edit_comment_message',{...commentRef,threadId:created.id,messageId:reply.id,requestId:randomUUID(),expectedRevision:'1',body:'Impersonation'},'ACCESS_DENIED');
    const edited=await call(agentB,'write','edit_comment_message',{...commentRef,threadId:created.id,messageId:reply.id,requestId:randomUUID(),expectedRevision:'1',body:'Revised'});
    expect(edited.revision).toBe('2');
    await call(agentB,'write','edit_comment_message',{...commentRef,threadId:created.id,messageId:reply.id,requestId:randomUUID(),expectedRevision:'1',body:'Stale'},'REVISION_CONFLICT');
    expect(await call(agentB,'write','delete_comment_message',{...commentRef,threadId:created.id,messageId:reply.id,requestId:randomUUID(),expectedRevision:'2'})).toEqual({deleted:true});
    expect(await call(agentA,'full','set_comment_thread_resolved',{...commentRef,threadId:created.id,requestId:randomUUID(),expectedRevision:'1',resolved:true})).toMatchObject({status:'resolved',revision:'2'});
    const commentList=await call(reader,'read','list_comment_threads',{...commentRef});
    expect(commentList.items.map((item:{id:string})=>item.id)).toEqual([created.id]);
    expect(commentList.items[0].messages).toEqual([]);
    expect((await call(targeted,'export','get_comment_thread',{...commentRef,threadId:created.id})).messages).toHaveLength(2);
    await call(targeted,'export','get_comment_thread',{...commentRef,sceneId:unrelatedScene,threadId:created.id},'NOT_FOUND');
    await call(reader,'read','reply_comment_thread',{...commentRef,threadId:created.id,requestId:randomUUID(),body:'Denied'},'ACCESS_DENIED');
    const commentRows=await pool.query('SELECT author_kind,author_id FROM comments WHERE workspace_id=$1 AND scene_id=$2 ORDER BY created_at',[commentRef.workspaceId,commentRef.sceneId]);
    expect(commentRows.rows.map(row=>row.author_kind)).toEqual(['agent','agent']);
    expect(new Set(commentRows.rows.map(row=>row.author_id)).size).toBe(2);
    expect((await snapshot(f.ref.sceneId)).content_version).toBe(beforeMetadata.content_version);

    const beforeTrash=await snapshot(f.ref.sceneId);
    for(const [client,label] of [[agentA,'full'],[agentB,'write']] as const){
      expect(await call(client,label,'trash_scene',f.ref)).toEqual({workspaceId:f.ref.workspaceId,id:f.ref.sceneId,trashed:true});
    }
    const trashed=await snapshot(f.ref.sceneId);
    expect(trashed.deleted_at).toBeTruthy();
    expect(trashed.content).toEqual(beforeTrash.content);
    const trashPage=await call(agentA,'full','list_trashed_scenes',{workspaceId:f.ref.workspaceId,limit:1});
    expect(trashPage.items.map((item:{id:string})=>item.id)).toEqual([f.ref.sceneId]);
    expect(trashPage.items[0]).not.toHaveProperty('content');
    await call(reader,'read','list_trashed_scenes',{workspaceId:f.ref.workspaceId},'ACCESS_DENIED');
    await call(targeted,'export','restore_scene',{...f.ref,sceneId:unrelatedScene},'NOT_FOUND');
    for(const [client,label] of [[agentB,'write'],[agentA,'full']] as const){
      expect(await call(client,label,'restore_scene',f.ref)).toEqual({workspaceId:f.ref.workspaceId,id:f.ref.sceneId,trashed:false});
    }
    const restored=await snapshot(f.ref.sceneId);
    expect(restored.deleted_at).toBeNull();
    expect(restored.content).toEqual(beforeTrash.content);
    expect(restored.content_version).toBe(beforeTrash.content_version);
    expect(await snapshot(unrelatedScene)).toEqual(unrelated);

    const duplicateRequest=randomUUID();
    const duplicateArgs={...f.ref,requestId:duplicateRequest,title:'  Agent copy  ',folderId:folderA};
    const duplicate=await call(agentA,'full','duplicate_scene',duplicateArgs);
    expect(duplicate).toMatchObject({workspaceId:f.ref.workspaceId,title:'Agent copy',folderId:folderA,contentVersion:2});
    expect((await call(agentA,'full','duplicate_scene',{...duplicateArgs,title:'Agent copy'})).id).toBe(duplicate.id);
    await call(agentA,'full','duplicate_scene',{...duplicateArgs,title:'Changed'},'REQUEST_ID_REUSED');
    const duplicateB=await call(agentB,'write','duplicate_scene',{...f.ref,requestId:duplicateRequest,title:'Agent B copy',folderId:null});
    expect(duplicateB.id).not.toBe(duplicate.id);
    expect((await pool.query('SELECT count(*)::int AS count FROM scenes WHERE id IN ($1,$2) AND pending_duplicate=false AND deleted_at IS NULL',[duplicate.id,duplicateB.id])).rows[0].count).toBe(2);
    await call(reader,'read','duplicate_scene',{...f.ref,requestId:randomUUID(),title:'Denied',folderId:null},'ACCESS_DENIED');
    await call(targeted,'export','duplicate_scene',{...f.ref,sceneId:unrelatedScene,requestId:randomUUID(),title:'Wrong target',folderId:null},'NOT_FOUND');
    const shareRequestId=randomUUID();
    const shareInput={sceneRef:f.ref,requestId:shareRequestId,access:'view',allowComments:true,password:'share-pass'};
    const shareA=await call(agentA,'full','create_share_link',shareInput);
    const shareB=await call(agentB,'write','create_share_link',shareInput);
    expect(shareA).toMatchObject({access:'view',allowComments:true,active:true});
    expect(shareA.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(shareB.id).not.toBe(shareA.id);
    expect(shareB.token).not.toBe(shareA.token);
    expect(await call(agentA,'full','create_share_link',shareInput)).toEqual(shareA);
    await call(agentA,'full','create_share_link',{...shareInput,access:'edit'},'REQUEST_ID_REUSED');
    await call(reader,'read','create_share_link',{...shareInput,requestId:randomUUID()},'ACCESS_DENIED');
    const page=await call(agentA,'full','list_share_links',{sceneRef:f.ref,limit:50});
    expect(page.items.map((link:{id:string})=>link.id).sort()).toEqual([shareA.id,shareB.id].sort());
    expect(JSON.stringify(page)).not.toContain(shareA.token);
    expect(JSON.stringify(page)).not.toContain('share-pass');
    await call(reader,'read','list_share_links',{sceneRef:f.ref},'ACCESS_DENIED');
    expect(await call(agentB,'write','revoke_share_link',{sceneRef:f.ref,linkId:shareA.id})).toMatchObject({id:shareA.id,active:false});
    await call(agentA,'full','create_share_link',shareInput,'NOT_FOUND');
    const shareRows=(await pool.query('SELECT id,token_hash,password_hash,active FROM share_links WHERE id IN ($1,$2)',[shareA.id,shareB.id])).rows;
    expect(shareRows).toHaveLength(2);
    expect(shareRows.find(row=>row.id===shareA.id)?.active).toBe(false);
    for(const row of shareRows){expect(row.token_hash).not.toBe(shareA.token);expect(row.password_hash).not.toBe('share-pass')}
    const receipts=(await pool.query('SELECT response::text AS response,payload_hash FROM agent_share_link_create_receipts WHERE request_id=$1',[shareRequestId])).rows;
    expect(receipts).toHaveLength(2);
    for(const receipt of receipts){expect(receipt.response).not.toContain(shareA.token);expect(receipt.response).not.toContain('share-pass')}
    const rows = (await pool.query(`SELECT correlation_id,key_id,principal_id,workspace_id,requested_workspace_id,scene_id,
      tool,scope,outcome,failure_class FROM agent_operation_audit`)).rows;
    expect(rows).toHaveLength(expectedAudit.length);
    expect(rows).toEqual(expect.arrayContaining(expectedAudit));
    expect(new Set(rows.map(row => row.correlation_id)).size).toBe(expectedAudit.length);
    const journal = readFileSync(auditPath, 'utf8');
    const events = journal.trim().split('\n').map(line => JSON.parse(line) as AdapterAuditEvent);
    expect(events).toHaveLength(expectedAudit.length * 2);
    for (const expected of expectedAudit) {
      const pair = events.filter(event => event.correlationId === expected.correlation_id);
      expect(pair.map(event => event.outcome)).toEqual(['started', expected.outcome]);
      for (const event of pair) expect(event).toMatchObject({
        keyId: expected.key_id, principalId: expected.principal_id,
        workspaceId: expected.requested_workspace_id, sceneId: expected.scene_id,
        tool: expected.tool, scope: expected.scope, provenance: 'adapter_observed', identitySource: 'prior_verified',
      });
      expect(pair[1].failureClass).toBe(expected.failure_class);
    }
    for (const key of Object.values(f.keys)) expect(journal).not.toContain(key);
    expect(journal).not.toContain('Unrelated scene');
    expect(journal).not.toContain('Agent review');
    expect(journal).not.toContain('I will revise');
    expect(journal).not.toContain('share-pass');
    expect(journal).not.toContain('mcp-invite@example.test');
    expect(journal).not.toContain(invite.inviteUrl);
    expect(journal).not.toContain(shareA.token);
    expect(journal).not.toContain(shareB.token);
  } finally {
    try {
      for (const client of clients) await client.close();
      if (mcp) await new Promise<void>(resolve => { mcp!.closeAllConnections(); mcp!.close(() => resolve()); });
      await pool?.end();
    } finally {
      writeFileSync(join(dir, 'stop'), 'stop');
      try {
        await until(() => child.exitCode !== null || child.signalCode !== null || Boolean(spawnError), FIXTURE_STOP_TIMEOUT);
      } finally {
        if (child.exitCode === null && child.signalCode === null && !spawnError) child.kill('SIGKILL');
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
  expect(child.exitCode, logs).toBe(0);
}, TEST_TIMEOUT);
