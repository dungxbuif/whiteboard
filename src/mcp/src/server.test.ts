import {AuditJournal} from './audit.js';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {describe,it,expect,afterEach} from 'vitest';
import {createServer,type Server} from 'node:http';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {createMcpHTTP} from './server.js';
const keyA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const keyB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const auditDirs:string[]=[];
function audit(){const dir=mkdtempSync(join(tmpdir(),'mcp-http-audit-'));auditDirs.push(dir);return new AuditJournal(join(dir,'events.jsonl'))}
const servers:Server[]=[];const clients:Client[]=[];
async function listen(server:Server){servers.push(server);await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const a=server.address();return `http://127.0.0.1:${typeof a==='object'&&a?a.port:0}`}
afterEach(async()=>{await Promise.all(clients.splice(0).map(c=>c.close()));await Promise.all(servers.splice(0).map(s=>new Promise<void>(r=>{s.closeAllConnections();s.close(()=>r())})));for(const dir of auditDirs.splice(0))rmSync(dir,{recursive:true,force:true}) });
async function fixture(){let revoked=false;const seen:string[]=[];const correlations:string[]=[];const api=await listen(createServer((req,res)=>{seen.push(req.url||'');if(req.headers['x-agent-call-id'])correlations.push(String(req.headers['x-agent-call-id']));res.setHeader('Content-Type','application/json');if(revoked||!['Bearer test-key-a','Bearer test-key-b'].includes(req.headers.authorization||'')){res.writeHead(401);res.end('{}');return}if(req.url==='/api/v1/agent/auth'){res.end(JSON.stringify({principalId:'agent:'+(req.headers.authorization==='Bearer test-key-a'?keyA:keyB),keyId:req.headers.authorization==='Bearer test-key-a'?keyA:keyB}));return}if(req.url?.startsWith('/api/v1/agent/workspaces')){res.end(JSON.stringify({items:[{id:'11111111-1111-4111-8111-111111111111',name:'Allowed'}]}));return}res.writeHead(404);res.end('{}')}));const journal=audit();const base=await listen(createMcpHTTP({apiURL:api,allowedOrigins:['https://whiteboard.example'],audit:journal}));return {base,api,seen,correlations,journal,revoke(){revoked=true}}}
async function connect(base:string,key='test-key-a'){const client=new Client({name:'test',version:'1.0'});clients.push(client);const transport=new StreamableHTTPClientTransport(new URL(base+'/mcp'),{requestInit:{headers:{Authorization:`Bearer ${key}`}}});await client.connect(transport);return {client,transport}}
describe('MCP HTTP lifecycle',()=>{
 it('discovers feature activity, forwards two keys and journals activity:read without feed data',async()=>{
  const workspaceId='11111111-1111-4111-8111-111111111111',sceneId='22222222-2222-4222-8222-222222222222';
  const row={id:'1',workspaceId,sceneId,actorKind:'agent',actorName:'Agent',kind:'comment.created',occurredAt:'2026-12-06T00:00:00Z',safeMetadata:{label:'private-feed-label'}};
  const seen:{path:string;method:string;key:string}[]=[];let status=200;
  const api=await listen(createServer((req,res)=>{
   const key=req.headers.authorization==='Bearer test-key-a'?keyA:keyB;res.setHeader('Content-Type','application/json');
   if(req.url==='/api/v1/agent/auth'){res.end(JSON.stringify({principalId:`agent:${key}`,keyId:key}));return;}
   seen.push({path:req.url!,method:req.method!,key});res.writeHead(status).end(JSON.stringify(status===200?{items:[row]}:{code:'FEATURE_DISABLED'}));
  }));
  const journal=audit(),base=await listen(createMcpHTTP({apiURL:api,allowedOrigins:[],audit:journal}));
  const first=(await connect(base,'test-key-a')).client,second=(await connect(base,'test-key-b')).client;
  const names=['list_workspace_activity','list_scene_feature_activity'];
  for(const client of [first,second]){
   const discovered=(await client.listTools()).tools;expect(discovered).toHaveLength(87);
   for(const name of names){
    expect(discovered.find(t=>t.name===name)).toMatchObject({inputSchema:{additionalProperties:false},annotations:{readOnlyHint:true}});
    const args=name===names[0]?{workspaceId}:{sceneRef:{workspaceId,sceneId}};
    const result=await client.callTool({name,arguments:args});expect(result.isError).not.toBe(true);expect(JSON.parse((result.content as {text:string}[])[0].text)).toEqual({items:[row]});
   }
  }
  expect(seen).toEqual([keyA,keyB].flatMap(key=>[{key,method:'GET',path:`/api/v1/agent/workspaces/${workspaceId}/activity?limit=25`},{key,method:'GET',path:`/api/v1/agent/workspaces/${workspaceId}/scenes/${sceneId}/feature-activity?limit=25`}]));
  status=403;expect(await second.callTool({name:names[1],arguments:{sceneRef:{workspaceId,sceneId}}})).toMatchObject({isError:true,content:[{text:'FEATURE_DISABLED'}]});
  const count=seen.length;expect(await first.callTool({name:names[0],arguments:{workspaceId,limit:51}})).toMatchObject({isError:true,content:[{text:'INVALID_INPUT'}]});expect(seen).toHaveLength(count);
  const raw=readFileSync(journal.path,'utf8'),events=raw.trim().split('\n').map(line=>JSON.parse(line));
  expect(events.every(e=>e.scope==='activity:read'&&e.workspaceId===workspaceId&&names.includes(e.tool))).toBe(true);
  expect(events.filter(e=>e.outcome==='success').map(e=>[e.keyId,e.sceneId])).toEqual([[keyA,null],[keyA,sceneId],[keyB,null],[keyB,sceneId]]);
  expect(events.filter(e=>e.outcome!=='started').map(e=>e.failureClass)).toEqual(['','','','','FEATURE_DISABLED','INVALID_INPUT']);
  expect(raw).not.toContain('private-feed-label');
 });
 it('discovers upload tools, forwards two agent identities and journals no upload secrets',async()=>{
  const sceneRef={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'};
  const assetId='33333333-3333-4333-8333-333333333333',attemptId='44444444-4444-4444-8444-444444444444';
  const args={sceneRef,fileId:'picture',mimeType:'image/png',byteSize:100,sha256:'a'.repeat(64)};
  const grant={assetId,attemptId,uploadUrl:'https://storage.example/staging?signature=private-upload',headers:{'Content-Type':'image/png'},expiresAt:'2026-12-06T12:00:00Z',ready:false};
  const finalArgs={sceneRef,fileId:args.fileId,assetId,attemptId};
  const seen:{path:string;method:string;key:string;body:unknown}[]=[];let status=200;
  const api=await listen(createServer(async(req,res)=>{
   res.setHeader('Content-Type','application/json');const key=req.headers.authorization==='Bearer test-key-a'?keyA:keyB;
   if(req.url==='/api/v1/agent/auth'){res.end(JSON.stringify({principalId:`agent:${key}`,keyId:key}));return;}
   const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
   seen.push({path:req.url!,method:req.method!,key,body:JSON.parse(Buffer.concat(chunks).toString())});
   res.writeHead(status).end(JSON.stringify(status!==200?{code:'ACCESS_DENIED',detail:'private-denial'}:req.url?.endsWith('/finalize')?{assetId,sha256:args.sha256,storageKey:'private-storage',extra:'private-extra'}:{...grant,storageKey:'private-storage',extra:'private-extra'}));
  }));
  const journal=audit(),base=await listen(createMcpHTTP({apiURL:api,allowedOrigins:[],audit:journal}));
  const first=(await connect(base,'test-key-a')).client,second=(await connect(base,'test-key-b')).client;
  for(const client of [first,second]){
   const discovered=(await client.listTools()).tools;expect(discovered).toHaveLength(87);
   for(const name of ['request_image_upload','finalize_image_upload'])expect(discovered.find(t=>t.name===name)).toMatchObject({inputSchema:{additionalProperties:false},annotations:{readOnlyHint:false}});
   const grantResult=await client.callTool({name:'request_image_upload',arguments:args});expect(grantResult.isError).not.toBe(true);expect(JSON.parse((grantResult.content as {text:string}[])[0].text)).toEqual(grant);
   const finalResult=await client.callTool({name:'finalize_image_upload',arguments:finalArgs});expect(finalResult.isError).not.toBe(true);expect(JSON.parse((finalResult.content as {text:string}[])[0].text)).toEqual({assetId,sha256:args.sha256});
  }
  const path=`/api/v1/agent/workspaces/${sceneRef.workspaceId}/scenes/${sceneRef.sceneId}/image-uploads`;
  const {sceneRef:_,...grantBody}=args;const {sceneRef:__,...finalBody}=finalArgs;
  expect(seen).toEqual([keyA,keyB].flatMap(key=>[{path,method:'POST',key,body:grantBody},{path:path+'/finalize',method:'POST',key,body:finalBody}]));
  status=403;expect(await second.callTool({name:'finalize_image_upload',arguments:finalArgs})).toMatchObject({isError:true,content:[{text:'ACCESS_DENIED'}]});
  const count=seen.length;expect(await first.callTool({name:'request_image_upload',arguments:{...args,dataURL:'private-binary'}})).toMatchObject({isError:true,content:[{text:'INVALID_INPUT'}]});expect(seen).toHaveLength(count);
  const raw=readFileSync(journal.path,'utf8'),events=raw.trim().split('\n').map(line=>JSON.parse(line));
  expect(events.every(e=>e.scope==='scene:write'&&e.sceneId===sceneRef.sceneId&&['request_image_upload','finalize_image_upload'].includes(e.tool))).toBe(true);
  expect(events.filter(e=>e.outcome==='success').map(e=>e.keyId)).toEqual([keyA,keyA,keyB,keyB]);
  expect(events.filter(e=>e.outcome!=='started').map(e=>e.failureClass)).toEqual(['','','','','ACCESS_DENIED','INVALID_INPUT']);
  for(const secret of ['private-upload','private-storage','private-extra','private-denial','private-binary',args.sha256,'test-key-a','test-key-b'])expect(raw).not.toContain(secret);
 });

 it('restores through the agent route for two keys, bounds the receipt, and audits version:restore',async()=>{
  const args={sceneRef:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'},versionId:'33333333-3333-4333-8333-333333333333',requestId:'44444444-4444-4444-8444-444444444444',expectedSequence:'7'};
  const receipt={requestId:args.requestId,sequence:'8',stateVector:'AA==',preRestoreVersionId:'55555555-5555-4555-8555-555555555555'};
  const seen:{path:string;method:string;key:string;body:unknown}[]=[];
  let status=200,code='';
  const api=await listen(createServer(async(req,res)=>{
   res.setHeader('Content-Type','application/json');
   const key=req.headers.authorization==='Bearer test-key-a'?keyA:keyB;
   if(req.url==='/api/v1/agent/auth'){res.end(JSON.stringify({principalId:`agent:${key}`,keyId:key}));return;}
   const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
   seen.push({path:req.url!,method:req.method!,key,body:JSON.parse(Buffer.concat(chunks).toString())});
   res.writeHead(status).end(JSON.stringify(status===200?{...receipt,content:'private-checkpoint',files:'private-image-bytes'}:{code,detail:'private-denial-detail'}));
  }));
  const journal=audit(),base=await listen(createMcpHTTP({apiURL:api,allowedOrigins:[],audit:journal}));
  const first=(await connect(base,'test-key-a')).client,second=(await connect(base,'test-key-b')).client;
  const tool=(await first.listTools()).tools.find(tool=>tool.name==='restore_scene_version');
  expect(tool).toMatchObject({inputSchema:{additionalProperties:false},annotations:{destructiveHint:true,idempotentHint:true}});
  for(const client of [first,second,first]){
   const result=await client.callTool({name:'restore_scene_version',arguments:args});
   expect(result.isError).not.toBe(true);
   expect(JSON.parse((result.content as {text:string}[])[0].text)).toEqual(receipt);
  }
  expect(seen).toEqual([keyA,keyB,keyA].map(key=>({path:`/api/v1/agent/workspaces/${args.sceneRef.workspaceId}/scenes/${args.sceneRef.sceneId}/versions/${args.versionId}/restore`,method:'POST',key,body:{requestId:args.requestId,expectedSequence:'7'}})));
  for(const [nextStatus,nextCode] of [[403,'ACCESS_DENIED'],[403,'FEATURE_DISABLED'],[409,'REVISION_CONFLICT'],[401,'UNAUTHENTICATED']] as const){
   status=nextStatus;code=nextCode;
   expect(await second.callTool({name:'restore_scene_version',arguments:args})).toMatchObject({isError:true,content:[{type:'text',text:code}]});
  }
  const calls=seen.length;
  expect(await first.callTool({name:'restore_scene_version',arguments:{...args,expectedSequence:'07',content:'private-checkpoint'}})).toMatchObject({isError:true,content:[{text:'INVALID_INPUT'}]});
  expect(seen).toHaveLength(calls);
  const raw=readFileSync(journal.path,'utf8'),events=raw.trim().split('\n').map(line=>JSON.parse(line));
  expect(events.every(event=>event.tool==='restore_scene_version'&&event.scope==='version:restore'&&event.sceneId===args.sceneRef.sceneId)).toBe(true);
  expect(events.filter(event=>event.outcome==='success').map(event=>event.keyId)).toEqual([keyA,keyB,keyA]);
  expect(events.filter(event=>event.outcome!=='started').map(event=>event.failureClass)).toEqual(['','','','ACCESS_DENIED','FEATURE_DISABLED','REVISION_CONFLICT','UNAUTHENTICATED','INVALID_INPUT']);
  for(const secret of ['private-checkpoint','private-image-bytes','private-denial-detail','test-key-a','test-key-b','AA=='])expect(raw).not.toContain(secret);
 });
 it('discovers insertion and audits independent library:insert for two agent sessions',async()=>{
  const f=await fixture();
  const args={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222',requestId:'33333333-3333-4333-8333-333333333333',libraryItemId:'44444444-4444-4444-8444-444444444444',nativeItemId:'Router',revision:1,expectedSequence:'9007199254740993'};
  for(const key of ['test-key-a','test-key-b']){
   const {client}=await connect(f.base,key);
   const tool=(await client.listTools()).tools.find(tool=>tool.name==='insert_workspace_library_item');
   expect(tool).toBeDefined();
   expect(tool?.inputSchema.additionalProperties).toBe(false);
   expect(tool?.description).toContain('library:insert');
   expect(tool?.annotations).toMatchObject({readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false});
   expect((await client.callTool({name:'insert_workspace_library_item',arguments:args})).isError).not.toBe(true);
  }
  const rows=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  expect(rows.filter(row=>row.outcome==='success')).toEqual([keyA,keyB].map(keyId=>expect.objectContaining({tool:'insert_workspace_library_item',scope:'library:insert',workspaceId:args.workspaceId,sceneId:args.sceneId,keyId,principalId:`agent:${keyId}`})));
  expect(f.seen.filter(path=>path.endsWith('/library-insertions'))).toHaveLength(2);
  expect(readFileSync(f.journal.path,'utf8')).not.toContain('Router');
 });
 it('discovers strict catalog schemas and audits independent library scopes',async()=>{
  const f=await fixture(),{client}=await connect(f.base);
  const tools=(await client.listTools()).tools;
  const workspaceId='11111111-1111-4111-8111-111111111111';
  for(const [name,scope,args] of [
   ['list_catalog_library_items','library:read',{workspaceId}],
   ['install_catalog_library_item','library:manage',{workspaceId,catalogId:'network-elements',nativeItemId:'Router',requestId:'33333333-3333-4333-8333-333333333333'}],
   ['list_workspace_libraries','library:read',{workspaceId}],
  ] as const){
   const tool=tools.find(tool=>tool.name===name);
   expect(tool?.inputSchema.additionalProperties).toBe(false);
   expect(tool?.description).toContain(scope);
   expect(tool?.annotations).toMatchObject({readOnlyHint:name!=='install_catalog_library_item',idempotentHint:true,openWorldHint:false});
   expect((await client.callTool({name,arguments:args})).isError).not.toBe(true);
   const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
   expect(events.at(-1)).toMatchObject({tool:name,scope,workspaceId,outcome:'success'});
  }
 });
 it('returns the version-specific error and audits it without checkpoint content',async()=>{
  const workspaceId='11111111-1111-4111-8111-111111111111',sceneId='22222222-2222-4222-8222-222222222222',versionId='33333333-3333-4333-8333-333333333333';
  const api=await listen(createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url==='/api/v1/agent/auth'){res.end(JSON.stringify({principalId:`agent:${keyA}`,keyId:keyA}));return}res.end(JSON.stringify({id:versionId,sceneId:'wrong-scene',hash:'a'.repeat(64),sequence:'1',content:{secret:'private-checkpoint'}}))}));
  const journal=audit(),base=await listen(createMcpHTTP({apiURL:api,allowedOrigins:[],audit:journal}));
  const {client}=await connect(base);
  const result=await client.callTool({name:'get_scene_version',arguments:{sceneRef:{workspaceId,sceneId},versionId}});
  expect(result).toMatchObject({isError:true,content:[{type:'text',text:'INVALID_VERSION'}]});
  const log=readFileSync(journal.path,'utf8');expect(log).not.toContain('private-checkpoint');expect(JSON.parse(log.trim().split('\n').at(-1)!)).toMatchObject({tool:'get_scene_version',failureClass:'INVALID_VERSION'});
 });
 it('grants historical JSON only to the same current agent key',async()=>{
  let revoked=false;
  const workspaceId='11111111-1111-4111-8111-111111111111',sceneId='22222222-2222-4222-8222-222222222222',versionId='33333333-3333-4333-8333-333333333333',hash='a'.repeat(64);
  const path=`/api/v1/agent/workspaces/${workspaceId}/scenes/${sceneId}/versions/${versionId}`;
  const api=await listen(createServer((req,res)=>{
   res.setHeader('Content-Type','application/json');
   if(revoked){res.writeHead(401).end('{}');return;}
   const principal=req.headers.authorization==='Bearer test-key-a'?keyA:req.headers.authorization==='Bearer test-key-b'?keyB:null;
   if(!principal){res.writeHead(401).end('{}');return;}
   if(req.url==='/api/v1/agent/auth'){res.end(JSON.stringify({principalId:`agent:${principal}`,keyId:principal}));return;}
   if(req.url===path+'/authority'){res.end(JSON.stringify({hash}));return;}
   if(req.url===path){res.end(JSON.stringify({id:versionId,sceneId,hash,sequence:'5',content:{elements:[{id:'old-shape'}],files:{}}}));return;}
   res.writeHead(404).end('{}');
  }));
  const journal=audit();
  const base=await listen(createMcpHTTP({apiURL:api,allowedOrigins:['https://whiteboard.example'],audit:journal}));
  const {client}=await connect(base);
  const result=await client.callTool({name:'get_scene_version',arguments:{sceneRef:{workspaceId,sceneId},versionId}});
  expect(result.isError).not.toBe(true);
  const grant=JSON.parse((result.content as {text:string}[])[0].text) as {url:string;hash:string};
  expect(grant.hash).toBe(hash);
  expect(JSON.stringify(result)).not.toContain('old-shape');
  const denied=await fetch(grant.url,{headers:{Authorization:'Bearer test-key-b'}});
  expect(denied.status).toBe(404);
  const downloaded=await fetch(grant.url,{headers:{Authorization:'Bearer test-key-a'}});
  expect(downloaded.status).toBe(200);
  expect(downloaded.headers.get('cache-control')).toBe('no-store');
  expect(await downloaded.json()).toEqual({elements:[{id:'old-shape'}],files:{}});
  const journalText=readFileSync(journal.path,'utf8');
  expect(journalText).not.toContain('old-shape');
  expect(journalText.split('\n').filter(Boolean).map(line=>JSON.parse(line)).filter(event=>event.tool==='get_scene_version'&&event.outcome==='success')).toEqual(expect.arrayContaining([expect.objectContaining({sceneId,scope:'version:read'})]));
  revoked=true;
  expect((await fetch(grant.url,{headers:{Authorization:'Bearer test-key-a'}})).status).toBe(401);
 });
 it('forwards bounded version metadata listing and records independent scope',async()=>{
  const f=await fixture();const {client}=await connect(f.base);
  const args={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222',limit:20};
  const result=await client.callTool({name:'list_scene_versions',arguments:args});
  expect(result.isError).not.toBe(true);
  expect(f.seen).toContain(`/api/v1/agent/workspaces/${args.workspaceId}/scenes/${args.sceneId}/versions?limit=20`);
  const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  expect(events.at(-1)).toMatchObject({tool:'list_scene_versions',scope:'version:read',outcome:'success',sceneId:args.sceneId});
  const bad=await client.callTool({name:'list_scene_versions',arguments:{...args,limit:51}});
  expect(bad.isError).toBe(true);
  expect(f.seen.filter(path=>path.includes('/versions?'))).toHaveLength(1);
 });
 it('pages version diff through Go for two agent sessions and rejects malformed cursors',async()=>{
  const f=await fixture();
  const first=(await connect(f.base,'test-key-a')).client;
  const second=(await connect(f.base,'test-key-b')).client;
  const args={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222',versionId:'33333333-3333-4333-8333-333333333333',againstSequence:'8',limit:20};
  expect((await first.callTool({name:'diff_scene_version',arguments:args})).isError).not.toBe(true);
  expect((await second.callTool({name:'diff_scene_version',arguments:{...args,cursor:'2'}})).isError).not.toBe(true);
  const path=`/api/v1/agent/workspaces/${args.workspaceId}/scenes/${args.sceneId}/versions/${args.versionId}/diff`;
  expect(f.seen).toContain(`${path}?againstSequence=8&limit=20`);
  expect(f.seen).toContain(`${path}?againstSequence=8&limit=20&cursor=2`);
  expect((await first.callTool({name:'diff_scene_version',arguments:{...args,cursor:'02'}})).isError).toBe(true);
  expect(f.seen.filter(value=>value.startsWith(path))).toHaveLength(2);
  const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  expect(events.filter(event=>event.tool==='diff_scene_version'&&event.outcome==='success')).toHaveLength(2);
 });
 it('exposes scene share-link lifecycle as three separately audited tools',async()=>{
  const f=await fixture();const {client}=await connect(f.base);
  const names=(await client.listTools()).tools.map(tool=>tool.name);
  for(const name of ['list_share_links','create_share_link','revoke_share_link'])expect(names).toContain(name);
  const sceneRef={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'};
  for(const [name,args] of [
   ['list_share_links',{sceneRef,limit:2}],
   ['create_share_link',{sceneRef,requestId:'33333333-3333-4333-8333-333333333333',access:'view',allowComments:false}],
   ['revoke_share_link',{sceneRef,linkId:'44444444-4444-4444-8444-444444444444'}],
  ] as const){const result=await client.callTool({name,arguments:args});expect(result.isError).not.toBe(true)}
  expect(f.seen.filter(path=>path.includes('/share-links'))).toHaveLength(3);
  const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  expect(events.filter(event=>['list_share_links','create_share_link','revoke_share_link'].includes(event.tool)&&event.outcome==='success').map(event=>event.tool)).toEqual(['list_share_links','create_share_link','revoke_share_link']);
 });
 it('serves authenticated native format guides as tools and matching resources',async()=>{
  const f=await fixture();const {client}=await connect(f.base);
  const names=['read_diagram_format','read_presentation_format','read_freeform_format'];
  const listed=(await client.listTools()).tools.map(tool=>tool.name);
  const resources=(await client.listResources()).resources;
  for(const name of names){
   expect(listed).toContain(name);
   const format=name.slice('read_'.length,-'_format'.length);
   const uri=`whiteboard://formats/${format}`;
   expect(resources.map(resource=>resource.uri)).toContain(uri);
   const result=await client.callTool({name,arguments:{}});
   expect(result.isError).not.toBe(true);
   const guide=JSON.parse((result.content as {text:string}[])[0].text);
   expect(guide).toMatchObject({version:format==='presentation'?2:1,format});
   expect(guide.workflow.length).toBeGreaterThan(1);
   expect(guide.resources.length).toBeGreaterThan(0);
   for(const linked of guide.resources)expect(resources.map(resource=>resource.uri)).toContain(linked);
   const resource=await client.readResource({uri});
   expect(JSON.parse(resource.contents[0].text!)).toEqual(guide);
  }
  const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  expect(events.filter(event=>event.outcome==='success'&&names.includes(event.tool)).map(event=>event.tool)).toEqual(names);
  const presentation=JSON.parse((await client.readResource({uri:'whiteboard://formats/presentation'})).contents[0].text!);
  expect(presentation.limits.join(' ')).toContain('not implemented');
  expect(presentation.workflow.join(' ')).toContain('frameId');
  expect(presentation.workflow.join(' ')).toContain('reorder_presentation');
  const freeform=JSON.parse((await client.readResource({uri:'whiteboard://formats/freeform'})).contents[0].text!);
  expect(freeform.workflow.join(' ')).toContain('search_scene_content');
  f.revoke();await expect(client.listResources()).rejects.toThrow();
 });
 it('authenticates every call and rejects bad origins',async()=>{const f=await fixture();const denied=await fetch(f.base+'/mcp',{method:'POST'});expect(denied.status).toBe(401);expect(denied.headers.get('cache-control')).toBe('no-store');expect((await fetch(f.base+'/mcp',{headers:{Authorization:'Bearer test-key-a',Origin:'https://evil.example'}})).status).toBe(403)});
 it('initializes, discovers tools, returns tenant page without totals, and rejects revoked keys',async()=>{const f=await fixture();const {client}=await connect(f.base);const tools=await client.listTools();expect(tools.tools.map(t=>t.name).sort()).toEqual(['add_elements','add_scene_to_collection','check_layout','compile_mermaid','create_chart','create_collection','create_comment_thread','create_email_invite','create_folder','create_scene','create_scene_version','create_share_link','create_table','delete_collection','delete_comment_message','delete_elements','diff_scene_version','duplicate_scene','edit_comment_message','export_scene','finalize_image_upload','generate_diagram','get_collection','get_comment_thread','get_diagram_template','get_scene','get_scene_activity','get_scene_version','get_scene_version_asset','get_workspace','get_workspace_policy','insert_workspace_library_item','install_catalog_library_item','list_catalog_library_items','list_collections','list_comment_threads','list_diagram_types','list_folders','list_invites','list_scene_feature_activity','list_scene_overrides','list_scene_versions','list_scenes','list_share_links','list_trashed_folders','list_trashed_scenes','list_workspace_activity','list_workspace_libraries','list_workspace_members','list_workspaces','move_element','move_folder','move_scene','patch_elements','read_diagram_format','read_freeform_format','read_presentation_format','remove_member','remove_scene_from_collection','rename_folder','rename_scene','rename_workspace','reorder_collection_scenes','reorder_elements','reorder_presentation','reply_comment_thread','request_image_upload','restore_folder','restore_scene','restore_scene_version','revoke_invite','revoke_share_link','screenshot_frame','search_scene_content','search_scenes','set_canvas_settings','set_comment_thread_resolved','set_folder_star','set_member_role','set_scene_override','set_scene_star','trash_folder','trash_scene','update_collection','update_scene_version','update_workspace_policy','validate_diagram']);const result=await client.callTool({name:'list_workspaces',arguments:{limit:50}});expect(result.isError).not.toBe(true);expect(JSON.stringify(result)).toContain('Allowed');expect(JSON.stringify(result)).not.toContain('total');expect(f.seen.some(p=>p.includes('limit=50'))).toBe(true);f.revoke();await expect(client.listTools()).rejects.toThrow()});
 it('binds session to authenticated principal',async()=>{const f=await fixture();const {transport}=await connect(f.base);const result=await fetch(f.base+'/mcp',{method:'POST',headers:{Authorization:'Bearer test-key-b','Mcp-Session-Id':transport.sessionId!,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/list'})});expect(result.status).toBe(403)});
});

describe('MCP stdio remote adapter',()=>{
 it('reads both feature feeds over stdio with opaque pagination and activity audit',async()=>{
  const workspaceId='11111111-1111-4111-8111-111111111111',sceneId='22222222-2222-4222-8222-222222222222';
  const seen:string[]=[];
  const api=await listen(createServer((req,res)=>{
   res.setHeader('Content-Type','application/json');
   if(req.url==='/api/v1/agent/auth'){res.end(JSON.stringify({principalId:`agent:${keyA}`,keyId:keyA}));return;}
   seen.push(req.url!);res.end(JSON.stringify({items:[],nextCursor:'opaque_next'}));
  }));
  const journal=audit(),transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../dist/stdio.js',import.meta.url))],env:{WHITEBOARD_API_URL:api,WHITEBOARD_PUBLIC_URL:api,WHITEBOARD_AGENT_KEY:'test-key-a',MCP_AUDIT_PATH:journal.path},stderr:'pipe'});
  const client=new Client({name:'stdio-activity',version:'1'});clients.push(client);await client.connect(transport);
  expect((await client.listTools()).tools.map(t=>t.name)).toEqual(expect.arrayContaining(['list_workspace_activity','list_scene_feature_activity']));
  for(const [name,args] of [['list_workspace_activity',{workspaceId,cursor:'opaque_next',limit:2}],['list_scene_feature_activity',{sceneRef:{workspaceId,sceneId},cursor:'opaque_next',limit:2}]] as const){
   const result=await client.callTool({name,arguments:args});expect(result.isError).not.toBe(true);expect(JSON.parse((result.content as {text:string}[])[0].text)).toEqual({items:[],nextCursor:'opaque_next'});
  }
  expect(seen).toEqual([`/api/v1/agent/workspaces/${workspaceId}/activity?limit=2&cursor=opaque_next`,`/api/v1/agent/workspaces/${workspaceId}/scenes/${sceneId}/feature-activity?limit=2&cursor=opaque_next`]);
  const events=readFileSync(journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));expect(events.filter(e=>e.outcome==='success').map(e=>[e.tool,e.scope,e.sceneId])).toEqual([['list_workspace_activity','activity:read',null],['list_scene_feature_activity','activity:read',sceneId]]);
 });
 it('preserves version artifact capacity errors from remote HTTP in stdio and audit',async()=>{
  const api=await listen(createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url==='/api/v1/agent/auth'){res.end(JSON.stringify({principalId:`agent:${keyA}`,keyId:keyA}));return}if(req.url==='/mcp/version-exports'){res.writeHead(429).end(JSON.stringify({code:'VERSION_CAPACITY'}));return}res.writeHead(404).end('{}')}));
  const journal=audit(),transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../dist/stdio.js',import.meta.url))],env:{WHITEBOARD_API_URL:api,WHITEBOARD_PUBLIC_URL:api,WHITEBOARD_AGENT_KEY:'test-key-a',MCP_AUDIT_PATH:journal.path},stderr:'pipe'});
  const client=new Client({name:'stdio-version-error',version:'1'});clients.push(client);await client.connect(transport);
  const result=await client.callTool({name:'get_scene_version',arguments:{sceneRef:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'},versionId:'33333333-3333-4333-8333-333333333333'}});
  expect(result).toMatchObject({isError:true,content:[{type:'text',text:'VERSION_CAPACITY'}]});
  expect(JSON.parse(readFileSync(journal.path,'utf8').trim().split('\n').at(-1)!)).toMatchObject({tool:'get_scene_version',failureClass:'VERSION_CAPACITY'});
 });
 it('initializes and discovers tools in a subprocess using remote API only',async()=>{const f=await fixture();const transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../dist/stdio.js',import.meta.url))],env:{WHITEBOARD_API_URL:f.api,WHITEBOARD_PUBLIC_URL:f.api,WHITEBOARD_AGENT_KEY:'test-key-a',MCP_AUDIT_PATH:audit().path},stderr:'pipe'});let diagnostics='';transport.stderr?.on('data',chunk=>{diagnostics+=chunk.toString()});const client=new Client({name:'stdio-test',version:'1'});clients.push(client);await client.connect(transport);const discovered=(await client.listTools()).tools;expect(discovered).toHaveLength(87);expect(discovered.map(tool=>tool.name)).toEqual(expect.arrayContaining(['list_catalog_library_items','install_catalog_library_item','list_workspace_libraries','insert_workspace_library_item']));expect((await client.callTool({name:'list_workspaces',arguments:{}})).isError).not.toBe(true);await client.close();expect(diagnostics).not.toContain('test-key-a')});
 it('writes only JSON-RPC MCP frames to stdout',async()=>{const f=await fixture();const child=spawn(process.execPath,[fileURLToPath(new URL('../dist/stdio.js',import.meta.url))],{env:{WHITEBOARD_API_URL:f.api,WHITEBOARD_PUBLIC_URL:f.api,WHITEBOARD_AGENT_KEY:'test-key-a',MCP_AUDIT_PATH:audit().path},stdio:['pipe','pipe','pipe']});let output='';let stderr='';child.stdout.on('data',chunk=>{output+=chunk.toString()});child.stderr.on('data',chunk=>{stderr+=chunk.toString()});try{child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'frames',version:'1'}}})+'\n');await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('No initialization frame')),3000);child.stdout.on('data',()=>{if(output.includes('\n')){clearTimeout(timer);resolve()}})});const frames=output.trim().split('\n').map(line=>JSON.parse(line));expect(frames[0]).toMatchObject({jsonrpc:'2.0',id:1,result:{serverInfo:{name:'whiteboard'}}});expect(output+stderr).not.toContain('test-key-a')}finally{child.kill();await new Promise<void>(r=>child.once('exit',()=>r()))}});
});

it('pages the member roster for two independent agent keys without audit payloads',async()=>{
 const f=await fixture();
 for(const key of ['test-key-a','test-key-b']){
  const {client}=await connect(f.base,key);
  expect((await client.listTools()).tools.map(tool=>tool.name)).toContain('list_workspace_members');
  const result=await client.callTool({name:'list_workspace_members',arguments:{workspaceId:'11111111-1111-4111-8111-111111111111',limit:2}});
  expect(result.isError).not.toBe(true);
 }
 expect(f.seen.filter(path=>path.includes('/members?limit=2'))).toHaveLength(2);
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 expect(events.filter(event=>event.tool==='list_workspace_members'&&event.outcome==='success').map(event=>event.keyId)).toEqual([keyA,keyB]);
});

it('routes member role and removal through two independently audited agent keys',async()=>{
 const f=await fixture();const workspaceId='11111111-1111-4111-8111-111111111111',userId='22222222-2222-4222-8222-222222222222';
 const a=await connect(f.base,'test-key-a'),b=await connect(f.base,'test-key-b');
 expect((await a.client.callTool({name:'set_member_role',arguments:{workspaceId,userId,role:'editor'}})).isError).not.toBe(true);
 expect((await b.client.callTool({name:'remove_member',arguments:{workspaceId,userId}})).isError).not.toBe(true);
 expect(f.seen).toEqual(expect.arrayContaining([`/api/v1/agent/workspaces/${workspaceId}/members/${userId}/role`,`/api/v1/agent/workspaces/${workspaceId}/members/${userId}/remove`]));
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 expect(events.filter(event=>['set_member_role','remove_member'].includes(event.tool)&&event.outcome==='success').map(event=>[event.keyId,event.scope,event.outcome])).toEqual([[keyA,'workspace:members:manage','success'],[keyB,'workspace:members:manage','success']]);
});

it('routes scene override read, set and clear with typed scope and two agent keys',async()=>{
 const f=await fixture();
 const workspaceId='11111111-1111-4111-8111-111111111111',sceneId='22222222-2222-4222-8222-222222222222',userId='33333333-3333-4333-8333-333333333333';
 const a=await connect(f.base,'test-key-a'),b=await connect(f.base,'test-key-b');
 const discovered=(await a.client.listTools()).tools;
 expect(discovered.find(tool=>tool.name==='list_scene_overrides')?.annotations?.readOnlyHint).toBe(true);
 expect(discovered.find(tool=>tool.name==='set_scene_override')?.annotations?.readOnlyHint).toBe(false);
 for(const [client,name,args] of [
  [a.client,'set_scene_override',{workspaceId,sceneId,userId,role:'viewer'}],
  [b.client,'list_scene_overrides',{workspaceId,sceneId,limit:2}],
  [b.client,'set_scene_override',{workspaceId,sceneId,userId,role:null}],
 ] as const) expect((await client.callTool({name,arguments:args})).isError).not.toBe(true);
 const base=`/api/v1/agent/workspaces/${workspaceId}/scenes/${sceneId}/overrides`;
 expect(f.seen).toEqual(expect.arrayContaining([`${base}/${userId}`,`${base}?limit=2`]));
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 expect(events.filter(event=>['set_scene_override','list_scene_overrides'].includes(event.tool)&&event.outcome==='success').map(event=>[event.keyId,event.scope])).toEqual([[keyA,'scene:permissions:manage'],[keyB,'scene:permissions:manage'],[keyB,'scene:permissions:manage']]);
});

it('routes workspace name and revisioned feature policy for two audited agents',async()=>{
 const f=await fixture();const workspaceId='11111111-1111-4111-8111-111111111111';
 const a=await connect(f.base,'test-key-a'),b=await connect(f.base,'test-key-b');
 const tools=(await a.client.listTools()).tools;
 expect(tools.find(tool=>tool.name==='rename_workspace')?.annotations?.readOnlyHint).toBe(false);
 expect(tools.find(tool=>tool.name==='update_workspace_policy')?.annotations?.readOnlyHint).toBe(false);
 for(const [client,name,args] of [
  [a.client,'rename_workspace',{workspaceId,name:'Agent Workspace'}],
  [b.client,'update_workspace_policy',{workspaceId,requestId:'44444444-4444-4444-8444-444444444444',expectedRevision:'1',patch:{commentsEnabled:true}}],
 ] as const) expect((await client.callTool({name,arguments:args})).isError).not.toBe(true);
 expect(f.seen).toEqual(expect.arrayContaining([`/api/v1/agent/workspaces/${workspaceId}/name`,`/api/v1/agent/workspaces/${workspaceId}/policy`]));
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 expect(events.filter(event=>['rename_workspace','update_workspace_policy'].includes(event.tool)&&event.outcome==='success').map(event=>[event.keyId,event.scope])).toEqual([[keyA,'workspace:settings:manage'],[keyB,'workspace:settings:manage']]);
 expect(readFileSync(f.journal.path,'utf8')).not.toContain('Agent Workspace');
});

it('routes invitation lifecycle for two keys without auditing link or email payloads',async()=>{
 const f=await fixture();const workspaceId='11111111-1111-4111-8111-111111111111',inviteId='22222222-2222-4222-8222-222222222222';
 const a=await connect(f.base,'test-key-a'),b=await connect(f.base,'test-key-b');
 const discovered=(await a.client.listTools()).tools;
 expect(discovered.find(tool=>tool.name==='create_email_invite')?.annotations).toMatchObject({readOnlyHint:false,idempotentHint:false,openWorldHint:true});
 for(const [client,name,args] of [
  [a.client,'create_email_invite',{workspaceId,email:'invitee@example.test',role:'viewer'}],
  [b.client,'list_invites',{workspaceId,limit:2}],
  [b.client,'revoke_invite',{workspaceId,inviteId}],
 ] as const) expect((await client.callTool({name,arguments:args})).isError).not.toBe(true);
 expect(f.seen).toEqual(expect.arrayContaining([`/api/v1/agent/workspaces/${workspaceId}/invitations`,`/api/v1/agent/workspaces/${workspaceId}/invitations?limit=2`,`/api/v1/agent/workspaces/${workspaceId}/invitations/${inviteId}/revoke`]));
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 expect(events.filter(event=>['create_email_invite','list_invites','revoke_invite'].includes(event.tool)&&event.outcome==='success').map(event=>[event.keyId,event.scope])).toEqual([[keyA,'workspace:invites:manage'],[keyB,'workspace:invites:manage'],[keyB,'workspace:invites:manage']]);
 expect(readFileSync(f.journal.path,'utf8')).not.toContain('invitee@example.test');
});

it('lists folders for two independent agent keys and records both calls',async()=>{
 const f=await fixture();
 const a=await connect(f.base,'test-key-a');
 const b=await connect(f.base,'test-key-b');
 for(const {client} of [a,b]){
  const result=await client.callTool({name:'list_folders',arguments:{workspaceId:'11111111-1111-4111-8111-111111111111',limit:1}});
  expect(result.isError).not.toBe(true);
 }
 expect(f.seen.filter(path=>path.includes('/folders?limit=1'))).toHaveLength(2);
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 expect(events.filter(event=>event.tool==='list_folders'&&event.outcome==='success').map(event=>event.keyId)).toEqual([keyA,keyB]);
});

it('moves a scene through the typed route for two independent keys',async()=>{
 const f=await fixture();
 const sceneId='22222222-2222-4222-8222-222222222222';
 for(const key of ['test-key-a','test-key-b']){
  const {client}=await connect(f.base,key);
  const result=await client.callTool({name:'move_scene',arguments:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId,folderId:null}});
  expect(result.isError).not.toBe(true);
 }
 expect(f.seen.filter(path=>path.endsWith(`/scenes/${sceneId}/folder`))).toHaveLength(2);
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 expect(events.filter(event=>event.tool==='move_scene'&&event.outcome==='success').map(event=>event.keyId)).toEqual([keyA,keyB]);
});

it('searches scene titles through two keyed MCP clients and audits the scoped route',async()=>{
 const f=await fixture();
 for(const key of ['test-key-a','test-key-b']){
  const {client}=await connect(f.base,key);
  const result=await client.callTool({name:'search_scenes',arguments:{workspaceId:'11111111-1111-4111-8111-111111111111',query:'Board %',limit:1}});
  expect(result.isError).not.toBe(true);
 }
 expect(f.seen.filter(path=>path.includes('/scene-search?query=Board+%25&limit=1'))).toHaveLength(2);
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 expect(events.filter(event=>event.tool==='search_scenes'&&event.outcome==='success').map(event=>[event.keyId,event.scope]))
  .toEqual([[keyA,'scene:read'],[keyB,'scene:read']]);
});

it('reads shared collections through two independent keyed MCP clients',async()=>{
 const f=await fixture(), workspaceId='11111111-1111-4111-8111-111111111111',collectionId='22222222-2222-4222-8222-222222222222';
 for(const key of ['test-key-a','test-key-b']){
  const {client}=await connect(f.base,key);
  expect((await client.callTool({name:'list_collections',arguments:{workspaceId,limit:1}})).isError).not.toBe(true);
  expect((await client.callTool({name:'get_collection',arguments:{workspaceId,collectionId}})).isError).not.toBe(true);
 }
 expect(f.seen.filter(path=>path.includes(`/workspaces/${workspaceId}/collections?limit=1`))).toHaveLength(2);
 expect(f.seen.filter(path=>path.endsWith(`/workspaces/${workspaceId}/collections/${collectionId}`))).toHaveLength(2);
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 for(const tool of ['list_collections','get_collection']) expect(events.filter(event=>event.tool===tool&&event.outcome==='success').map(event=>[event.keyId,event.scope]))
  .toEqual([[keyA,'collection:read'],[keyB,'collection:read']]);
});

it('sets scene metadata through typed routes with two separate keys',async()=>{
 const f=await fixture(),sceneId='22222222-2222-4222-8222-222222222222';
 for(const key of ['test-key-a','test-key-b']){
  const {client}=await connect(f.base,key);
  expect((await client.callTool({name:'rename_scene',arguments:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId,title:'New title'}})).isError).not.toBe(true);
  expect((await client.callTool({name:'set_scene_star',arguments:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId,isStarred:true}})).isError).not.toBe(true);
 }
 expect(f.seen.filter(path=>path.endsWith(`/scenes/${sceneId}/title`))).toHaveLength(2);
 expect(f.seen.filter(path=>path.endsWith(`/scenes/${sceneId}/star`))).toHaveLength(2);
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 for(const tool of ['rename_scene','set_scene_star']) expect(events.filter(event=>event.tool===tool&&event.outcome==='success').map(event=>[event.keyId,event.scope]))
  .toEqual([[keyA,'scene:manage'],[keyB,'scene:manage']]);
});

it('lists trash and sets scene trash state through typed routes for two keys',async()=>{
 const f=await fixture(),workspaceId='11111111-1111-4111-8111-111111111111',sceneId='22222222-2222-4222-8222-222222222222';
 for(const key of ['test-key-a','test-key-b']){
  const {client}=await connect(f.base,key);
  for(const [name,args] of [
   ['list_trashed_scenes',{workspaceId,limit:1}],
   ['trash_scene',{workspaceId,sceneId}],
   ['restore_scene',{workspaceId,sceneId}],
  ] as const) expect((await client.callTool({name,arguments:args})).isError).not.toBe(true);
 }
 expect(f.seen.filter(path=>path.includes('/trashed-scenes?limit=1'))).toHaveLength(2);
 expect(f.seen.filter(path=>path.endsWith(`/scenes/${sceneId}/trash`))).toHaveLength(2);
 expect(f.seen.filter(path=>path.endsWith(`/scenes/${sceneId}/restore`))).toHaveLength(2);
 const events=readFileSync(f.journal.path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
 for(const tool of ['list_trashed_scenes','trash_scene','restore_scene']) expect(events.filter(event=>event.tool===tool&&event.outcome==='success').map(event=>[event.keyId,event.scope]))
  .toEqual([[keyA,'scene:trash'],[keyB,'scene:trash']]);
});

it('caps the entire MCP projection response at 256 KiB',async()=>{
 const upstream=await listen(createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/api/v1/agent/auth'?{principalId:'agent:a',keyId:'key'}:{id:'11111111-1111-4111-8111-111111111111',content:{elements:[],appState:{label:'x'.repeat(150*1024)},files:{}}}))}));
 const base=await listen(createMcpHTTP({apiURL:upstream,allowedOrigins:[],audit:audit()}));const {client}=await connect(base);const result=await client.callTool({name:'get_scene',arguments:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'11111111-1111-4111-8111-111111111111'}});expect(result.isError).not.toBe(true);expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(256*1024);
});

it('preserves the Go projection-limit code over actual HTTP',async()=>{
 const upstream=await listen(createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url==='/api/v1/agent/auth'){res.end(JSON.stringify({principalId:'agent:a',keyId:'key'}));return}res.writeHead(413);res.end(JSON.stringify({code:'PROJECTION_TOO_LARGE',message:'Scene exceeds projection limit',requestId:'fixture'}))}));
 const base=await listen(createMcpHTTP({apiURL:upstream,allowedOrigins:[],audit:audit()}));const {client}=await connect(base);const result=await client.callTool({name:'get_scene',arguments:{workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'11111111-1111-4111-8111-111111111111'}});expect(result.isError).toBe(true);expect(result.content).toEqual([{type:'text',text:'PROJECTION_TOO_LARGE'}]);
});

it('journals actual successful and invalid MCP calls',async()=>{const f=await fixture();const {client}=await connect(f.base);const success=await client.callTool({name:'list_workspaces',arguments:{}});const invalid=await client.callTool({name:'list_scenes',arguments:{workspaceId:'private-invalid-target',limit:999}});expect(success.isError).not.toBe(true);expect(invalid.isError).toBe(true);const rows=readFileSync(f.journal.path,'utf8').trim().split('\n').filter(Boolean).map(r=>JSON.parse(r));expect(rows).toHaveLength(4);expect(rows.map(r=>r.outcome)).toEqual(['started','success','started','invalid']);expect(readFileSync(f.journal.path,'utf8')).not.toContain('private-invalid-target');expect(success._meta).toHaveProperty('agentCallId',rows[0].correlationId);expect(rows[1]).toMatchObject({keyId:keyA,principalId:'agent:'+keyA,scope:'workspace:read',provenance:'adapter_observed'});expect(f.correlations).toContain(rows[0].correlationId)});


it('journals revoked credentials and unreachable upstream over actual HTTP',async()=>{
 const f=await fixture();const {client,transport}=await connect(f.base);
 f.revoke();
 const denied=await fetch(f.base+'/mcp',{method:'POST',headers:{Authorization:'Bearer test-key-a','Mcp-Session-Id':transport.sessionId!,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:10,method:'tools/call',params:{name:'list_workspaces',arguments:{}}})});
 expect(denied.status).toBe(401);expect((await denied.json()).error).toBe('UNAUTHENTICATED');
 const upstream=servers.find(s=>{const a=s.address();return typeof a==='object'&&a&&f.api.endsWith(':'+a.port)})!;
 await new Promise<void>(resolve=>{upstream.closeAllConnections();upstream.close(()=>resolve())});
 await expect(client.callTool({name:'list_workspaces',arguments:{}})).rejects.toThrow();
 const rows=readFileSync(f.journal.path,'utf8').trim().split('\n').map(row=>JSON.parse(row));
 expect(rows.map(r=>r.outcome)).toEqual(['started','denied','started','failure']);
 expect(rows[1]).toMatchObject({keyId:keyA,failureClass:'UNAUTHENTICATED'});
 expect(rows[3]).toMatchObject({keyId:keyA,failureClass:'UPSTREAM_UNAVAILABLE'});
});


describe('SDK envelope audit boundary', () => {
 function assertEnvelopeAudit(journal: AuditJournal, responses: any[]) {
  const raw = readFileSync(journal.path, 'utf8');
  const rows = raw.trim().split('\n').filter(Boolean).map(row => JSON.parse(row));
  expect(rows).toHaveLength(6);
  expect(rows.map(row => row.outcome)).toEqual(['started', 'invalid', 'started', 'invalid', 'started', 'success']);
  for (let i = 0; i < 3; i++) {
   expect(rows[2*i].correlationId).toBe(rows[2*i+1].correlationId);
   expect(rows[2*i].keyId).toBe(keyA);
   const correlation = responses[i].error?.data?.agentCallId ?? responses[i].result?._meta?.agentCallId;
   expect(correlation).toBe(rows[2*i].correlationId);
  }
  expect(new Set(rows.map(row => row.correlationId)).size).toBe(3);
  expect(raw).not.toContain('private-envelope-content');
  expect(raw).not.toContain('test-key-a');
  expect(raw).not.toContain('expected record');
 }
 it('audits SDK-rejected HTTP arrays and valid calls exactly once', async () => {
  const f = await fixture();
  const { transport } = await connect(f.base);
  const replies = [];
  for (const [index, args] of [[], ['private-envelope-content'], {}].entries()) {
   const response = await fetch(f.base+'/mcp', {
    method:'POST', headers:{Authorization:'Bearer test-key-a','Mcp-Session-Id':transport.sessionId!, 'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
    body:JSON.stringify({jsonrpc:'2.0',id:70+index,method:'tools/call',params:{name:'list_workspaces',arguments:args}}),
   });
   expect(response.status).toBe(200);
   replies.push(await response.json());
  }
  assertEnvelopeAudit(f.journal, replies);
  expect(replies[0].error).toMatchObject({code:-32602,message:'INVALID_INPUT'});
  expect(replies[2].result.isError).not.toBe(true);
  expect(f.seen.filter(url => url.startsWith('/api/v1/agent/workspaces'))).toHaveLength(1);
 });
 it('audits SDK-rejected raw stdio arrays and valid calls exactly once', async () => {
  const f = await fixture();
  const journal = audit();
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/stdio.js',import.meta.url))], {
   env:{WHITEBOARD_API_URL:f.api,WHITEBOARD_PUBLIC_URL:f.api,WHITEBOARD_AGENT_KEY:'test-key-a',MCP_AUDIT_PATH:journal.path},stdio:['pipe','pipe','pipe'],
  });
  let buffer = '';
  let diagnostic = '';
  const frames = new Map<number, any>();
  child.stdout.on('data', chunk => {
   buffer += chunk.toString();
   let end;
   while ((end=buffer.indexOf('\n'))>=0) {
    const frame = JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);frames.set(frame.id,frame);
   }
  });
  child.stderr.on('data', chunk => { diagnostic += chunk.toString(); });
  const request = async (id:number,method:string,params:unknown) => {
   child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
   const until = Date.now()+3000;
   while (!frames.has(id)) {
    if(Date.now()>until)throw new Error('Missing stdio response');
    await new Promise(resolve=>setTimeout(resolve,10));
   }
   return frames.get(id);
  };
  try {
   await request(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'raw-audit',version:'1'}});
   child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
   const replies=[];
   for(const [index,args] of [[],['private-envelope-content'],{}].entries()) {
    replies.push(await request(70+index,'tools/call',{name:'list_workspaces',arguments:args}));
   }
   assertEnvelopeAudit(journal,replies);
   expect(replies[0].error).toMatchObject({code:-32602,message:'INVALID_INPUT'});
   expect(replies[2].result.isError).not.toBe(true);
   expect(f.seen.filter(url=>url.startsWith('/api/v1/agent/workspaces'))).toHaveLength(1);
   expect(diagnostic).not.toContain('test-key-a');
  } finally {
   child.kill();await new Promise<void>(resolve=>child.once('exit',()=>resolve()));
  }
 });
});
