import {describe,expect,it} from 'vitest';
import * as Y from 'yjs';
import type {NativeElement,SceneMutation} from '@collab/contracts';
import {commandUpdate} from './commands.js';
import {createSceneDoc,materializeScene,validateCandidate} from './document.js';

const rectangle=(id:string,objectId?:string):NativeElement=>({
 id,type:'rectangle',x:10,y:10,width:80,height:40,angle:0,strokeColor:'#111111',backgroundColor:'#eeeeee',fillStyle:'solid',strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,isDeleted:false,boundElements:null,updated:1,link:null,locked:false,
 ...(objectId?{customData:{generatedObjectId:objectId,generatedKind:'chart'}}:{}),
});
const mutate=(objectId:string,elements:NativeElement[],replaceModified=false):SceneMutation=>({
 workspaceId:'11111111-1111-4111-8111-111111111111',sceneId:'22222222-2222-4222-8222-222222222222',requestId:'test-generated',expectedSequence:'0',
 commands:[{op:'generated',objectId,kind:'chart',source:{type:'column',categories:['A'],series:[{id:'s',values:[1]}]},frameId:null,elements,replaceModified}],
});
const apply=async(doc:Y.Doc,mutation:SceneMutation)=>{const accepted=await validateCandidate(doc,commandUpdate(doc,mutation));Y.applyUpdate(doc,accepted.update);return accepted.content;};

describe('atomic generated command',()=>{
 it('creates source, fingerprints and native marks together',async()=>{
  const doc=createSceneDoc({elements:[],appState:{},files:{}});
  try{const content=await apply(doc,mutate('chart-1',[rectangle('mark-1','chart-1')]));
   expect(content.generatedObjects?.['chart-1'].elementIds).toEqual(['mark-1']);
   expect(content.generatedObjects?.['chart-1'].fingerprints['mark-1']).toMatch(/^[0-9a-f]{64}$/);
   expect(content.elements.map(e=>e.id)).toEqual(['mark-1']);
  }finally{doc.destroy();}
 });
 it('replaces marks while preserving unrelated elements and rejects a manual edit unless overridden',async()=>{
  const doc=createSceneDoc({elements:[rectangle('neighbor')],appState:{},files:{}});
  try{
   await apply(doc,mutate('chart-1',[rectangle('old','chart-1')]));
   const mark=doc.getMap<Y.Map<unknown>>('elements').get('old')!;mark.set('width',101);
   const before=materializeScene(doc);
   const replacement=mutate('chart-1',[rectangle('new','chart-1')]);
   expect(()=>commandUpdate(doc,replacement)).toThrow(/old/);
   expect(materializeScene(doc)).toEqual(before);
   const result=await apply(doc,mutate('chart-1',[rectangle('new','chart-1')],true));
   expect(result.elements.find(e=>e.id==='old')?.isDeleted).toBe(true);
   expect(result.elements.find(e=>e.id==='neighbor')?.isDeleted).toBe(false);
   expect(result.generatedObjects?.['chart-1'].elementIds).toEqual(['new']);
  }finally{doc.destroy();}
 });
 it('rejects a foreign mark and leaves the document untouched',()=>{
  const doc=createSceneDoc({elements:[],appState:{},files:{}});
  try{expect(()=>commandUpdate(doc,mutate('chart-1',[rectangle('mark','foreign')]))).toThrow();expect(materializeScene(doc).elements).toEqual([]);}finally{doc.destroy();}
 });
 it('ignores editor bookkeeping while replacing the same semantic mark ID',async()=>{
  const doc=createSceneDoc({elements:[],appState:{},files:{}});
  try{
   await apply(doc,mutate('chart-1',[rectangle('same','chart-1')]));
   const mark=doc.getMap<Y.Map<unknown>>('elements').get('same')!;
   mark.set('version',8);mark.set('versionNonce',10);mark.set('updated',100);mark.set('index','abc');
   const next={...rectangle('same','chart-1'),x:120};
   const content=await apply(doc,mutate('chart-1',[next]));
   expect(content.elements.filter(e=>e.id==='same')).toHaveLength(1);
   expect(content.elements.find(e=>e.id==='same')?.x).toBe(120);
  }finally{doc.destroy();}
 });
 it('can revive its own tombstoned semantic ID after a later redraw',async()=>{
  const doc=createSceneDoc({elements:[],appState:{},files:{}});
  try{
   await apply(doc,mutate('chart-1',[rectangle('a','chart-1'),rectangle('b','chart-1')]));
   await apply(doc,mutate('chart-1',[rectangle('a','chart-1')]));
   expect(materializeScene(doc).elements.find(e=>e.id==='b')?.isDeleted).toBe(true);
   const next=await apply(doc,mutate('chart-1',[rectangle('a','chart-1'),rectangle('b','chart-1')]));
   expect(next.elements.find(e=>e.id==='b')?.isDeleted).toBe(false);
   expect(next.generatedObjects?.['chart-1'].elementIds).toEqual(['a','b']);
  }finally{doc.destroy();}
 });
 it('checks placement against the authoritative frame safe area',()=>{
  const frame={...rectangle('slide'),type:'frame',name:'Slide',x:0,y:0,width:200,height:150} as NativeElement;
  const doc=createSceneDoc({elements:[frame],appState:{},files:{}});
  try{
   const command=mutate('chart-1',[{...rectangle('mark','chart-1'),frameId:'slide',x:150,y:20,width:80}]);
   const generated=command.commands[0];if(generated.op!=='generated')throw new Error('Expected generated command');
   generated.frameId='slide';
   expect(()=>commandUpdate(doc,command)).toThrow(/frame safe area/);
   expect(materializeScene(doc).elements).toHaveLength(1);
  }finally{doc.destroy();}
 });
});
