import {randomUUID} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {expect,test} from './fixtures';
import {elements,openScene} from './browser';

const rectangle=(id:string)=>({id,type:'rectangle',x:0,y:0,width:100,height:100,angle:0,strokeColor:'#111111',backgroundColor:'transparent',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false});

test('two agents search and edit a 600-element scene while fresh browsers converge',async({browser,stack})=>{
 const seeded=Array.from({length:600},(_,index)=>rectangle('shape-'+index));
 const scene=await stack.json('/scenes',stack.owner.token,stack.owner.workspaceId,'POST',{title:'Searchable large board',content:{elements:seeded,appState:{},files:{}}});
 const sceneRef={workspaceId:stack.owner.workspaceId,sceneId:scene.id};
 const keys=[] as string[];
 for(const scopes of [['scene:read'],['scene:write']]){
  const issued=await stack.json(`/workspaces/${sceneRef.workspaceId}/agent-keys`,stack.owner.token,sceneRef.workspaceId,'POST',{scopes,sceneIds:[]});
  keys.push(issued.key);
 }
 const clients:Client[]=[],contexts=[] as Awaited<ReturnType<typeof browser.newContext>>[];
 try{
  for(const [index,key] of keys.entries()){
   const client=new Client({name:`content-search-${index}`,version:'1'});
   await client.connect(new StreamableHTTPClientTransport(new URL(stack.mcp+'/mcp'),{requestInit:{headers:{Authorization:`Bearer ${key}`}}}));
   clients.push(client);
  }
  const call=async(client:Client,name:string,args:Record<string,unknown>)=>{
   const result=await client.callTool({name,arguments:args});
   const raw=(result.content as {text:string}[])[0].text;
   const value=result.isError===true?{message:raw}:JSON.parse(raw) as Record<string,any>;
   return {value,failed:result.isError===true};
  };
  const oversized=await call(clients[0],'get_scene',sceneRef);
  expect(oversized.failed).toBe(true);
  const first=await call(clients[0],'search_scene_content',{sceneRef,types:['rectangle'],limit:50});
  expect(first.failed,first.value.message).toBe(false);
  expect(first.value.items).toHaveLength(50);
  expect(first.value.items[0].element.id).toBe('shape-0');
  const changed=await call(clients[1],'add_elements',{sceneRef,requestId:randomUUID(),expectedSequence:first.value.sequence,elements:[rectangle('agent-added')]});
  expect(changed.failed).toBe(false);
  const stale=await call(clients[0],'search_scene_content',{sceneRef,types:['rectangle'],limit:50,cursor:first.value.nextCursor});
  expect(stale.failed).toBe(true);
  expect(JSON.stringify(stale.value)).toContain('CONFLICT');
  const fresh=await call(clients[0],'search_scene_content',{sceneRef,types:['rectangle'],limit:50});
  expect(fresh.failed).toBe(false);
  expect(fresh.value.sequence).toBe(changed.value.receipt.sequence);
  for(const account of [stack.owner,stack.editor]){
   const context=await browser.newContext();contexts.push(context);
   const page=await context.newPage();
   await openScene(page,stack,scene,account);
   await expect.poll(async()=>(await elements(page)).length).toBe(601);
   expect((await elements(page)).some((element:any)=>element.id==='agent-added')).toBe(true);
  }
  const audits=(await stack.pool.query("SELECT tool,scope,outcome FROM agent_operation_audit WHERE scene_id=$1 AND tool='search_scene_content'",[scene.id])).rows;
  expect(audits.some(row=>row.scope==='scene:read'&&row.outcome==='success')).toBe(true);
 }finally{
  await Promise.all(clients.map(client=>client.close()));
  await Promise.all(contexts.map(context=>context.close()));
 }
});
