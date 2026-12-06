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

describe('native add command with verified image references',()=>{
 const file={id:'agent-file',assetId:'44444444-4444-4444-8444-444444444444',mimeType:'image/png',created:1};
 const image={...rectangle('agent-image'),type:'image',fileId:file.id,status:'saved',scale:[1,1],crop:null} as NativeElement;
 const withFile=(files:Record<string,typeof file>,elements:NativeElement[]=[image]):SceneMutation=>({...mutation(elements),commands:[{op:'add',elements,files}]} as SceneMutation);
 it('registers one file and its native image in one update',async()=>{
  const source=createSceneDoc({elements:[],appState:{},files:{}});
  try{
   const accepted=await validateCandidate(source,commandUpdate(source,withFile({[file.id]:file})));
   expect(accepted.content.files[file.id]).toEqual(file);
   expect(accepted.content.elements).toEqual([image]);
   expect(materializeScene(source).files).toEqual({});
  }finally{source.destroy();}
 });
 it.each([
  ['mismatched map key',{'other-file':file},[image]],
  ['unused file',{'agent-file':file},[rectangle('shape')]],
  ['too many files',Object.fromEntries(Array.from({length:11},(_,index)=>['file-'+index,{...file,id:'file-'+index}])),[image]],
 ] as const)('rejects %s atomically',(_label,files,elements)=>{
  const source=createSceneDoc({elements:[],appState:{},files:{}});
  try{expect(()=>commandUpdate(source,withFile(files,elements as NativeElement[]))).toThrow();expect(materializeScene(source)).toEqual({elements:[],appState:{},files:{}});}finally{source.destroy();}
 });
 it('refuses to replace an existing file reference',()=>{
  const source=createSceneDoc({elements:[],appState:{},files:{[file.id]:file}});
  try{expect(()=>commandUpdate(source,withFile({[file.id]:file}))).toThrow();expect(materializeScene(source).files[file.id]).toEqual(file);}finally{source.destroy();}
 });
});

describe('durable canvas settings command',()=>{
 it('patches only requested app-state keys while preserving elements',async()=>{
  const source=createSceneDoc({elements:[rectangle('shape')],appState:{viewBackgroundColor:'#ffffff',gridSize:20,theme:'light'},files:{}});
  try{
   const requested={...mutation([]),commands:[{op:'canvas-settings',settings:{viewBackgroundColor:'#112233',gridModeEnabled:true}}]} as SceneMutation;
   const accepted=await validateCandidate(source,commandUpdate(source,requested));
   expect(accepted.content.appState).toEqual({viewBackgroundColor:'#112233',gridSize:20,theme:'light',gridModeEnabled:true});
   expect(accepted.content.elements.map(element=>element.id)).toEqual(['shape']);
   expect(materializeScene(source).appState.viewBackgroundColor).toBe('#ffffff');
  }finally{source.destroy();}
 });
 it('rejects empty or unknown settings without changing the source',()=>{
  const source=createSceneDoc({elements:[],appState:{theme:'light'},files:{}});
  try{
   for(const settings of [{},{cameraZoom:3}]){
    const requested={...mutation([]),commands:[{op:'canvas-settings',settings}]} as unknown as SceneMutation;
    expect(()=>commandUpdate(source,requested)).toThrow('Invalid canvas settings');
   }
   expect(materializeScene(source).appState).toEqual({theme:'light'});
  }finally{source.destroy();}
 });
});

describe('durable native element order command',()=>{
 const elementOrder=(elementIds:string[]):SceneMutation=>({...mutation([]),commands:[{op:'element-order',elementIds}]} as unknown as SceneMutation);
 it('changes only draw order and preserves frame references, app state and saved slide order',async()=>{
  const frame={...rectangle('frame'),type:'frame',name:'Slide'} as NativeElement;
  const child={...rectangle('child'),frameId:'frame'};
  const source=createSceneDoc({elements:[rectangle('back'),frame,child,rectangle('front')],appState:{theme:'dark'},files:{},presentationOrder:['frame']});
  try{
   const accepted=await validateCandidate(source,commandUpdate(source,elementOrder(['front','frame','child','back'])));
   expect(accepted.content.elements.map(element=>element.id)).toEqual(['front','frame','child','back']);
   expect(accepted.content.elements.find(element=>element.id==='child')?.frameId).toBe('frame');
   expect(accepted.content.appState).toEqual({theme:'dark'});
   expect(accepted.content.presentationOrder).toEqual(['frame']);
   expect(materializeScene(source).elements.map(element=>element.id)).toEqual(['back','frame','child','front']);
  }finally{source.destroy();}
 });
 it.each([['back','front','front'],['back'],['back','front','foreign'],[]])('rejects incomplete or invalid order %j',(...elementIds)=>{
  const source=createSceneDoc({elements:[rectangle('back'),rectangle('front')],appState:{},files:{}});
  try{expect(()=>commandUpdate(source,elementOrder(elementIds))).toThrow();expect(materializeScene(source).elements.map(element=>element.id)).toEqual(['back','front']);}finally{source.destroy();}
 });
 it('rejects a bound text before its container',()=>{
  const container={...rectangle('container'),boundElements:[{id:'label',type:'text' as const}]};
  const label={...rectangle('label'),type:'text',containerId:'container',fontSize:20,fontFamily:1,text:'Label',textAlign:'center',verticalAlign:'middle',originalText:'Label',autoResize:true,lineHeight:1.25} as NativeElement;
  const source=createSceneDoc({elements:[container,label],appState:{},files:{}});
  try{expect(()=>commandUpdate(source,elementOrder(['label','container']))).toThrow('Bound text must follow its container');}finally{source.destroy();}
 });
 it('rejects an unrelated element inserted between a container and its bound text',()=>{
  const container={...rectangle('container'),boundElements:[{id:'label',type:'text' as const}]};
  const label={...rectangle('label'),type:'text',containerId:'container',fontSize:20,fontFamily:1,text:'Label',textAlign:'center',verticalAlign:'middle',originalText:'Label',autoResize:true,lineHeight:1.25} as NativeElement;
  const source=createSceneDoc({elements:[container,label,rectangle('cover')],appState:{},files:{}});
  try{expect(()=>commandUpdate(source,elementOrder(['container','cover','label']))).toThrow('Bound text must remain adjacent to its container');}finally{source.destroy();}
 });
});

describe('relative native element move command',()=>{
 const move=(elementId:string,position:'front'|'back'|'before'|'after',anchorId?:string):SceneMutation=>({...mutation([]),commands:[{op:'element-move',elementId,position,...(anchorId?{anchorId}:{})}]} as unknown as SceneMutation);
 const next=async(source:Y.Doc,command:SceneMutation)=> (await validateCandidate(source,commandUpdate(source,command))).content.elements.map(element=>element.id);
 it('moves one sibling before, after, front and back while preserving other elements',async()=>{
  const source=createSceneDoc({elements:['a','b','c','d'].map(rectangle),appState:{},files:{}});
  try{
   expect(await next(source,move('b','front'))).toEqual(['a','c','d','b']);
   expect(await next(source,move('c','back'))).toEqual(['c','a','b','d']);
   expect(await next(source,move('a','after','c'))).toEqual(['b','c','a','d']);
   expect(await next(source,move('d','before','b'))).toEqual(['a','d','b','c']);
   expect(materializeScene(source).elements.map(element=>element.id)).toEqual(['a','b','c','d']);
  }finally{source.destroy();}
 });
 it('moves a bound container with its text and a frame with its descendants',async()=>{
  const container={...rectangle('container'),boundElements:[{id:'label',type:'text' as const}]};
  const label={...rectangle('label'),type:'text',containerId:'container',fontSize:20,fontFamily:1,text:'Label',textAlign:'center',verticalAlign:'middle',originalText:'Label',autoResize:true,lineHeight:1.25} as NativeElement;
  const frame={...rectangle('frame'),type:'frame',name:'Frame'} as NativeElement;
  const child={...rectangle('child'),frameId:'frame'};
  const source=createSceneDoc({elements:[container,label,rectangle('cover'),frame,child,rectangle('tail')],appState:{theme:'dark'},files:{},presentationOrder:['frame']});
  try{
   expect(await next(source,move('container','front'))).toEqual(['cover','frame','child','tail','container','label']);
   expect(await next(source,move('frame','back'))).toEqual(['frame','child','container','label','cover','tail']);
   expect(()=>commandUpdate(source,move('label','front'))).toThrow('Move its container');
   expect(materializeScene(source).presentationOrder).toEqual(['frame']);
  }finally{source.destroy();}
 });
 it('rejects deleted, foreign and cross-frame targets without changing source',()=>{
  const source=createSceneDoc({elements:[rectangle('a'),{...rectangle('deleted'),isDeleted:true},{...rectangle('frame'),type:'frame',name:'Frame'} as NativeElement,{...rectangle('child'),frameId:'frame'}],appState:{},files:{}});
  try{
   for(const command of [move('missing','front'),move('deleted','front'),move('child','before','a'),move('a','after','missing'),move('a','after','a')])expect(()=>commandUpdate(source,command)).toThrow();
   expect(materializeScene(source).elements.map(element=>element.id)).toEqual(['a','deleted','frame','child']);
  }finally{source.destroy();}
 });
 it('rejects a deleted bound-text anchor even when its container remains live',()=>{
  const container={...rectangle('container'),boundElements:[{id:'label',type:'text' as const}]};
  const label={...rectangle('label'),type:'text',containerId:'container',fontSize:20,fontFamily:1,text:'Label',textAlign:'center',verticalAlign:'middle',originalText:'Label',autoResize:true,lineHeight:1.25,isDeleted:true} as NativeElement;
  const source=createSceneDoc({elements:[container,label,rectangle('other')],appState:{},files:{}});
  try{expect(()=>commandUpdate(source,move('other','before','label'))).toThrow('Move anchor must be live');}finally{source.destroy();}
 });
 it('resolves deeply nested frame siblings without repeated ancestor scans',()=>{
  const frames=Array.from({length:3000},(_,index)=>({...rectangle(`frame-${index}`),type:'frame' as const,name:'Nested',frameId:index?`frame-${index-1}`:null}));
  const source=createSceneDoc({elements:[rectangle('back'),...frames,rectangle('front')],appState:{},files:{}});
  try{
   const started=performance.now();
   const update=commandUpdate(source,move('back','front'));
   expect(update.byteLength).toBeLessThan(100_000);
   expect(performance.now()-started).toBeLessThan(3000);
  }finally{source.destroy();}
 },15_000);
 it('keeps the Yjs update bounded for a scene beyond the whole-scene read limit',()=>{
  const source=createSceneDoc({elements:Array.from({length:30_000},(_,index)=>rectangle(`shape-${index}`)),appState:{},files:{}});
  try{
   const update=commandUpdate(source,move('shape-1','front'));
   expect(update.byteLength).toBeLessThan(100_000);
  }finally{source.destroy();}
 },30_000);
});
