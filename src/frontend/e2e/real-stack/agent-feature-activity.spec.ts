import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {expect,test} from './fixtures';
import {login,openScene} from './browser';

async function call(client:Client,name:string,args:Record<string,unknown>){
 const result=await client.callTool({name,arguments:args});
 if(result.isError)throw new Error(JSON.stringify(result.content));
 return JSON.parse((result.content as {text:string}[])[0].text);
}

test('two scoped agents read the same retained feature feed as owner browsers',async({browser,stack})=>{
 const workspaceId=stack.owner.workspaceId,scene=await stack.scene('Agent activity'),other=await stack.scene('Other activity');
 const sceneRef={workspaceId,sceneId:scene.id};
 for(const [sceneId,kind,key] of [[scene.id,'comment.created','one'],[scene.id,'share.created','two'],[other.id,'scene.updated','other']] as const){
  await stack.pool.query(`INSERT INTO workspace_events(workspace_id,scene_id,actor_kind,actor_id,kind,source,source_key,safe_metadata)
   VALUES ($1,$2,'user',$3,$4,'agent_activity_e2e',$5,'{}'::jsonb)`, [workspaceId,sceneId,stack.owner.id,kind,key]);
 }
 await stack.pool.query(`INSERT INTO workspace_events(workspace_id,actor_kind,actor_id,kind,source,source_key,safe_metadata)
  VALUES ($1,'system','system','acl.workspace_members.update','agent_activity_e2e','workspace','{}'::jsonb)`,[workspaceId]);
 const [allKey,sceneKey]=await Promise.all([
  stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['activity:read'],sceneIds:[]}),
  stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['activity:read'],sceneIds:[scene.id]}),
 ]);
 const clients=[new Client({name:'activity-workspace-agent',version:'1'}),new Client({name:'activity-scene-agent',version:'1'})];
 const contexts=[await browser.newContext(),await browser.newContext()];
 try{
  await Promise.all(clients.map((client,index)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${[allKey,sceneKey][index].key}`}}}))));
  const [workspacePage,scenePage]=await Promise.all([
   call(clients[0],'list_workspace_activity',{workspaceId,limit:2}),
   call(clients[1],'list_scene_feature_activity',{sceneRef,limit:1}),
  ]);
  expect(workspacePage.items).toHaveLength(2);
  expect(workspacePage.nextCursor).toEqual(expect.any(String));
  expect(scenePage.items).toHaveLength(1);
  expect(scenePage.items[0].sceneId).toBe(scene.id);
  expect(scenePage.nextCursor).toEqual(expect.any(String));
  const second=await call(clients[1],'list_scene_feature_activity',{sceneRef,cursor:scenePage.nextCursor,limit:1});
  expect(second.items).toHaveLength(1);
  expect(new Set([scenePage.items[0].id,second.items[0].id]).size).toBe(2);
  expect([scenePage.items[0].kind,second.items[0].kind].sort()).toEqual(['comment.created','share.created']);
  await expect(call(clients[1],'list_workspace_activity',{workspaceId})).rejects.toThrow();
  await expect(call(clients[1],'list_scene_feature_activity',{sceneRef:{workspaceId,sceneId:other.id}})).rejects.toThrow();
  await expect(call(clients[0],'list_workspace_activity',{workspaceId:stack.outsider.workspaceId})).rejects.toThrow();
  const humanWorkspace=await stack.json(`/workspaces/${workspaceId}/activity?limit=50`,stack.owner.token,workspaceId);
  const humanScene=await stack.json(`/scenes/${scene.id}/activity?limit=50`,stack.owner.token,workspaceId);
  expect(humanWorkspace.items.map((item:any)=>item.id)).toEqual(expect.arrayContaining(workspacePage.items.map((item:any)=>item.id)));
  expect(humanScene.items.map((item:any)=>item.id)).toEqual(expect.arrayContaining([scenePage.items[0].id,second.items[0].id]));
  const [owner,editor]=await Promise.all(contexts.map(context=>context.newPage()));
  await login(owner,stack);await owner.goto(`${stack.baseURL}/w/${workspaceId}/activity`);
  await expect(owner.getByText('comment.created').first()).toBeVisible();
  await openScene(editor,stack,scene,stack.editor);
  await editor.getByRole('button',{name:'Open activity'}).click();
  await expect(editor.getByRole('dialog',{name:'Activity'}).getByText('comment.created').first()).toBeVisible();
  const audits=(await stack.pool.query("SELECT tool,scope,outcome FROM agent_operation_audit WHERE tool IN ('list_workspace_activity','list_scene_feature_activity') AND workspace_id=$1",[workspaceId])).rows;
  expect(audits).toEqual(expect.arrayContaining([{tool:'list_workspace_activity',scope:'activity:read',outcome:'success'},{tool:'list_scene_feature_activity',scope:'activity:read',outcome:'success'}]));
  const journal=readFileSync(join(stack.dir,'audit.jsonl'),'utf8');
  expect(journal).toContain('list_workspace_activity');expect(journal).toContain('list_scene_feature_activity');
  expect(journal).not.toContain(allKey.key);expect(journal).not.toContain(sceneKey.key);
  await stack.pool.query('UPDATE workspace_feature_policies SET activity_enabled=false WHERE workspace_id=$1',[workspaceId]);
  await expect(call(clients[0],'list_workspace_activity',{workspaceId})).rejects.toThrow();
  await stack.pool.query('UPDATE workspace_feature_policies SET activity_enabled=true WHERE workspace_id=$1',[workspaceId]);
  await stack.pool.query("UPDATE workspace_members SET role='editor' WHERE workspace_id=$1 AND user_id=$2",[workspaceId,stack.owner.id]);
  await expect(call(clients[0],'list_workspace_activity',{workspaceId})).rejects.toThrow();
  await stack.pool.query("UPDATE workspace_members SET role='owner' WHERE workspace_id=$1 AND user_id=$2",[workspaceId,stack.owner.id]);
  await stack.json(`/workspaces/${workspaceId}/agent-keys/${sceneKey.id}`,stack.owner.token,workspaceId,'DELETE');
  await expect(call(clients[1],'list_scene_feature_activity',{sceneRef})).rejects.toThrow();
 }finally{await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});
