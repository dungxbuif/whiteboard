import {createServer,type Server} from 'node:http';
import {afterEach,describe,expect,it} from 'vitest';
import {GoClient} from './go-client.js';
import {callLibraryTool} from './library-tools.js';

const workspaceId='11111111-1111-4111-8111-111111111111';
const requestId='33333333-3333-4333-8333-333333333333';
const insertion={workspaceId,sceneId:'22222222-2222-4222-8222-222222222222',requestId,libraryItemId:'44444444-4444-4444-8444-444444444444',nativeItemId:'Router / &',revision:1,expectedSequence:'9007199254740993'};
const basePath=`/api/v1/agent/workspaces/${workspaceId}/library-catalog`;
const servers:Server[]=[];
afterEach(async()=>{await Promise.all(servers.splice(0).map(server=>new Promise<void>(resolve=>{server.closeAllConnections();server.close(()=>resolve());})));});

async function fixture(){
 const seen:{method:string|undefined;path:string|undefined;body:string;contentType:string|undefined}[]=[];
 const server=createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk.toString();
  seen.push({method:req.method,path:req.url,body,contentType:req.headers['content-type']});
  res.setHeader('Content-Type','application/json');res.end('{}');
 });
 servers.push(server);
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address=server.address();if(!address||typeof address==='string')throw new Error('Missing loopback address');
 return {seen,api:new GoClient(`http://127.0.0.1:${address.port}`,'disposable-library-test-key')};
}

describe('library tools exact HTTP contract',()=>{
 it('inserts by reference and preserves UUID and exact sequence on identical retry',async()=>{
  const {api,seen}=await fixture();
  await callLibraryTool('insert_workspace_library_item',insertion,api);
  await callLibraryTool('insert_workspace_library_item',insertion,api);
  const {workspaceId:_,sceneId:__,...body}=insertion;
  const expected={method:'POST',path:`/api/v1/agent/workspaces/${workspaceId}/scenes/${insertion.sceneId}/library-insertions`,body:JSON.stringify(body),contentType:'application/json'};
  expect(seen).toEqual([expected,expected]);
 });
 it.each(['0','9223372036854775807'])('preserves boundary sequence %s',async(expectedSequence)=>{
  const {api,seen}=await fixture();
  await callLibraryTool('insert_workspace_library_item',{...insertion,expectedSequence},api);
  expect(seen).toHaveLength(1);
  expect(JSON.parse(seen[0].body)).toMatchObject({requestId,expectedSequence});
 });
 it.each([
  {workspaceId:'../escape'},{sceneId:'bad'},{libraryItemId:'bad'},{requestId:'bad'},
  {nativeItemId:''},{nativeItemId:'x'.repeat(129)},{nativeItemId:'Router\n'},{nativeItemId:undefined},
  {revision:0},{revision:-1},{revision:1.5},{revision:Number.MAX_SAFE_INTEGER+1},{revision:'1'},
  {expectedSequence:'01'},{expectedSequence:'-1'},{expectedSequence:' 1'},{expectedSequence:1},
  {expectedSequence:'9223372036854775808'},{expectedSequence:'9'.repeat(1000)},
  {expectedSequence:undefined},{requestId:undefined},{content:{elements:[]}},{url:'https://example.com'},
  {elements:[]},{placement:{x:1,y:2}},{sceneRef:{workspaceId,sceneId:insertion.sceneId}},
 ])('rejects invalid insertion fields before HTTP: %j',async(extra)=>{
  const {api,seen}=await fixture();
  await expect(callLibraryTool('insert_workspace_library_item',{...insertion,...extra},api)).rejects.toThrow();
  expect(seen).toEqual([]);
 });
 it('forwards exact paths, query encoding and install body without workspace in body',async()=>{
  const {api,seen}=await fixture();
  await callLibraryTool('list_catalog_library_items',{workspaceId,offset:3,limit:2},api);
  const input={catalogId:'network-elements',nativeItemId:'native item/&',requestId};
  await callLibraryTool('install_catalog_library_item',{workspaceId,...input},api);
  await callLibraryTool('list_workspace_libraries',{workspaceId,q:'router & switch',limit:4},api);
  expect(seen).toEqual([
   {method:'GET',path:`${basePath}?offset=3&limit=2`,body:'',contentType:undefined},
   {method:'POST',path:`${basePath}/install`,body:JSON.stringify(input),contentType:'application/json'},
   {method:'GET',path:`/api/v1/agent/workspaces/${workspaceId}/libraries?limit=4&q=router+%26+switch`,body:'',contentType:undefined},
  ]);
 });
 it('uses bounded defaults and does not send an absent search',async()=>{
  const {api,seen}=await fixture();
  await callLibraryTool('list_catalog_library_items',{workspaceId},api);
  await callLibraryTool('list_workspace_libraries',{workspaceId},api);
  expect(seen.map(row=>row.path)).toEqual([`${basePath}?offset=0&limit=50`,`/api/v1/agent/workspaces/${workspaceId}/libraries?limit=50`]);
 });
 it.each([
  ['list_catalog_library_items',{offset:-1}],['list_catalog_library_items',{offset:10001}],
  ['list_catalog_library_items',{offset:0.5}],['list_catalog_library_items',{limit:51}],
  ['list_catalog_library_items',{limit:0}],['list_catalog_library_items',{url:'https://example.com'}],
  ['list_workspace_libraries',{q:'x'.repeat(101)}],['list_workspace_libraries',{limit:51}],
  ['list_workspace_libraries',{content:{elements:[]}}],['list_workspace_libraries',{workspaceId:'../escape'}],
  ['install_catalog_library_item',{catalogId:'',nativeItemId:'Router',requestId}],
  ['install_catalog_library_item',{catalogId:'x'.repeat(129),nativeItemId:'Router',requestId}],
  ['install_catalog_library_item',{catalogId:'network-elements',nativeItemId:'x'.repeat(129),requestId}],
  ['install_catalog_library_item',{catalogId:'network-elements',nativeItemId:'Router\n',requestId}],
  ['install_catalog_library_item',{catalogId:'network-elements',nativeItemId:'Router',requestId:'bad'}],
  ['install_catalog_library_item',{catalogId:'network-elements',nativeItemId:'Router',requestId,content:{}}],
  ['install_catalog_library_item',{catalogId:'network-elements',nativeItemId:'Router',requestId,url:'https://example.com'}],
 ])('rejects invalid %s input before HTTP',async(name,extra)=>{
  const {api,seen}=await fixture();
  await expect(callLibraryTool(name,{workspaceId,...extra},api)).rejects.toThrow();
  expect(seen).toEqual([]);
 });
 it('does not claim unrelated tools',async()=>{
  const {api,seen}=await fixture();
  expect(await callLibraryTool('unknown',{},api)).toBeUndefined();expect(seen).toEqual([]);
 });
});
