import {randomUUID} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {expect,test} from './fixtures';
import {openScene} from './browser';

const rectangle=(id='source-shape')=>({id,type:'rectangle',x:0,y:0,width:100,height:100,angle:0,strokeColor:'#111111',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false});
const callLibrary=async(client:Client,name:string,args:Record<string,unknown>)=>{
 const result=await client.callTool({name,arguments:args});
 if(result.isError)throw new Error(JSON.stringify(result.content));
 return JSON.parse((result.content as {text:string}[])[0].text);
};

test('two MCP keys catalog install and read preserve replay, authority and audit',async({stack})=>{
 const workspaceId=stack.owner.workspaceId;
 await stack.pool.query('UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=$1',[workspaceId]);
 const scopes=[['library:read','library:manage'],['library:read']];
 const keys=await Promise.all(scopes.map(value=>stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:value})));
 const clients=keys.map((_,i)=>new Client({name:`catalog-agent-${i}`,version:'1'}));
 try{
  await Promise.all(clients.map((client,i)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[i].key}`}}}))));
  const catalog=await callLibrary(clients[0],'list_catalog_library_items',{workspaceId,offset:0,limit:5});
  expect(catalog.items).toHaveLength(5);
  expect(JSON.stringify(catalog)).not.toContain('"elements"');
  const router=catalog.items.find((item:{name:string})=>item.name==='Router');
  expect(router).toMatchObject({compatible:true});
  const input={workspaceId,catalogId:catalog.catalogId,nativeItemId:router.nativeItemId,requestId:randomUUID()};
  const first=await callLibrary(clients[0],'install_catalog_library_item',input);
  expect(await callLibrary(clients[0],'install_catalog_library_item',input)).toEqual(first);
  await expect(callLibrary(clients[0],'install_catalog_library_item',{...input,nativeItemId:catalog.items.find((item:{name:string})=>item.name==='Switch').nativeItemId})).rejects.toThrow();
  await expect(callLibrary(clients[1],'install_catalog_library_item',{...input,requestId:randomUUID()})).rejects.toThrow();
  const listed=await callLibrary(clients[1],'list_workspace_libraries',{workspaceId,q:'Router',limit:50});
  expect(listed.items).toEqual(expect.arrayContaining([expect.objectContaining({name:'Router'})]));
  expect(JSON.stringify(listed)).not.toContain('"elements"');
  const audits=(await stack.pool.query("SELECT key_id,tool,scope,outcome FROM agent_operation_audit WHERE tool IN ('list_catalog_library_items','install_catalog_library_item','list_workspace_libraries')")).rows;
  expect(audits).toEqual(expect.arrayContaining([
   {key_id:keys[0].id,tool:'list_catalog_library_items',scope:'library:read',outcome:'success'},
   {key_id:keys[0].id,tool:'install_catalog_library_item',scope:'library:manage',outcome:'success'},
   {key_id:keys[1].id,tool:'list_workspace_libraries',scope:'library:read',outcome:'success'},
  ]));
  await stack.json(`/workspaces/${workspaceId}/agent-keys/${keys[0].id}`,stack.owner.token,workspaceId,'DELETE');
  await expect(callLibrary(clients[0],'install_catalog_library_item',input)).rejects.toThrow();
 }finally{await Promise.allSettled(clients.map(client=>client.close()));}
});

test('agent library insertion uses independent scene scope and durable collaboration receipt',async({stack})=>{
 const scene=await stack.scene('Agent library insertion'),workspaceId=stack.owner.workspaceId;
 await stack.pool.query('UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=$1',[workspaceId]);
 const installed=await stack.json(`/workspaces/${workspaceId}/library-catalog/install`,stack.owner.token,workspaceId,'POST',{catalogId:'excalidraw-network-elements',nativeItemId:'73ztXLjcjqqvuzBxSEijT',requestId:randomUUID()});
 const keys=await Promise.all([
  stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['library:insert'],sceneIds:[scene.id]}),
  stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['scene:write'],sceneIds:[scene.id]}),
 ]);
 const input={libraryItemId:installed.item.id,nativeItemId:'73ztXLjcjqqvuzBxSEijT',revision:1,expectedSequence:'0',requestId:randomUUID()};
 const path=`/agent/workspaces/${workspaceId}/scenes/${scene.id}/library-insertions`;
 expect((await stack.request(path,keys[1].key,workspaceId,'POST',input)).status).toBe(403);
 const first=await stack.json(path,keys[0].key,workspaceId,'POST',input);
 expect(first.sequence).toBe('1');
 expect(first.elementIds.length).toBeGreaterThan(1);
 expect(await stack.json(path,keys[0].key,workspaceId,'POST',input)).toEqual(first);
 expect((await stack.request(path,keys[0].key,workspaceId,'POST',{...input,requestId:randomUUID(),expectedSequence:'0'})).status).toBe(409);
 const receipt=(await stack.pool.query("SELECT principal_type,principal_id,action FROM collab_receipts WHERE scene_id=$1 AND request_id=$2",[scene.id,input.requestId])).rows[0];
 expect(receipt).toMatchObject({principal_type:'agent',principal_id:`agent:${keys[0].id}`,action:'library:insert'});
 await stack.json(`/workspaces/${workspaceId}/agent-keys/${keys[0].id}`,stack.owner.token,workspaceId,'DELETE');
 expect((await stack.request(path,keys[0].key,workspaceId,'POST',input)).status).toBeGreaterThanOrEqual(400);
});

test('import, insert, reload-safe receipt, version and export preserve workspace authorization',async({stack})=>{
 const scene=await stack.scene('Library target');await stack.pool.query('UPDATE workspace_feature_policies SET libraries_enabled=true,versions_enabled=true WHERE workspace_id=$1',[stack.owner.workspaceId]);
 const content={type:'excalidrawlib',version:2,source:'https://whiteboard.example/libraries/export',libraryItems:[{id:'native-item',status:'published',created:1,name:'Flow',elements:[rectangle()],files:{}}]};
 const imported=await stack.json(`/workspaces/${stack.owner.workspaceId}/libraries/import`,stack.owner.token,stack.owner.workspaceId,'POST',{requestId:randomUUID(),name:'Flow',content});expect(imported.revision.revision).toBe('1');
 expect((await stack.request(`/workspaces/${stack.owner.workspaceId}/libraries/import`,stack.editor.token,stack.owner.workspaceId,'POST',{requestId:randomUUID(),name:'Denied',content})).status).toBe(403);
 const listed=await stack.json(`/workspaces/${stack.owner.workspaceId}/libraries`,stack.viewer.token,stack.owner.workspaceId);expect(listed.items.map((item:any)=>item.name)).toContain('Flow');
 const requestId=randomUUID(),insertion={requestId,libraryItemId:imported.item.id,nativeItemId:'native-item',revision:1,expectedSequence:'0'};const first=await stack.json(`/workspaces/${stack.owner.workspaceId}/scenes/${scene.id}/library-insertions`,stack.owner.token,stack.owner.workspaceId,'POST',insertion);const replay=await stack.json(`/workspaces/${stack.owner.workspaceId}/scenes/${scene.id}/library-insertions`,stack.owner.token,stack.owner.workspaceId,'POST',insertion);expect(replay).toEqual(first);expect(first.elementIds).toHaveLength(1);expect(first.elementIds[0]).not.toBe('source-shape');
 const version=await stack.json(`/scenes/${scene.id}/versions`,stack.owner.token,stack.owner.workspaceId,'POST',{requestId:randomUUID(),expectedSequence:first.sequence,label:'After library insert',pinned:true});expect(version.sequence).toBe(first.sequence);
 const exported=await stack.json(`/workspaces/${stack.owner.workspaceId}/libraries/${imported.item.id}/revisions/1/export`,stack.owner.token,stack.owner.workspaceId);expect(exported).toEqual(content);
 expect((await stack.request(`/workspaces/${stack.owner.workspaceId}/libraries`,stack.outsider.token,stack.owner.workspaceId)).status).toBeGreaterThanOrEqual(403);
 await stack.pool.query('DELETE FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',[stack.owner.workspaceId,stack.editor.id]);expect((await stack.request(`/workspaces/${stack.owner.workspaceId}/scenes/${scene.id}/library-insertions`,stack.editor.token,stack.owner.workspaceId,'POST',{...insertion,requestId:randomUUID(),expectedSequence:first.sequence})).status).toBeGreaterThanOrEqual(403);
});

test('owner alone sees workspace library Import in dashboard and canvas while editor can insert',async({browser,stack})=>{
 const scene=await stack.scene('Library roles');
 await stack.pool.query('UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=$1',[stack.owner.workspaceId]);
 const content={type:'excalidrawlib',version:2,source:'https://whiteboard.example/libraries/export',libraryItems:[{id:'native-item',status:'published',created:1,name:'Flow',elements:[rectangle()],files:{}}]};
 await stack.json(`/workspaces/${stack.owner.workspaceId}/libraries/import`,stack.owner.token,stack.owner.workspaceId,'POST',{requestId:randomUUID(),name:'Flow',content});
 const ownerContext=await browser.newContext(),editorContext=await browser.newContext();
 try{
  const owner=await ownerContext.newPage(),editor=await editorContext.newPage();
  await Promise.all([openScene(owner,stack,scene),openScene(editor,stack,scene,stack.editor)]);
  await Promise.all([owner.getByRole('button',{name:'Open libraries'}).click(),editor.getByRole('button',{name:'Open libraries'}).click()]);
  await expect(owner.getByRole('dialog',{name:'Workspace libraries'}).getByTitle('Import native library')).toBeVisible();
  await expect(editor.getByRole('dialog',{name:'Workspace libraries'}).getByTitle('Import native library')).toHaveCount(0);
  await expect(editor.getByRole('dialog',{name:'Workspace libraries'}).getByRole('button',{name:'Insert Flow'})).toBeVisible();
  await editor.getByRole('dialog',{name:'Workspace libraries'}).getByRole('button',{name:'Insert Flow'}).click();
  await expect.poll(async()=>String((await stack.pool.query('SELECT sequence FROM collab_documents WHERE scene_id=$1',[scene.id])).rows[0]?.sequence)).toBe('1');
  await Promise.all([owner.goto(`${stack.baseURL}/w/${stack.owner.workspaceId}/libraries`),editor.goto(`${stack.baseURL}/w/${stack.owner.workspaceId}/libraries`)]);
  await expect(owner.getByTitle('Import native library')).toBeVisible();
  await expect(editor.getByTitle('Import native library')).toHaveCount(0);
  await expect(editor.getByRole('button',{name:'Insert Flow'})).toBeVisible();
  await expect(owner.getByText('samu_x86',{exact:true})).toBeVisible();
  await expect(owner.getByRole('button',{name:'Install Edge'})).toBeDisabled();
  await expect(editor.getByRole('button',{name:/Install /})).toHaveCount(0);
  await owner.getByRole('button',{name:'Install Router'}).click();
  await expect(owner.getByRole('status')).toHaveText('Installed Router.');
  const current=await stack.json(`/workspaces/${stack.owner.workspaceId}/scenes/${scene.id}/library-sequence`,stack.editor.token,stack.owner.workspaceId);
  expect(current.sequence).toBe('1');
  await editor.reload();
  await editor.getByRole('button',{name:'Insert Router'}).click();
  await expect.poll(async()=>String((await stack.pool.query('SELECT sequence FROM collab_documents WHERE scene_id=$1',[scene.id])).rows[0]?.sequence)).toBe('2');
 }finally{await Promise.all([ownerContext.close(),editorContext.close()]);}
});
