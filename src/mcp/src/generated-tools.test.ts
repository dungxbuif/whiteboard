import {describe,expect,it} from 'vitest';
import type {GoClient} from './go-client.js';
import {callGeneratedTool,generatedResources,readGeneratedResource} from './generated-tools.js';

const sceneRef={workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222'};
const common={sceneRef,requestId:'generated-test',expectedSequence:'0'};
const chart={objectId:'sales',frameId:null,type:'column',x:100,y:200,width:800,height:500,categories:[{id:'q1',label:'Q1'}],series:[{id:'revenue',label:'Revenue',values:[10]}]};
const table={objectId:'metrics',frameId:null,columns:[{id:'name',label:'Name'},{id:'value',label:'Value',type:'number'}],rows:[['Revenue',10]]};
const calls:Array<{path:string;body:Record<string,unknown>}>=[];
const api={request:async(path:string,_method:string,body:Record<string,unknown>)=>{calls.push({path,body});return {requestId:common.requestId,sequence:'1',stateVector:'abc'};},sceneURL:()=> 'https://whiteboard.example/w/scene'} as unknown as GoClient;
const mutation=()=>JSON.parse(Buffer.from(calls.at(-1)!.body.mutationBase64 as string,'base64').toString('utf8'));

describe('generated MCP command boundary',()=>{
 it('compiles a chart, sends exactly one generated command, and supports dry-run',async()=>{
  calls.length=0;
  const preview=await callGeneratedTool('create_chart',{...common,chart,dryRun:true},api);
  expect(preview).toMatchObject({dryRun:true,objectId:'sales'});
  expect(calls).toHaveLength(0);
  const result=await callGeneratedTool('create_chart',{...common,chart},api);
  expect(calls).toHaveLength(1);
  expect(mutation().commands[0]).toMatchObject({op:'generated',kind:'chart',objectId:'sales',source:chart,replaceModified:false});
  expect(result?.createdIds).toEqual(mutation().commands[0].elements.map((element:{id:string})=>element.id));
 });
 it('compiles a table and preserves explicit replacement intent',async()=>{
  calls.length=0;
  const result=await callGeneratedTool('create_table',{...common,table,replaceModified:true},api);
  expect(calls).toHaveLength(1);
  expect(mutation().commands[0]).toMatchObject({op:'generated',kind:'table',objectId:'metrics',replaceModified:true});
  expect(result?.cells).toHaveLength(4);
 });
 it('rejects invalid data before network and publishes typed schema resources',async()=>{
  calls.length=0;
  await expect(callGeneratedTool('create_chart',{...common,chart:{...chart,series:[{id:'revenue',label:'Revenue',values:[Number.POSITIVE_INFINITY]}]}},api)).rejects.toThrow();
  expect(calls).toHaveLength(0);
  expect(generatedResources.map(resource=>resource.uri)).toContain('whiteboard://generated/chart/schema');
  expect(JSON.stringify(readGeneratedResource('whiteboard://generated/table/schema'))).toContain('columns');
 });
});
