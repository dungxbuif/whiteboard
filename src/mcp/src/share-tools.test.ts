import {createServer,type Server} from 'node:http';
import {afterEach,describe,expect,it} from 'vitest';
import {GoClient} from './go-client.js';
import {callShareTool} from './share-tools.js';

const sceneRef={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'};
const requestId='33333333-3333-4333-8333-333333333333';
const linkId='44444444-4444-4444-8444-444444444444';
const basePath=`/api/v1/agent/workspaces/${sceneRef.workspaceId}/scenes/${sceneRef.sceneId}/share-links`;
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
 return {seen,api:new GoClient(`http://127.0.0.1:${address.port}`,'disposable-share-test-key')};
}

describe('share-link exact HTTP contract',()=>{
 it('uses exact methods, paths and bodies for list, create and revoke',async()=>{
  const {api,seen}=await fixture();
  await callShareTool('list_share_links',{sceneRef,cursor:linkId,limit:2},api);
  const input={requestId,access:'view',allowComments:false,password:'ééé',expiresAt:'2099-12-06T00:00:00Z'};
  await callShareTool('create_share_link',{sceneRef,...input},api);
  await callShareTool('revoke_share_link',{sceneRef,linkId},api);
  expect(seen).toEqual([
   {method:'GET',path:`${basePath}?limit=2&cursor=${linkId}`,body:'',contentType:undefined},
   {method:'POST',path:basePath,body:JSON.stringify(input),contentType:'application/json'},
   {method:'POST',path:`${basePath}/${linkId}/revoke`,body:'',contentType:undefined},
  ]);
 });
 it('omits absent password/expiry and preserves true comment policy',async()=>{
  const {api,seen}=await fixture();
  const input={requestId,access:'edit',allowComments:true};
  await callShareTool('create_share_link',{sceneRef,...input},api);
  expect(seen).toEqual([{method:'POST',path:basePath,body:JSON.stringify(input),contentType:'application/json'}]);
 });
 it.each(['ééé','界界','😀😀','e\u0301e\u0301','界'.repeat(24),'😀'.repeat(18)])('forwards a valid Unicode password unchanged (%s)',async password=>{
  const {api,seen}=await fixture();
  await callShareTool('create_share_link',{sceneRef,requestId,access:'view',allowComments:false,password},api);
  expect(seen).toHaveLength(1);
  expect(JSON.parse(seen[0].body).password).toBe(password);
 });
 it.each(['','abcde','éabc','a'.repeat(73),'界'.repeat(24)+'a','😀'.repeat(19)])('rejects an invalid byte length before HTTP (%s)',async password=>{
  const {api,seen}=await fixture();
  await expect(callShareTool('create_share_link',{sceneRef,requestId,access:'view',allowComments:false,password},api)).rejects.toThrow();
  expect(seen).toEqual([]);
 });
});
