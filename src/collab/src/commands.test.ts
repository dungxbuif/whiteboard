import {describe,expect,it} from 'vitest';
import * as Y from 'yjs';
import type {NativeElement,SceneMutation} from '@collab/contracts';
import {commandUpdate} from './commands.js';
import {createSceneDoc,materializeScene,validateCandidate} from './document.js';

const rectangle=(id:string):NativeElement=>({
 id,type:'rectangle',x:0,y:0,width:100,height:100,angle:0,
 strokeColor:'#111111',backgroundColor:'transparent',fillStyle:'solid',
 strokeWidth:1,strokeStyle:'solid',roughness:1,opacity:100,groupIds:[],
 frameId:null,roundness:null,seed:1,version:1,versionNonce:1,index:null,
 isDeleted:false,boundElements:null,updated:1,link:null,locked:false,
});
const mutation=(elements:NativeElement[]):SceneMutation=>({
 workspaceId:'11111111-1111-4111-8111-111111111111',
 sceneId:'22222222-2222-4222-8222-222222222222',
 requestId:'33333333-3333-4333-8333-333333333333',
 expectedSequence:'0',commands:[{op:'add',elements}],
});

describe('native add command for a frame slide',()=>{
 it('validates a frame with its child in one update without modifying the source document',async()=>{
  const source=createSceneDoc({elements:[],appState:{},files:{}});
  const frame={...rectangle('agent-frame'),type:'frame',name:'Agent slide'} as NativeElement;
  const child={...rectangle('agent-child'),frameId:'agent-frame'};
  try{
   const update=commandUpdate(source,mutation([child,frame]));
   const accepted=await validateCandidate(source,update);
   expect(accepted.content.elements.map(element=>[element.id,element.frameId])).toEqual([
    ['agent-child','agent-frame'],['agent-frame',null],
   ]);
   expect(accepted.content.presentationOrder).toEqual(['agent-frame']);
   expect(materializeScene(source).elements).toEqual([]);
   Y.applyUpdate(source,accepted.update);
   expect(materializeScene(source).elements.map(element=>element.id)).toEqual(['agent-child','agent-frame']);
  }finally{source.destroy();}
 });

 it('preserves saved order and appends only newly added frames in batch order',async()=>{
  const first={...rectangle('existing-frame'),type:'frame',name:'Existing'} as NativeElement;
  const source=createSceneDoc({elements:[first],appState:{},files:{},presentationOrder:['existing-frame']});
  const laterA={...rectangle('later-a'),type:'frame',name:'A'} as NativeElement;
  const laterB={...rectangle('later-b'),type:'magicframe',name:'B'} as NativeElement;
  const laterC={...rectangle('later-c'),type:'frame',name:'C'} as NativeElement;
  try{
   const accepted=await validateCandidate(source,commandUpdate(source,mutation([laterA,rectangle('shape'),laterB,laterC])));
   expect(accepted.content.presentationOrder).toEqual(['existing-frame','later-a','later-c']);
  }finally{source.destroy();}
 });

 it.each([
  {saved:undefined,expected:['old-a','old-b','new-c']},
  {saved:['old-b'],expected:['old-b','old-a','new-c']},
 ])('materializes the browser order before appending a new frame when saved order is $saved',async({saved,expected})=>{
  const oldA={...rectangle('old-a'),type:'frame',name:'A'} as NativeElement;
  const oldB={...rectangle('old-b'),type:'frame',name:'B'} as NativeElement;
  const source=createSceneDoc({elements:[oldA,oldB],appState:{},files:{},...(saved?{presentationOrder:saved}:{})});
  const newC={...rectangle('new-c'),type:'frame',name:'C'} as NativeElement;
  try{
   const accepted=await validateCandidate(source,commandUpdate(source,mutation([newC])));
   expect(accepted.content.presentationOrder).toEqual(expected);
  }finally{source.destroy();}
 });

 it('rejects a duplicate ID in the batch without changing the source document',()=>{
  const source=createSceneDoc({elements:[],appState:{},files:{}});
  try{
   expect(()=>commandUpdate(source,mutation([rectangle('same'),rectangle('same')]))).toThrow('Element already exists');
   expect(materializeScene(source).elements).toEqual([]);
  }finally{source.destroy();}
 });
});
