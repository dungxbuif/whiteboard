import {describe,expect,it} from 'vitest';
import * as Y from 'yjs';
import type {NativeElement,SceneMutation} from '@collab/contracts';
import {compileChart,compileTable} from '@collab/diagram-kit';
import {commandUpdate} from './commands.js';
import {createSceneDoc,materializeScene,validateCandidate} from './document.js';

const chart=(categories=['a','b'],frameId:string|null=null)=>({
 objectId:'generated-1',frameId,x:32,y:32,width:600,height:400,type:'column' as const,
 categories:categories.map(id=>({id,label:id.toUpperCase()})),
 series:[{id:'s',label:'Series',values:categories.map((_,i)=>i+2)}],
});
const table=()=>({objectId:'generated-1',frameId:null,x:32,y:32,columns:[{id:'a',label:'A'}],rows:[[2]]});
const rectangle=(id:string):NativeElement=>({
 id,type:'rectangle',x:10,y:10,width:80,height:40,angle:0,strokeColor:'#111111',backgroundColor:'#eeeeee',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false,
});
function mutation(kind:'chart'|'table',source:ReturnType<typeof chart>|ReturnType<typeof table>,replaceModified=false):SceneMutation{
 const elements=kind==='chart'?compileChart(source).elements:compileTable(source).elements;
 return {workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222',requestId:'generated-test',expectedSequence:'0',
  commands:[{op:'generated',objectId:source.objectId,kind,source,frameId:source.frameId,elements,replaceModified}]};
}
const apply=async(doc:Y.Doc,command:SceneMutation)=>{const accepted=await validateCandidate(doc,commandUpdate(doc,command));Y.applyUpdate(doc,accepted.update);return accepted.content;};

describe('atomic generated command',()=>{
 it('creates source, fingerprints and native marks together',async()=>{
  const doc=createSceneDoc({elements:[],appState:{},files:{}});
  try{
   const content=await apply(doc,mutation('chart',chart()));
   const record=content.generatedObjects?.['generated-1'];
   expect(record?.elementIds.length).toBeGreaterThan(0);
   expect(record?.fingerprints[record.elementIds[0]]).toMatch(/^[0-9a-f]{64}$/);
   expect(content.elements.filter(e=>!e.isDeleted).map(e=>e.id)).toEqual(record?.elementIds);
  }finally{doc.destroy();}
 });
 it('preserves unrelated marks and requires explicit override after a manual edit',async()=>{
  const doc=createSceneDoc({elements:[rectangle('neighbor')],appState:{},files:{}});
  try{
   const initial=await apply(doc,mutation('chart',chart()));
   const id=initial.generatedObjects!['generated-1'].elementIds[0];
   doc.getMap<Y.Map<unknown>>('elements').get(id)!.set('x',999);
   const before=materializeScene(doc);
   expect(()=>commandUpdate(doc,mutation('chart',chart(['a'])))).toThrow(/modified/i);
   expect(materializeScene(doc)).toEqual(before);
   const next=await apply(doc,mutation('chart',chart(['a']),true));
   expect(next.elements.find(e=>e.id==='neighbor')?.isDeleted).toBe(false);
   expect(next.generatedObjects?.['generated-1'].elementIds.length).toBeGreaterThan(0);
  }finally{doc.destroy();}
 });
 it('ignores editor bookkeeping fields while replacing semantic IDs',async()=>{
  const doc=createSceneDoc({elements:[],appState:{},files:{}});
  try{
   const initial=await apply(doc,mutation('chart',chart()));
   const id=initial.generatedObjects!['generated-1'].elementIds[0];
   const mark=doc.getMap<Y.Map<unknown>>('elements').get(id)!;
   mark.set('version',8);mark.set('versionNonce',10);mark.set('updated',100);mark.set('index','abc');
   const next=await apply(doc,mutation('chart',chart()));
   expect(next.elements.filter(e=>e.id===id)).toHaveLength(1);
  }finally{doc.destroy();}
 });
 it('revives an owned tombstoned semantic ID after a later redraw',async()=>{
  const doc=createSceneDoc({elements:[],appState:{},files:{}});
  try{
   const first=await apply(doc,mutation('chart',chart()));
   const firstIds=first.generatedObjects!['generated-1'].elementIds;
   const second=await apply(doc,mutation('chart',chart(['a'])));
   const removed=firstIds.find(id=>!second.generatedObjects!['generated-1'].elementIds.includes(id));
   expect(removed).toBeDefined();
   expect(second.elements.find(e=>e.id===removed)?.isDeleted).toBe(true);
   const third=await apply(doc,mutation('chart',chart()));
   expect(third.elements.find(e=>e.id===removed)?.isDeleted).toBe(false);
  }finally{doc.destroy();}
 });
 it('checks placement against the authoritative frame safe area',()=>{
  const frame={...rectangle('slide'),type:'frame',name:'Slide',x:0,y:0,width:200,height:150} as NativeElement;
  const doc=createSceneDoc({elements:[frame],appState:{},files:{}});
  try{
   expect(()=>commandUpdate(doc,mutation('chart',chart(['a'],'slide')))).toThrow(/frame safe area/);
   expect(materializeScene(doc).elements).toHaveLength(1);
  }finally{doc.destroy();}
 });
 it('rejects forged geometry or source/envelope identity for chart and table',async()=>{
  for(const [kind,source] of [['chart',chart()],['table',table()]] as const){
   const doc=createSceneDoc({elements:[],appState:{},files:{}});
   try{
    const valid=mutation(kind,source);
    const generated=valid.commands[0];if(generated.op!=='generated')throw new Error();
    const forged:SceneMutation={...valid,commands:[{...generated,elements:generated.elements.map((e,i)=>i===0?{...e,x:e.x+1}:e)}]};
    expect(()=>commandUpdate(doc,forged)).toThrow(/compiled source/);
    const wrongSource:SceneMutation={...valid,commands:[{...generated,source:{...source,objectId:'wrong'}}]};
    expect(()=>commandUpdate(doc,wrongSource)).toThrow(/source does not match/);
    expect(materializeScene(doc).elements).toEqual([]);
    await apply(doc,valid);
   }finally{doc.destroy();}
  }
 });
});
