import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {expect,test} from './fixtures';
import {draw,elements,openScene} from './browser';

const call=async(client:Client,name:string,args:Record<string,unknown>)=>{
 const result=await client.callTool({name,arguments:args});
 if(result.isError)throw new Error(JSON.stringify(result.content));
 return JSON.parse((result.content as {text:string}[])[0].text);
};
const active=async(page:import('@playwright/test').Page)=>(await elements(page)).filter((element:any)=>!element.isDeleted);

test('two agents restore a checkpoint while two browsers converge and recovery stays pinned',async({browser,stack})=>{
 const scene=await stack.scene('Agent checkpoint restore'),workspaceId=stack.owner.workspaceId,sceneRef={workspaceId,sceneId:scene.id};
 await stack.pool.query('UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=$1',[workspaceId]);
 const keys=await Promise.all([
  stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['version:manage','scene:export'],sceneIds:[scene.id]}),
  stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['version:restore'],sceneIds:[scene.id]}),
 ]);
 const clients=keys.map((_,index)=>new Client({name:`version-restore-agent-${index}`,version:'1'}));
 const contexts=[await browser.newContext(),await browser.newContext()];
 try{
  const [owner,editor]=await Promise.all(contexts.map(context=>context.newPage()));
  await Promise.all([openScene(owner,stack,scene),openScene(editor,stack,scene,stack.editor)]);
  await Promise.all(clients.map((client,index)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[index].key}`}}}))));
  await draw(owner,520);
  await expect(owner.getByRole('status')).toHaveText('Saved');
  const first=(await active(owner)).find((element:any)=>element.type==='rectangle');expect(first).toBeDefined();
  const before=(await stack.pool.query('SELECT sequence::text FROM collab_documents WHERE scene_id=$1',[scene.id])).rows[0].sequence;
  const version=await call(clients[0],'create_scene_version',{sceneRef,requestId:randomUUID(),expectedSequence:before,label:'Agent restore target',pinned:true});
  await draw(editor,750);
  await expect(editor.getByRole('status')).toHaveText('Saved');
  const second=(await active(editor)).find((element:any)=>element.type==='rectangle'&&element.id!==first.id);expect(second).toBeDefined();
  const current=(await stack.pool.query('SELECT sequence::text FROM collab_documents WHERE scene_id=$1',[scene.id])).rows[0].sequence;
  const restore={sceneRef,versionId:version.id,requestId:randomUUID(),expectedSequence:current};
  await expect(call(clients[0],'restore_scene_version',restore)).rejects.toThrow();
  await expect(call(clients[1],'restore_scene_version',{...restore,requestId:randomUUID(),expectedSequence:before})).rejects.toThrow('CONFLICT');
  const applied=await call(clients[1],'restore_scene_version',restore);
  expect(applied).toMatchObject({requestId:restore.requestId,preRestoreVersionId:expect.any(String)});
  expect(await call(clients[1],'restore_scene_version',restore)).toEqual(applied);
  for(const page of [owner,editor])await expect.poll(async()=>(await active(page)).map((element:any)=>element.id),{timeout:20_000}).toEqual([first.id]);
  const recovery=(await stack.pool.query('SELECT pinned,creator_kind,creator_id,content FROM scene_versions WHERE id=$1',[applied.preRestoreVersionId])).rows[0];
  expect(recovery).toMatchObject({pinned:true,creator_kind:'agent',creator_id:`agent:${keys[1].id}`});
  expect(recovery.content.elements.some((element:any)=>element.id===second.id)).toBe(true);
  const receipts=(await stack.pool.query("SELECT principal_type,principal_id,sequence::text FROM collab_receipts WHERE scene_id=$1 AND action='version:restore'",[scene.id])).rows;
  expect(receipts).toEqual([{principal_type:'agent',principal_id:`agent:${keys[1].id}`,sequence:applied.sequence}]);
  expect((await stack.pool.query("SELECT count(*)::int AS n FROM workspace_events WHERE scene_id=$1 AND kind='version.restored' AND actor_kind='agent' AND actor_id=$2",[scene.id,`agent:${keys[1].id}`])).rows[0].n).toBe(1);
  const exported=await call(clients[0],'export_scene',{sceneRef,format:'json'});
  const download=await fetch(exported.url,{headers:{authorization:`Bearer ${keys[0].key}`}});expect(download.status).toBe(200);
  const snapshot=await download.json();expect(snapshot.elements.filter((element:any)=>!element.isDeleted).map((element:any)=>element.id)).toEqual([first.id]);
  const png=await call(clients[0],'export_scene',{sceneRef,format:'png'});
  const image=await fetch(png.url,{headers:{authorization:`Bearer ${keys[0].key}`}});
  expect(image.status).toBe(200);
  expect(Buffer.from(await image.arrayBuffer()).subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  const audit=(await stack.pool.query("SELECT provenance,outcome FROM agent_operation_audit WHERE scene_id=$1 AND tool='restore_scene_version'",[scene.id])).rows;
  expect(audit).toEqual(expect.arrayContaining([expect.objectContaining({provenance:'go_operation',outcome:'success'})]));
  const journal=readFileSync(join(stack.dir,'audit.jsonl'),'utf8');
  expect(journal).toContain('restore_scene_version');
  expect(journal).not.toContain(keys[0].key);
  expect(journal).not.toContain(keys[1].key);
  await editor.reload();await expect(editor.getByRole('status')).toHaveText('Saved');
  await expect.poll(async()=>(await active(editor)).map((element:any)=>element.id)).toEqual([first.id]);
  await stack.json(`/workspaces/${workspaceId}/agent-keys/${keys[1].id}`,stack.owner.token,workspaceId,'DELETE');
  await expect(call(clients[1],'restore_scene_version',restore)).rejects.toThrow();
 }finally{await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});
