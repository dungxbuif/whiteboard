import {it,expect,vi} from 'vitest';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createServer} from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createMcpServer} from '../src/server.js';
import {GoClient} from '../src/go-client.js';
import {callSceneTool,readElementResource} from '../src/scene-tools.js';
import {AuditJournal} from '../src/audit.js';
it('discovers native mutation tools with truthful destructive and idempotent hints',async()=>{
 const api=createServer((_req,res)=>res.end(JSON.stringify({principalId:'agent:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',keyId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'})));
 await new Promise<void>(resolve=>api.listen(0,'127.0.0.1',resolve));
 const dir=mkdtempSync(join(tmpdir(),'d3-tools-'));
 const server=createMcpServer(new GoClient('http://127.0.0.1:'+(api.address() as {port:number}).port,'test'),new AuditJournal(join(dir,'audit.jsonl')));
 const client=new Client({name:'proof',version:'1'});const [a,b]=InMemoryTransport.createLinkedPair();
 try{await server.connect(a);await client.connect(b);const {tools}=await client.listTools();
  expect(tools.find(t=>t.name==='generate_diagram')).toMatchObject({annotations:{readOnlyHint:false,idempotentHint:true,destructiveHint:false}});
  expect(tools.find(t=>t.name==='delete_elements')).toMatchObject({annotations:{readOnlyHint:false,idempotentHint:true,destructiveHint:true}});
  expect(tools.find(t=>t.name==='add_elements')).toMatchObject({annotations:{readOnlyHint:false,idempotentHint:true,destructiveHint:false}});
  expect(tools.find(t=>t.name==='get_scene_activity')).toMatchObject({annotations:{readOnlyHint:true}});
  expect(tools.find(t=>t.name==='check_layout')).toMatchObject({annotations:{readOnlyHint:true,destructiveHint:false}});
  expect(tools.find(t=>t.name==='move_scene')).toMatchObject({annotations:{readOnlyHint:false,idempotentHint:true}});
  const resources=await client.listResources();expect(resources.resources.length).toBeGreaterThan(20);
  expect(resources.resources.some(r=>r.uri==='whiteboard://elements/frame')).toBe(true);
  const frameSchema=await client.readResource({uri:'whiteboard://elements/frame'});
  expect(JSON.parse((frameSchema.contents[0] as {text:string}).text).properties.type.const).toBe('frame');
  const frameExample=await client.readResource({uri:'whiteboard://elements/frame-child-example'});
  const example=JSON.parse((frameExample.contents[0] as {text:string}).text);
  expect(example.elements.map((element:unknown)=>nativeElementSchema.parse(element).id)).toEqual(['shape-1','slide-1']);
  const catalog=await client.readResource({uri:'whiteboard://diagrams/catalog'});expect(JSON.parse((catalog.contents[0] as {text:string}).text)).toHaveLength(23);
  const templates=await client.callTool({name:'get_diagram_template',arguments:{preset:'flowchart'}});expect(templates.isError).not.toBe(true);
  const invalid=await client.callTool({name:'validate_diagram',arguments:{preset:'flowchart',instanceId:'check',data:{nodes:[],edges:[]}}});expect(JSON.parse((invalid.content as {text:string}[])[0].text).valid).toBe(false);
 }finally{await client.close();await server.close();await new Promise<void>(resolve=>api.close(()=>resolve()));rmSync(dir,{recursive:true,force:true});}
});

it('rejects over-limit native batches and command bytes before calling Go',async()=>{
 const api={request:vi.fn(),sceneURL:vi.fn()} as unknown as GoClient;
 const example=readElementResource('whiteboard://elements/frame-child-example') as {elements:Record<string,unknown>[]};
 const base={sceneRef:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'},requestId:'bounded-add',expectedSequence:'0'};
 await expect(callSceneTool('add_elements',{...base,elements:Array(101).fill(example.elements[0])},api)).rejects.toThrow();
 await expect(callSceneTool('add_elements',{...base,elements:[{...example.elements[0],customData:{notes:'x'.repeat(1024*1024)}}]},api)).rejects.toMatchObject({code:'PROJECTION_TOO_LARGE'});
 expect(api.request).not.toHaveBeenCalled();
});

import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Pool} from 'pg';
import {WebSocket} from 'ws';
import * as Y from 'yjs';
import {decodeFrame,encodeFrame,nativeElementSchema} from '@collab/contracts';
import {createMcpHTTP} from '../src/server.js';
import {getDiagramTemplate} from '@collab/diagram-kit';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {Authority} from '../../collab/src/auth.js';
import {Persistence} from '../../collab/src/persistence.js';
import {startServer} from '../../collab/src/server.js';
async function until(check:()=>boolean|Promise<boolean>,timeout=10000){const end=Date.now()+timeout;while(!await check()){if(Date.now()>end)throw new Error('Timed out waiting for live state');await new Promise(r=>setTimeout(r,15));}}
it('applies real MCP → Go → Node mutations with durable receipts, scopes, activity and socket convergence',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'d3-live-'));const ready=join(dir,'ready.json');
 let runtime:Awaited<ReturnType<typeof startServer>>|undefined;let pool:Pool|undefined;let mcp:ReturnType<typeof createServer>|undefined;
 const clients:Client[]=[];let socket:WebSocket|undefined;const browserDoc=new Y.Doc({gc:false});
 const proxy=createServer(async(req,res)=>{if(!runtime){res.writeHead(503).end();return;}const body=[];for await(const b of req)body.push(b);try{const result=await fetch(runtime.internalURL+req.url,{method:req.method,headers:{authorization:String(req.headers.authorization),'content-type':'application/json'},body:Buffer.concat(body)});res.writeHead(result.status,{'content-type':'application/json'}).end(await result.text());}catch{res.writeHead(503).end();}});
 await new Promise<void>(r=>proxy.listen(0,'127.0.0.1',r));
 const url=process.env.ACCESS_TEST_DATABASE_URL??'postgres://test:test@127.0.0.1:5432/whiteboard_test?sslmode=disable';
 const child=spawn('go',['test','./internal/repository/postgres','-run','^TestAgentLiveFixture$','-count=1','-timeout=100s'],{cwd:fileURLToPath(new URL('../../backend/',import.meta.url)),env:{...process.env,PATH:(process.env.PATH??'')+':/opt/homebrew/bin:/usr/local/go/bin',ACCESS_TEST_DATABASE_URL:url,D3_FIXTURE_READY:ready,D3_COLLAB_URL:'http://127.0.0.1:'+(proxy.address() as {port:number}).port}});
 let logs='';child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);
 try{
  await until(()=>{if(child.exitCode!==null)throw new Error('Go fixture exited: '+logs);return existsSync(ready)},30000);
  const f=JSON.parse(readFileSync(ready,'utf8'));
  pool=new Pool({connectionString:url,options:'-c search_path='+f.schema+',public',application_name:f.schema,max:8});
  const authority=new Authority({roomSecret:'r'.repeat(32),grantSecret:'g'.repeat(32),serviceSecret:'s'.repeat(32),url:f.api});
  const config={host:'127.0.0.1',port:0,internalHost:'127.0.0.1',internalPort:0,internalSecret:'i'.repeat(32),allowedOrigins:['http://localhost:3000'],updatesPerMinute:120,maxBufferedBytes:4194304};
  runtime=await startServer(new Persistence(pool,authority,{promoteV2:true}),config);
  mcp=createMcpHTTP({apiURL:f.api,allowedOrigins:[],audit:new AuditJournal(join(dir,'audit.jsonl'))});await new Promise<void>(r=>mcp!.listen(0,'127.0.0.1',r));
  const connect=async(key:string)=>{const c=new Client({name:'live',version:'1'});clients.push(c);await c.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:'+(mcp!.address() as {port:number}).port+'/mcp'),{requestInit:{headers:{Authorization:'Bearer '+key}}}));return c};
  const full=await connect(f.keys.full),write=await connect(f.keys.write),read=await connect(f.keys.read),exporter=await connect(f.keys.export);
  const call=async(client:Client,name:string,args:Record<string,unknown>)=>{const r=await client.callTool({name,arguments:args});if(r.isError)throw new Error((r.content as {text:string}[])[0].text);return JSON.parse((r.content as {text:string}[])[0].text)};
  const version=await connect(f.keys.version);
  const versionId='99999999-9999-4999-8999-999999999999';
  const archived=JSON.stringify({elements:[],appState:{viewBackgroundColor:'#fafafa'},files:{}});
  const archivedHash=createHash('sha256').update(archived).digest('hex');
  await pool.query(`INSERT INTO scene_versions(id,workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,kind,creator_kind,creator_id,request_id,payload_hash) VALUES ($1,$2,$3,gen_random_uuid(),0,$4::jsonb,convert_to($4::text,'UTF8'),$5,octet_length($4::text),'manual','user','fixture','mcp-version',repeat('b',64))`,[versionId,f.ref.workspaceId,f.ref.sceneId,archived,archivedHash]);
  const versionList=await call(version,'list_scene_versions',{workspaceId:f.ref.workspaceId,sceneId:f.ref.sceneId});
  expect(versionList.items.map((item:{id:string})=>item.id)).toContain(versionId);
  const versionGrant=await call(version,'get_scene_version',{sceneRef:f.ref,versionId});
  expect(versionGrant).toMatchObject({versionId,hash:archivedHash,sequence:'0'});
  expect(JSON.stringify(versionGrant)).not.toContain('viewBackgroundColor');
  const versionReader=await connect(f.keys.versionOther);
  expect((await fetch(versionGrant.url,{headers:{authorization:'Bearer '+f.keys.versionOther}})).status).toBe(404);
  const historicalDownload=await fetch(versionGrant.url,{headers:{authorization:'Bearer '+f.keys.version}});
  expect(historicalDownload.status).toBe(200);
  const historicalBytes=Buffer.from(await historicalDownload.arrayBuffer());
  expect(JSON.parse(historicalBytes.toString('utf8'))).toEqual(JSON.parse(archived));
  expect(versionGrant.artifactSha256).toBe(createHash('sha256').update(historicalBytes).digest('hex'));
  expect((await pool.query("SELECT count(*)::int AS count FROM agent_operation_audit WHERE tool='get_scene_version' AND scope='version:read' AND outcome='success'")).rows[0].count).toBe(3);
  expect(readFileSync(join(dir,'audit.jsonl'),'utf8')).not.toContain('viewBackgroundColor');
  await pool.query('UPDATE agent_keys SET revoked_at=now() WHERE id=$1',[f.keyIds.version]);
  expect((await fetch(versionGrant.url,{headers:{authorization:'Bearer '+f.keys.version}})).status).toBe(401);
  for(const principal of [full,read]){
   const listed=await call(principal,'list_scenes',{workspaceId:f.ref.workspaceId});
   expect(JSON.stringify(listed.items)).toContain(f.ref.sceneId);
   const types=await call(principal,'list_diagram_types',{});
   expect(types.items).toHaveLength(23);
   const compiled=await call(principal,'compile_mermaid',{source:'flowchart LR\nA[Start] --> B[Done]'});
   expect(compiled.elements.some((element:{type:string})=>element.type==='text')).toBe(true);
   expect(compiled.elements.every((element:{type:string})=>element.type!=='image')).toBe(true);
  }
  const args={sceneRef:f.ref,preset:'flowchart',data:{nodes:[{id:'a',label:'Start'},{id:'b',label:'End'}],edges:[{id:'ab',from:'a',to:'b'}]},instanceId:'live-diagram',requestId:'generate-one',expectedSequence:'0'};
  const preview=await call(write,'generate_diagram',{...args,dryRun:true});expect(preview.dryRun).toBe(true);expect((await pool.query('SELECT count(*) FROM collab_documents')).rows[0].count).toBe('0');
  // A real browser-protocol socket consumes the same native IDs. Visual browser proof is B3/E1-owned.
  socket=new WebSocket(runtime.url+'/collab',{origin:'http://localhost:3000'});const controls:any[]=[];
  socket.on('message',(raw,binary)=>{if(binary)Y.applyUpdate(browserDoc,decodeFrame(new Uint8Array(raw as Buffer)).payload);else{const frame=JSON.parse(raw.toString());controls.push(frame);if(frame.type==='sync_chunk')Y.applyUpdate(browserDoc,Buffer.from(frame.payload.data,'base64'));}});
  await new Promise<void>(r=>socket!.once('open',r));socket.send(JSON.stringify({type:'auth',requestId:'auth',payload:{token:f.roomToken}}));await until(()=>controls.some(x=>x.type==='ready'));
  const generated=await call(write,'generate_diagram',args);expect(generated.receipt.sequence).toBe('1');expect(generated.createdIds).toEqual(preview.createdIds);
  const versionManageA=await connect(f.keys.versionManage),versionManageB=await connect(f.keys.versionManageOther);
  const captureArgs={sceneRef:f.ref,requestId:'77777777-7777-4777-8777-777777777777',expectedSequence:'1',label:'Agent checkpoint',pinned:true};
  const captured=await call(versionManageA,'create_scene_version',captureArgs);
  expect(captured).toMatchObject({sequence:'1',label:'Agent checkpoint',pinned:true,creator:{kind:'agent',id:'agent:'+f.keyIds.versionManage}});
  expect(await call(versionManageA,'create_scene_version',captureArgs)).toEqual(captured);
  await expect(call(versionManageA,'create_scene_version',{...captureArgs,label:'Changed'})).rejects.toThrow('REQUEST_ID_REUSED');
  await expect(call(versionManageA,'create_scene_version',{...captureArgs,requestId:'88888888-8888-4888-8888-888888888888',expectedSequence:'0'})).rejects.toThrow('CONFLICT');
  await expect(call(full,'create_scene_version',{...captureArgs,requestId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'})).rejects.toThrow('ACCESS_DENIED');
  const capturedOther=await call(versionManageB,'create_scene_version',{...captureArgs,requestId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',label:'Second\u2028agent\u2029checkpoint'});
  expect(capturedOther.id).not.toBe(captured.id);
  expect(capturedOther.label).toBe('Second\u2028agent\u2029checkpoint');
  const editArgs={sceneRef:f.ref,versionId:captured.id,requestId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',expectedRevision:'1',label:'Reviewed checkpoint',pinned:false};
  const edited=await call(versionManageA,'update_scene_version',editArgs);
  expect(edited).toMatchObject({id:captured.id,label:'Reviewed checkpoint',pinned:false,metadataRevision:'2'});
  expect(await call(versionManageA,'update_scene_version',editArgs)).toEqual(edited);
  await expect(call(versionManageA,'update_scene_version',{...editArgs,label:'Changed'})).rejects.toThrow('REQUEST_ID_REUSED');
  await expect(call(versionManageB,'update_scene_version',{...editArgs,requestId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd'})).rejects.toThrow('REVISION_CONFLICT');
  const editedAgain=await call(versionManageB,'update_scene_version',{...editArgs,requestId:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',expectedRevision:'2',label:'Second review',pinned:true});
  expect(editedAgain).toMatchObject({metadataRevision:'3',label:'Second review',pinned:true});
  await expect(call(full,'update_scene_version',{...editArgs,requestId:'ffffffff-ffff-4fff-8fff-ffffffffffff',expectedRevision:'3'})).rejects.toThrow('ACCESS_DENIED');
  expect((await pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool='update_scene_version' AND scope='version:manage' AND outcome='success'")).rows[0].count).toBe('2');
  expect((await pool.query("SELECT count(*) count FROM workspace_events WHERE kind='version.metadata_updated' AND actor_kind='agent'")).rows[0].count).toBe('2');
  expect((await call(versionReader,'list_scene_versions',{workspaceId:f.ref.workspaceId,sceneId:f.ref.sceneId})).items.map((item:{id:string})=>item.id)).toContain(captured.id);
  expect((await pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool='create_scene_version' AND scope='version:manage' AND outcome='success'")).rows[0].count).toBe('2');
  expect(readFileSync(join(dir,'audit.jsonl'),'utf8')).toContain('create_scene_version');
  expect((await call(full,'get_scene',f.ref)).sequence).toBe('1');
  const diffA=await connect(f.keys.versionDiff),diffB=await connect(f.keys.versionDiffOther);
  const diffArgs={workspaceId:f.ref.workspaceId,sceneId:f.ref.sceneId,versionId,againstSequence:'1',limit:2};
  const firstDiff=await call(diffA,'diff_scene_version',diffArgs);
  expect(firstDiff.addedTotal).toBe(generated.createdIds.length);
  expect(firstDiff.addedIds).toHaveLength(2);
  expect(firstDiff.nextCursor).toBe('2');
  const secondDiff=await call(diffB,'diff_scene_version',{...diffArgs,cursor:firstDiff.nextCursor});
  expect(secondDiff.addedIds[0]).not.toBe(firstDiff.addedIds[0]);
  expect((await pool.query("SELECT count(*)::int AS count FROM agent_operation_audit WHERE tool='diff_scene_version' AND scope='version:read' AND outcome='success'")).rows[0].count).toBe(2);
  await expect(call(full,'diff_scene_version',diffArgs)).rejects.toThrow('ACCESS_DENIED');
  await expect(call(version,'diff_scene_version',diffArgs)).rejects.toThrow('UNAUTHENTICATED');
  const layout=await call(exporter,'check_layout',{sceneRef:f.ref});
  expect(layout.revision).toBe(generated.receipt.sequence);
  expect(Array.isArray(layout.issues)).toBe(true);
  await expect(call(read,'check_layout',{sceneRef:f.ref})).rejects.toThrow('ACCESS_DENIED');
  expect((await pool.query("SELECT scope FROM agent_operation_audit WHERE tool='check_layout' AND outcome='success'")).rows).toEqual([{scope:'scene:export'}]);
  await until(()=>generated.createdIds.every((id:string)=>browserDoc.getMap('elements').has(id)));
  expect(await call(write,'generate_diagram',args)).toEqual(generated);expect((await pool.query('SELECT count(*) FROM collab_mutation_audit')).rows[0].count).toBe('1');
  await expect(call(write,'generate_diagram',{...args,data:{...args.data,nodes:[{id:'a',label:'Changed'},{id:'b',label:'End'}]}})).rejects.toThrow('REQUEST_ID_REUSED');
  const id=generated.createdIds[0];
  await expect(call(write,'get_scene',f.ref)).rejects.toThrow('ACCESS_DENIED');
  await expect(call(read,'patch_elements',{sceneRef:f.ref,patches:[{id,fields:{x:30}}],requestId:'denied',expectedSequence:'1'})).rejects.toThrow('ACCESS_DENIED');
  // A human edits a different field through the actual socket update writer.
  const before=Y.encodeStateVector(browserDoc);(browserDoc.getMap('elements').get(id) as Y.Map<unknown>).set('y',321);const human=Y.encodeStateAsUpdate(browserDoc,before);
  socket.send(encodeFrame({channel:3,updateId:'human-edit',payload:human}));await until(()=>controls.some(x=>x.type==='ack'&&x.requestId==='human-edit'));
  await expect(call(diffA,'diff_scene_version',{...diffArgs,cursor:firstDiff.nextCursor})).rejects.toThrow('REVISION_CONFLICT');
  await expect(call(write,'patch_elements',{sceneRef:f.ref,patches:[{id,fields:{x:77}}],requestId:'stale',expectedSequence:'1'})).rejects.toThrow('CONFLICT');
  const current=await call(full,'get_scene',f.ref);expect(current.sequence).toBe('2');expect(current.content.elements.find((e:any)=>e.id===id).y).toBe(321);
  const patched=await call(write,'patch_elements',{sceneRef:f.ref,patches:[{id,fields:{x:77}}],requestId:'fresh',expectedSequence:current.sequence});expect(patched.receipt.sequence).toBe('3');
  const after=await call(full,'get_scene',f.ref);expect(after.content.elements.find((e:any)=>e.id===id)).toMatchObject({x:77,y:321});
  await call(write,'delete_elements',{sceneRef:f.ref,ids:[id],requestId:'delete-one',expectedSequence:'3'});expect((await call(full,'get_scene',f.ref)).content.elements.find((e:any)=>e.id===id).isDeleted).toBe(true);
  const activity=await call(read,'get_scene_activity',{sceneRef:f.ref,limit:2});expect(activity.items).toHaveLength(2);expect(activity.nextCursor).toBe('2');expect(JSON.stringify(activity)).not.toMatch(/payloadHash|principalId|grant|elements|wb_agent/);expect((await call(read,'get_scene_activity',{sceneRef:f.ref,cursor:activity.nextCursor,limit:2})).items).toHaveLength(2);
  const route=f.api+`/api/v1/agent/workspaces/${f.ref.workspaceId}/scenes/${f.ref.sceneId}`;
  expect((await fetch(route+'/export-projection',{headers:{authorization:'Bearer '+f.keys.export}})).status).toBe(200);expect((await fetch(route,{headers:{authorization:'Bearer '+f.keys.export}})).status).toBe(403);expect((await fetch(route+'/export-projection',{headers:{authorization:'Bearer '+f.keys.read}})).status).toBe(403);
  await expect(call(read,'export_scene',{sceneRef:f.ref,format:'json'})).rejects.toThrow('ACCESS_DENIED');
  const base='http://127.0.0.1:'+(mcp!.address() as {port:number}).port;
  const grants=[];
  for(const format of ['json','svg','png']){
    const artifact=await call(exporter,'export_scene',{sceneRef:f.ref,format});grants.push(artifact);
    expect(artifact.revision).toBe('4');expect(artifact.url).toBe(base+'/mcp/artifacts/'+artifact.id);
    const response=await fetch(artifact.url,{headers:{authorization:'Bearer '+f.keys.export}});expect(response.status).toBe(200);expect(response.headers.get('content-type')).toBe(artifact.mimeType);
    const bytes=Buffer.from(await response.arrayBuffer());if(format==='json')expect(JSON.parse(bytes.toString()).type).toBe('excalidraw');else if(format==='svg')expect(bytes.toString()).toContain('<svg');else expect(bytes.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
    expect((await fetch(artifact.url)).status).toBe(401);
    expect((await fetch(artifact.url,{headers:{authorization:'Bearer '+f.keys.read}})).status).toBe(404);
  }
  // The stdio adapter's remote export method uses only its bearer key and public endpoint.
  const remote=new GoClient(f.api,f.keys.export,undefined,base);const forwarded=await remote.remoteExport({sceneRef:f.ref,format:'json'});
  expect(forwarded.url).toBe(base+'/mcp/artifacts/'+forwarded.id);
  await pool.query('UPDATE agent_keys SET scopes=$1 WHERE id=$2',[JSON.stringify(["scene:read"]),f.keyIds.export]);
  expect((await fetch(grants[0].url,{headers:{authorization:'Bearer '+f.keys.export}})).status).toBe(403);
  await expect(remote.remoteExport({sceneRef:f.ref,format:'json'})).rejects.toMatchObject({code:'ACCESS_DENIED'});
  await pool.query('UPDATE agent_keys SET scopes=$1,revoked_at=now() WHERE id=$2',[JSON.stringify(["scene:export"]),f.keyIds.export]);
  expect((await fetch(grants[0].url,{headers:{authorization:'Bearer '+f.keys.export}})).status).toBe(401);
  await expect(call(exporter,'export_scene',{sceneRef:f.ref,format:'json'})).rejects.toThrow();
  const counts=(await pool.query('SELECT count(*) FROM collab_mutation_audit')).rows[0].count;
  await call(write,'generate_diagram',{...args,requestId:'dry-after',expectedSequence:'4',dryRun:true});expect((await pool.query('SELECT count(*) FROM collab_mutation_audit')).rows[0].count).toBe(counts);
  socket.close();await runtime.close();runtime=await startServer(new Persistence(pool,authority,{promoteV2:true}),config);
  const restored=await call(full,'get_scene',f.ref);expect(restored.documentId).toBe(current.documentId);expect(restored.sequence).toBe('4');expect(restored.content.elements.map((e:any)=>e.id)).toEqual(generated.createdIds);expect(await call(write,'generate_diagram',args)).toEqual(generated);
  const created=await call(full,'create_scene',{workspaceId:f.ref.workspaceId,title:'Created through Go'});
  const createdRef={workspaceId:f.ref.workspaceId,sceneId:created.id};
  const createdDiagram=await call(full,'generate_diagram',{...args,sceneRef:createdRef,instanceId:'created-via-go',requestId:'created-diagram'});
  expect(createdDiagram.receipt.sequence).toBe('1');expect((await call(full,'get_scene',createdRef)).content.elements.map((e:any)=>e.id)).toEqual(createdDiagram.createdIds);
  expect(createdDiagram.sceneUrl).toBe(base+`/w/${f.ref.workspaceId}/scenes/${created.id}`);
  const frame={id:'agent-frame',type:'frame',name:'Agent slide',x:0,y:0,width:400,height:300,angle:0,strokeColor:'#111111',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false};
  const childElement={...frame,id:'agent-child',type:'rectangle',frameId:'agent-frame'};delete (childElement as Partial<typeof frame>).name;
  const addArgs={sceneRef:createdRef,requestId:'add-native-frame',expectedSequence:'1',elements:[childElement,frame]};
  const added=await call(full,'add_elements',addArgs);expect(added.receipt.sequence).toBe('2');expect(added.createdIds).toEqual(['agent-child','agent-frame']);
  expect((await call(full,'get_scene',createdRef)).content.presentationOrder).toEqual(['agent-frame']);
  expect(await call(full,'add_elements',addArgs)).toEqual(added);
  await expect(call(full,'add_elements',{...addArgs,requestId:'stale-add'})).rejects.toThrow('CONFLICT');
  await expect(call(full,'add_elements',{...addArgs,requestId:'bad-add',expectedSequence:'2',elements:[{...frame,id:'unsafe',html:'<script/>'}]})).rejects.toThrow();
  expect((await pool.query("SELECT count(*) FROM agent_operation_audit WHERE tool='add_elements' AND outcome='success'")).rows[0].count).toBe('2');
  const frameGrant=await call(full,'screenshot_frame',{sceneRef:createdRef,frameId:'agent-frame',format:'png'});
  expect(frameGrant).toMatchObject({frameId:'agent-frame',width:400,height:300,revision:'2'});
  const frameResponse=await fetch(frameGrant.url,{headers:{authorization:'Bearer '+f.keys.full}});
  expect(frameResponse.status).toBe(200);
  const frameBytes=Buffer.from(await frameResponse.arrayBuffer());
  expect(frameBytes.readUInt32BE(16)).toBe(400);expect(frameBytes.readUInt32BE(20)).toBe(300);
  const secondFrameGrant=await call(write,'screenshot_frame',{sceneRef:createdRef,frameId:'agent-frame',format:'svg'});
  expect(secondFrameGrant.revision).toBe(frameGrant.revision);
  expect((await fetch(frameGrant.url,{headers:{authorization:'Bearer '+f.keys.write}})).status).toBe(404);
  expect((await fetch(secondFrameGrant.url,{headers:{authorization:'Bearer '+f.keys.write}})).status).toBe(200);
  const remoteFrame=await new GoClient(f.api,f.keys.full,undefined,base).remoteExport({sceneRef:createdRef,frameId:'agent-frame',format:'svg'});
  expect(remoteFrame).toMatchObject({frameId:'agent-frame',width:400,height:300,revision:'2'});
  await expect(call(read,'screenshot_frame',{sceneRef:createdRef,frameId:'agent-frame',format:'png'})).rejects.toThrow('ACCESS_DENIED');
  await expect(call(full,'screenshot_frame',{sceneRef:createdRef,frameId:'not-a-frame',format:'png'})).rejects.toThrow('FRAME_NOT_FOUND');
  expect(readFileSync(join(dir,'audit.jsonl'),'utf8').split('\n').some(line=>line.includes('"tool":"screenshot_frame"')&&line.includes('"frameId":"agent-frame"')&&line.includes('"outcome":"success"'))).toBe(true);
  expect((await pool.query("SELECT count(*) FROM agent_operation_audit WHERE tool='export_scene' AND outcome='success'")).rows[0].count).not.toBe('0');
  const figure=await call(full,'generate_diagram',{sceneRef:createdRef,preset:'threshold',data:getDiagramTemplate('threshold').example,instanceId:'live-threshold',schemaVersion:1,theme:'sketch',direction:'LR',requestId:'created-threshold',expectedSequence:'2'});
  expect(figure.receipt.sequence).toBe('3');
  expect((await call(full,'get_scene',createdRef)).content.elements.map((e:any)=>e.id)).toEqual([...createdDiagram.createdIds,...added.createdIds,...figure.createdIds]);
  const chartInput={objectId:'live-chart',frameId:null,type:'column',x:500,y:50,width:800,height:500,categories:[{id:'q1',label:'Q1'},{id:'q2',label:'Q2'}],series:[{id:'revenue',label:'Revenue',values:[10,14]}]};
  const createdChart=await call(full,'create_chart',{sceneRef:createdRef,chart:chartInput,requestId:'chart-create',expectedSequence:'3'});
  expect(createdChart.receipt.sequence).toBe('4');
  expect(await call(full,'create_chart',{sceneRef:createdRef,chart:chartInput,requestId:'chart-create',expectedSequence:'3'})).toEqual(createdChart);
  await expect(call(full,'create_chart',{sceneRef:createdRef,chart:{...chartInput,title:'Changed'},requestId:'chart-create',expectedSequence:'3'})).rejects.toThrow('REQUEST_ID_REUSED');
  const tableInput={objectId:'live-table',frameId:null,x:500,y:600,columns:[{id:'quarter',label:'Quarter'},{id:'value',label:'Value',type:'number'}],rows:[['Q1',10],['Q2',14]]};
  const createdTable=await call(write,'create_table',{sceneRef:createdRef,table:tableInput,requestId:'table-create',expectedSequence:'4'});
  expect(createdTable.receipt.sequence).toBe('5');
  const generatedState=await call(full,'get_scene',createdRef);
  expect(generatedState.content.generatedObjects['live-chart'].elementIds).toEqual(createdChart.createdIds);
  expect(generatedState.content.generatedObjects['live-table'].elementIds).toEqual(createdTable.createdIds);
  expect(generatedState.content.elements.some((element:any)=>element.type==='image'&&createdChart.createdIds.includes(element.id))).toBe(false);
  await call(full,'patch_elements',{sceneRef:createdRef,patches:[{id:createdChart.createdIds[0],fields:{x:333}}],requestId:'chart-human-edit',expectedSequence:'5'});
  await expect(call(full,'create_chart',{sceneRef:createdRef,chart:{...chartInput,series:[{id:'revenue',label:'Revenue',values:[11,15]}]},requestId:'chart-replace-denied',expectedSequence:'6'})).rejects.toThrow('GENERATED_CONTENT_MODIFIED');
  await pool.query('UPDATE agent_keys SET scopes=$1 WHERE id=$2',[JSON.stringify(['scene:read','scene:write']),f.keyIds.read]);
  const replaced=await call(read,'create_chart',{sceneRef:createdRef,chart:{...chartInput,series:[{id:'revenue',label:'Revenue',values:[11,15]}]},replaceModified:true,requestId:'chart-replace-override',expectedSequence:'6'});
  expect(replaced.receipt.sequence).toBe('7');
  expect((await call(full,'get_scene',createdRef)).content.generatedObjects['live-chart'].source.series[0].values).toEqual([11,15]);
  expect((await pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool IN ('create_chart','create_table') AND outcome='success'")).rows[0].count).toBe('3');
  const secondFrame={...frame,id:'agent-frame-2',name:'Second slide',x:450};
  const second=await call(full,'add_elements',{sceneRef:createdRef,elements:[secondFrame],requestId:'add-second-slide',expectedSequence:'7'});
  expect(second.receipt.sequence).toBe('8');
  const slideOrder={sceneRef:createdRef,frameIds:['agent-frame-2','agent-frame'],requestId:'order-slides',expectedSequence:'8'};
  const ordered=await call(write,'reorder_presentation',slideOrder);
  expect(ordered.receipt.sequence).toBe('9');
  expect((await call(full,'get_scene',createdRef)).content.presentationOrder).toEqual(slideOrder.frameIds);
  expect(await call(write,'reorder_presentation',slideOrder)).toEqual(ordered);
  const beforeSettings=await call(full,'get_scene',createdRef);
  const canvasSettings={sceneRef:createdRef,requestId:'canvas-settings-a',expectedSequence:'9',settings:{viewBackgroundColor:'#123456',gridSize:24,theme:'dark'}};
  const firstSettings=await call(full,'set_canvas_settings',canvasSettings);
  expect(firstSettings.receipt.sequence).toBe('10');
  expect(await call(full,'set_canvas_settings',canvasSettings)).toEqual(firstSettings);
  await expect(call(full,'set_canvas_settings',{...canvasSettings,settings:{theme:'light'}})).rejects.toThrow('REQUEST_ID_REUSED');
  await expect(call(diffA,'set_canvas_settings',{...canvasSettings,requestId:'canvas-denied',expectedSequence:'10'})).rejects.toThrow('ACCESS_DENIED');
  const secondSettings=await call(read,'set_canvas_settings',{sceneRef:createdRef,requestId:'canvas-settings-b',expectedSequence:'10',settings:{gridModeEnabled:true,gridStep:8}});
  expect(secondSettings.receipt.sequence).toBe('11');
  const settingsScene=await call(full,'get_scene',createdRef);
  expect(settingsScene.content.appState).toMatchObject({viewBackgroundColor:'#123456',gridSize:24,theme:'dark',gridModeEnabled:true,gridStep:8});
  expect(settingsScene.content.elements).toEqual(beforeSettings.content.elements);
  expect((await pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool='set_canvas_settings' AND scope='scene:write' AND outcome='success'")).rows[0].count).toBe('2');
  await expect(call(write,'reorder_presentation',{...slideOrder,frameIds:['agent-frame','agent-frame-2']})).rejects.toThrow('REQUEST_ID_REUSED');
  await expect(call(write,'reorder_presentation',{...slideOrder,requestId:'missing-slide',expectedSequence:'11',frameIds:['agent-frame']})).rejects.toThrow('INVALID_UPDATE');
  await expect(call(write,'reorder_presentation',{...slideOrder,requestId:'duplicate-slide',expectedSequence:'11',frameIds:['agent-frame','agent-frame']})).rejects.toThrow();
  await expect(call(write,'reorder_presentation',{...slideOrder,requestId:'stale-order'})).rejects.toThrow('CONFLICT');
  expect((await pool.query("SELECT scope FROM agent_operation_audit WHERE tool='reorder_presentation' AND outcome='success' LIMIT 1")).rows[0].scope).toBe('scene:write');
  expect(readFileSync(join(dir,'audit.jsonl'),'utf8')).toContain('reorder_presentation');
  const priorElementIds=settingsScene.content.elements.map((element:{id:string})=>element.id);
  const nextElementIds=[...priorElementIds];
  const firstFrameIndex=nextElementIds.indexOf('agent-frame'),secondFrameIndex=nextElementIds.indexOf('agent-frame-2');
  expect(firstFrameIndex).toBeGreaterThanOrEqual(0);expect(secondFrameIndex).toBeGreaterThanOrEqual(0);
  [nextElementIds[firstFrameIndex],nextElementIds[secondFrameIndex]]=[nextElementIds[secondFrameIndex],nextElementIds[firstFrameIndex]];
  const elementOrder={sceneRef:createdRef,requestId:'order-elements',expectedSequence:'11',elementIds:nextElementIds};
  const orderedElements=await call(full,'reorder_elements',elementOrder);
  expect(orderedElements.receipt.sequence).toBe('12');
  expect((await call(full,'get_scene',createdRef)).content.elements.map((element:{id:string})=>element.id)).toEqual(nextElementIds);
  expect(await call(full,'reorder_elements',elementOrder)).toEqual(orderedElements);
  await expect(call(full,'reorder_elements',{...elementOrder,elementIds:priorElementIds})).rejects.toThrow('REQUEST_ID_REUSED');
  await expect(call(full,'reorder_elements',{...elementOrder,requestId:'order-elements-stale'})).rejects.toThrow('CONFLICT');
  await expect(call(diffA,'reorder_elements',{...elementOrder,requestId:'order-elements-denied',expectedSequence:'12'})).rejects.toThrow('ACCESS_DENIED');
  await expect(call(read,'reorder_elements',{...elementOrder,requestId:'order-elements-second',expectedSequence:'12',elementIds:priorElementIds})).resolves.toMatchObject({receipt:{sequence:'13'}});
  expect((await pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool='reorder_elements' AND scope='scene:write' AND outcome='success'")).rows[0].count).toBe('2');
  expect(readFileSync(join(dir,'audit.jsonl'),'utf8')).toContain('reorder_elements');
  const relativeMove={sceneRef:createdRef,requestId:'move-frame-block',expectedSequence:'13',elementId:'agent-frame',position:'after',anchorId:'agent-frame-2'};
  const movedFrame=await call(full,'move_element',relativeMove);
  expect(movedFrame.receipt.sequence).toBe('14');
  const movedScene=await call(full,'get_scene',createdRef);
  expect(movedScene.content.elements.findIndex((element:{id:string})=>element.id==='agent-frame')).toBeGreaterThan(movedScene.content.elements.findIndex((element:{id:string})=>element.id==='agent-frame-2'));
  expect(await call(full,'move_element',relativeMove)).toEqual(movedFrame);
  await expect(call(full,'move_element',{...relativeMove,position:'before'})).rejects.toThrow('REQUEST_ID_REUSED');
  await expect(call(full,'move_element',{...relativeMove,requestId:'stale-move'})).rejects.toThrow('CONFLICT');
  await expect(call(diffA,'move_element',{...relativeMove,requestId:'denied-move',expectedSequence:'14'})).rejects.toThrow('ACCESS_DENIED');
  await expect(call(read,'move_element',{...relativeMove,requestId:'second-agent-move',expectedSequence:'14',position:'before'})).resolves.toMatchObject({receipt:{sequence:'15'}});
  expect((await pool.query("SELECT count(DISTINCT principal_id) count FROM agent_operation_audit WHERE tool='move_element' AND scope='scene:write' AND outcome='success'")).rows[0].count).toBe('2');
  expect(readFileSync(join(dir,'audit.jsonl'),'utf8')).toContain('move_element');
  const largeMoveScene=await call(full,'create_scene',{workspaceId:f.ref.workspaceId,title:'Large native layer move'});
  const largeMoveRef={workspaceId:f.ref.workspaceId,sceneId:largeMoveScene.id};
  const largeMoveElements=Array.from({length:30000},(_,index)=>({...childElement,id:`large-shape-${index}`,frameId:null}));
  await pool.query('UPDATE scenes SET content=$2 WHERE id=$1',[largeMoveRef.sceneId,JSON.stringify({elements:largeMoveElements,appState:{},files:{}})]);
  await expect(call(full,'get_scene',largeMoveRef)).rejects.toThrow('PROJECTION_TOO_LARGE');
  const largeBefore=await call(full,'search_scene_content',{sceneRef:largeMoveRef,types:['rectangle'],limit:1});
  expect(largeBefore.items[0].element.id).toBe('large-shape-0');
  const largeMoveArgs={sceneRef:largeMoveRef,requestId:'large-move-first-to-front',expectedSequence:largeBefore.sequence,elementId:'large-shape-0',position:'front'};
  const largeMoved=await call(full,'move_element',largeMoveArgs);
  expect(await call(full,'move_element',largeMoveArgs)).toEqual(largeMoved);
  const largeAfter=await call(full,'search_scene_content',{sceneRef:largeMoveRef,types:['rectangle'],limit:1});
  expect(largeAfter.items[0].element.id).toBe('large-shape-1');
  const adapterAddRows=readFileSync(join(dir,'audit.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line)).filter(row=>row.tool==='add_elements');
  expect(adapterAddRows.some(row=>row.scope==='scene:write'&&row.outcome==='success')).toBe(true);
  expect(adapterAddRows.some(row=>row.scope==='scene:write'&&row.outcome==='invalid'&&row.failureClass==='INVALID_INPUT')).toBe(true);
  await expect(call(full,'patch_elements',{sceneRef:f.ref,requestId:'immutable-id',expectedSequence:'4',patches:[{id,fields:{id:'changed-id'}}]})).rejects.toThrow('INVALID_UPDATE');
  // A second key cannot claim the first key's receipt; revoked keys cannot replay.
  await expect(call(full,'generate_diagram',args)).rejects.toThrow('REQUEST_ID_REUSED');
  await pool.query('UPDATE agent_keys SET revoked_at=now() WHERE id=$1',[f.keyIds.write]);await expect(call(write,'generate_diagram',args)).rejects.toThrow();
  await expect(call(write,'reorder_presentation',{...slideOrder,requestId:'revoked-order',expectedSequence:'9'})).rejects.toThrow();
  // A tiny diff page must remain readable after the ordinary projection exceeds 500 elements.
  let largeSequence='4';
  for(let batch=0;batch<5;batch++){
   const elements=Array.from({length:100},(_,index)=>({
    ...childElement,id:`diff-large-${batch}-${index}`,frameId:null,x:1000+batch*200+index,y:1000+batch*50,
   }));
   const result=await call(full,'add_elements',{sceneRef:f.ref,elements,requestId:`diff-large-${batch}`,expectedSequence:largeSequence});
   largeSequence=result.receipt.sequence;
  }
  await expect(call(full,'get_scene',f.ref)).rejects.toThrow('PROJECTION_TOO_LARGE');
  const largeDiff=await call(diffA,'diff_scene_version',{...diffArgs,againstSequence:largeSequence,limit:1});
  expect(largeDiff.addedTotal).toBeGreaterThan(500);
  expect(largeDiff.addedIds).toHaveLength(1);
  expect(largeDiff.nextCursor).toBe('1');
  const largeNext=await call(diffB,'diff_scene_version',{...diffArgs,againstSequence:largeSequence,limit:1,cursor:largeDiff.nextCursor});
  expect(largeNext.addedIds).toHaveLength(1);
  expect(largeNext.addedIds[0]).not.toBe(largeDiff.addedIds[0]);
  // All new private reads require ingress authentication and fresh bound authority.
  for(const operation of ['projection','version-diff-projection','activity','export-projection']){
   const response=await fetch(runtime.internalURL+`/internal/scenes/${f.ref.sceneId}/${operation}`,{method:'POST',headers:{authorization:'Bearer wrong','content-type':'application/json'},body:'{}'});expect(response.status).toBe(401);
   expect((await fetch(runtime.httpURL+`/internal/scenes/${f.ref.sceneId}/${operation}`,{method:'POST'})).status).toBe(404);
  }
  const competitor=await pool.connect();
  try{
   const listener=(await pool.query("SELECT pid FROM pg_stat_activity WHERE application_name=$1 AND query='LISTEN acl_changed'",[f.schema])).rows[0];
   await competitor.query('SELECT pg_terminate_backend($1)',[listener.pid]);
   await until(async()=>(await competitor.query("SELECT pg_try_advisory_lock(hashtext(current_database()),hashtext(current_schema() || ':collab-writer')) AS owned")).rows[0].owned);
   for(const operation of ['projection','version-diff-projection','activity','export-projection']){
    const response=await fetch(runtime.internalURL+`/internal/scenes/${f.ref.sceneId}/${operation}`,{method:'POST',headers:{authorization:'Bearer '+'i'.repeat(32),'content-type':'application/json'},body:JSON.stringify({...f.ref,grant:'invalid'})});expect(response.status).toBe(503);
   }
  }finally{await competitor.query('SELECT pg_advisory_unlock_all()');competitor.release();}
  const journal=readFileSync(join(dir,'audit.jsonl'),'utf8');expect(journal).not.toContain(f.keys.full);expect(journal).not.toContain('Start');expect(journal).toContain(f.ref.sceneId);
 }finally{
  socket?.terminate();browserDoc.destroy();await Promise.all(clients.map(c=>c.close()));if(mcp)await new Promise<void>(r=>{mcp!.closeAllConnections();mcp!.close(()=>r())});await runtime?.close();await pool?.end();await new Promise<void>(r=>{proxy.closeAllConnections();proxy.close(()=>r())});writeFileSync(join(dir,'stop'),'stop');await until(()=>child.exitCode!==null,15000);rmSync(dir,{recursive:true,force:true});
 }
 expect(child.exitCode,logs).toBe(0);
},60000);

import {fixture,signed,grantSecret} from '../../collab/tests/fixture.js';
it('paginates durable activity numerically across 9 and 99 without omissions',async()=>{
 const f=await fixture();const store=new Persistence(f.pool,f.authority,{promoteV2:true});
 try{
  for(let sequence=0;sequence<102;sequence++){
   const requestId=`page-${sequence+1}`;const bytes=Buffer.from(JSON.stringify({...f.ref,requestId,expectedSequence:String(sequence),commands:[{op:'add',elements:[]}]}));
   const decision=await f.authority.decide(f.principal.roomToken,f.ref,'scene:command',requestId,bytes,String(sequence));
   await store.applyCommands(await signed(decision,grantSecret),bytes);
  }
  let cursor='0';const sequences:string[]=[];
  do{
   const decision=await f.authority.decide(f.principal.roomToken,f.ref,'scene:read','activity-page',new Uint8Array());
   const page=await store.readActivity(await signed(decision,grantSecret),f.ref,cursor,7) as {items:{sequence:string}[];nextCursor?:string};
   sequences.push(...page.items.map(item=>item.sequence));cursor=page.nextCursor??'';
  }while(cursor);
  expect(sequences).toEqual(Array.from({length:102},(_,i)=>String(i+1)));
  expect(new Set(sequences).size).toBe(102);
  const recovery=await store.exportRecovery(f.ref) as {updates:{sequence:string}[]};
  expect(recovery.updates.map(update=>update.sequence)).toEqual(sequences);
 }finally{await f.close();}
},30000);
it('uses the trusted frontend origin through audited client copies and routes remote exports there',async()=>{
 const seen:string[]=[];const api=createServer((req,res)=>{seen.push('api:'+req.url);res.end(JSON.stringify({principalId:'agent:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',keyId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'}))});
 const frontend=createServer((req,res)=>{seen.push('public:'+req.url);res.end(JSON.stringify({id:'artifact'}))});
 await new Promise<void>(r=>api.listen(0,'127.0.0.1',r));await new Promise<void>(r=>frontend.listen(0,'127.0.0.1',r));
 const apiURL='http://127.0.0.1:'+(api.address() as {port:number}).port,publicURL='http://127.0.0.1:'+(frontend.address() as {port:number}).port;
 const ref={workspaceId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sceneId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'};
 try{
  const missing=new GoClient(apiURL,'test').forCall('11111111-1111-4111-8111-111111111111');
  expect(()=>missing.sceneURL(ref)).toThrow('WHITEBOARD_PUBLIC_URL required');
  for(const origin of ['https://user:password@frontend.example','https://frontend.example/path','http://frontend.example','https://frontend.example?private=1'])expect(()=>new GoClient(apiURL,'test',undefined,origin)).toThrow();
  const client=new GoClient(apiURL,'test',undefined,publicURL).forCall('11111111-1111-4111-8111-111111111111');
  expect(client.sceneURL(ref)).toBe(publicURL+`/w/${ref.workspaceId}/scenes/${ref.sceneId}`);
  expect(client.artifactURL('artifact')).toBe(publicURL+'/mcp/artifacts/artifact');
  await client.authenticate();await client.remoteExport({sceneRef:ref,format:'json'});
  expect(seen).toEqual(['api:/api/v1/agent/auth','public:/mcp/exports']);
 }finally{for(const server of [api,frontend])await new Promise<void>(r=>{server.closeAllConnections();server.close(()=>r())});}
});
