import {randomUUID} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {expect,test} from './fixtures';
import {draw,elements,openScene} from './browser';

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

test('agent library insertion uses independent scene scope and durable collaboration receipt',async({browser,stack})=>{
 const scene=await stack.scene('Agent library insertion'),workspaceId=stack.owner.workspaceId;
 await stack.pool.query('UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=$1',[workspaceId]);
 const installed=await stack.json(`/workspaces/${workspaceId}/library-catalog/install`,stack.owner.token,workspaceId,'POST',{catalogId:'excalidraw-network-elements',nativeItemId:'73ztXLjcjqqvuzBxSEijT',requestId:randomUUID()});
 const keys=await Promise.all([
  stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['library:insert'],sceneIds:[scene.id]}),
  stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['scene:write','scene:export'],sceneIds:[scene.id]}),
 ]);
 const input={libraryItemId:installed.item.id,nativeItemId:'73ztXLjcjqqvuzBxSEijT',revision:1,expectedSequence:'0',requestId:randomUUID()};
 const path=`/agent/workspaces/${workspaceId}/scenes/${scene.id}/library-insertions`;
 expect((await stack.request(path,keys[1].key,workspaceId,'POST',input)).status).toBe(403);
 const client=new Client({name:'library-insert-agent',version:'1'}),exporter=new Client({name:'library-export-agent',version:'1'});
 await client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[0].key}`}}}));
 await exporter.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[1].key}`}}}));
 try{
 const argumentsWithScene={...input,workspaceId,sceneId:scene.id};
 const first=await callLibrary(client,'insert_workspace_library_item',argumentsWithScene);
 expect(first.sequence).toBe('1');
 expect(first.elementIds.length).toBeGreaterThan(1);
 expect(await callLibrary(client,'insert_workspace_library_item',argumentsWithScene)).toEqual(first);
 const artifact=await callLibrary(exporter,'export_scene',{sceneRef:{workspaceId,sceneId:scene.id},format:'json'});
 const downloaded=await fetch(artifact.url,{headers:{authorization:`Bearer ${keys[1].key}`}});
 expect(downloaded.status).toBe(200);
 const snapshot=await downloaded.json() as {elements:any[]};
 const inserted=snapshot.elements.filter(element=>first.elementIds.includes(element.id));
 expect(inserted).toHaveLength(5);
 expect(new Set(inserted.flatMap(element=>element.groupIds))).toHaveProperty('size',1);
 const ellipse=inserted.find(element=>element.type==='ellipse');
 const boundArrow=inserted.find(element=>element.type==='arrow'&&element.startBinding?.elementId===ellipse?.id);
 expect(boundArrow).toBeDefined();
 expect(ellipse.boundElements).toEqual(expect.arrayContaining([expect.objectContaining({id:boundArrow.id,type:'arrow'})]));
 const png=await callLibrary(exporter,'export_scene',{sceneRef:{workspaceId,sceneId:scene.id},format:'png'});
 const image=await fetch(png.url,{headers:{authorization:`Bearer ${keys[1].key}`}});
 expect(image.status).toBe(200);
 expect(Buffer.from(await image.arrayBuffer()).subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
 const fresh=await browser.newContext();
 try{
  const page=await fresh.newPage();
  await openScene(page,stack,scene,stack.editor);
  await expect.poll(async()=>{const rows=await elements(page);return first.elementIds.every((id:string)=>rows.some((element:any)=>element.id===id&&!element.isDeleted));}).toBe(true);
 }finally{await fresh.close();}
 expect((await stack.request(path,keys[0].key,workspaceId,'POST',{...input,requestId:randomUUID(),expectedSequence:'0'})).status).toBe(409);
 const receipt=(await stack.pool.query("SELECT principal_type,principal_id,action FROM collab_receipts WHERE scene_id=$1 AND request_id=$2",[scene.id,input.requestId])).rows[0];
 expect(receipt).toMatchObject({principal_type:'agent',principal_id:`agent:${keys[0].id}`,action:'library:insert'});
 await stack.json(`/workspaces/${workspaceId}/agent-keys/${keys[0].id}`,stack.owner.token,workspaceId,'DELETE');
 expect((await stack.request(path,keys[0].key,workspaceId,'POST',input)).status).toBeGreaterThanOrEqual(400);
 }finally{await Promise.allSettled([client.close(),exporter.close()]);}
});

test('two library agents resolve a concurrent sequence conflict without losing either insert',async({stack})=>{
 const scene=await stack.scene('Concurrent library agents'),workspaceId=stack.owner.workspaceId;
 await stack.pool.query('UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=$1',[workspaceId]);
 const installed=await stack.json(`/workspaces/${workspaceId}/library-catalog/install`,stack.owner.token,workspaceId,'POST',{catalogId:'excalidraw-network-elements',nativeItemId:'73ztXLjcjqqvuzBxSEijT',requestId:randomUUID()});
 const keys=await Promise.all([0,1].map(()=>stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['library:insert'],sceneIds:[scene.id]})));
 const clients=keys.map((_,i)=>new Client({name:`concurrent-library-agent-${i}`,version:'1'}));
 try{
  await Promise.all(clients.map((client,i)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[i].key}`}}}))));
  const base={workspaceId,sceneId:scene.id,libraryItemId:installed.item.id,nativeItemId:'73ztXLjcjqqvuzBxSEijT',revision:1,expectedSequence:'0'};
  const attempts=await Promise.allSettled(clients.map(client=>callLibrary(client,'insert_workspace_library_item',{...base,requestId:randomUUID()})));
  expect(attempts.filter(result=>result.status==='fulfilled')).toHaveLength(1);
  expect(attempts.filter(result=>result.status==='rejected')).toHaveLength(1);
  const loser=attempts.findIndex(result=>result.status==='rejected');
  const retry=await callLibrary(clients[loser],'insert_workspace_library_item',{...base,expectedSequence:'1',requestId:randomUUID()});
  expect(retry.sequence).toBe('2');
  const receipts=(await stack.pool.query("SELECT principal_id,sequence::text FROM collab_receipts WHERE scene_id=$1 AND action='library:insert' ORDER BY sequence",[scene.id])).rows;
  expect(receipts).toEqual([{principal_id:`agent:${keys[1-loser].id}`,sequence:'1'},{principal_id:`agent:${keys[loser].id}`,sequence:'2'}]);
 }finally{await Promise.allSettled(clients.map(client=>client.close()));}
});

test('editor drawing and agent library insertion converge after a sequence race',async({browser,stack})=>{
 const scene=await stack.scene('Human and library agent'),workspaceId=stack.owner.workspaceId;
 await stack.pool.query('UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=$1',[workspaceId]);
 const installed=await stack.json(`/workspaces/${workspaceId}/library-catalog/install`,stack.owner.token,workspaceId,'POST',{catalogId:'excalidraw-network-elements',nativeItemId:'73ztXLjcjqqvuzBxSEijT',requestId:randomUUID()});
 const key=await stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['library:insert'],sceneIds:[scene.id]});
 const client=new Client({name:'human-library-race-agent',version:'1'});
 const contexts=[await browser.newContext(),await browser.newContext()];
 try{
  const [editor,owner]=await Promise.all(contexts.map(context=>context.newPage()));
  await Promise.all([openScene(editor,stack,scene,stack.editor),openScene(owner,stack,scene)]);
  await client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${key.key}`}}}));
  const firstRequestId=randomUUID(),base={workspaceId,sceneId:scene.id,libraryItemId:installed.item.id,nativeItemId:'73ztXLjcjqqvuzBxSEijT',revision:1};
  const [human,attempt]=await Promise.allSettled([
   draw(editor,700),
   callLibrary(client,'insert_workspace_library_item',{...base,expectedSequence:'0',requestId:firstRequestId}),
  ]);
  expect(human.status).toBe('fulfilled');
  await expect.poll(async()=>Number((await stack.pool.query("SELECT count(*) AS n FROM collab_receipts WHERE scene_id=$1 AND principal_type='user' AND principal_id=$2",[scene.id,stack.editor.id])).rows[0].n)).toBeGreaterThan(0);
  let inserted:{elementIds:string[];sequence:string};
  if(attempt.status==='rejected'){
   expect(String(attempt.reason)).toContain('CONFLICT');
   const sequence=(await stack.pool.query('SELECT sequence::text FROM collab_documents WHERE scene_id=$1',[scene.id])).rows[0].sequence;
   inserted=await callLibrary(client,'insert_workspace_library_item',{...base,expectedSequence:sequence,requestId:randomUUID()});
   expect((await stack.pool.query('SELECT count(*)::int AS n FROM collab_receipts WHERE scene_id=$1 AND request_id=$2',[scene.id,firstRequestId])).rows[0].n).toBe(0);
  }else inserted=attempt.value;
  expect(inserted.elementIds).toHaveLength(5);
  const humanShape=(await elements(editor)).find((element:any)=>element.type==='rectangle'&&!inserted.elementIds.includes(element.id)&&!element.isDeleted);
  expect(humanShape).toBeDefined();
  for(const page of [owner,editor]){
   await expect.poll(async()=>{const rows=await elements(page);return [humanShape.id,...inserted.elementIds].every(id=>rows.some((element:any)=>element.id===id&&!element.isDeleted));}).toBe(true);
  }
  const receipts=(await stack.pool.query("SELECT principal_type,principal_id FROM collab_receipts WHERE scene_id=$1 AND action='library:insert'",[scene.id])).rows;
  expect(receipts).toEqual([{principal_type:'agent',principal_id:`agent:${key.id}`}]);
 }finally{await Promise.allSettled([client.close(),...contexts.map(context=>context.close())]);}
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

test('dashboard replays a committed library insertion after its response is lost',async({browser,stack})=>{
 const scene=await stack.scene('Library response loss'),workspaceId=stack.owner.workspaceId;
 await stack.pool.query('UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=$1',[workspaceId]);
 await stack.json(`/workspaces/${workspaceId}/library-catalog/install`,stack.owner.token,workspaceId,'POST',{catalogId:'excalidraw-network-elements',nativeItemId:'73ztXLjcjqqvuzBxSEijT',requestId:randomUUID()});
 const context=await browser.newContext();
 try{
  const page=await context.newPage();
  await openScene(page,stack,scene,stack.editor);
  await page.goto(`${stack.baseURL}/w/${workspaceId}/libraries`);
  const sent:{requestId:string;expectedSequence:string}[]=[];
  await page.route('**/api/v1/workspaces/*/scenes/*/library-insertions',async route=>{
   sent.push(route.request().postDataJSON());
   if(sent.length===1){const response=await route.fetch();expect(response.status()).toBe(200);await route.abort('failed');}
   else await route.continue();
  });
  await page.getByRole('button',{name:'Insert Router'}).click();
  await expect(page.getByRole('alert')).toHaveText('Library item could not be inserted.');
  await expect.poll(async()=>String((await stack.pool.query('SELECT sequence FROM collab_documents WHERE scene_id=$1',[scene.id])).rows[0]?.sequence)).toBe('1');
  await page.getByRole('button',{name:'Insert Router'}).click();
  await expect.poll(()=>sent.length).toBe(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(sent[1]).toEqual(sent[0]);
  expect((await stack.pool.query('SELECT sequence::text FROM collab_documents WHERE scene_id=$1',[scene.id])).rows[0].sequence).toBe('1');
  expect((await stack.pool.query("SELECT count(*)::int AS n FROM collab_receipts WHERE scene_id=$1 AND action='library:insert'",[scene.id])).rows[0].n).toBe(1);
 }finally{await context.close();}
});
