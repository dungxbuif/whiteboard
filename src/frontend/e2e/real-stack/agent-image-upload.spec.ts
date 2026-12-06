import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {expect,test} from './fixtures';
import {elements,openScene} from './browser';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAAEElEQVR4nGL6z8AACAAA//8DCQECWLbVUAAAAABJRU5ErkJggg==','base64');
const rectangle=(id:string)=>({id,type:'rectangle',x:120,y:100,width:96,height:96,angle:0,strokeColor:'#111111',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false});
const call=async(client:Client,name:string,args:Record<string,unknown>)=>{
 const result=await client.callTool({name,arguments:args});
 if(result.isError)throw new Error(JSON.stringify(result.content));
 return JSON.parse((result.content as {text:string}[])[0].text);
};

test('two agents publish a verified image and two browsers converge on the native element',async({browser,stack})=>{
 const scene=await stack.scene('Agent image upload'),workspaceId=stack.owner.workspaceId,sceneRef={workspaceId,sceneId:scene.id};
 const keys=await Promise.all([
  stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['scene:write','scene:read','scene:export','version:manage'],sceneIds:[scene.id]}),
  stack.json(`/workspaces/${workspaceId}/agent-keys`,stack.owner.token,workspaceId,'POST',{scopes:['scene:write','scene:read'],sceneIds:[scene.id]}),
 ]);
 const clients=keys.map((_,index)=>new Client({name:`image-upload-agent-${index}`,version:'1'}));
 const contexts=[await browser.newContext(),await browser.newContext()];
 try{
  const [owner,editor]=await Promise.all(contexts.map(context=>context.newPage()));
  await Promise.all([openScene(owner,stack,scene),openScene(editor,stack,scene,stack.editor)]);
  await Promise.all(clients.map((client,index)=>client.connect(new StreamableHTTPClientTransport(new URL(stack.baseURL+'/mcp'),{requestInit:{headers:{authorization:`Bearer ${keys[index].key}`}}}))));
  const fileId='agent-upload-'+randomUUID(),sha256=createHash('sha256').update(png).digest('hex');
  const request={sceneRef,fileId,mimeType:'image/png',byteSize:png.length,sha256,width:1,height:1};
  const grant=await call(clients[0],'request_image_upload',request);
  expect(grant).toMatchObject({assetId:expect.any(String),attemptId:expect.any(String),uploadUrl:expect.any(String),ready:false});
  expect(grant).not.toHaveProperty('storageKey');
  await expect(call(clients[1],'finalize_image_upload',{sceneRef,fileId,assetId:grant.assetId,attemptId:grant.attemptId})).rejects.toThrow();
  const headers=Object.fromEntries(Object.entries(grant.headers??{}).filter(([name])=>name.toLowerCase()!=='content-length')) as Record<string,string>;
  const uploaded=await fetch(grant.uploadUrl,{method:'PUT',headers,body:png});expect(uploaded.ok).toBe(true);
  const finalize={sceneRef,fileId,assetId:grant.assetId,attemptId:grant.attemptId};
  expect(await call(clients[0],'finalize_image_upload',finalize)).toEqual({assetId:grant.assetId,sha256});
  expect(await call(clients[0],'finalize_image_upload',finalize)).toEqual({assetId:grant.assetId,sha256});
  const ready=await call(clients[0],'request_image_upload',request);
  expect(ready).toMatchObject({assetId:grant.assetId,ready:true});
  expect(ready).not.toHaveProperty('uploadUrl');
  const file={id:fileId,assetId:grant.assetId,mimeType:'image/png',created:Date.now()};
  const image={...rectangle('agent-native-image'),type:'image',fileId,status:'saved',scale:[1,1],crop:null};
  const added=await call(clients[0],'add_elements',{sceneRef,requestId:randomUUID(),expectedSequence:'0',elements:[image],files:{[fileId]:file}});
  expect(added.createdIds).toEqual([image.id]);
  for(const page of [owner,editor])await expect.poll(async()=>(await elements(page)).filter((element:any)=>element.type==='image'&&!element.isDeleted).map((element:any)=>element.id),{timeout:20_000}).toEqual([image.id]);
  const patch=await call(clients[1],'patch_elements',{sceneRef,requestId:randomUUID(),expectedSequence:added.receipt.sequence,patches:[{id:image.id,fields:{x:180}}]});
  expect(BigInt(patch.receipt.sequence)).toBe(BigInt(added.receipt.sequence)+1n);
  for(const page of [owner,editor])await expect.poll(async()=>(await elements(page)).find((element:any)=>element.id===image.id)?.x,{timeout:20_000}).toBe(180);
  const exported=await call(clients[0],'export_scene',{sceneRef,format:'json'});
  const download=await fetch(exported.url,{headers:{authorization:`Bearer ${keys[0].key}`}});expect(download.status).toBe(200);
  const snapshot=await download.json();
  expect(snapshot.elements.find((element:any)=>element.id===image.id)?.x).toBe(180);
  expect(snapshot.files[fileId].dataURL).toBe('data:image/png;base64,'+png.toString('base64'));
  const rendered=await call(clients[0],'export_scene',{sceneRef,format:'png'});
  const pngResult=await fetch(rendered.url,{headers:{authorization:`Bearer ${keys[0].key}`}});expect(pngResult.status).toBe(200);
  expect(Buffer.from(await pngResult.arrayBuffer()).subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  const version=await call(clients[0],'create_scene_version',{sceneRef,requestId:randomUUID(),expectedSequence:patch.receipt.sequence,label:'Agent image',pinned:true});
  expect(version.creator).toEqual({kind:'agent',id:`agent:${keys[0].id}`});
  await editor.reload();await expect(editor.getByRole('status')).toHaveText('Saved');
  await expect.poll(async()=>(await elements(editor)).find((element:any)=>element.id===image.id)?.x).toBe(180);
  const rows=(await stack.pool.query('SELECT object_state,object_sha256,uploaded_principal_type,uploaded_principal_id FROM scene_assets WHERE id=$1',[grant.assetId])).rows;
  expect(rows).toEqual([{object_state:'ready',object_sha256:sha256,uploaded_principal_type:'agent',uploaded_principal_id:`agent:${keys[0].id}`}]);
  const audits=(await stack.pool.query("SELECT tool,scope,outcome FROM agent_operation_audit WHERE scene_id=$1 AND tool IN ('request_image_upload','finalize_image_upload')",[scene.id])).rows;
  expect(audits).toEqual(expect.arrayContaining([{tool:'request_image_upload',scope:'scene:write',outcome:'success'},{tool:'finalize_image_upload',scope:'scene:write',outcome:'success'}]));
  const journal=readFileSync(join(stack.dir,'audit.jsonl'),'utf8');
  for(const tool of ['request_image_upload','finalize_image_upload'])expect(journal).toContain(tool);
  expect(journal).not.toContain(grant.uploadUrl);expect(journal).not.toContain(keys[0].key);
  const badFileId='bad-'+randomUUID(),badGrant=await call(clients[0],'request_image_upload',{...request,fileId:badFileId});
  const altered=Buffer.from(png);altered[0]^=1;
  const badHeaders=Object.fromEntries(Object.entries(badGrant.headers??{}).filter(([name])=>name.toLowerCase()!=='content-length')) as Record<string,string>;
  expect((await fetch(badGrant.uploadUrl,{method:'PUT',headers:badHeaders,body:altered})).ok).toBe(true);
  await expect(call(clients[0],'finalize_image_upload',{sceneRef,fileId:badFileId,assetId:badGrant.assetId,attemptId:badGrant.attemptId})).rejects.toThrow();
  expect((await stack.pool.query('SELECT object_state FROM scene_assets WHERE id=$1',[badGrant.assetId])).rows[0].object_state).not.toBe('ready');
  const pendingFileId='pending-'+randomUUID(),pendingGrant=await call(clients[0],'request_image_upload',{...request,fileId:pendingFileId});
  const pendingHeaders=Object.fromEntries(Object.entries(pendingGrant.headers??{}).filter(([name])=>name.toLowerCase()!=='content-length')) as Record<string,string>;
  expect((await fetch(pendingGrant.uploadUrl,{method:'PUT',headers:pendingHeaders,body:png})).ok).toBe(true);
  await stack.json(`/workspaces/${workspaceId}/agent-keys/${keys[0].id}`,stack.owner.token,workspaceId,'DELETE');
  await expect(call(clients[0],'finalize_image_upload',finalize)).rejects.toThrow();
  await expect(call(clients[0],'finalize_image_upload',{sceneRef,fileId:pendingFileId,assetId:pendingGrant.assetId,attemptId:pendingGrant.attemptId})).rejects.toThrow();
  expect((await stack.pool.query('SELECT object_state FROM scene_assets WHERE id=$1',[pendingGrant.assetId])).rows[0].object_state).not.toBe('ready');
 }finally{await Promise.allSettled([...clients.map(client=>client.close()),...contexts.map(context=>context.close())]);}
});
